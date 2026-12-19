import type { Role } from '@myrentflow/shared';
import { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { toPeriod } from '../../src/modules/billing/bill-calculator.js';
import { ChargeModel } from '../../src/modules/billing/charge.model.js';
import { MembershipModel } from '../../src/modules/memberships/membership.model.js';
import { TenancyModel } from '../../src/modules/tenancies/tenancy.model.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { useTestDatabase } from '../helpers/db.js';
import { useTestMailer } from '../helpers/mailer.js';

useTestDatabase();
useTestMailer();
const app = createApp();

async function newUser() {
  const email = `${new Types.ObjectId().toString()}@example.com`;
  const user = await UserModel.create({
    email,
    name: 'Someone',
    passwordHash: 'unused',
    emailVerified: true,
  });
  return { id: user.id as string, email, token: await signAccessToken(user.id as string) };
}
type TestUser = Awaited<ReturnType<typeof newUser>>;

const call = (user: TestUser, method: 'get' | 'post' | 'patch', url: string) =>
  request(app)[method](url).set('Authorization', `Bearer ${user.token}`);

const today = new Date().toISOString().slice(0, 10);
const thisMonth = toPeriod(new Date());

/** A property with one unit and a tenant who has lived there since 2020. */
async function newHome(name = 'Sunrise') {
  const manager = await newUser();
  const org = await call(manager, 'post', '/organizations').send({ name: 'Acme' });
  const property = await call(manager, 'post', '/properties').send({
    name,
    location: { city: 'Nairobi' },
    building: { floors: 1, unitsPerFloor: 1 },
    defaults: { rentAmount: 10_000, depositAmount: 8_000, serviceCharge: 500 },
    utilities: { waterRate: 150, electricityRate: 25.5, garbageFee: 300 },
  });
  const propertyId = property.body.property.id as string;
  const units = await call(manager, 'get', `/properties/${propertyId}/units`);
  const unitId = units.body.units[0].id as string;
  const tenant = await newUser();
  const invited = await call(manager, 'post', '/invitations/tenants').send({
    email: tenant.email,
    unitId,
    startDate: '2020-01-01',
  });
  await call(tenant, 'post', `/me/invitations/${invited.body.invitation.id}/accept`).expect(200);
  return {
    manager,
    tenant,
    propertyId,
    unitId,
    organizationId: org.body.organization.id as string,
  };
}

async function staff(organizationId: string, role: Role, propertyIds: string[]) {
  const user = await newUser();
  await MembershipModel.create({ userId: user.id, organizationId, role, propertyIds });
  return user;
}

let home: Awaited<ReturnType<typeof newHome>>;
let caretaker: TestUser;
beforeEach(async () => {
  home = await newHome();
  caretaker = await staff(home.organizationId, 'caretaker', [home.propertyId]);
});

const read = (value: number, extra: object = {}, user = caretaker) =>
  call(user, 'post', `/meters/${home.unitId}/readings`).send({ type: 'water', value, ...extra });
const waterBills = () => ChargeModel.find({ type: 'water' });

describe('meter readings', () => {
  it('bills the units used, and shows the tenant how the amount was worked out', async () => {
    const first = await read(100);
    expect(first.body.reading).toMatchObject({ usage: null, billed: false });

    const second = await read(112.5);
    expect(second.status).toBe(201);
    expect(second.body.reading).toMatchObject({
      usage: 12.5,
      billed: true,
      recordedBy: caretaker.id,
    });

    const bills = await call(home.tenant, 'get', '/me/bills');
    const water = bills.body.charges.find((c: { type: string }) => c.type === 'water');
    expect(water).toMatchObject({
      amount: 1_875,
      period: thisMonth,
      overdue: false,
      meter: { previous: 100, current: 112.5, usage: 12.5, rate: 150 },
    });
  });

  it('uses prices with cents and rounds the bill to a whole amount', async () => {
    await read(10.1, { type: 'electricity' });
    await read(20.4, { type: 'electricity' });

    const bill = await ChargeModel.findOne({ type: 'electricity' });
    expect(bill?.amount).toBe(263); // 10.3 x 25.5 = 262.65
  });

  it('refuses lower numbers, future dates and dates before the last reading', async () => {
    await read(100);

    expect((await read(90)).status).toBe(400);
    expect((await read(110, { readAt: '2999-01-01' })).status).toBe(400);
    expect((await read(110, { readAt: '2021-01-01' })).status).toBe(400);
    expect((await read(5, { meterReplaced: true })).body.reading.usage).toBeNull();
    expect(await waterBills()).toHaveLength(0);
  });

  it('never bills a tenant for water used before they moved in', async () => {
    await read(100, { readAt: '2021-01-01' });
    await TenancyModel.updateOne({}, { startDate: new Date('2022-01-01') });

    expect((await read(150)).body.reading).toMatchObject({ usage: 50, billed: false });
    expect((await read(160)).body.reading.billed).toBe(true);
    expect((await waterBills()).map((bill) => bill.amount)).toEqual([1_500]);
  });

  it('makes one bill a month, even when two people send a reading at once', async () => {
    await read(100);
    const both = await Promise.all([read(110), read(120)]);

    // One is billed; the other is a second bill for the month, or a lower number.
    const statuses = both.map((res) => res.status).sort();
    expect(statuses[0]).toBe(201);
    expect([400, 409]).toContain(statuses[1]);
    expect(await waterBills()).toHaveLength(1);
  });
});

describe('a wrong reading', () => {
  it('is voided with a reason, loses its bill, and stays in the history', async () => {
    await read(100);
    const wrong = await read(1_100);
    const url = `/meters/readings/${wrong.body.reading.id}/void`;
    expect((await call(caretaker, 'post', url).send({})).status).toBe(400);

    const res = await call(caretaker, 'post', url).send({ reason: 'Typed one digit too many' });
    expect(res.body.reading).toMatchObject({
      billed: false,
      voided: { by: caretaker.id, reason: 'Typed one digit too many' },
    });
    expect(await waterBills()).toHaveLength(0);

    expect((await read(110)).body.reading.usage).toBe(10);
    const history = await call(home.manager, 'get', `/meters/${home.unitId}/readings`);
    expect(history.body.readings).toHaveLength(3);
  });

  it('cannot be voided once a later reading or a payment depends on it', async () => {
    const first = await read(100);
    const second = await read(110);
    const voidIt = (id: string) =>
      call(caretaker, 'post', `/meters/readings/${id}/void`).send({ reason: 'Wrong' });

    expect((await voidIt(first.body.reading.id)).status).toBe(409);
    await ChargeModel.updateOne({ type: 'water' }, { amountPaid: 1 });
    expect((await voidIt(second.body.reading.id)).status).toBe(409);
    expect(await waterBills()).toHaveLength(1);
  });
});

describe('who sees the meters', () => {
  it('gives staff every unit of their properties, and keeps other people out', async () => {
    await read(100);
    const url = `/meters?propertyId=${home.propertyId}`;

    const res = await call(home.manager, 'get', url);
    expect(res.body).toMatchObject({
      utilities: { waterRate: 150, electricityRate: 25.5, garbageFee: 300 },
      units: [{ doorNumber: '101', water: { value: 100 }, electricity: null }],
    });
    expect(res.body.units[0].water.readAt).toContain(today);

    const other = await newHome();
    const elsewhere = await staff(home.organizationId, 'caretaker', []);
    expect((await call(caretaker, 'get', url)).body).toEqual(res.body);
    const history = `/meters/${home.unitId}/readings`;
    expect((await call(caretaker, 'get', history)).body.readings).toHaveLength(1);
    for (const address of [url, history]) {
      expect((await call(elsewhere, 'get', address)).status).toBe(404);
      expect((await call(home.tenant, 'get', address)).status).toBe(403);
    }
    expect((await call(other.manager, 'get', url)).status).toBe(404);
    expect((await read(110, {}, other.manager)).status).toBe(404);
    expect((await read(110, {}, elsewhere)).status).toBe(404);
    expect((await read(110, {}, home.tenant)).status).toBe(403);
  });
});

describe('GET /me/meters', () => {
  const mine = async (user = home.tenant) => (await call(user, 'get', '/me/meters')).body;

  it('shows the tenant each reading with its usage and bill', async () => {
    await read(100);
    await read(112.5);
    const { water, electricity } = await mine();
    expect(water).toMatchObject({
      price: 150,
      readings: [
        { value: 112.5, usage: 12.5, bill: { amount: 1_875, status: 'unpaid', period: thisMonth } },
        { value: 100, usage: null, bill: null },
      ],
    });
    expect(water.readings[0]).not.toHaveProperty('recordedBy');
    expect(electricity).toEqual({ price: 25.5, readings: [] });
  });

  it('leaves out readings that were taken back', async () => {
    await read(100);
    const wrong = await read(1_100);
    await call(caretaker, 'post', `/meters/readings/${wrong.body.reading.id}/void`)
      .send({ reason: 'Typed one digit too many' })
      .expect(200);
    expect((await mine()).water.readings).toMatchObject([{ value: 100 }]);
  });

  it('never shows what others used before or after the tenant', async () => {
    await read(100, { readAt: '2021-01-01' });
    await read(150, { readAt: '2022-01-10' }); // 50 units, partly by someone else
    await read(160, { readAt: '2022-02-10' });
    await read(170, { readAt: '2022-03-10' });
    const dates = { startDate: new Date('2022-01-01'), moveOutDate: new Date('2022-02-28') };
    await TenancyModel.updateOne({}, dates);

    expect((await mine()).water.readings).toMatchObject([
      { value: 160, usage: 10 },
      { value: 150, usage: null },
    ]);
  });

  it('stays open to former tenants, without the price of today', async () => {
    await read(100);
    await MembershipModel.updateOne({ userId: home.tenant.id }, { role: 'former_tenant' });
    expect((await mine()).water).toMatchObject({ price: null, readings: [{ value: 100 }] });
  });

  it('is not for staff, and never shows another home', async () => {
    await read(100);
    const other = await newHome();
    expect((await call(caretaker, 'get', '/me/meters')).status).toBe(404);
    expect((await mine(other.tenant)).water.readings).toEqual([]);
  });
});

describe('utility prices', () => {
  it('can be changed one at a time, and apply to the next reading', async () => {
    const url = `/properties/${home.propertyId}`;
    const res = await call(home.manager, 'patch', url).send({ utilities: { waterRate: 200 } });
    expect(res.body.property.utilities).toEqual({
      waterRate: 200,
      electricityRate: 25.5,
      garbageFee: 300,
    });

    await read(100);
    await read(110);
    expect((await waterBills())[0]?.amount).toBe(2_000);
  });
});

describe('GET /reports/rent', () => {
  it('compares expected with collected, per property, for one month', async () => {
    await ChargeModel.updateOne({ type: 'rent' }, { amountPaid: 4_000 });

    const res = await call(home.manager, 'get', '/reports/rent');
    expect(res.body).toMatchObject({
      period: thisMonth,
      totals: {
        rent: { expected: 10_000, collected: 4_000, outstanding: 6_000 },
        utilities: { expected: 300 },
        total: { expected: 10_800, collected: 4_000, outstanding: 6_800 },
      },
      properties: [{ name: 'Sunrise', rent: { expected: 10_000 } }],
    });

    const empty = await call(home.manager, 'get', '/reports/rent?period=2021-01');
    expect(empty.body.totals.total.expected).toBe(0);
    expect((await call(home.manager, 'get', '/reports/rent?period=2021-13')).status).toBe(400);
  });

  it('keeps deposits out of the total', async () => {
    await ChargeModel.updateOne({ type: 'service' }, { type: 'deposit', amount: 8_000 });

    const { totals } = (await call(home.manager, 'get', '/reports/rent')).body;
    expect(totals.deposits.expected).toBe(8_000);
    expect(totals.total.expected).toBe(10_300);
  });

  it('is for landlords and managers, each within their reach', async () => {
    const other = await newHome('Lakeview');
    const landlord = await staff(home.organizationId, 'landlord', []);

    expect((await call(caretaker, 'get', '/reports/rent')).status).toBe(403);
    expect((await call(landlord, 'get', '/reports/rent')).body.properties).toEqual([]);
    const theirs = (await call(other.manager, 'get', '/reports/rent')).body;
    expect(theirs.properties.map((p: { name: string }) => p.name)).toEqual(['Lakeview']);
    expect(theirs.totals.rent.expected).toBe(10_000);
  });
});

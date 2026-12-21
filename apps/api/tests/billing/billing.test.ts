import type { Role } from '@myrentflow/shared';
import { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { runMonthlyBilling } from '../../src/modules/billing/billing.service.js';
import { ChargeModel } from '../../src/modules/billing/charge.model.js';
import { MembershipModel } from '../../src/modules/memberships/membership.model.js';
import { UnitModel } from '../../src/modules/properties/unit.model.js';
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

const monthStart = (offset: number) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
};

async function newProperty() {
  const owner = await newUser();
  const org = await call(owner, 'post', '/organizations').send({ name: 'Acme' });
  const res = await call(owner, 'post', '/properties').send({
    name: 'Sunrise',
    location: { city: 'Nairobi' },
    building: { floors: 1, unitsPerFloor: 2 },
    defaults: { rentAmount: 10_000, depositAmount: 8_000, serviceCharge: 500 },
  });
  const units = await UnitModel.find({ propertyId: res.body.property.id }).sort({ position: 1 });
  return {
    owner,
    organizationId: org.body.organization.id as string,
    propertyId: res.body.property.id as string,
    rentDueDay: res.body.property.rentDueDay as number,
    unitIds: units.map((unit) => unit.id as string),
  };
}

/** Moves a new tenant in on the first day of next month, so amounts are whole. */
async function moveIn(home: Awaited<ReturnType<typeof newProperty>>, unit = 0) {
  const tenant = await newUser();
  const invited = await call(home.owner, 'post', '/invitations/tenants').send({
    email: tenant.email,
    unitId: home.unitIds[unit],
    startDate: monthStart(1).toISOString().slice(0, 10),
  });
  await call(tenant, 'post', `/me/invitations/${invited.body.invitation.id}/accept`).expect(200);
  return tenant;
}

async function staff(organizationId: string, role: Role, propertyIds: string[]) {
  const user = await newUser();
  await MembershipModel.create({ userId: user.id, organizationId, role, propertyIds });
  return user;
}

let acme: Awaited<ReturnType<typeof newProperty>>;
let tenant: TestUser;
beforeEach(async () => {
  acme = await newProperty();
  tenant = await moveIn(acme);
});

describe('bills', () => {
  it('gives a new tenant the deposit and first month as soon as they accept', async () => {
    const res = await call(tenant, 'get', '/me/bills');

    expect(res.body).toMatchObject({ owed: 18_500, overdue: 0 });
    expect(res.body.charges).toMatchObject([
      { type: 'deposit', amount: 8_000, amountPaid: 0, status: 'unpaid', overdue: false },
      { type: 'rent', amount: 10_000 },
      { type: 'service', amount: 500 },
    ]);
  });

  it('adds each new month once, even when billing runs twice at the same time', async () => {
    expect(await runMonthlyBilling()).toEqual({ billed: 0, failed: 0 });

    await Promise.all([runMonthlyBilling(monthStart(2)), runMonthlyBilling(monthStart(2))]);
    await runMonthlyBilling(monthStart(2));

    expect(await ChargeModel.countDocuments({ type: 'rent' })).toBe(2);
    expect(await ChargeModel.countDocuments({ type: 'deposit' })).toBe(1);
  });

  it('uses a changed rent for the next bill and leaves old bills alone', async () => {
    const tenancy = await TenancyModel.findOne();
    const url = `/tenancies/${tenancy!.id as string}/terms`;
    await call(acme.owner, 'patch', url).send({ rentAmount: 12_000 });
    await runMonthlyBilling(monthStart(2));

    const rents = await ChargeModel.find({ type: 'rent' }).sort({ period: 1 });
    expect(rents.map((charge) => charge.amount)).toEqual([10_000, 12_000]);
  });

  it('stops after the tenant has left', async () => {
    await TenancyModel.updateMany({}, { status: 'vacated' });

    expect(await runMonthlyBilling(monthStart(3))).toEqual({ billed: 0, failed: 0 });
  });

  it('shows part payments and late bills', async () => {
    const yesterday = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    await ChargeModel.updateOne({ type: 'rent' }, { amountPaid: 4_000, dueDate: yesterday });
    await ChargeModel.updateOne({ type: 'deposit' }, { amountPaid: 8_000 });

    const res = await call(tenant, 'get', '/me/bills');
    expect(res.body).toMatchObject({ owed: 6_500, overdue: 6_000 });
    expect(res.body.charges).toMatchObject([
      { type: 'deposit', status: 'paid' },
      { type: 'rent', status: 'partly_paid', overdue: true },
      { type: 'service', status: 'unpaid' },
    ]);
  });
});

describe('rent due day', () => {
  const latestRentDay = async () =>
    (await ChargeModel.findOne({ type: 'rent' }).sort({ period: -1 }))?.dueDate.getUTCDate();

  it('is the move-in day, unless the invitation says otherwise', async () => {
    const tenancy = await TenancyModel.findOne();
    expect(tenancy?.terms.rentDueDay).toBe(1); // moved in on the 1st

    const other = await newUser();
    const invited = await call(acme.owner, 'post', '/invitations/tenants').send({
      email: other.email,
      unitId: acme.unitIds[1],
      startDate: monthStart(1).toISOString().slice(0, 10),
      rentDueDay: 10,
    });
    expect(invited.body.invitation.terms.rentDueDay).toBe(10);
    const refused = await call(acme.owner, 'post', '/invitations/tenants').send({
      email: other.email,
      unitId: acme.unitIds[1],
      startDate: monthStart(1).toISOString().slice(0, 10),
      rentDueDay: 31,
    });
    expect(refused.status).toBe(400);
  });

  it('can be changed for a sitting tenant, from the next bill', async () => {
    const tenancy = await TenancyModel.findOne();
    const url = `/tenancies/${tenancy!.id as string}/terms`;
    expect((await call(acme.owner, 'patch', url).send({ rentDueDay: 29 })).status).toBe(400);
    await call(acme.owner, 'patch', url).send({ rentDueDay: 15 }).expect(200);

    await runMonthlyBilling(monthStart(2));
    expect(await latestRentDay()).toBe(15);
  });

  it('follows the property for tenancies made before tenants had their own day', async () => {
    await TenancyModel.updateMany({}, { $unset: { 'terms.rentDueDay': 1 } });
    const url = `/properties/${acme.propertyId}`;
    await call(acme.owner, 'patch', url).send({ rentDueDay: 10 }).expect(200);

    await runMonthlyBilling(monthStart(2));
    expect(await latestRentDay()).toBe(10);
  });
});

describe('first payment', () => {
  it('is shown on the invitation before accepting, with one-off fees', async () => {
    const other = await newUser();
    await call(acme.owner, 'post', '/invitations/tenants').send({
      email: other.email,
      unitId: acme.unitIds[1],
      startDate: monthStart(1).toISOString().slice(0, 10),
      fees: [{ label: 'Key fee', amount: 1_000 }],
    });

    const [invitation] = (await call(other, 'get', '/me/invitations')).body.invitations;
    expect(invitation.firstPayment).toMatchObject({
      lines: [
        { type: 'deposit', amount: 8_000 },
        { type: 'rent', amount: 10_000 },
        { type: 'service', amount: 500 },
        { type: 'fees', amount: 1_000, items: [{ label: 'Key fee', amount: 1_000 }] },
      ],
      total: 19_500,
    });
  });

  it('is shown on the tenant’s home until it is paid', async () => {
    const home = await call(tenant, 'get', '/me/home');
    expect(home.body.rentDueDay).toBe(1);
    expect(home.body.firstPayment).toMatchObject({ total: 18_500, owed: 18_500 });
    expect(home.body.firstPayment.lines.map((line: { type: string }) => line.type)).toEqual([
      'deposit',
      'rent',
      'service',
    ]);

    for (const charge of await ChargeModel.find()) {
      await ChargeModel.updateOne({ _id: charge._id }, { amountPaid: charge.amount });
    }
    expect((await call(tenant, 'get', '/me/home')).body.firstPayment).toBeNull();
  });
});

describe('who owes what', () => {
  it('lists balances for staff, largest first, for their properties only', async () => {
    await moveIn(acme, 1);
    await ChargeModel.updateOne({ type: 'rent' }, { amountPaid: 10_000 });
    const caretaker = await staff(acme.organizationId, 'caretaker', [acme.propertyId]);
    const elsewhere = await staff(acme.organizationId, 'landlord', []);

    const res = await call(caretaker, 'get', '/balances');
    expect(res.body.owed).toBe(27_000);
    expect(res.body.balances.map((b: { owed: number }) => b.owed)).toEqual([18_500, 8_500]);
    expect((await call(elsewhere, 'get', '/balances')).body.balances).toEqual([]);
    const url = `/balances?propertyId=${acme.propertyId}`;
    expect((await call(elsewhere, 'get', url)).status).toBe(404);
  });

  it('keeps bills private between tenants and between organizations', async () => {
    const neighbour = await moveIn(acme, 1);
    const other = await newProperty();
    const mine = await TenancyModel.findOne({ tenantUserId: tenant.id });
    const url = `/tenancies/${mine!.id as string}/bills`;

    expect((await call(acme.owner, 'get', url)).body.owed).toBe(18_500);
    expect((await call(neighbour, 'get', url)).status).toBe(404);
    expect((await call(other.owner, 'get', url)).status).toBe(404);
    expect((await call(other.owner, 'get', '/balances')).body.balances).toEqual([]);
    expect((await call(neighbour, 'get', '/balances')).body.balances).toHaveLength(1);
  });
});

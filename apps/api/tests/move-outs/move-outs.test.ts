import type { Role } from '@myrentflow/shared';
import { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { RefreshTokenModel } from '../../src/modules/auth/refresh-token.model.js';
import { createSession } from '../../src/modules/auth/session.service.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { toPeriod } from '../../src/modules/billing/bill-calculator.js';
import { ChargeModel } from '../../src/modules/billing/charge.model.js';
import { MembershipModel } from '../../src/modules/memberships/membership.model.js';
import { runMoveOuts } from '../../src/modules/move-outs/move-out.service.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { useTestDatabase } from '../helpers/db.js';
import { useTestMailer } from '../helpers/mailer.js';

useTestDatabase();
const mail = useTestMailer();
const app = createApp();

const DAY = 24 * 60 * 60_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY);
const day = (days: number) => inDays(days).toISOString().slice(0, 10);

async function newUser(name: string) {
  const email = `${new Types.ObjectId().toString()}@example.com`;
  const user = await UserModel.create({
    email,
    name,
    phone: '0712345678',
    passwordHash: 'unused',
    emailVerified: true,
  });
  return { id: user.id as string, email, token: await signAccessToken(user.id as string) };
}
type TestUser = Awaited<ReturnType<typeof newUser>>;

const call = (user: TestUser, method: 'get' | 'post' | 'put' | 'patch', url: string) =>
  request(app)[method](url).set('Authorization', `Bearer ${user.token}`);

async function staff(organizationId: string, role: Role, propertyIds: string[], name: string) {
  const user = await newUser(name);
  await MembershipModel.create({ userId: user.id, organizationId, role, propertyIds });
  return user;
}

/**
 * One unit at 12,000 rent and 10,000 deposit. By default the tenant moved in
 * today, so a deposit bill exists; a tenant from 2020 has none.
 */
async function newHome(startDate = day(0)) {
  const manager = await newUser('Mary Manager');
  const org = await call(manager, 'post', '/organizations').send({ name: 'Acme' });
  const organizationId = org.body.organization.id as string;
  const property = await call(manager, 'post', '/properties').send({
    name: 'Sunrise',
    location: { city: 'Nairobi' },
    building: { floors: 1, unitsPerFloor: 1 },
    defaults: { rentAmount: 12_000, depositAmount: 10_000, serviceCharge: 0 },
  });
  const propertyId = property.body.property.id as string;
  const units = await call(manager, 'get', `/properties/${propertyId}/units`);
  const tenant = await newUser('Tom Tenant');
  const invited = await call(manager, 'post', '/invitations/tenants').send({
    email: tenant.email,
    unitId: units.body.units[0].id,
    startDate,
  });
  await call(tenant, 'post', `/me/invitations/${invited.body.invitation.id}/accept`).expect(200);
  const landlord = await staff(organizationId, 'landlord', [propertyId], 'Liz Landlord');
  const tenancyId = (await call(tenant, 'get', '/me/home')).body.tenancy.id as string;
  return { manager, tenant, landlord, organizationId, propertyId, tenancyId };
}

let home: Awaited<ReturnType<typeof newHome>>;
beforeEach(async () => {
  home = await newHome();
});

const notice = (days: number, body: object = {}, user = home.tenant) =>
  call(user, 'post', '/move-outs').send({ moveOutDate: day(days), ...body });
const act = (user: TestUser, id: string, action: string, body: object = {}) =>
  call(user, 'post', `/move-outs/${id}/${action}`).send(body);
const deduct = (id: string, deductions: object[], extra: object = {}) =>
  call(home.landlord, 'put', `/move-outs/${id}/deductions`).send({ deductions, ...extra });
const unitStatus = async () =>
  (await call(home.manager, 'get', `/properties/${home.propertyId}/units`)).body.units[0].status;
const mailsTo = (user: TestUser) => mail.sent.filter((email) => email.to === user.email);

/** Pays every open bill, or only those of one type. */
const payBills = async (type?: 'rent' | 'deposit') => {
  for (const bill of await ChargeModel.find(type ? { type } : {})) {
    bill.amountPaid = bill.amount;
    await bill.save();
  }
};

/** The tenant gives 30 days' notice, and the day after the last day comes. */
async function movedOut() {
  const id = (await notice(30).expect(201)).body.moveOut.id as string;
  expect(await runMoveOuts(inDays(32))).toEqual({ movedOut: 1, failed: 0 });
  return id;
}
const refund = { method: 'mpesa', transactionCode: 'tlj7refund' };

describe('giving notice', () => {
  it('fixes the date when the notice is long enough', async () => {
    const res = await notice(30, { reason: 'New job' });
    expect(res.body.moveOut).toMatchObject({
      status: 'scheduled',
      noticeDays: 30,
      refundTo: { method: 'mpesa', phone: '254712345678' },
    });
    expect(await unitStatus()).toBe('notice_given');
    expect(mailsTo(home.landlord).at(-1)?.subject).toBe('Notice given: Sunrise, 101');
    expect((await notice(40)).status).toBe(409);
  });

  it('asks the landlord when it is shorter', async () => {
    const res = await notice(29);
    const id = res.body.moveOut.id as string;
    expect(res.body.moveOut.status).toBe('requested');
    expect(await unitStatus()).toBe('occupied');

    expect((await act(home.tenant, id, 'approve')).status).toBe(403);
    expect((await act(home.landlord, id, 'approve')).body.moveOut.status).toBe('scheduled');
    expect(await unitStatus()).toBe('notice_given');
    expect((await act(home.tenant, id, 'withdraw')).status).toBe(409);
  });

  it('follows the notice of the property', async () => {
    await call(home.manager, 'patch', `/properties/${home.propertyId}`)
      .send({ noticeDays: 7 })
      .expect(200);
    expect((await notice(7)).body.moveOut).toMatchObject({ status: 'scheduled', noticeDays: 7 });
  });

  it('can be withdrawn or cancelled, and then nothing has changed', async () => {
    const first = (await notice(5)).body.moveOut.id as string;
    expect((await act(home.tenant, first, 'withdraw')).body.moveOut.status).toBe('cancelled');

    const second = (await notice(30)).body.moveOut.id as string;
    expect((await act(home.landlord, second, 'cancel')).status).toBe(400);
    await act(home.landlord, second, 'cancel', { reason: 'Tenant is staying' }).expect(200);
    expect(await unitStatus()).toBe('occupied');
    expect((await call(home.tenant, 'get', '/me/home')).body.tenancy).toMatchObject({
      status: 'active',
      moveOutDate: null,
    });
    expect(await runMoveOuts(inDays(60))).toEqual({ movedOut: 0, failed: 0 });
  });

  it('can be entered by the landlord, who must say why', async () => {
    const body = { tenancyId: home.tenancyId, moveOutDate: day(3) };
    const end = (extra: object) =>
      call(home.landlord, 'post', '/move-outs/by-staff').send({ ...body, ...extra });

    expect((await end({})).status).toBe(400);
    expect((await end({ reason: 'Agreed in person' })).body.moveOut.status).toBe('scheduled');
    expect(mailsTo(home.tenant).at(-1)?.text).toContain('Agreed in person');
  });

  it('refuses dates in the past or far away', async () => {
    expect((await notice(-1)).status).toBe(400);
    expect((await notice(400)).status).toBe(400);
  });
});

describe('moving out', () => {
  it('happens after the last day: records stay, pictures go, the unit is free', async () => {
    await notice(30).expect(201);
    expect(await runMoveOuts(inDays(30))).toEqual({ movedOut: 0, failed: 0 }); // still the last day
    await runMoveOuts(inDays(32));

    const myHome = await call(home.tenant, 'get', '/me/home');
    expect(myHome.body).toMatchObject({ tenancy: { status: 'vacated' }, images: [] });
    expect(myHome.body.tenancy.vacatedAt).toContain(day(30));
    expect((await call(home.tenant, 'get', '/me/bills')).status).toBe(200);
    expect((await call(home.tenant, 'get', '/payments')).status).toBe(200);
    expect((await call(home.tenant, 'post', '/payments').send({})).status).toBe(403);
    expect(await unitStatus()).toBe('vacant');
    expect(mailsTo(home.tenant).at(-1)?.text).toContain('processing your deposit refund');
  });

  it('runs once, even on two servers', async () => {
    await notice(30).expect(201);
    const [a, b] = await Promise.all([runMoveOuts(inDays(32)), runMoveOuts(inDays(32))]);
    expect(a.movedOut + b.movedOut).toBe(1);
    expect(a.failed + b.failed).toBe(0);
  });

  it('still lets the former tenant choose where the refund goes', async () => {
    const id = await movedOut();
    const bank = {
      method: 'bank',
      bankName: 'Equity',
      accountName: 'Tom Tenant',
      accountNumber: '0123456789',
    };
    const url = `/move-outs/${id}/refund-to`;
    expect((await call(home.tenant, 'put', url).send({ method: 'bank' })).status).toBe(400);
    expect((await call(home.tenant, 'put', url).send(bank)).body.moveOut.refundTo).toEqual(bank);
    expect((await call(home.landlord, 'put', url).send(bank)).status).toBe(403);
    expect(mailsTo(home.tenant).at(-1)?.text).toContain('If this was not you');
  });
});

describe('settling the deposit', () => {
  it('shows the breakdown, and completes only with the right amount and a code', async () => {
    await payBills();
    const id = await movedOut();
    const updated = await deduct(id, [{ reason: 'Wall switches', amount: 5_000 }]);
    expect(updated.body.moveOut.settlement).toEqual({
      lines: [
        { label: 'Deposit', amount: 10_000 },
        { label: 'Wall switches', amount: -5_000 },
      ],
      refund: 5_000,
      stillOwed: 0,
      depositAssumed: false,
      deductions: [{ reason: 'Wall switches', amount: 5_000 }],
    });
    expect(mailsTo(home.tenant).at(-1)?.text).toContain('Wall switches: KES -5000');
    const seen = await call(home.tenant, 'get', `/move-outs/${id}`);
    expect(seen.body.moveOut.settlement.refund).toBe(5_000);

    const complete = (body: object) => act(home.landlord, id, 'complete', body);
    expect((await complete({ amount: 5_000 })).status).toBe(400);
    expect((await complete({ amount: 5_000, method: 'mpesa' })).status).toBe(400);
    expect((await complete({ ...refund, amount: 4_000 })).status).toBe(409);
    const done = await complete({ ...refund, amount: 5_000 });
    expect(done.body.moveOut).toMatchObject({
      status: 'completed',
      refund: {
        amount: 5_000,
        method: 'mpesa',
        transactionCode: 'TLJ7REFUND',
        recordedBy: 'Liz Landlord',
      },
    });
    expect((await complete({ ...refund, amount: 5_000 })).status).toBe(409);
  });

  it('sends one last message and signs the tenant out everywhere', async () => {
    await payBills();
    const id = await movedOut();
    await createSession(home.tenant.id, {});
    await act(home.landlord, id, 'complete', { ...refund, amount: 10_000 }).expect(200);

    const last = mailsTo(home.tenant).at(-1);
    expect(last?.subject).toBe('Your deposit refund has been paid');
    expect(last?.text).toContain('code TLJ7REFUND');
    const open = { userId: home.tenant.id, revokedAt: { $exists: false } };
    expect(await RefreshTokenModel.countDocuments(open)).toBe(0);
    // The account stays: after logging in again, the records are still there.
    expect((await call(home.tenant, 'get', '/me/home')).body.tenancy.status).toBe('closed');
  });

  it('takes unpaid bills from the deposit, with a receipt that cannot be reversed', async () => {
    await payBills('deposit');
    const bills = async () => (await call(home.tenant, 'get', '/me/bills')).body;
    const rent = (await bills()).owed as number;
    const id = await movedOut();
    const amount = Math.max(0, 10_000 - rent);
    await act(home.landlord, id, 'complete', { ...refund, amount }).expect(200);

    expect((await bills()).owed).toBe(Math.max(0, rent - 10_000));
    const [payment] = (await call(home.tenant, 'get', '/payments')).body.payments;
    expect(payment).toMatchObject({ method: 'deposit', amount: Math.min(rent, 10_000) });
    const reversed = await call(home.landlord, 'post', `/payments/${payment.id}/reverse`).send({
      reason: 'Mistake',
    });
    expect(reversed.status).toBe(409);
  });

  it('refunds nothing for a deposit that was never paid', async () => {
    await payBills('rent');
    const id = await movedOut();
    const res = await call(home.tenant, 'get', `/move-outs/${id}`);
    expect(res.body.moveOut.settlement).toMatchObject({ refund: 0, stillOwed: 0 });
    const done = await act(home.landlord, id, 'complete', { amount: 0 });
    expect(done.body.moveOut).toMatchObject({ status: 'completed', refund: null });
  });

  it('lets the landlord correct a deposit paid before MyRentFlow', async () => {
    home = await newHome('2020-01-01');
    await payBills();
    const id = await movedOut();
    const res = await call(home.landlord, 'get', `/move-outs/${id}`);
    expect(res.body.moveOut.settlement).toMatchObject({ refund: 10_000, depositAssumed: true });

    const corrected = await deduct(id, [], { depositHeld: 8_000 });
    expect(corrected.body.moveOut.settlement.refund).toBe(8_000);
  });

  it('keeps a deposit paid through MyRentFlow as it was paid', async () => {
    await payBills();
    const id = await movedOut();
    expect((await deduct(id, [], { depositHeld: 1 })).status).toBe(409);
  });

  it('waits for payments that are not decided yet', async () => {
    await payBills();
    const code = { mpesaCode: 'TLJ7ABC123', amount: 500 };
    const reported = await call(home.tenant, 'post', '/payments/reports').send(code);
    const id = await movedOut();
    const done = { ...refund, amount: 10_000 };
    expect((await act(home.landlord, id, 'complete', done)).status).toBe(409);

    await call(home.landlord, 'post', `/payments/${reported.body.payment.id}/confirm`).expect(200);
    await act(home.landlord, id, 'complete', { ...refund, amount: 10_500 }).expect(200);
    expect((await call(home.tenant, 'get', '/me/bills')).body.credit).toBe(0);
  });

  it('happens once when two people complete it together', async () => {
    await payBills();
    const id = await movedOut();
    const both = await Promise.all([
      act(home.landlord, id, 'complete', { ...refund, amount: 10_000 }),
      act(home.manager, id, 'complete', {
        ...refund,
        amount: 10_000,
        transactionCode: 'TLJ7SECOND',
      }),
    ]);
    expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
  });
});

describe('who sees what', () => {
  it('shows caretakers the dates but not the money', async () => {
    const id = await movedOut();
    const caretaker = await staff(home.organizationId, 'caretaker', [home.propertyId], 'Carl');

    const res = await call(caretaker, 'get', `/move-outs/${id}`);
    expect(res.body.moveOut).toMatchObject({ status: 'settling' });
    expect(res.body.moveOut).not.toHaveProperty('refundTo');
    expect(res.body.moveOut).not.toHaveProperty('settlement');
    expect((await act(caretaker, id, 'complete', { amount: 0 })).status).toBe(403);
    expect((await call(caretaker, 'get', '/reports/refunds')).status).toBe(403);
  });

  it('keeps other people out', async () => {
    const id = (await notice(5)).body.moveOut.id as string;
    const other = await newHome();

    for (const person of [other.manager, other.landlord]) {
      expect((await call(person, 'get', `/move-outs/${id}`)).status).toBe(404);
      expect((await act(person, id, 'approve')).status).toBe(404);
    }
    expect((await call(other.tenant, 'get', `/move-outs/${id}`)).status).toBe(404);
    expect((await act(other.tenant, id, 'withdraw')).status).toBe(404);
    const foreign = { tenancyId: home.tenancyId, moveOutDate: day(3), reason: 'Out' };
    const res = await call(other.landlord, 'post', '/move-outs/by-staff').send(foreign);
    expect(res.status).toBe(404);
  });

  it('never lets someone settle their own deposit', async () => {
    await payBills();
    const id = await movedOut();
    const own = await MembershipModel.create({
      userId: home.tenant.id,
      organizationId: home.organizationId,
      role: 'landlord',
      propertyIds: [home.propertyId],
    });
    const res = await act(home.tenant, id, 'complete', { ...refund, amount: 10_000 }).set(
      'X-Membership-Id',
      own.id as string,
    );
    expect(res.status).toBe(403);
  });
});

describe('GET /reports/refunds', () => {
  it('lists refunds with their deductions and transaction, per property', async () => {
    await payBills();
    const id = await movedOut();
    await deduct(id, [{ reason: 'Wall switches', amount: 5_000 }]);
    const report = (query = '') => call(home.landlord, 'get', `/reports/refunds${query}`);
    expect((await report()).body.totals.moveOuts).toBe(0); // not paid yet

    await act(home.landlord, id, 'complete', { ...refund, amount: 5_000 }).expect(200);
    const totals = {
      moveOuts: 1,
      deposits: 10_000,
      usedForBills: 0,
      deductions: 5_000,
      refunded: 5_000,
    };
    const res = await report(`?period=${toPeriod(new Date())}`);
    expect(res.body).toMatchObject({ totals, properties: [{ name: 'Sunrise', ...totals }] });
    expect(res.body.refunds).toMatchObject([
      {
        doorNumber: '101',
        tenantName: 'Tom Tenant',
        deductions: [{ reason: 'Wall switches', amount: 5_000 }],
        refunded: 5_000,
        method: 'mpesa',
        transactionCode: 'TLJ7REFUND',
        recordedBy: 'Liz Landlord',
      },
    ]);
    expect((await report('?period=2021-01')).body.refunds).toEqual([]);

    const other = await newHome();
    expect((await call(other.landlord, 'get', '/reports/refunds')).body.refunds).toEqual([]);
  });
});

import type { Role } from '@myrentflow/shared';
import { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { MembershipModel } from '../../src/modules/memberships/membership.model.js';
import { setMpesaGateway } from '../../src/modules/payments/mpesa-account.js';
import {
  MpesaRejectedError,
  type MpesaAccount,
  type PaymentOutcome,
} from '../../src/modules/payments/mpesa-gateway.js';
import { PaymentAccountModel } from '../../src/modules/payments/payment-account.model.js';
import { remindAboutReports } from '../../src/modules/payments/payment-reminders.js';
import { PaymentModel } from '../../src/modules/payments/payment.model.js';
import { checkOpenPayments } from '../../src/modules/payments/payment.service.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { useTestDatabase } from '../helpers/db.js';
import { useTestMailer } from '../helpers/mailer.js';

useTestDatabase();
const mail = useTestMailer();
const app = createApp();

async function newUser(name = 'Someone') {
  const email = `${new Types.ObjectId().toString()}@example.com`;
  const user = await UserModel.create({
    email,
    name,
    passwordHash: 'unused',
    emailVerified: true,
  });
  return { id: user.id as string, email, token: await signAccessToken(user.id as string) };
}
type TestUser = Awaited<ReturnType<typeof newUser>>;

const call = (user: TestUser, method: 'get' | 'post' | 'put' | 'delete', url: string) =>
  request(app)[method](url).set('Authorization', `Bearer ${user.token}`);

/** A property with one unit, and a tenant who owes 10,000 rent for this month. */
async function newHome() {
  const manager = await newUser('Mary Manager');
  const org = await call(manager, 'post', '/organizations').send({ name: 'Acme' });
  const property = await call(manager, 'post', '/properties').send({
    name: 'Sunrise',
    location: { city: 'Nairobi' },
    building: { floors: 1, unitsPerFloor: 1 },
    defaults: { rentAmount: 10_000, depositAmount: 0, serviceCharge: 0 },
  });
  const propertyId = property.body.property.id as string;
  const units = await call(manager, 'get', `/properties/${propertyId}/units`);
  const tenant = await newUser('Tom Tenant');
  const invited = await call(manager, 'post', '/invitations/tenants').send({
    email: tenant.email,
    unitId: units.body.units[0].id,
    startDate: '2020-01-01',
  });
  await call(tenant, 'post', `/me/invitations/${invited.body.invitation.id}/accept`).expect(200);
  return { manager, tenant, propertyId, organizationId: org.body.organization.id as string };
}

async function staff(organizationId: string, role: Role, propertyIds: string[], name: string) {
  const user = await newUser(name);
  await MembershipModel.create({ userId: user.id, organizationId, role, propertyIds });
  return user;
}

// The fake Safaricom remembers which account each request used.
let used: MpesaAccount[];
let outcome: PaymentOutcome;
let promptError: Error | null;

let home: Awaited<ReturnType<typeof newHome>>;
let landlord: TestUser;
let caretaker: TestUser;
beforeEach(async () => {
  used = [];
  outcome = { state: 'paid' };
  promptError = null;
  setMpesaGateway({
    requestPayment: (account) => {
      used.push(account);
      return promptError ? Promise.reject(promptError) : Promise.resolve(`ws_${used.length}`);
    },
    queryPayment: (account) => {
      used.push(account);
      return Promise.resolve(outcome);
    },
  });
  home = await newHome();
  landlord = await staff(home.organizationId, 'landlord', [home.propertyId], 'Liz Landlord');
  caretaker = await staff(home.organizationId, 'caretaker', [home.propertyId], 'Carl Caretaker');
});

const keys = { consumerKey: 'own-key', consumerSecret: 'own-secret', passkey: 'own-passkey' };
const till = { kind: 'till', number: '555111', storeNumber: '700700', keys };
const save = (body: object, user = home.manager) =>
  call(user, 'put', '/payment-accounts').send(body);
const bills = async () => (await call(home.tenant, 'get', '/me/bills')).body;
const mailsTo = (user: TestUser) => mail.sent.filter((email) => email.to === user.email);

/** Connects a Till with keys and passes the KES 1 test. */
async function connect(body: object = { ...till, propertyId: home.propertyId }) {
  const { id } = (await save(body)).body.account;
  await call(home.manager, 'post', `/payment-accounts/${id}/test`)
    .send({ phone: '0712345678' })
    .expect(202);
  return call(home.manager, 'post', `/payment-accounts/${id}/test/result`);
}

describe('connecting a Till or Paybill', () => {
  it('encrypts the keys and never sends them back', async () => {
    const saved = await save({ ...till, propertyId: home.propertyId });
    expect(saved.body.account).toMatchObject({ number: '555111', mode: 'needs_test' });

    const listed = await call(home.manager, 'get', '/payment-accounts');
    const stored = await PaymentAccountModel.findOne().select('+encryptedKeys');
    expect(stored?.encryptedKeys).toMatch(/^v1\./);
    for (const text of [saved.text, listed.text, JSON.stringify(stored)]) {
      expect(text).not.toMatch(/own-(key|secret|passkey)/);
    }
    expect(saved.text + listed.text).not.toContain('encryptedKeys');
  });

  it('switches prompts on only after the KES 1 test is paid', async () => {
    outcome = { state: 'failed', reason: 'The request was cancelled' };
    const failed = await connect();
    expect(failed.body).toMatchObject({ test: 'failed', account: { mode: 'needs_test' } });
    const options = () => call(home.tenant, 'get', '/payments/options');
    expect((await options()).body).toMatchObject({ mode: 'manual', kind: 'till' });

    outcome = { state: 'paid' };
    const passed = await connect();
    expect(passed.body).toMatchObject({ test: 'paid', account: { mode: 'automatic' } });
    expect((await options()).body).toEqual({
      mode: 'prompt',
      kind: 'till',
      number: '555111',
      accountNumber: null,
    });

    await call(home.tenant, 'post', '/payments').send({ phone: '0712345678' }).expect(202);
    expect(used.at(-1)).toEqual({
      ...keys,
      environment: 'sandbox',
      shortcode: '700700',
      tillNumber: '555111',
    });
  });

  it('says so when Safaricom refuses the keys', async () => {
    const { id } = (await save(till)).body.account;
    promptError = new MpesaRejectedError('Invalid credentials');

    const res = await call(home.manager, 'post', `/payment-accounts/${id}/test`).send({
      phone: '0712345678',
    });
    expect(res.status).toBe(502);
    expect(res.body.error.message).toContain('check the numbers and keys');
  });

  it('uses the property’s own account before the organization’s default', async () => {
    const options = () => call(home.tenant, 'get', '/payments/options');
    await save({ kind: 'paybill', number: '400400' });
    expect((await options()).body).toMatchObject({ number: '400400', accountNumber: '101' });

    const own = await save({ kind: 'till', number: '555111', propertyId: home.propertyId });
    expect((await options()).body).toMatchObject({ number: '555111' });

    await call(home.manager, 'delete', `/payment-accounts/${own.body.account.id}`).expect(204);
    expect((await options()).body).toMatchObject({ number: '400400' });
    expect(await PaymentAccountModel.countDocuments()).toBe(1);
  });

  it('needs the store number of a Till that has keys', async () => {
    expect((await save({ ...till, storeNumber: undefined })).status).toBe(400);
    expect((await save({ kind: 'till', number: '555111' })).status).toBe(200);
  });
});

describe('protecting where the rent goes', () => {
  it('emails the managers and the landlord about every change, but not the caretaker', async () => {
    await save({ kind: 'till', number: '555111', propertyId: home.propertyId });

    for (const person of [home.manager, landlord]) {
      const email = mailsTo(person).at(-1);
      expect(email?.subject).toBe('Payment account changed: Sunrise');
      expect(email?.text).toContain('Mary Manager');
      expect(email?.text).toContain('till 555111');
    }
    expect(mailsTo(caretaker)).toEqual([]);
  });

  it('lets only managers of the organization see or change it', async () => {
    const { id } = (await save(till)).body.account;
    const other = await newHome();

    for (const person of [landlord, caretaker, home.tenant]) {
      expect((await save(till, person)).status).toBe(403);
      expect((await call(person, 'get', '/payment-accounts')).status).toBe(403);
    }
    expect((await call(other.manager, 'get', '/payment-accounts')).body.accounts).toEqual([]);
    expect((await call(other.manager, 'delete', `/payment-accounts/${id}`)).status).toBe(404);
    const foreign = { ...till, propertyId: home.propertyId };
    expect((await save(foreign, other.manager)).status).toBe(404);
  });

  it('does not change while a tenant is paying', async () => {
    await connect();
    await call(home.tenant, 'post', '/payments').send({ phone: '0712345678' }).expect(202);

    expect((await save({ kind: 'till', number: '999999' })).status).toBe(409);
  });

  it('never asks a new account about an old account’s prompt', async () => {
    await connect();
    await call(home.tenant, 'post', '/payments').send({ phone: '0712345678' }).expect(202);
    await PaymentModel.collection.updateMany(
      {},
      { $set: { status: 'unconfirmed', createdAt: new Date(Date.now() - 10 * 60_000) } },
    );
    await connect({ ...till, number: '555222', propertyId: home.propertyId });
    used = [];
    outcome = { state: 'failed', reason: 'Unknown request' };

    await checkOpenPayments();
    expect(used).toEqual([]);
    expect((await PaymentModel.findOne())?.status).toBe('unconfirmed');
  });
});

it('does not reverse a payment that Safaricom itself confirmed', async () => {
  await connect();
  const paid = await call(home.tenant, 'post', '/payments').send({ phone: '0712345678' });
  await PaymentModel.collection.updateMany(
    {},
    { $set: { createdAt: new Date(Date.now() - 2 * 60_000) } },
  );
  await checkOpenPayments();
  expect((await bills()).owed).toBe(0);

  const url = `/payments/${paid.body.payment.id}/reverse`;
  expect((await call(landlord, 'post', url).send({ reason: 'Mistake' })).status).toBe(409);
  expect((await bills()).owed).toBe(0);
});

describe('a landlord without keys', () => {
  beforeEach(async () => {
    await save({ kind: 'till', number: '555111', propertyId: home.propertyId }).expect(200);
    mail.sent.length = 0;
  });

  const report = (body: object = {}) =>
    call(home.tenant, 'post', '/payments/reports').send({
      mpesaCode: 'tlj7abc123',
      amount: 10_000,
      ...body,
    });
  const decide = (user: TestUser, id: string, action: string, body: object = {}) =>
    call(user, 'post', `/payments/${id}/${action}`).send(body);
  const reportId = async () => (await report()).body.payment.id as string;

  it('tells the tenant to pay the number, and counts a report only once confirmed', async () => {
    const prompt = await call(home.tenant, 'post', '/payments').send({ phone: '0712345678' });
    expect(prompt.status).toBe(409);
    expect(prompt.body.error.message).toContain('till 555111');

    const reported = await report();
    expect(reported.status).toBe(201);
    expect(reported.body.payment).toMatchObject({ status: 'reported', reportedCode: 'TLJ7ABC123' });
    expect(await bills()).toMatchObject({ owed: 10_000, awaitingConfirmation: 10_000 });
    expect(mailsTo(landlord)).toHaveLength(1);
    expect(mailsTo(caretaker)).toHaveLength(1);
    expect(mailsTo(home.manager)).toHaveLength(0);

    const res = await decide(caretaker, reported.body.payment.id, 'confirm');
    expect(res.body.payment).toMatchObject({
      status: 'confirmed',
      receipt: {
        number: 'MRF-000001',
        mpesaReceipt: 'TLJ7ABC123',
        recordedBy: 'Carl Caretaker',
        reversed: false,
      },
    });
    expect(res.body.payment.receipt.recordedAt).toBeTruthy();
    expect(await bills()).toMatchObject({ owed: 0, awaitingConfirmation: 0 });
    expect(mailsTo(home.tenant).at(-1)?.subject).toBe('Receipt MRF-000001: KES 10000');
  });

  it('gives one receipt when two people confirm at once', async () => {
    const id = await reportId();
    const both = await Promise.all([
      decide(caretaker, id, 'confirm'),
      decide(landlord, id, 'confirm'),
    ]);

    expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await bills()).toMatchObject({ owed: 0, credit: 0 });
  });

  it('tells the tenant why a report was rejected, and lets them send it again', async () => {
    const id = await reportId();
    expect((await decide(landlord, id, 'reject')).status).toBe(400);
    await decide(landlord, id, 'reject', { reason: 'Not on our statement' }).expect(200);

    expect(mailsTo(home.tenant).at(-1)?.text).toContain('Not on our statement');
    expect((await bills()).owed).toBe(10_000);
    expect((await decide(landlord, id, 'confirm')).status).toBe(409);
    expect((await report()).status).toBe(201);
  });

  it('accepts each M-Pesa code once', async () => {
    const id = await reportId();
    expect((await report()).status).toBe(409);
    await decide(landlord, id, 'confirm').expect(200);
    expect((await report()).status).toBe(409);

    const { tenancyId } = (await call(landlord, 'get', `/payments/${id}`)).body.payment;
    const again = { tenancyId, mpesaCode: 'TLJ7ABC123', amount: 500 };
    expect((await call(landlord, 'post', '/payments/records').send(again)).status).toBe(409);
    expect(await PaymentModel.countDocuments()).toBe(1);
  });

  it('refuses impossible reports', async () => {
    expect((await report({ mpesaCode: 'SHORT' })).status).toBe(400);
    expect((await report({ amount: 0 })).status).toBe(400);
    expect((await report({ paidOn: '2999-01-01' })).status).toBe(400);
  });

  it('cancels a mistake with a second entry, and frees the code for the right one', async () => {
    const tenancyId = (await PaymentModel.findById(await reportId()))!.tenancyId.toString();
    await PaymentModel.deleteMany({});
    const record = (amount: number) =>
      call(landlord, 'post', '/payments/records').send({
        tenancyId,
        mpesaCode: 'TLJ7ABC123',
        amount,
        paidOn: '2026-01-05',
      });
    const wrong = await record(1_000);
    expect(wrong.body.payment.receipt.paidAt).toBe('2026-01-05T00:00:00.000Z');
    expect((await bills()).owed).toBe(9_000);

    const id = wrong.body.payment.id as string;
    const reversed = await decide(landlord, id, 'reverse', { reason: 'Typed 1,000, not 10,000' });
    expect(reversed.status).toBe(201);
    expect(reversed.body.payment).toMatchObject({
      status: 'reversal',
      handledBy: 'Liz Landlord',
      failureReason: 'Typed 1,000, not 10,000',
      reversal: { number: 'MRF-000002', of: id },
    });
    expect((await decide(landlord, id, 'reverse', { reason: 'Again' })).status).toBe(409);
    expect(await bills()).toMatchObject({ owed: 10_000, credit: 0 });

    expect((await record(10_000)).status).toBe(201);
    expect((await bills()).owed).toBe(0);
    const history = await call(home.tenant, 'get', '/payments');
    const statuses = history.body.payments.map((p: { status: string }) => p.status);
    expect(statuses).toEqual(['confirmed', 'reversal', 'reversed']);
  });

  it('does not let credit from a reversed payment pay anything', async () => {
    const id = (await report({ amount: 15_000 })).body.payment.id as string;
    await decide(landlord, id, 'confirm').expect(200);
    expect((await bills()).credit).toBe(5_000);

    await decide(landlord, id, 'reverse', { reason: 'Wrong tenant' }).expect(201);
    expect(await bills()).toMatchObject({ owed: 10_000, credit: 0 });
  });

  it('keeps other people out, and nobody confirms their own rent', async () => {
    const id = await reportId();
    const other = await newHome();
    const elsewhere = await staff(home.organizationId, 'caretaker', [], 'Eve Elsewhere');

    expect((await decide(home.tenant, id, 'confirm')).status).toBe(403);
    expect((await decide(other.manager, id, 'confirm')).status).toBe(404);
    expect((await decide(elsewhere, id, 'confirm')).status).toBe(404);

    const both = await MembershipModel.create({
      userId: home.tenant.id,
      organizationId: home.organizationId,
      role: 'caretaker',
      propertyIds: [home.propertyId],
    });
    const own = await decide(home.tenant, id, 'confirm').set('X-Membership-Id', both.id as string);
    expect(own.status).toBe(403);
    expect((await PaymentModel.findById(id))?.status).toBe('reported');
  });

  it('reminds staff every day, and the manager after 3 days', async () => {
    const id = await reportId();
    const inDays = (days: number) => new Date(Date.now() + days * 24 * 60 * 60_000 + 1_000);

    await remindAboutReports(inDays(0.5));
    expect(mailsTo(landlord)).toHaveLength(1);
    await Promise.all([remindAboutReports(inDays(1)), remindAboutReports(inDays(1))]);
    expect(mailsTo(landlord)).toHaveLength(2);
    await remindAboutReports(inDays(2));
    expect(mailsTo(home.manager)).toHaveLength(0);
    await remindAboutReports(inDays(3));
    expect(mailsTo(home.manager)).toHaveLength(1);

    await decide(landlord, id, 'confirm').expect(200);
    await remindAboutReports(inDays(4));
    expect(mailsTo(landlord)).toHaveLength(4);
  });
});

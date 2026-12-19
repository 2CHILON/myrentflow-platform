import { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, hideCallbackSecret } from '../../src/app.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { runMonthlyBilling } from '../../src/modules/billing/billing.service.js';
import { setMpesaGateway } from '../../src/modules/payments/mpesa-account.js';
import {
  MpesaRejectedError,
  type PaymentOutcome,
  type PaymentRequest,
} from '../../src/modules/payments/mpesa-gateway.js';
import { PaymentModel } from '../../src/modules/payments/payment.model.js';
import { checkOpenPayments } from '../../src/modules/payments/payment.service.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { useTestDatabase } from '../helpers/db.js';
import { useTestMailer } from '../helpers/mailer.js';

useTestDatabase();
const mail = useTestMailer();
const app = createApp();

async function newUser() {
  const email = `${new Types.ObjectId().toString()}@example.com`;
  const user = await UserModel.create({
    email,
    name: 'Someone',
    passwordHash: 'unused',
    emailVerified: true,
  });
  return { email, token: await signAccessToken(user.id as string) };
}
type TestUser = Awaited<ReturnType<typeof newUser>>;

const call = (user: TestUser, method: 'get' | 'post', url: string) =>
  request(app)[method](url).set('Authorization', `Bearer ${user.token}`);

const nextMonth = (offset = 1) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
};

/** A manager and a tenant whose first bills are 8,000 + 10,000 + 500 = 18,500. */
async function newHome() {
  const manager = await newUser();
  await call(manager, 'post', '/organizations').send({ name: 'Acme' });
  const property = await call(manager, 'post', '/properties').send({
    name: 'Sunrise',
    location: { city: 'Nairobi' },
    building: { floors: 1, unitsPerFloor: 1 },
    defaults: { rentAmount: 10_000, depositAmount: 8_000, serviceCharge: 500 },
  });
  const units = await call(manager, 'get', `/properties/${property.body.property.id}/units`);
  const tenant = await newUser();
  const invited = await call(manager, 'post', '/invitations/tenants').send({
    email: tenant.email,
    unitId: units.body.units[0].id,
    startDate: nextMonth().toISOString().slice(0, 10),
  });
  await call(tenant, 'post', `/me/invitations/${invited.body.invitation.id}/accept`).expect(200);
  return { manager, tenant };
}

// The fake Safaricom: remembers prompts, and answers queries with `outcome`.
let prompts: PaymentRequest[];
let outcome: PaymentOutcome;
let promptError: Error | null;

let manager: TestUser;
let tenant: TestUser;
beforeEach(async () => {
  prompts = [];
  outcome = { state: 'pending' };
  promptError = null;
  setMpesaGateway({
    requestPayment: (_account, sent) => {
      prompts.push(sent);
      return promptError ? Promise.reject(promptError) : Promise.resolve(`ws_${prompts.length}`);
    },
    queryPayment: () => Promise.resolve(outcome),
  });
  ({ manager, tenant } = await newHome());
});

const pay = (amount?: number) =>
  call(tenant, 'post', '/payments').send({ phone: '0712345678', ...(amount ? { amount } : {}) });
const bills = async () => (await call(tenant, 'get', '/me/bills')).body;

/** What Safaricom posts after the tenant enters their PIN (or does not). */
function confirmation(amount: number, over: { code?: number; receipt?: string; id?: string } = {}) {
  const { code = 0, receipt = `R${prompts.length}`, id = `ws_${prompts.length}` } = over;
  const Item = [
    { Name: 'Amount', Value: amount },
    { Name: 'MpesaReceiptNumber', Value: receipt },
  ];
  return {
    Body: {
      stkCallback: {
        CheckoutRequestID: id,
        ResultCode: code,
        ...(code === 0 ? { CallbackMetadata: { Item } } : {}),
      },
    },
  };
}
const callbackPath = () => new URL(prompts.at(-1)!.callbackUrl).pathname;
const confirm = (body: object, path = callbackPath()) => request(app).post(path).send(body);

/** Pretends the latest payment was started some minutes ago. */
const age = (minutes: number) =>
  PaymentModel.collection.updateMany(
    {},
    {
      $set: { createdAt: new Date(Date.now() - minutes * 60_000) },
    },
  );

describe('paying with M-Pesa', () => {
  it('asks for everything owed, and counts it only after Safaricom confirms', async () => {
    const started = await pay();
    expect(started.status).toBe(202);
    expect(prompts[0]).toMatchObject({ phone: '254712345678', amount: 18_500, reference: '101' });
    expect((await bills()).owed).toBe(18_500);

    await confirm(confirmation(18_500, { receipt: 'TLJ7ABC123' })).expect(200);

    expect(await bills()).toMatchObject({ owed: 0, credit: 0 });
    const res = await call(tenant, 'get', `/payments/${started.body.payment.id}`);
    expect(res.body.payment).toMatchObject({
      status: 'confirmed',
      receipt: { number: 'MRF-000001', mpesaReceipt: 'TLJ7ABC123', credit: 0 },
    });
    expect(res.body.payment.receipt.paidFor).toHaveLength(3);
    const emails = mail.sent.filter((email) => email.to === tenant.email);
    expect(emails.at(-1)?.subject).toBe('Receipt MRF-000001: KES 18500');
  });

  it('pays the oldest bill first when the amount is too small', async () => {
    await pay(9_000);
    await confirm(confirmation(9_000));

    const { owed, charges } = await bills();
    expect(owed).toBe(9_500);
    expect(charges.map((c: { amountPaid: number }) => c.amountPaid)).toEqual([8_000, 1_000, 0]);
  });

  it('keeps extra money as credit and uses it for the next bill', async () => {
    await pay(20_000);
    await confirm(confirmation(20_000));
    expect(await bills()).toMatchObject({ owed: 0, credit: 1_500 });

    await runMonthlyBilling(nextMonth(2));
    expect(await bills()).toMatchObject({ owed: 9_000, credit: 0 });
  });

  it('counts a repeated confirmation once, even when both arrive together', async () => {
    await pay(9_000);
    await Promise.all([confirm(confirmation(9_000)), confirm(confirmation(9_000))]);
    await confirm(confirmation(9_000));

    expect((await bills()).owed).toBe(9_500);
  });

  it('records why a payment failed, and lets the tenant try again', async () => {
    const started = await pay();
    await confirm(confirmation(18_500, { code: 1032 }));

    const res = await call(tenant, 'get', `/payments/${started.body.payment.id}`);
    expect(res.body.payment).toMatchObject({
      status: 'failed',
      failureReason: 'The request was cancelled',
      receipt: null,
    });
    expect((await pay()).status).toBe(202);
  });

  it('allows one prompt at a time', async () => {
    const both = await Promise.all([pay(), pay()]);

    expect(both.map((res) => res.status).sort()).toEqual([202, 409]);
    expect(prompts).toHaveLength(1);
  });
});

describe('fake confirmations', () => {
  it('refuses a wrong secret', async () => {
    await pay();
    const path = callbackPath().replace(/[^/]+$/, 'guess');

    await confirm(confirmation(18_500), path).expect(404);
    expect((await bills()).owed).toBe(18_500);
  });

  it('ignores another amount, another prompt, or an M-Pesa code used before', async () => {
    await pay(9_000);
    await confirm(confirmation(1));
    await confirm(confirmation(9_000, { id: 'ws_other' }));
    expect((await bills()).owed).toBe(18_500);

    await confirm(confirmation(9_000, { receipt: 'SAME' }));
    await pay(9_000);
    await confirm(confirmation(9_000, { receipt: 'SAME' }));
    expect((await bills()).owed).toBe(9_500);
  });

  it('keeps the secret out of the logs', () => {
    const logged = hideCallbackSecret({
      url: '/callbacks/mpesa/id/secret',
      params: { token: 's' },
    });

    expect(JSON.stringify(logged)).toBe('{"url":"/callbacks/[REDACTED]"}');
    expect(hideCallbackSecret({ url: '/me' })).toEqual({ url: '/me' });
  });
});

describe('when Safaricom’s confirmation does not arrive', () => {
  it('asks Safaricom, and adds the M-Pesa code if the confirmation comes later', async () => {
    const started = await pay();
    await age(2);
    outcome = { state: 'paid' };
    await checkOpenPayments();
    expect((await bills()).owed).toBe(0);

    await confirm(confirmation(18_500, { receipt: 'LATE1' }));
    const res = await call(tenant, 'get', `/payments/${started.body.payment.id}`);
    expect(res.body.payment.receipt.mpesaReceipt).toBe('LATE1');
  });

  it('frees the tenant to try again after 5 minutes, but still accepts the first one', async () => {
    const started = await pay(9_000);
    const firstPath = callbackPath();
    await age(6);
    await checkOpenPayments();
    const first = await call(tenant, 'get', `/payments/${started.body.payment.id}`);
    expect(first.body.payment.status).toBe('unconfirmed');

    expect((await pay(9_500)).status).toBe(202);
    await confirm(confirmation(9_000, { id: 'ws_1', receipt: 'FIRST' }), firstPath);
    expect((await bills()).owed).toBe(9_500);
  });

  it('treats a refusal as failed and silence as unknown', async () => {
    promptError = new MpesaRejectedError('Invalid PhoneNumber');
    expect((await pay()).status).toBe(502);
    promptError = new Error('timeout');
    expect((await pay()).status).toBe(502);

    const statuses = (await PaymentModel.find().sort({ createdAt: 1 })).map((p) => p.status);
    expect(statuses).toEqual(['failed', 'unconfirmed']);
  });
});

describe('isolation', () => {
  it('shows payments to the tenant and their manager only, and lets only tenants pay', async () => {
    const started = await pay();
    const other = await newHome();
    const url = `/payments/${started.body.payment.id}`;

    expect((await call(manager, 'get', url)).status).toBe(200);
    expect((await call(other.manager, 'get', url)).status).toBe(404);
    expect((await call(other.tenant, 'get', url)).status).toBe(404);
    expect((await call(other.tenant, 'get', '/payments')).body.payments).toEqual([]);
    expect((await call(manager, 'post', '/payments').send({ amount: 1 })).status).toBe(403);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { DarajaGateway, darajaTimestamp } from '../../src/modules/payments/daraja.js';
import { MpesaRejectedError, type MpesaAccount } from '../../src/modules/payments/mpesa-gateway.js';
import { kenyanPhone } from '../../src/modules/payments/payment.schemas.js';

const account: MpesaAccount = {
  environment: 'sandbox',
  consumerKey: 'key',
  consumerSecret: 'secret',
  passkey: 'passkey',
  shortcode: '174379',
};
const prompt = {
  phone: '254712345678',
  amount: 100,
  reference: 'Penthouse A-01',
  callbackUrl: 'https://api.example.test/callback',
};

/** Answers each request to Safaricom from a list, and records what was sent. */
function fakeSafaricom(...answers: { status?: number; body: unknown }[]) {
  const token = { body: { access_token: 'token', expires_in: '3599' } };
  const queue = [token, ...answers];
  const fetch = vi.fn((_url: string, _init: RequestInit) => {
    const { status = 200, body } = queue.shift() as { status?: number; body: unknown };
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  });
  vi.stubGlobal('fetch', fetch);
  return (index: number) => JSON.parse(fetch.mock.calls[index]![1].body as string) as object;
}

afterEach(() => vi.unstubAllGlobals());

describe('DarajaGateway', () => {
  it('sends the prompt with a signed request and returns its id', async () => {
    const sent = fakeSafaricom({ body: { ResponseCode: '0', CheckoutRequestID: 'ws_1' } });

    expect(await new DarajaGateway().requestPayment(account, prompt)).toBe('ws_1');

    const body = sent(1) as Record<string, string>;
    expect(body).toMatchObject({
      TransactionType: 'CustomerPayBillOnline',
      PartyB: '174379',
      AccountReference: 'Penthouse A-', // Safaricom allows 12 characters
    });
    const password = Buffer.from(body.Password!, 'base64').toString();
    expect(password).toBe(`174379passkey${body.Timestamp}`);
  });

  it('pays a Till through its store number', async () => {
    const sent = fakeSafaricom({ body: { ResponseCode: '0', CheckoutRequestID: 'ws_1' } });

    await new DarajaGateway().requestPayment({ ...account, tillNumber: '555111' }, prompt);

    expect(sent(1)).toMatchObject({
      TransactionType: 'CustomerBuyGoodsOnline',
      BusinessShortCode: '174379',
      PartyB: '555111',
    });
  });

  it('tells a refusal apart from a server error', async () => {
    fakeSafaricom({ status: 400, body: { errorMessage: 'Invalid PhoneNumber' } });
    const refused = new DarajaGateway().requestPayment(account, prompt);
    await expect(refused).rejects.toBeInstanceOf(MpesaRejectedError);

    fakeSafaricom({ status: 503, body: {} });
    const broken = new DarajaGateway().requestPayment(account, prompt);
    await expect(broken).rejects.not.toBeInstanceOf(MpesaRejectedError);
  });

  it.each([
    [{ body: { ResultCode: '0' } }, { state: 'paid' }],
    [{ body: { ResultCode: '1032' } }, { state: 'failed', reason: 'The request was cancelled' }],
    [{ status: 500, body: { errorCode: '500.001.1001' } }, { state: 'pending' }],
    [{ status: 429, body: {} }, { state: 'pending' }],
  ])('understands the answer %j', async (answer, outcome) => {
    fakeSafaricom(answer);
    expect(await new DarajaGateway().queryPayment(account, 'ws_1')).toEqual(outcome);
  });
});

it('writes timestamps in Kenyan time', () => {
  expect(darajaTimestamp(new Date('2026-12-31T22:05:09Z'))).toBe('20270101010509');
});

it('accepts the usual ways to write a Kenyan number', () => {
  for (const phone of ['0712 345 678', '+254712345678', '254712345678']) {
    expect(kenyanPhone.parse(phone)).toBe('254712345678');
  }
  expect(kenyanPhone.parse('0112345678')).toBe('254112345678');
  expect(kenyanPhone.safeParse('0812345678').success).toBe(false);
});

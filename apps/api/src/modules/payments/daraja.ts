import {
  MpesaRejectedError,
  type MpesaAccount,
  type MpesaGateway,
  type PaymentOutcome,
  type PaymentRequest,
} from './mpesa-gateway.js';

/** Client for Daraja, Safaricom's M-Pesa API (https://developer.safaricom.co.ke). */

const BASE_URL = {
  sandbox: 'https://sandbox.safaricom.co.ke',
  production: 'https://api.safaricom.co.ke',
};
const TIMEOUT_MS = 20_000;
const STILL_PROCESSING = ['500.001.1001', '4999'];

const FAILURES: Record<string, string> = {
  '1': 'Not enough money in the M-Pesa account',
  '1032': 'The request was cancelled',
  '1037': 'The phone could not be reached or nobody answered the prompt',
  '2001': 'Wrong M-Pesa PIN',
};

export const failureReason = (code: string | number) =>
  FAILURES[String(code)] ?? 'M-Pesa could not complete the payment';

/** Daraja wants local Kenyan time (UTC+3, no daylight saving) as YYYYMMDDHHmmss. */
export function darajaTimestamp(now = new Date()): string {
  const local = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  return local.toISOString().replace(/\D/g, '').slice(0, 14);
}

function signature({ shortcode, passkey }: MpesaAccount) {
  const Timestamp = darajaTimestamp();
  const Password = Buffer.from(shortcode + passkey + Timestamp).toString('base64');
  return { BusinessShortCode: shortcode, Password, Timestamp };
}

type Json = Record<string, unknown>;

async function readJson(response: Response): Promise<Json> {
  const body: unknown = await response.json().catch(() => null);
  return body && typeof body === 'object' ? (body as Json) : {};
}

const text = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';

export class DarajaGateway implements MpesaGateway {
  private readonly tokens = new Map<string, { token: string; expiresAt: number }>();

  async requestPayment(account: MpesaAccount, request: PaymentRequest): Promise<string> {
    const { ok, status, body } = await this.post(account, '/mpesa/stkpush/v1/processrequest', {
      ...signature(account),
      TransactionType: account.tillNumber ? 'CustomerBuyGoodsOnline' : 'CustomerPayBillOnline',
      Amount: request.amount,
      PartyA: request.phone,
      PartyB: account.tillNumber ?? account.shortcode,
      PhoneNumber: request.phone,
      CallBackURL: request.callbackUrl,
      AccountReference: request.reference.slice(0, 12),
      TransactionDesc: 'Rent',
    });
    const id = text(body.CheckoutRequestID);
    if (ok && text(body.ResponseCode) === '0' && id) return id;

    const message = text(body.errorMessage) || text(body.ResponseDescription) || `HTTP ${status}`;
    // A server error does not prove that no prompt was sent; a refusal does.
    if (status >= 500) throw new Error(`Daraja: ${message}`);
    throw new MpesaRejectedError(`Daraja: ${message}`);
  }

  async queryPayment(account: MpesaAccount, checkoutRequestId: string): Promise<PaymentOutcome> {
    const { status, body } = await this.post(account, '/mpesa/stkpushquery/v1/query', {
      ...signature(account),
      CheckoutRequestID: checkoutRequestId,
    });
    const code = text(body.ResultCode) || text(body.errorCode);
    if (STILL_PROCESSING.includes(code) || status === 429) return { state: 'pending' };
    if (text(body.ResultCode) === '0') return { state: 'paid' };
    if (text(body.ResultCode)) return { state: 'failed', reason: failureReason(code) };
    throw new Error(`Daraja query: ${text(body.errorMessage) || `HTTP ${status}`}`);
  }

  private async post(account: MpesaAccount, path: string, payload: Json) {
    const response = await fetch(BASE_URL[account.environment] + path, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await this.accessToken(account)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { ok: response.ok, status: response.status, body: await readJson(response) };
  }

  /** Access tokens last about an hour, so one is reused until shortly before it ends. */
  private async accessToken(account: MpesaAccount): Promise<string> {
    // With the secret, so that a wrong secret never borrows a good one's token.
    const key = `${account.environment}:${account.consumerKey}:${account.consumerSecret}`;
    const cached = this.tokens.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.token;

    const basic = Buffer.from(`${account.consumerKey}:${account.consumerSecret}`);
    const response = await fetch(
      `${BASE_URL[account.environment]}/oauth/v1/generate?grant_type=client_credentials`,
      {
        headers: { Authorization: `Basic ${basic.toString('base64')}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    const body = await readJson(response);
    const token = text(body.access_token);
    if (!response.ok || !token) {
      // No token means no prompt was sent.
      throw new MpesaRejectedError(
        `Daraja did not accept the credentials (HTTP ${response.status})`,
      );
    }
    const seconds = Number(body.expires_in) || 3599;
    this.tokens.set(key, { token, expiresAt: Date.now() + (seconds - 60) * 1000 });
    return token;
  }
}

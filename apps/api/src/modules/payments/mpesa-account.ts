import type { Types } from 'mongoose';
import { env } from '../../config/env.js';
import { AppError } from '../../errors/app-error.js';
import { open, seal } from '../../lib/secret-box.js';
import { DarajaGateway } from './daraja.js';
import type { MpesaAccount, MpesaGateway } from './mpesa-gateway.js';
import { PaymentAccountModel, type PaymentAccountDocument } from './payment-account.model.js';

type Id = Types.ObjectId | string;
type Keys = Pick<MpesaAccount, 'consumerKey' | 'consumerSecret' | 'passkey'>;
type Kind = 'till' | 'paybill';

/** Real money only in production; everywhere else Safaricom's sandbox. */
const environment = () => (env.NODE_ENV === 'production' ? 'production' : 'sandbox');

function encryptionKey(): Buffer {
  if (!env.PAYMENT_KEYS_SECRET) {
    throw AppError.conflict('Automatic M-Pesa payments are not available on this server yet');
  }
  return Buffer.from(env.PAYMENT_KEYS_SECRET, 'base64');
}

const contextOf = (organizationId: Id, connectionId: Id) =>
  `payment-account:${organizationId.toString()}:${connectionId.toString()}`;

export function lockKeys(keys: Keys, organizationId: Id, connectionId: Id): string {
  return seal(JSON.stringify(keys), encryptionKey(), contextOf(organizationId, connectionId));
}

/** Opens the keys of a connected account, only at the moment Safaricom is called. */
export async function credentialsOf(account: PaymentAccountDocument): Promise<MpesaAccount> {
  const { organizationId, connectionId, kind, number, storeNumber } = account;
  // The connection must still be the same, so old numbers never meet new keys.
  const saved = await PaymentAccountModel.findOne({ _id: account._id, connectionId }).select(
    '+encryptedKeys',
  );
  if (!saved?.encryptedKeys) throw AppError.conflict('This account has no M-Pesa keys');
  const keys = JSON.parse(
    open(saved.encryptedKeys, encryptionKey(), contextOf(organizationId, connectionId)),
  ) as Keys;
  return {
    ...keys,
    environment: environment(),
    shortcode: kind === 'till' ? (storeNumber ?? number) : number,
    ...(kind === 'till' ? { tillNumber: number } : {}),
  };
}

/** Safaricom's test account from the settings, for trying things out. */
function sandboxAccount(): MpesaAccount | null {
  const {
    MPESA_SANDBOX_CONSUMER_KEY: consumerKey,
    MPESA_SANDBOX_CONSUMER_SECRET: consumerSecret,
    MPESA_SANDBOX_PASSKEY: passkey,
    MPESA_SANDBOX_SHORTCODE: shortcode,
  } = env;
  // Test money must never settle a real bill.
  if (env.NODE_ENV === 'production' || !consumerKey || !consumerSecret || !passkey) return null;
  return { environment: 'sandbox', consumerKey, consumerSecret, passkey, shortcode };
}

/** How the tenants of a property pay. */
export type PaymentRoute =
  | { mode: 'none' }
  | { mode: 'manual'; kind: Kind; number: string }
  | {
      mode: 'prompt';
      kind: Kind;
      number: string;
      /** null for the shared sandbox account. */
      connectionId: Types.ObjectId | null;
      credentials: () => Promise<MpesaAccount>;
    };

/** The property's own account first, then the organization's default. */
export async function paymentRouteFor(organizationId: Id, propertyId: Id): Promise<PaymentRoute> {
  const account =
    (await PaymentAccountModel.findOne({ organizationId, propertyId })) ??
    (await PaymentAccountModel.findOne({ organizationId, propertyId: null }));
  if (account) {
    const { kind, number, connectionId } = account;
    // Keys that have not passed the KES 1 test are not used for rent.
    if (!account.hasKeys || !account.verifiedAt) return { mode: 'manual', kind, number };
    const credentials = () => credentialsOf(account);
    return { mode: 'prompt', kind, number, connectionId, credentials };
  }

  const sandbox = sandboxAccount();
  if (!sandbox) return { mode: 'none' };
  return {
    mode: 'prompt',
    kind: 'paybill',
    number: sandbox.shortcode,
    connectionId: null,
    credentials: () => Promise.resolve(sandbox),
  };
}

let current: MpesaGateway = new DarajaGateway();

export const mpesa: MpesaGateway = {
  requestPayment: (account, request) => current.requestPayment(account, request),
  queryPayment: (account, id) => current.queryPayment(account, id),
};

/** Swap the gateway (used by tests). */
export function setMpesaGateway(next: MpesaGateway): void {
  current = next;
}

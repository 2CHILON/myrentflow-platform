import { env } from '../../config/env.js';
import { AppError } from '../../errors/app-error.js';
import { DarajaGateway } from './daraja.js';
import type { MpesaAccount, MpesaGateway } from './mpesa-gateway.js';

/**
 * The M-Pesa account an organization is paid into. For now every organization
 * uses Safaricom's test account from the environment; connecting each
 * landlord's own Till or Paybill replaces the inside of this function only.
 */
export function mpesaAccountFor(_organizationId: string): MpesaAccount {
  const {
    NODE_ENV,
    MPESA_SANDBOX_CONSUMER_KEY: consumerKey,
    MPESA_SANDBOX_CONSUMER_SECRET: consumerSecret,
    MPESA_SANDBOX_PASSKEY: passkey,
    MPESA_SANDBOX_SHORTCODE: shortcode,
  } = env;
  // Test money must never settle a real bill.
  if (NODE_ENV === 'production' || !consumerKey || !consumerSecret || !passkey) {
    throw AppError.conflict('M-Pesa payments are not set up for this property yet');
  }
  return { environment: 'sandbox', consumerKey, consumerSecret, passkey, shortcode };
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

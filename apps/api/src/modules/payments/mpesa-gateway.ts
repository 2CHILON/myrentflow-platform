/** One business M-Pesa account that rent can be paid into. */
export interface MpesaAccount {
  environment: 'sandbox' | 'production';
  consumerKey: string;
  consumerSecret: string;
  passkey: string;
  /** Paybill number, or the store number behind a Till. */
  shortcode: string;
  /** Set for a Till ("Buy Goods"); leave out for a Paybill. */
  tillNumber?: string | undefined;
}

export interface PaymentRequest {
  phone: string; // 2547XXXXXXXX or 2541XXXXXXXX
  amount: number;
  reference: string; // shown to the payer
  callbackUrl: string;
}

export type PaymentOutcome =
  { state: 'pending' } | { state: 'paid' } | { state: 'failed'; reason: string };

/** Safaricom understood the request and refused it, so no prompt was sent. */
export class MpesaRejectedError extends Error {}

/**
 * What the payment code needs from M-Pesa. It depends on this interface only,
 * so tests use a fake and never contact Safaricom.
 */
export interface MpesaGateway {
  /** Sends the PIN prompt; returns Safaricom's id for it. */
  requestPayment(account: MpesaAccount, request: PaymentRequest): Promise<string>;
  /** Asks what became of a prompt, for when the confirmation never arrives. */
  queryPayment(account: MpesaAccount, checkoutRequestId: string): Promise<PaymentOutcome>;
}

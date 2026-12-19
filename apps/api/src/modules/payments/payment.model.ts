import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { CHARGE_TYPES } from '../billing/charge.model.js';

const money = { type: Number, required: true, min: 0, validate: Number.isInteger };

/**
 * - pending: the prompt is on the tenant's phone
 * - unconfirmed: no answer after a few minutes; we keep asking Safaricom
 * - confirmed: Safaricom says the money moved
 * - failed: cancelled, wrong PIN, not enough money...
 *
 * Payments made without our prompt:
 * - reported: the tenant says they paid; staff must confirm or reject it
 * - rejected: staff did not find the money
 * - reversed: confirmed by mistake, and cancelled by a later `reversal` entry
 * - reversal: that second entry, with its own number and reason
 */
export const PAYMENT_STATUSES = [
  'pending',
  'unconfirmed',
  'confirmed',
  'failed',
  'reported',
  'rejected',
  'reversed',
  'reversal',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Which bill received how much of the payment. */
const allocationSchema = new Schema(
  {
    chargeId: { type: Types.ObjectId, ref: 'Charge', required: true },
    type: { type: String, enum: CHARGE_TYPES, required: true },
    period: { type: String, required: true },
    amount: money,
  },
  { _id: false },
);

const paymentSchema = new Schema(
  {
    organizationId: { type: Types.ObjectId, ref: 'Organization', required: true },
    propertyId: { type: Types.ObjectId, ref: 'Property', required: true },
    unitId: { type: Types.ObjectId, ref: 'Unit', required: true },
    tenancyId: { type: Types.ObjectId, ref: 'Tenancy', required: true },
    method: { type: String, enum: ['mpesa', 'bank', 'deposit'], required: true },
    amount: money,
    phone: { type: String },
    status: { type: String, enum: PAYMENT_STATUSES, default: 'pending' },
    failureReason: { type: String },
    /** Safaricom's id for the prompt. */
    checkoutRequestId: { type: String },
    /** SHA-256 of the secret in this payment's confirmation address. */
    callbackTokenHash: { type: String, select: false },
    /** The payment account connection that sent the prompt; empty for the sandbox. */
    connectionId: { type: Types.ObjectId },
    /** The M-Pesa code the tenant or staff typed; not proven until confirmed. */
    reportedCode: { type: String },
    paidOn: { type: Date },
    /** Last time staff were asked to confirm a report. */
    lastNotifiedAt: { type: Date },
    /** Staff member who confirmed, rejected or reversed; empty if Safaricom confirmed. */
    recordedBy: { type: Types.ObjectId, ref: 'User' },
    recordedByName: { type: String },
    reversalOf: { type: Types.ObjectId, ref: 'Payment' },
    /** M-Pesa's own receipt code, e.g. "TLJ7ABC123". */
    mpesaReceipt: { type: String },
    /** Our receipt number, counted per organization. */
    receiptNumber: { type: Number },
    confirmedAt: { type: Date },
    allocations: { type: [allocationSchema], default: [] },
    /** Part not used for a bill yet: the tenant's credit. */
    unallocated: { ...money, default: 0 },
    /** Credit that was paid back when the tenant moved out. */
    refunded: { ...money, default: 0 },
  },
  { timestamps: true },
);

paymentSchema.index({ organizationId: 1, propertyId: 1, createdAt: -1 });
paymentSchema.index({ tenancyId: 1, createdAt: -1 });
// One prompt at a time per tenant, so a double tap cannot charge twice.
paymentSchema.index(
  { tenancyId: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' } },
);
// The same code cannot wait for confirmation twice.
paymentSchema.index(
  { tenancyId: 1, reportedCode: 1 },
  { unique: true, partialFilterExpression: { status: 'reported' } },
);
paymentSchema.index({ lastNotifiedAt: 1 }, { partialFilterExpression: { status: 'reported' } });
// One M-Pesa transaction can settle only one payment; a reversed one frees its code.
paymentSchema.index(
  { mpesaReceipt: 1 },
  {
    unique: true,
    partialFilterExpression: { mpesaReceipt: { $type: 'string' }, status: 'confirmed' },
  },
);

export type Payment = InferSchemaType<typeof paymentSchema>;
export type PaymentDocument = HydratedDocument<Payment>;

export const PaymentModel = model('Payment', paymentSchema);

const receiptNumber = (payment: PaymentDocument) =>
  `MRF-${String(payment.receiptNumber ?? 0).padStart(6, '0')}`;

/**
 * The same shape for every landlord: a tenant sees no difference between a
 * payment Safaricom confirmed and one that staff recorded, except who did it.
 */
export function toPaymentView(payment: PaymentDocument) {
  return {
    id: payment.id as string,
    tenancyId: payment.tenancyId.toString(),
    method: payment.method,
    amount: payment.amount,
    phone: payment.phone ?? null,
    status: payment.status,
    failureReason: payment.failureReason ?? null,
    createdAt: payment.createdAt,
    reportedCode: payment.reportedCode ?? null,
    handledBy: payment.recordedByName ?? null,
    reversal:
      payment.status === 'reversal'
        ? {
            number: receiptNumber(payment),
            of: payment.reversalOf?.toString() ?? null,
            at: payment.confirmedAt ?? null,
          }
        : null,
    receipt:
      payment.status === 'confirmed' || payment.status === 'reversed'
        ? {
            number: receiptNumber(payment),
            mpesaReceipt: payment.mpesaReceipt ?? null,
            paidAt: payment.paidOn ?? payment.confirmedAt ?? null,
            recordedAt: payment.confirmedAt ?? null,
            recordedBy: payment.recordedByName ?? 'M-Pesa, automatic',
            refunded: payment.refunded,
            reversed: payment.status === 'reversed',
            paidFor: payment.allocations.map(({ type, period, amount }) => ({
              type,
              period,
              amount,
            })),
            credit: payment.unallocated,
          }
        : null,
  };
}

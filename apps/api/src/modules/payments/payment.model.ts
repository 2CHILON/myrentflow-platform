import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { CHARGE_TYPES } from '../billing/charge.model.js';

const money = { type: Number, required: true, min: 0, validate: Number.isInteger };

/**
 * - pending: the prompt is on the tenant's phone
 * - unconfirmed: no answer after a few minutes; we keep asking Safaricom
 * - confirmed: Safaricom says the money moved
 * - failed: cancelled, wrong PIN, not enough money...
 */
export const PAYMENT_STATUSES = ['pending', 'unconfirmed', 'confirmed', 'failed'] as const;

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
    method: { type: String, enum: ['mpesa', 'bank'], required: true },
    amount: money,
    phone: { type: String },
    status: { type: String, enum: PAYMENT_STATUSES, default: 'pending' },
    failureReason: { type: String },
    /** Safaricom's id for the prompt. */
    checkoutRequestId: { type: String },
    /** SHA-256 of the secret in this payment's confirmation address. */
    callbackTokenHash: { type: String, required: true, select: false },
    /** M-Pesa's own receipt code, e.g. "TLJ7ABC123". */
    mpesaReceipt: { type: String },
    /** Our receipt number, counted per organization. */
    receiptNumber: { type: Number },
    confirmedAt: { type: Date },
    allocations: { type: [allocationSchema], default: [] },
    /** Part not used for a bill yet: the tenant's credit. */
    unallocated: { ...money, default: 0 },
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
// One M-Pesa transaction can settle only one payment.
paymentSchema.index(
  { mpesaReceipt: 1 },
  { unique: true, partialFilterExpression: { mpesaReceipt: { $type: 'string' } } },
);

export type Payment = InferSchemaType<typeof paymentSchema>;
export type PaymentDocument = HydratedDocument<Payment>;

export const PaymentModel = model('Payment', paymentSchema);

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
    receipt:
      payment.status === 'confirmed'
        ? {
            number: `MRF-${String(payment.receiptNumber ?? 0).padStart(6, '0')}`,
            mpesaReceipt: payment.mpesaReceipt ?? null,
            paidAt: payment.confirmedAt ?? null,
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

import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';

/**
 * The Till or Paybill that rent is paid into: one for a property, or (without a
 * property) the default for the whole organization. A management company can so
 * send each landlord's rent to that landlord's own account.
 */
const paymentAccountSchema = new Schema(
  {
    organizationId: { type: Types.ObjectId, ref: 'Organization', required: true },
    propertyId: { type: Types.ObjectId, ref: 'Property', default: null },
    kind: { type: String, enum: ['till', 'paybill'], required: true },
    /** The number tenants pay to. */
    number: { type: String, required: true },
    /** The store number behind a Till; Daraja asks for it. */
    storeNumber: { type: String },
    /** Daraja keys, encrypted (lib/secret-box.ts). Absent: staff record payments. */
    encryptedKeys: { type: String, select: false },
    hasKeys: { type: Boolean, default: false },
    /** New on every change, so a prompt is only checked with the keys that sent it. */
    connectionId: { type: Types.ObjectId, required: true },
    /** Safaricom's id for the KES 1 test prompt. */
    testRequestId: { type: String },
    /** Set once the KES 1 test is paid; prompts stay off until then. */
    verifiedAt: { type: Date },
    updatedBy: { type: Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);

paymentAccountSchema.index({ organizationId: 1, propertyId: 1 }, { unique: true });

export type PaymentAccount = InferSchemaType<typeof paymentAccountSchema>;
export type PaymentAccountDocument = HydratedDocument<PaymentAccount>;

export const PaymentAccountModel = model('PaymentAccount', paymentAccountSchema);

/** Never includes the keys, not even in part. */
export function toPaymentAccountView(account: PaymentAccountDocument) {
  return {
    id: account.id as string,
    propertyId: account.propertyId?.toString() ?? null,
    kind: account.kind,
    number: account.number,
    storeNumber: account.storeNumber ?? null,
    mode: !account.hasKeys ? 'manual' : account.verifiedAt ? 'automatic' : 'needs_test',
    verifiedAt: account.verifiedAt ?? null,
    updatedAt: account.updatedAt,
  };
}

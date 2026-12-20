import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';

const money = { type: Number, required: true, min: 0, validate: Number.isInteger };
const REFUND_METHODS = ['mpesa', 'bank'] as const;

/**
 * - requested: shorter notice than the property asks for; the landlord decides
 * - scheduled: the move-out date is fixed
 * - settling: moved out; the landlord inspects the house and settles the deposit
 * - completed: refund paid and recorded, or nothing to refund
 * - cancelled: withdrawn by the tenant, or declined by the landlord
 */
export const MOVE_OUT_STATUSES = [
  'requested',
  'scheduled',
  'settling',
  'completed',
  'cancelled',
] as const;

const deductionSchema = new Schema(
  {
    reason: { type: String, required: true, maxlength: 200 },
    amount: money,
    addedByName: { type: String, required: true },
  },
  { _id: false },
);

/** One line of the breakdown; money taken off is negative. */
const lineSchema = new Schema(
  { label: { type: String, required: true }, amount: { type: Number, required: true } },
  { _id: false },
);

const moveOutSchema = new Schema(
  {
    organizationId: { type: Types.ObjectId, ref: 'Organization', required: true },
    propertyId: { type: Types.ObjectId, ref: 'Property', required: true },
    unitId: { type: Types.ObjectId, ref: 'Unit', required: true },
    tenancyId: { type: Types.ObjectId, ref: 'Tenancy', required: true },
    status: { type: String, enum: MOVE_OUT_STATUSES, required: true },
    /** The last day the tenant lives there. */
    moveOutDate: { type: Date, required: true },
    /** What the property asked for when notice was given. */
    noticeDays: { type: Number, required: true },
    reason: { type: String, maxlength: 500 },
    requestedBy: { type: Types.ObjectId, ref: 'User' },
    requestedByName: { type: String, required: true },
    approvedByName: { type: String },
    cancelReason: { type: String, maxlength: 200 },
    /** Where the tenant wants the refund; they can change it until it is paid. */
    refundTo: {
      type: new Schema(
        {
          method: { type: String, enum: REFUND_METHODS, required: true },
          phone: { type: String },
          bankName: { type: String },
          accountName: { type: String },
          accountNumber: { type: String },
        },
        { _id: false },
      ),
      required: true,
    },
    /** Deposit money held, fixed on the day the tenant leaves. */
    depositHeld: { ...money, default: 0 },
    /** True if the deposit was paid before MyRentFlow, so we only know the agreed amount. */
    depositAssumed: { type: Boolean, default: false },
    deductions: { type: [deductionSchema], default: [] },
    /** The final calculation, kept as it was when the refund was recorded. */
    settlement: {
      type: new Schema(
        {
          lines: { type: [lineSchema], required: true },
          credit: money,
          billsPaid: money,
          deductions: money,
          refund: money,
          stillOwed: money,
        },
        { _id: false },
      ),
    },
    /** How the landlord paid it; empty if there was nothing to refund. */
    refund: {
      type: new Schema(
        {
          method: { type: String, enum: REFUND_METHODS, required: true },
          code: { type: String, required: true, maxlength: 40 },
          paidOn: { type: Date, required: true },
        },
        { _id: false },
      ),
    },
    completedAt: { type: Date },
    completedBy: { type: Types.ObjectId, ref: 'User' },
    completedByName: { type: String },
  },
  { timestamps: true },
);

moveOutSchema.index({ organizationId: 1, propertyId: 1, createdAt: -1 });
moveOutSchema.index({ status: 1, moveOutDate: 1 });
// One move-out at a time per tenancy.
moveOutSchema.index(
  { tenancyId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['requested', 'scheduled', 'settling'] } },
  },
);
// One transaction cannot pay two refunds.
moveOutSchema.index(
  { organizationId: 1, 'refund.code': 1 },
  { unique: true, partialFilterExpression: { 'refund.code': { $type: 'string' } } },
);

export type MoveOut = InferSchemaType<typeof moveOutSchema>;
export type MoveOutDocument = HydratedDocument<MoveOut>;

export const MoveOutModel = model('MoveOutRequest', moveOutSchema);

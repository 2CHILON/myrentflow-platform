import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';

const money = { type: Number, required: true, min: 0, validate: Number.isInteger };

export const CHARGE_TYPES = [
  'deposit',
  'rent',
  'service',
  'water',
  'electricity',
  'garbage',
  'fees',
] as const;

/**
 * One line on a tenant's bill. The amount is copied from the tenancy's terms
 * when the bill is made, so a later rent change never rewrites an old bill.
 */
const chargeSchema = new Schema(
  {
    organizationId: { type: Types.ObjectId, ref: 'Organization', required: true },
    propertyId: { type: Types.ObjectId, ref: 'Property', required: true },
    unitId: { type: Types.ObjectId, ref: 'Unit', required: true },
    tenancyId: { type: Types.ObjectId, ref: 'Tenancy', required: true },
    type: { type: String, enum: CHARGE_TYPES, required: true },
    period: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    amount: money,
    amountPaid: { ...money, default: 0 },
    dueDate: { type: Date, required: true },
    /** One-off fees: what the amount is made of. */
    items: {
      type: [
        new Schema({ label: { type: String, required: true }, amount: money }, { _id: false }),
      ],
      default: undefined,
    },
    /** Water and electricity: how the amount was worked out. */
    meter: {
      type: new Schema(
        {
          previous: { type: Number, required: true },
          current: { type: Number, required: true },
          usage: { type: Number, required: true },
          rate: { type: Number, required: true },
        },
        { _id: false },
      ),
    },
  },
  { timestamps: true },
);

// The database refuses a second bill of the same type for the same month, so
// billing can safely run twice, or on two servers at once.
chargeSchema.index({ tenancyId: 1, type: 1, period: 1 }, { unique: true });
chargeSchema.index({ organizationId: 1, propertyId: 1, period: 1 });

export type Charge = InferSchemaType<typeof chargeSchema>;
export type ChargeDocument = HydratedDocument<Charge>;

export const ChargeModel = model('Charge', chargeSchema);

const DAY = 24 * 60 * 60 * 1000;

/** Late once the whole due day (UTC) has passed with money still owed. */
export function isOverdue(charge: ChargeDocument, now = new Date()): boolean {
  return charge.amountPaid < charge.amount && now.getTime() >= charge.dueDate.getTime() + DAY;
}

/** Status is worked out from the amounts, so the two can never disagree. */
function statusOf({ amount, amountPaid }: ChargeDocument) {
  if (amountPaid >= amount) return 'paid';
  return amountPaid > 0 ? 'partly_paid' : 'unpaid';
}

export function toChargeView(charge: ChargeDocument) {
  return {
    id: charge.id as string,
    type: charge.type,
    period: charge.period,
    amount: charge.amount,
    amountPaid: charge.amountPaid,
    status: statusOf(charge),
    dueDate: charge.dueDate,
    overdue: isOverdue(charge),
    meter: charge.meter ?? null,
    items: charge.items ?? null,
  };
}

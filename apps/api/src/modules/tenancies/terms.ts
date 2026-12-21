import { Schema } from 'mongoose';

const money = { type: Number, required: true, min: 0, validate: Number.isInteger };

/** A charge paid once, with the first payment: a key fee, an agency fee. */
const feeSchema = new Schema(
  { label: { type: String, required: true, trim: true, maxlength: 60 }, amount: money },
  { _id: false },
);

/**
 * What one tenant agreed to pay, and when. Written on the invitation and
 * copied to the tenancy when it is accepted.
 */
export const termsSchema = new Schema(
  {
    rentAmount: money,
    depositAmount: money,
    serviceCharge: money,
    /**
     * The day of the month rent is due, 1 to 28, so every month has it. Empty
     * on older tenancies, which follow the property's day.
     */
    rentDueDay: { type: Number, min: 1, max: 28, validate: Number.isInteger },
    /** Paid once, with the first payment. */
    fees: { type: [feeSchema], default: [] },
  },
  { _id: false },
);

/** The tenant's own due day, or the property's for tenancies made before there was one. */
export const dueDayOf = (
  terms: { rentDueDay?: number | null | undefined },
  property: { rentDueDay: number },
) => terms.rentDueDay ?? property.rentDueDay;

/** Moving in on the 29th, 30th or 31st makes the 28th the due day. */
export const dueDayFor = (startDate: string) => Math.min(Number(startDate.slice(8, 10)), 28);

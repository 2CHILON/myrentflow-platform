import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';

const money = { type: Number, required: true, min: 0, validate: Number.isInteger };

/** `vacated` lasts while the deposit is being settled; `closed` is the end. */
export const TENANCY_STATUSES = ['active', 'notice_given', 'vacated', 'closed'] as const;

/**
 * One tenant renting one unit for a period. Bills, payments and repairs will
 * belong to the tenancy, so a tenant's history survives after they move out.
 *
 * `terms` are the amounts agreed with THIS tenant, copied when they accept.
 * Changing a unit's advertised rent therefore never silently changes what a
 * sitting tenant owes; their terms are changed on purpose, on the tenancy.
 */
const tenancySchema = new Schema(
  {
    organizationId: { type: Types.ObjectId, ref: 'Organization', required: true },
    propertyId: { type: Types.ObjectId, ref: 'Property', required: true },
    unitId: { type: Types.ObjectId, ref: 'Unit', required: true },
    tenantUserId: { type: Types.ObjectId, ref: 'User', required: true },
    startDate: { type: Date, required: true },
    /** The agreed last day, once notice is given; no month after it is billed. */
    moveOutDate: { type: Date },
    /** When the tenant actually moved out; empty while they live there. */
    vacatedAt: { type: Date },
    terms: {
      type: new Schema(
        { rentAmount: money, depositAmount: money, serviceCharge: money },
        { _id: false },
      ),
      required: true,
    },
    /** Last month billed, e.g. "2027-01"; kept by the billing module. */
    billedThrough: { type: String },
    /** Goes up whenever bills are settled, so that happens one at a time. */
    ledgerVersion: { type: Number, default: 0 },
    status: { type: String, enum: TENANCY_STATUSES, default: 'active' },
  },
  { timestamps: true },
);

tenancySchema.index({ organizationId: 1, propertyId: 1 });
// The database itself refuses a second current tenancy on the same unit.
tenancySchema.index(
  { unitId: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['active', 'notice_given'] } } },
);

export type Tenancy = InferSchemaType<typeof tenancySchema>;
export type TenancyDocument = HydratedDocument<Tenancy>;

export const TenancyModel = model('Tenancy', tenancySchema);

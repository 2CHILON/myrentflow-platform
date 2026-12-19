import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { imageSchema } from '../properties/property.model.js';

export const REPAIR_STATUSES = ['open', 'approved', 'in_progress', 'closed'] as const;

const money = {
  type: Number,
  min: 0,
  validate: (value: number | null) => value === null || Number.isInteger(value),
};

/**
 * Something to fix. It belongs to a tenancy when a tenant lives in the unit, so
 * they keep it in their history; an empty unit or a shared area has none.
 *
 * Deleting only hides a repair (`deletedAt`), so that its cost stays in the
 * reports: money that was spent does not disappear.
 */
const repairSchema = new Schema(
  {
    organizationId: { type: Types.ObjectId, ref: 'Organization', required: true },
    propertyId: { type: Types.ObjectId, ref: 'Property', required: true },
    unitId: { type: Types.ObjectId, ref: 'Unit', default: null },
    tenancyId: { type: Types.ObjectId, ref: 'Tenancy', default: null },
    title: { type: String, required: true, maxlength: 120 },
    description: { type: String, required: true, maxlength: 2000 },
    images: { type: [imageSchema], default: [] },
    status: { type: String, enum: REPAIR_STATUSES, default: 'open' },
    reportedBy: { type: Types.ObjectId, ref: 'User', required: true },
    reportedByName: { type: String, required: true },
    /** What staff expect it to cost; null until someone says. */
    estimatedCost: { ...money, default: null },
    /** The most that may be spent. Anything above it needs a new approval. */
    approvedCost: { ...money, default: 0 },
    approvedBy: { type: Types.ObjectId, ref: 'User' },
    approvedByName: { type: String },
    /** What it really cost, entered when it is closed. */
    cost: { ...money, default: null },
    resolution: { type: String, maxlength: 2000 },
    closedAt: { type: Date },
    closedBy: { type: Types.ObjectId, ref: 'User' },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

repairSchema.index({ organizationId: 1, propertyId: 1, createdAt: -1 });
repairSchema.index({ tenancyId: 1, createdAt: -1 });

export type Repair = InferSchemaType<typeof repairSchema>;
export type RepairDocument = HydratedDocument<Repair>;

export const RepairModel = model('RepairRequest', repairSchema);

export const needsApproval = (repair: RepairDocument) =>
  repair.status !== 'closed' && (repair.estimatedCost ?? 0) > repair.approvedCost;

/** Costs are between the landlord and their staff, so tenants do not get them. */
export function toRepairView(repair: RepairDocument, forStaff: boolean) {
  return {
    id: repair.id as string,
    propertyId: repair.propertyId.toString(),
    unitId: repair.unitId?.toString() ?? null,
    title: repair.title,
    description: repair.description,
    images: repair.images.map((image) => ({ key: image.key, caption: image.caption ?? null })),
    status: repair.status,
    reportedBy: repair.reportedByName,
    createdAt: repair.createdAt,
    resolution: repair.resolution ?? null,
    closedAt: repair.closedAt ?? null,
    ...(forStaff
      ? {
          costs: {
            estimated: repair.estimatedCost ?? null,
            approved: repair.approvedCost,
            approvedBy: repair.approvedByName ?? null,
            needsApproval: needsApproval(repair),
            final: repair.cost ?? null,
          },
        }
      : {}),
  };
}

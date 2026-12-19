import { ROLES } from '@myrentflow/shared';
import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';

/**
 * Links a user to an organization with one role and a scope:
 * - property_manager: every property of the organization
 * - landlord, caretaker: only the properties listed in `propertyIds`
 * - tenant, former_tenant: only one tenancy (`tenancyId`)
 *
 * One person can hold several memberships (a caretaker who also rents a flat
 * elsewhere); each request is evaluated against exactly one of them.
 */
const membershipSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    organizationId: { type: Types.ObjectId, ref: 'Organization', required: true },
    role: { type: String, enum: ROLES, required: true },
    propertyIds: { type: [Types.ObjectId], default: [] },
    tenancyId: { type: Types.ObjectId },
    status: { type: String, enum: ['active', 'ended'], default: 'active' },
    /** When a manager removed this person, and which manager. */
    endedAt: { type: Date },
    endedBy: { type: Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

membershipSchema.index({ userId: 1, status: 1 });
membershipSchema.index({ organizationId: 1 });

export type Membership = InferSchemaType<typeof membershipSchema>;
export type MembershipDocument = HydratedDocument<Membership>;

export const MembershipModel = model('Membership', membershipSchema);

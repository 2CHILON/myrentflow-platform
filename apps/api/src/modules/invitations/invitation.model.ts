import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';

const money = { type: Number, required: true, min: 0, validate: Number.isInteger };

export const INVITABLE_ROLES = ['tenant', 'caretaker', 'landlord', 'property_manager'] as const;

/**
 * An offer, sent to an email address, to join an organization with one role.
 *
 * There is no secret link: only someone signed in with a confirmed account for
 * that email can accept, so a forwarded email is useless to anyone else.
 */
const invitationSchema = new Schema(
  {
    organizationId: { type: Types.ObjectId, ref: 'Organization', required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    role: { type: String, enum: INVITABLE_ROLES, required: true },
    /** Properties the person will reach; for a tenant, the property of their unit. */
    propertyIds: { type: [Types.ObjectId], default: [] },
    /** Tenant invitations only: the unit and the terms on offer. */
    unitId: { type: Types.ObjectId, ref: 'Unit' },
    startDate: { type: Date },
    terms: {
      type: new Schema(
        { rentAmount: money, depositAmount: money, serviceCharge: money },
        { _id: false },
      ),
    },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'declined', 'cancelled', 'expired'],
      default: 'pending',
    },
    expiresAt: { type: Date, required: true },
    invitedBy: { type: Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);

invitationSchema.index({ email: 1, status: 1 });
invitationSchema.index({ organizationId: 1, status: 1 });
// A unit can only be on offer to one person at a time.
invitationSchema.index(
  { unitId: 1 },
  { unique: true, partialFilterExpression: { status: 'pending', role: 'tenant' } },
);

export type Invitation = InferSchemaType<typeof invitationSchema>;
export type InvitationDocument = HydratedDocument<Invitation>;

export const InvitationModel = model('Invitation', invitationSchema);

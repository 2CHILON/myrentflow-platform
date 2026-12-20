import { model, Schema, type InferSchemaType, type HydratedDocument } from 'mongoose';

/** Emails people may turn off. Anything else, such as a receipt, is always sent. */
export const EMAIL_TOPICS = [
  'rent_paid',
  'payments_to_confirm',
  'repairs',
  'move_outs',
  'calendar',
] as const;
export type EmailTopic = (typeof EMAIL_TOPICS)[number];

/** What records show instead of the name of someone who deleted their account. */
export const DELETED_NAME = 'Deleted user';

/**
 * A person's login identity. It belongs to the person, not to any landlord or
 * organization, and is never deleted automatically (see docs/architecture/multi-tenancy.md).
 * What they can see is decided by memberships. `deleted` keeps an empty record,
 * so that the bills and receipts pointing to it still work.
 */
const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, trim: true },
    emailVerified: { type: Boolean, default: false },
    mfaEnabled: { type: Boolean, default: true },
    status: { type: String, enum: ['active', 'deleted'], default: 'active' },
    /** Topics this person gets in the app only. */
    mutedEmails: { type: [{ type: String, enum: EMAIL_TOPICS }], default: [] },
    /** Sessions issued before this moment are invalid (set when the password or email changes). */
    passwordChangedAt: { type: Date },
  },
  { timestamps: true },
);

export type User = InferSchemaType<typeof userSchema>;
export type UserDocument = HydratedDocument<User>;

export const UserModel = model('User', userSchema);

/** The fields that are safe to send to the client. */
export function toPublicUser(user: UserDocument) {
  return {
    id: user.id as string,
    email: user.email,
    name: user.name,
    phone: user.phone ?? null,
    emailVerified: user.emailVerified,
  };
}

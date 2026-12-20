import { model, Schema, Types } from 'mongoose';

export const CODE_PURPOSES = [
  'verify_email',
  'mfa',
  'reset_password',
  'change_email',
  'delete_account',
] as const;
export type CodePurpose = (typeof CODE_PURPOSES)[number];

/**
 * One-time codes sent by email. Only a hash of the code is stored, so a database
 * leak does not reveal usable codes. MongoDB deletes expired documents itself
 * thanks to the TTL index on `expiresAt`.
 */
const authCodeSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    purpose: { type: String, enum: CODE_PURPOSES, required: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

authCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
authCodeSchema.index({ userId: 1, purpose: 1 });

export const AuthCodeModel = model('AuthCode', authCodeSchema);

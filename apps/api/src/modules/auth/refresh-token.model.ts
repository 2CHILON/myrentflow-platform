import { model, Schema, Types } from 'mongoose';

/**
 * Refresh tokens keep a user signed in for weeks without keeping a long-lived
 * access token in the browser. Each one is used exactly once: using it returns
 * a new one ("rotation"). All tokens descending from one login share a
 * `familyId`, so a whole login session can be revoked at once.
 *
 * Only a SHA-256 hash of the token is stored.
 */
const refreshTokenSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    familyId: { type: String, required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    /** Set when the token is used (rotated) or the session is logged out. */
    revokedAt: { type: Date },
    userAgent: { type: String, maxlength: 300 },
    ip: { type: String, maxlength: 64 },
  },
  { timestamps: true },
);

refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
refreshTokenSchema.index({ userId: 1 });
refreshTokenSchema.index({ familyId: 1 });

export const RefreshTokenModel = model('RefreshToken', refreshTokenSchema);

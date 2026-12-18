import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Types } from 'mongoose';
import { env } from '../../config/env.js';
import { AppError } from '../../errors/app-error.js';
import { logger } from '../../lib/logger.js';
import { UserModel } from '../users/user.model.js';
import { RefreshTokenModel } from './refresh-token.model.js';
import { signAccessToken } from './tokens.js';

export interface ClientInfo {
  userAgent?: string | undefined;
  ip?: string | undefined;
}

export interface Session {
  userId: string;
  accessToken: string;
  refreshToken: string;
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const sessionExpired = () => new AppError(401, 'SESSION_EXPIRED', 'Please log in again');

async function issueRefreshToken(
  userId: Types.ObjectId | string,
  familyId: string,
  client: ClientInfo,
) {
  const token = randomBytes(32).toString('base64url'); // 256 bits: impossible to guess
  await RefreshTokenModel.create({
    userId,
    familyId,
    tokenHash: hash(token),
    expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000),
    userAgent: client.userAgent?.slice(0, 300),
    ip: client.ip,
  });
  return token;
}

/** Starts a new login session (a new token family). */
export async function createSession(
  userId: Types.ObjectId | string,
  client: ClientInfo,
): Promise<Session> {
  const id = userId.toString();
  return {
    userId: id,
    accessToken: await signAccessToken(id),
    refreshToken: await issueRefreshToken(id, randomUUID(), client),
  };
}

/**
 * Exchanges a refresh token for a new access token and a new refresh token.
 *
 * Reuse detection: a refresh token that was already used should never come back.
 * If it does, either the user or an attacker holds a stolen copy, and we cannot
 * tell which, so the whole family is revoked and both must log in again.
 */
export async function rotateSession(token: string, client: ClientInfo): Promise<Session> {
  const record = await RefreshTokenModel.findOne({ tokenHash: hash(token) });
  if (!record) throw sessionExpired();

  if (record.revokedAt) {
    await revokeFamily(record.familyId);
    logger.warn({ userId: record.userId.toString() }, 'Refresh token reuse detected');
    throw sessionExpired();
  }

  if (record.expiresAt <= new Date()) throw sessionExpired();

  const user = await UserModel.findById(record.userId);
  const changedAt = user?.passwordChangedAt;
  if (!user || user.status !== 'active' || (changedAt && record.createdAt < changedAt)) {
    await revokeFamily(record.familyId);
    throw sessionExpired();
  }

  // Mark as used only if nobody used it in the meantime (two parallel refreshes).
  const claimed = await RefreshTokenModel.updateOne(
    { _id: record._id, revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date() } },
  );
  if (claimed.modifiedCount === 0) throw sessionExpired();

  const userId = user.id as string;
  return {
    userId,
    accessToken: await signAccessToken(userId),
    refreshToken: await issueRefreshToken(userId, record.familyId, client),
  };
}

export async function revokeFamily(familyId: string): Promise<void> {
  await RefreshTokenModel.updateMany(
    { familyId, revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date() } },
  );
}

/** Logout: ends the session this refresh token belongs to. Unknown tokens are ignored. */
export async function endSession(token: string): Promise<void> {
  const record = await RefreshTokenModel.findOne({ tokenHash: hash(token) });
  if (record) await revokeFamily(record.familyId);
}

/** Signs a user out everywhere (password change, account closure, moving out). */
export async function revokeAllSessions(userId: Types.ObjectId | string): Promise<void> {
  await RefreshTokenModel.updateMany(
    { userId, revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date() } },
  );
}

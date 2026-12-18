import { errors, jwtVerify, SignJWT } from 'jose';
import { env } from '../../config/env.js';
import { AppError } from '../../errors/app-error.js';

/**
 * Signed JSON Web Tokens (JWT). A JWT is a small JSON payload plus a signature
 * made with our secret: anyone can read it, but nobody can change it without
 * the signature breaking. The API can therefore trust a token without a
 * database lookup.
 *
 * Each kind of token has its own audience, so an MFA ticket can never be used
 * as an access token, and the other way round.
 */
const ISSUER = 'myrentflow';
const ACCESS_AUDIENCE = 'myrentflow:access';
const MFA_AUDIENCE = 'myrentflow:mfa';
const MFA_TICKET_TTL_MINUTES = 10;

const secret = new TextEncoder().encode(env.JWT_ACCESS_SECRET);

async function sign(userId: string, audience: string, ttlMinutes: number): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(`${ttlMinutes}m`)
    .sign(secret);
}

async function verify(token: string, audience: string) {
  try {
    const { payload } = await jwtVerify(token, secret, {
      issuer: ISSUER,
      audience,
      algorithms: ['HS256'], // never accept "none" or another algorithm
    });
    if (!payload.sub || payload.iat === undefined) throw new Error('incomplete token');
    return { userId: payload.sub, issuedAt: payload.iat };
  } catch (error) {
    if (error instanceof errors.JWTExpired) {
      throw new AppError(401, 'TOKEN_EXPIRED', 'Your session has expired');
    }
    throw AppError.unauthorized('Invalid token');
  }
}

/** Short-lived proof of identity sent with every API request. */
export function signAccessToken(userId: string) {
  return sign(userId, ACCESS_AUDIENCE, env.ACCESS_TOKEN_TTL_MINUTES);
}

export function verifyAccessToken(token: string) {
  return verify(token, ACCESS_AUDIENCE);
}

/** Proves the password step passed; exchanged for a session once the MFA code is correct. */
export function signMfaTicket(userId: string) {
  return sign(userId, MFA_AUDIENCE, MFA_TICKET_TTL_MINUTES);
}

export function verifyMfaTicket(ticket: string) {
  return verify(ticket, MFA_AUDIENCE);
}

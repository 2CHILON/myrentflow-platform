import type { Request, RequestHandler } from 'express';
import { AppError } from '../errors/app-error.js';
import { verifyAccessToken } from '../modules/auth/tokens.js';
import { UserModel } from '../modules/users/user.model.js';

/**
 * Requires a valid access token in the `Authorization: Bearer <token>` header.
 *
 * The signature proves the token is ours, but we still load the user, so that a
 * deleted account, or a token issued before a password change, is refused
 * immediately instead of when the token expires.
 */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const header = req.get('authorization') ?? '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) throw AppError.unauthorized();

  const { userId, issuedAt } = await verifyAccessToken(token);

  const user = await UserModel.findOne({ _id: userId, status: 'active' });
  if (!user) throw AppError.unauthorized('Invalid token');

  // JWT times are whole seconds, so a token from the same second as the change
  // is also refused (`<=`): safe side, since logging in again takes longer.
  const changedAt = user.passwordChangedAt
    ? Math.floor(user.passwordChangedAt.getTime() / 1000)
    : 0;
  if (changedAt > 0 && issuedAt <= changedAt)
    throw new AppError(401, 'SESSION_EXPIRED', 'Please log in again');

  req.auth = { userId };
  next();
};

/** The authenticated user's id. Only call in routes behind `authenticate`. */
export function currentUserId(req: Request): string {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth.userId;
}

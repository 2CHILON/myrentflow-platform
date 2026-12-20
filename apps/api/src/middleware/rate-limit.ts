import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import { AppError } from '../errors/app-error.js';
import { DatabaseStore } from './rate-limit-store.js';

/**
 * Limits how often one IP address can call sensitive endpoints, to slow down
 * password guessing and code guessing. The counters are in the database, because
 * several copies of the API may be running. `name` keeps the limits apart.
 */
function limiter(name: string, windowMinutes: number, limit: number) {
  return rateLimit({
    windowMs: windowMinutes * 60_000,
    limit,
    store: new DatabaseStore(`${name}:`),
    standardHeaders: 'draft-8', // sends RateLimit headers so clients know when to retry
    legacyHeaders: false,
    skip: () => env.NODE_ENV === 'test',
    handler: (_req, _res, next) => {
      next(new AppError(429, 'TOO_MANY_REQUESTS', 'Too many attempts, please try again later'));
    },
  });
}

/** Signup, login and password reset requests: 10 per 15 minutes per IP. */
export const authLimiter = limiter('auth', 15, 10);

/** Code submissions: 20 per 15 minutes per IP (each code also allows only 5 tries). */
export const codeLimiter = limiter('code', 15, 20);

/** Invitations: 60 per 15 minutes per IP, so nobody can use us to send bulk email. */
export const inviteLimiter = limiter('invite', 15, 60);

/** Repairs and comments: 60 per 15 minutes per IP, because each one emails people. */
export const messageLimiter = limiter('message', 15, 60);

/** Payment prompts: 30 per 15 minutes per IP, so nobody can flood a phone with them. */
export const paymentLimiter = limiter('payment', 15, 30);

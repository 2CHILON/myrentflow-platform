import type { CookieOptions, Request, Response } from 'express';
import { env } from '../../config/env.js';
import type { ClientInfo, Session } from './session.service.js';

export const REFRESH_COOKIE = 'mrf_refresh';

/**
 * The refresh token lives in a cookie that page JavaScript cannot read (httpOnly),
 * that only travels over HTTPS in production (secure), that the browser never
 * attaches to requests started by other sites (sameSite strict, which blocks
 * CSRF), and that is only sent to /auth routes (path).
 */
const refreshCookie: CookieOptions = {
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: 'strict',
  path: `${env.API_BASE_PATH}/auth`,
};

export const clientInfo = (req: Request): ClientInfo => ({
  userAgent: req.get('user-agent'),
  ip: req.ip,
});

export function sendSession(res: Response, session: Session) {
  res.cookie(REFRESH_COOKIE, session.refreshToken, {
    ...refreshCookie,
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 86_400_000,
  });
  res.json({
    accessToken: session.accessToken,
    tokenType: 'Bearer',
    expiresIn: env.ACCESS_TOKEN_TTL_MINUTES * 60,
  });
}

export const clearSessionCookie = (res: Response) => res.clearCookie(REFRESH_COOKIE, refreshCookie);

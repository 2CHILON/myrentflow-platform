import { Router, type CookieOptions, type Request, type Response } from 'express';
import { env } from '../../config/env.js';
import { authLimiter, codeLimiter } from '../../middleware/rate-limit.js';
import { validateBody } from '../../middleware/validate.js';
import * as auth from './auth.service.js';
import {
  emailOnlySchema,
  loginSchema,
  mfaVerifySchema,
  resetPasswordSchema,
  signupSchema,
  verifyEmailSchema,
} from './auth.schemas.js';
import { login, verifyMfa } from './login.service.js';
import { endSession, rotateSession, type ClientInfo, type Session } from './session.service.js';

/**
 * Account endpoints. Routes stay thin: validate input, call the service, reply.
 * Endpoints that could reveal whether an email is registered always answer
 * 202 Accepted with the same message.
 */
export const authRouter = Router();

const CHECK_EMAIL = { message: 'If the details are valid, we have sent you an email.' };

authRouter.post('/signup', authLimiter, validateBody(signupSchema), async (req, res) => {
  await auth.signup(req.body);
  res.status(202).json(CHECK_EMAIL);
});

authRouter.post('/verify-email', codeLimiter, validateBody(verifyEmailSchema), async (req, res) => {
  await auth.verifyEmail(req.body);
  res.json({ message: 'Email confirmed. You can now log in.' });
});

authRouter.post('/resend-code', authLimiter, validateBody(emailOnlySchema), async (req, res) => {
  await auth.resendVerification(req.body.email);
  res.status(202).json(CHECK_EMAIL);
});

authRouter.post(
  '/password/forgot',
  authLimiter,
  validateBody(emailOnlySchema),
  async (req, res) => {
    await auth.forgotPassword(req.body.email);
    res.status(202).json(CHECK_EMAIL);
  },
);

authRouter.post(
  '/password/reset',
  codeLimiter,
  validateBody(resetPasswordSchema),
  async (req, res) => {
    await auth.resetPassword(req.body);
    res.json({ message: 'Password changed. Please log in again.' });
  },
);

// ---------------------------------------------------------------------------
// Login and sessions
// ---------------------------------------------------------------------------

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
  path: '/auth',
};

const clientInfo = (req: Request): ClientInfo => ({
  userAgent: req.get('user-agent'),
  ip: req.ip,
});

function sendSession(res: Response, session: Session) {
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

authRouter.post('/login', authLimiter, validateBody(loginSchema), async (req, res) => {
  const result = await login(req.body, clientInfo(req));
  if (result.mfaRequired) {
    res.json({ mfaRequired: true, mfaTicket: result.mfaTicket });
  } else {
    sendSession(res, result);
  }
});

authRouter.post('/mfa/verify', codeLimiter, validateBody(mfaVerifySchema), async (req, res) => {
  sendSession(res, await verifyMfa(req.body, clientInfo(req)));
});

authRouter.post('/refresh', async (req, res) => {
  const token: unknown = req.cookies?.[REFRESH_COOKIE];
  if (typeof token !== 'string' || token.length === 0) {
    res.status(401).json({ error: { code: 'SESSION_EXPIRED', message: 'Please log in again' } });
    return;
  }
  try {
    sendSession(res, await rotateSession(token, clientInfo(req)));
  } catch (error) {
    res.clearCookie(REFRESH_COOKIE, refreshCookie);
    throw error;
  }
});

authRouter.post('/logout', async (req, res) => {
  const token: unknown = req.cookies?.[REFRESH_COOKIE];
  if (typeof token === 'string' && token.length > 0) await endSession(token);
  res.clearCookie(REFRESH_COOKIE, refreshCookie);
  res.status(204).end();
});

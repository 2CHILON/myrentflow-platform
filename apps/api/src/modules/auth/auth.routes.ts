import { Router } from 'express';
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
import { clearSessionCookie, clientInfo, REFRESH_COOKIE, sendSession } from './session-cookie.js';
import { endSession, rotateSession } from './session.service.js';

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
    clearSessionCookie(res);
    throw error;
  }
});

authRouter.post('/logout', async (req, res) => {
  const token: unknown = req.cookies?.[REFRESH_COOKIE];
  if (typeof token === 'string' && token.length > 0) await endSession(token);
  clearSessionCookie(res);
  res.status(204).end();
});

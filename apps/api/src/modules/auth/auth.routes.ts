import { Router } from 'express';
import { authLimiter, codeLimiter } from '../../middleware/rate-limit.js';
import { validateBody } from '../../middleware/validate.js';
import * as auth from './auth.service.js';
import {
  emailOnlySchema,
  resetPasswordSchema,
  signupSchema,
  verifyEmailSchema,
} from './auth.schemas.js';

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

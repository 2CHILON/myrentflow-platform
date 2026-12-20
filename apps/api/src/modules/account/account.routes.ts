import { Router } from 'express';
import { Types } from 'mongoose';
import { authenticate, currentUserId } from '../../middleware/authenticate.js';
import { authLimiter, codeLimiter } from '../../middleware/rate-limit.js';
import { validateBody } from '../../middleware/validate.js';
import { clearSessionCookie, clientInfo, sendSession } from '../auth/session-cookie.js';
import { confirmDeletion, listBlockers, startDeletion } from './account-deletion.service.js';
import {
  changeEmailSchema,
  confirmDeletionSchema,
  confirmEmailSchema,
  startDeletionSchema,
} from './account.schemas.js';
import { confirmEmailChange, startEmailChange } from './email-change.service.js';

/**
 * Mounted at /me/account. Always about the signed-in person themselves: there is
 * no way to name someone else, whatever role you have.
 */
export const accountRouter = Router();
accountRouter.use(authenticate);

accountRouter.post('/email', authLimiter, validateBody(changeEmailSchema), async (req, res) => {
  await startEmailChange(currentUserId(req), req.body);
  res.status(202).json({ message: 'If this address can be used, we have sent it a code.' });
});

accountRouter.post(
  '/email/confirm',
  codeLimiter,
  validateBody(confirmEmailSchema),
  async (req, res) => {
    sendSession(res, await confirmEmailChange(currentUserId(req), req.body, clientInfo(req)));
  },
);

accountRouter.get('/deletion', async (req, res) => {
  res.json({ blockers: await listBlockers(new Types.ObjectId(currentUserId(req))) });
});

accountRouter.post(
  '/deletion',
  authLimiter,
  validateBody(startDeletionSchema),
  async (req, res) => {
    await startDeletion(currentUserId(req), req.body.password);
    res.status(202).json({ message: 'We have sent you a code.' });
  },
);

accountRouter.post(
  '/deletion/confirm',
  codeLimiter,
  validateBody(confirmDeletionSchema),
  async (req, res) => {
    await confirmDeletion(currentUserId(req), req.body.code);
    clearSessionCookie(res);
    res.status(204).end();
  },
);

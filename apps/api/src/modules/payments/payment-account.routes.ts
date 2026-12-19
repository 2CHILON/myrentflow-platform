import { Router } from 'express';
import type { z } from 'zod';
import { authenticate } from '../../middleware/authenticate.js';
import { currentScope, requirePermission } from '../../middleware/authorize.js';
import { paymentLimiter } from '../../middleware/rate-limit.js';
import { pathParam, validateBody } from '../../middleware/validate.js';
import { saveAccountSchema, testAccountSchema } from './payment-account.schemas.js';
import * as service from './payment-account.service.js';

/** Where the rent goes: for owners and property managers only. */
export const paymentAccountRouter = Router();
paymentAccountRouter.use(authenticate, requirePermission('payment_account:manage'));

paymentAccountRouter.get('/', async (req, res) => {
  res.json({ accounts: await service.listAccounts(currentScope(req)) });
});

paymentAccountRouter.put('/', validateBody(saveAccountSchema), async (req, res) => {
  res.json({ account: await service.saveAccount(currentScope(req), req.body) });
});

paymentAccountRouter.delete('/:accountId', async (req, res) => {
  await service.removeAccount(currentScope(req), pathParam(req, 'accountId'));
  res.status(204).end();
});

paymentAccountRouter.post(
  '/:accountId/test',
  paymentLimiter,
  validateBody(testAccountSchema),
  async (req, res) => {
    const { phone } = req.body as z.infer<typeof testAccountSchema>;
    await service.startTest(currentScope(req), pathParam(req, 'accountId'), phone);
    res.status(202).json({ test: 'pending' });
  },
);

paymentAccountRouter.post('/:accountId/test/result', async (req, res) => {
  res.json(await service.finishTest(currentScope(req), pathParam(req, 'accountId')));
});

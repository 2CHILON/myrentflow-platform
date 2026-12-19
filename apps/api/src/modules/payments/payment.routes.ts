import { Router } from 'express';
import { isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate.js';
import { currentScope, requirePermission } from '../../middleware/authorize.js';
import { paymentLimiter } from '../../middleware/rate-limit.js';
import { pathParam, validateBody } from '../../middleware/validate.js';
import { toPaymentView } from './payment.model.js';
import { startPaymentSchema, stkCallbackSchema } from './payment.schemas.js';
import * as service from './payment.service.js';

/** Tenants pay and see their own payments; staff see those of their properties. */
export const paymentRouter = Router();
paymentRouter.use(authenticate);

paymentRouter.post(
  '/',
  paymentLimiter,
  requirePermission('payment:create'),
  validateBody(startPaymentSchema),
  async (req, res) => {
    const payment = await service.startPayment(currentScope(req), req.body);
    res.status(202).json({ payment: toPaymentView(payment) }); // 202: accepted, not paid yet
  },
);

const listQuerySchema = z.object({
  propertyId: z
    .string()
    .refine((value) => isValidObjectId(value), 'Invalid id')
    .optional(),
});

paymentRouter.get('/', requirePermission('payment:read'), async (req, res) => {
  const { propertyId } = listQuerySchema.parse(req.query);
  res.json({ payments: await service.listPayments(currentScope(req), propertyId) });
});

paymentRouter.get('/:paymentId', requirePermission('payment:read'), async (req, res) => {
  res.json({ payment: await service.getPayment(currentScope(req), pathParam(req, 'paymentId')) });
});

/** Called by Safaricom, not by a signed-in user; the secret in the address is the key. */
export const mpesaCallbackRouter = Router();
mpesaCallbackRouter.post('/:paymentId/:token', async (req, res) => {
  await service.handleCallback(
    pathParam(req, 'paymentId'),
    pathParam(req, 'token'),
    stkCallbackSchema.parse(req.body),
  );
  res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
});

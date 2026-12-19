import { Router } from 'express';
import { isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate.js';
import { currentScope, requirePermission } from '../../middleware/authorize.js';
import { paymentLimiter } from '../../middleware/rate-limit.js';
import { pathParam, validateBody } from '../../middleware/validate.js';
import * as manual from './manual-payment.service.js';
import { toPaymentView } from './payment.model.js';
import {
  reasonSchema,
  recordPaymentSchema,
  reportPaymentSchema,
  startPaymentSchema,
  stkCallbackSchema,
} from './payment.schemas.js';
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

paymentRouter.get('/options', requirePermission('payment:create'), async (req, res) => {
  res.json(await service.getPaymentOptions(currentScope(req)));
});

// Payments made without our prompt: the tenant reports, staff decide.
paymentRouter.post(
  '/reports',
  paymentLimiter,
  requirePermission('payment:create'),
  validateBody(reportPaymentSchema),
  async (req, res) => {
    res.status(201).json({ payment: await manual.reportPayment(currentScope(req), req.body) });
  },
);

paymentRouter.post(
  '/records',
  requirePermission('payment:confirm'),
  validateBody(recordPaymentSchema),
  async (req, res) => {
    res.status(201).json({ payment: await manual.recordPayment(currentScope(req), req.body) });
  },
);

paymentRouter.post(
  '/:paymentId/confirm',
  requirePermission('payment:confirm'),
  async (req, res) => {
    const id = pathParam(req, 'paymentId');
    res.json({ payment: await manual.confirmReport(currentScope(req), id) });
  },
);

paymentRouter.post(
  '/:paymentId/reject',
  requirePermission('payment:confirm'),
  validateBody(reasonSchema),
  async (req, res) => {
    const { reason } = req.body as z.infer<typeof reasonSchema>;
    const id = pathParam(req, 'paymentId');
    res.json({ payment: await manual.rejectReport(currentScope(req), id, reason) });
  },
);

paymentRouter.post(
  '/:paymentId/reverse',
  requirePermission('payment:confirm'),
  validateBody(reasonSchema),
  async (req, res) => {
    const { reason } = req.body as z.infer<typeof reasonSchema>;
    const id = pathParam(req, 'paymentId');
    res.status(201).json({ payment: await manual.reversePayment(currentScope(req), id, reason) });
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

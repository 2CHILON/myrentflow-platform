import { Router } from 'express';
import type { z } from 'zod';
import { authenticate } from '../../middleware/authenticate.js';
import { currentScope, requirePermission } from '../../middleware/authorize.js';
import { messageLimiter } from '../../middleware/rate-limit.js';
import { pathParam, validateBody } from '../../middleware/validate.js';
import {
  cancelSchema,
  completeSchema,
  deductionsSchema,
  endTenancySchema,
  giveNoticeSchema,
  listMoveOutsSchema,
  refundToSchema,
} from './move-out.schemas.js';
import * as service from './move-out.service.js';
import { completeMoveOut, setDeductions } from './refund.service.js';

/** From giving notice to the deposit refund. */
export const moveOutRouter = Router();
moveOutRouter.use(authenticate);

moveOutRouter.get('/', requirePermission('moveout:read'), async (req, res) => {
  const query = listMoveOutsSchema.parse(req.query);
  res.json({ moveOuts: await service.listMoveOuts(currentScope(req), query) });
});

moveOutRouter.get('/:moveOutId', requirePermission('moveout:read'), async (req, res) => {
  res.json({ moveOut: await service.getMoveOut(currentScope(req), pathParam(req, 'moveOutId')) });
});

// The tenant's side
moveOutRouter.post(
  '/',
  messageLimiter,
  requirePermission('moveout:request'),
  validateBody(giveNoticeSchema),
  async (req, res) => {
    res.status(201).json({ moveOut: await service.giveNotice(currentScope(req), req.body) });
  },
);

moveOutRouter.post(
  '/:moveOutId/withdraw',
  requirePermission('moveout:request'),
  async (req, res) => {
    const id = pathParam(req, 'moveOutId');
    res.json({ moveOut: await service.withdraw(currentScope(req), id) });
  },
);

moveOutRouter.put(
  '/:moveOutId/refund-to',
  messageLimiter,
  requirePermission('moveout:refund_details'),
  validateBody(refundToSchema),
  async (req, res) => {
    const id = pathParam(req, 'moveOutId');
    res.json({ moveOut: await service.changeRefundTo(currentScope(req), id, req.body) });
  },
);

// The landlord's side
moveOutRouter.post(
  '/by-staff',
  requirePermission('account:close'),
  validateBody(endTenancySchema),
  async (req, res) => {
    res.status(201).json({ moveOut: await service.endTenancy(currentScope(req), req.body) });
  },
);

moveOutRouter.post(
  '/:moveOutId/approve',
  requirePermission('moveout:approve'),
  async (req, res) => {
    const id = pathParam(req, 'moveOutId');
    res.json({ moveOut: await service.approveEarly(currentScope(req), id) });
  },
);

moveOutRouter.post(
  '/:moveOutId/cancel',
  requirePermission('moveout:approve'),
  validateBody(cancelSchema),
  async (req, res) => {
    const { reason } = req.body as z.infer<typeof cancelSchema>;
    const id = pathParam(req, 'moveOutId');
    res.json({ moveOut: await service.cancelByStaff(currentScope(req), id, reason) });
  },
);

moveOutRouter.put(
  '/:moveOutId/deductions',
  requirePermission('moveout:approve'),
  validateBody(deductionsSchema),
  async (req, res) => {
    const id = pathParam(req, 'moveOutId');
    res.json({ moveOut: await setDeductions(currentScope(req), id, req.body) });
  },
);

moveOutRouter.post(
  '/:moveOutId/complete',
  requirePermission('moveout:approve'),
  validateBody(completeSchema),
  async (req, res) => {
    const id = pathParam(req, 'moveOutId');
    res.json({ moveOut: await completeMoveOut(currentScope(req), id, req.body) });
  },
);

import { Router } from 'express';
import type { z } from 'zod';
import { authenticate } from '../../middleware/authenticate.js';
import { currentScope, requirePermission } from '../../middleware/authorize.js';
import { messageLimiter } from '../../middleware/rate-limit.js';
import { pathParam, validateBody } from '../../middleware/validate.js';
import { keepPhotoSchema } from '../photos/photos.js';
import {
  approveSchema,
  closeSchema,
  commentSchema,
  createRepairSchema,
  estimateSchema,
  listRepairsSchema,
} from './repair.schemas.js';
import * as service from './repair.service.js';

/** Tenants report and comment; staff approve, fix and close. */
export const repairRouter = Router();
repairRouter.use(authenticate);

repairRouter.get('/', requirePermission('repair:read'), async (req, res) => {
  const query = listRepairsSchema.parse(req.query);
  res.json({ repairs: await service.listRepairs(currentScope(req), query) });
});

repairRouter.post(
  '/',
  messageLimiter,
  requirePermission('repair:create'),
  validateBody(createRepairSchema),
  async (req, res) => {
    res.status(201).json({ repair: await service.createRepair(currentScope(req), req.body) });
  },
);

repairRouter.get('/:repairId', requirePermission('repair:read'), async (req, res) => {
  res.json({ repair: await service.getRepair(currentScope(req), pathParam(req, 'repairId')) });
});

repairRouter.delete('/:repairId', requirePermission('repair:delete'), async (req, res) => {
  await service.deleteRepair(currentScope(req), pathParam(req, 'repairId'));
  res.status(204).end();
});

repairRouter.post(
  '/:repairId/comments',
  messageLimiter,
  requirePermission('repair:comment'),
  validateBody(commentSchema),
  async (req, res) => {
    const { body } = req.body as z.infer<typeof commentSchema>;
    const id = pathParam(req, 'repairId');
    res.status(201).json({ comment: await service.addComment(currentScope(req), id, body) });
  },
);

repairRouter.put(
  '/:repairId/estimate',
  requirePermission('repair:update'),
  validateBody(estimateSchema),
  async (req, res) => {
    const { estimatedCost } = req.body as z.infer<typeof estimateSchema>;
    const id = pathParam(req, 'repairId');
    res.json({ repair: await service.setEstimate(currentScope(req), id, estimatedCost) });
  },
);

repairRouter.post(
  '/:repairId/approve',
  requirePermission('repair:approve'),
  validateBody(approveSchema),
  async (req, res) => {
    const { amount } = req.body as z.infer<typeof approveSchema>;
    const id = pathParam(req, 'repairId');
    res.json({ repair: await service.approveRepair(currentScope(req), id, amount) });
  },
);

repairRouter.post('/:repairId/start', requirePermission('repair:update'), async (req, res) => {
  res.json({ repair: await service.startRepair(currentScope(req), pathParam(req, 'repairId')) });
});

repairRouter.post(
  '/:repairId/close',
  requirePermission('repair:update'),
  validateBody(closeSchema),
  async (req, res) => {
    const id = pathParam(req, 'repairId');
    res.json({ repair: await service.closeRepair(currentScope(req), id, req.body) });
  },
);

// Photos: first ask for an upload, then send the photo to S3, then keep it.
repairRouter.post(
  '/:repairId/photos/uploads',
  messageLimiter,
  requirePermission('repair:read'),
  async (req, res) => {
    const id = pathParam(req, 'repairId');
    res.status(201).json(await service.startRepairUpload(currentScope(req), id));
  },
);

repairRouter.post(
  '/:repairId/photos',
  requirePermission('repair:read'),
  validateBody(keepPhotoSchema),
  async (req, res) => {
    const id = pathParam(req, 'repairId');
    res.status(201).json({ photo: await service.keepRepairPhoto(currentScope(req), id, req.body) });
  },
);

repairRouter.delete(
  '/:repairId/photos/:photoId',
  requirePermission('repair:read'),
  async (req, res) => {
    const [id, photoId] = [pathParam(req, 'repairId'), pathParam(req, 'photoId')];
    await service.deleteRepairPhoto(currentScope(req), id, photoId);
    res.status(204).end();
  },
);

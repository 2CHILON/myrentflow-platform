import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate.js';
import { currentScope, requirePermission } from '../../middleware/authorize.js';
import { getOccupancy } from './stats.service.js';

/** Query values arrive as text, so `months` is converted to a number first. */
const occupancyQuerySchema = z.object({
  propertyId: z.string().optional(),
  months: z.coerce.number().int().min(1).max(36).default(12),
});

export const statsRouter = Router();
statsRouter.use(authenticate);

statsRouter.get('/occupancy', requirePermission('stats:occupancy'), async (req, res) => {
  res.json(await getOccupancy(currentScope(req), occupancyQuerySchema.parse(req.query)));
});

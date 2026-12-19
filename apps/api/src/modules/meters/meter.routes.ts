import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate.js';
import { currentScope, requirePermission } from '../../middleware/authorize.js';
import { pathParam, validateBody } from '../../middleware/validate.js';
import { recordReadingSchema, voidReadingSchema } from './meter.schemas.js';
import * as service from './meter.service.js';

/** The tenant's own meters, mounted at /me/meters. They are part of their bills. */
export const myMetersRouter = Router();
myMetersRouter.get('/', authenticate, requirePermission('charge:read'), async (req, res) => {
  res.json(await service.getMyMeters(currentScope(req)));
});

/** For staff, within the properties they look after. */
export const meterRouter = Router();
meterRouter.use(authenticate);

const metersQuerySchema = z.object({ propertyId: z.string() });

meterRouter.get('/', requirePermission('meter:read'), async (req, res) => {
  const { propertyId } = metersQuerySchema.parse(req.query);
  res.json(await service.getMeters(currentScope(req), propertyId));
});

meterRouter.get('/:unitId/readings', requirePermission('meter:read'), async (req, res) => {
  res.json({ readings: await service.listReadings(currentScope(req), pathParam(req, 'unitId')) });
});

meterRouter.post(
  '/:unitId/readings',
  requirePermission('meter:record'),
  validateBody(recordReadingSchema),
  async (req, res) => {
    const reading = await service.recordReading(
      currentScope(req),
      pathParam(req, 'unitId'),
      req.body,
    );
    res.status(201).json({ reading });
  },
);

meterRouter.post(
  '/readings/:readingId/void',
  requirePermission('meter:record'),
  validateBody(voidReadingSchema),
  async (req, res) => {
    const { reason } = req.body as z.infer<typeof voidReadingSchema>;
    const id = pathParam(req, 'readingId');
    res.json({ reading: await service.voidReading(currentScope(req), id, reason) });
  },
);

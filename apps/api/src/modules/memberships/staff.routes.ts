import { Router } from 'express';
import { isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate.js';
import { currentScope, requirePermission } from '../../middleware/authorize.js';
import { pathParam, validateBody } from '../../middleware/validate.js';
import * as service from './staff.service.js';

/** The people who already joined. New ones are invited, see invitation.routes.ts. */
export const staffRouter = Router();
staffRouter.use(authenticate, requirePermission('membership:manage'));

const propertiesSchema = z.strictObject({
  propertyIds: z
    .array(z.string().refine((value) => isValidObjectId(value), 'Invalid id'))
    .min(1, 'Choose at least one property')
    .max(200),
});

staffRouter.get('/', async (req, res) => {
  res.json({ staff: await service.listStaff(currentScope(req)) });
});

staffRouter.put('/:membershipId/properties', validateBody(propertiesSchema), async (req, res) => {
  const { propertyIds } = req.body as z.infer<typeof propertiesSchema>;
  const id = pathParam(req, 'membershipId');
  res.json({ member: await service.setProperties(currentScope(req), id, propertyIds) });
});

staffRouter.delete('/:membershipId', async (req, res) => {
  await service.removeStaff(currentScope(req), pathParam(req, 'membershipId'));
  res.status(204).end();
});

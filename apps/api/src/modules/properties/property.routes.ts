import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { currentScope, requirePermission } from '../../middleware/authorize.js';
import { pathParam, validateBody } from '../../middleware/validate.js';
import {
  createPropertySchema,
  createUnitSchema,
  updatePropertySchema,
  updateUnitSchema,
} from './property.schemas.js';
import * as service from './property.service.js';

/**
 * Properties and their units. Reading needs `property:read` (caretakers,
 * landlords and managers, each within their scope); changing needs
 * `property:manage` (organization owners and property managers).
 */
export const propertyRouter = Router();
propertyRouter.use(authenticate);

propertyRouter.post(
  '/',
  requirePermission('property:manage'),
  validateBody(createPropertySchema),
  async (req, res) => {
    const { property, unitCount } = await service.createProperty(currentScope(req), req.body);
    res.status(201).json({ property: service.toPropertyView(property), unitCount });
  },
);

propertyRouter.get('/', requirePermission('property:read'), async (req, res) => {
  const list = await service.listProperties(currentScope(req));
  res.json({ properties: list.map(service.toPropertyView) });
});

propertyRouter.get('/:propertyId', requirePermission('property:read'), async (req, res) => {
  const property = await service.getProperty(currentScope(req), pathParam(req, 'propertyId'));
  res.json({ property: service.toPropertyView(property) });
});

propertyRouter.patch(
  '/:propertyId',
  requirePermission('property:manage'),
  validateBody(updatePropertySchema),
  async (req, res) => {
    const property = await service.updateProperty(
      currentScope(req),
      pathParam(req, 'propertyId'),
      req.body,
    );
    res.json({ property: service.toPropertyView(property) });
  },
);

propertyRouter.get('/:propertyId/units', requirePermission('property:read'), async (req, res) => {
  res.json({ units: await service.listUnits(currentScope(req), pathParam(req, 'propertyId')) });
});

propertyRouter.post(
  '/:propertyId/units',
  requirePermission('property:manage'),
  validateBody(createUnitSchema),
  async (req, res) => {
    const unit = await service.addUnit(currentScope(req), pathParam(req, 'propertyId'), req.body);
    res.status(201).json({ unit });
  },
);

export const unitRouter = Router();
unitRouter.use(authenticate);

unitRouter.patch(
  '/:unitId',
  requirePermission('property:manage'),
  validateBody(updateUnitSchema),
  async (req, res) => {
    res.json({
      unit: await service.updateUnit(currentScope(req), pathParam(req, 'unitId'), req.body),
    });
  },
);

unitRouter.delete('/:unitId', requirePermission('property:manage'), async (req, res) => {
  await service.deleteUnit(currentScope(req), pathParam(req, 'unitId'));
  res.status(204).end();
});

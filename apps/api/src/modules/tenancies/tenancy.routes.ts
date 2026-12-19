import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { currentScope, requirePermission } from '../../middleware/authorize.js';
import { pathParam, validateBody } from '../../middleware/validate.js';
import { getBills } from '../billing/billing.service.js';
import { updateTermsSchema } from './tenancy.schemas.js';
import * as service from './tenancy.service.js';

export const tenancyRouter = Router();
tenancyRouter.use(authenticate);

tenancyRouter.get('/', requirePermission('tenancy:read'), async (req, res) => {
  res.json({ tenancies: await service.listTenancies(currentScope(req)) });
});

tenancyRouter.patch(
  '/:tenancyId/terms',
  requirePermission('lease_terms:manage'),
  validateBody(updateTermsSchema),
  async (req, res) => {
    const tenancy = await service.updateTerms(
      currentScope(req),
      pathParam(req, 'tenancyId'),
      req.body,
    );
    res.json({ tenancy: service.toTenancyView(tenancy) });
  },
);

tenancyRouter.get('/:tenancyId/bills', requirePermission('charge:read'), async (req, res) => {
  res.json(await getBills(currentScope(req), pathParam(req, 'tenancyId')));
});

/** The tenant's own home, mounted at /me/home. */
export const myHomeRouter = Router();
myHomeRouter.get('/', authenticate, requirePermission('tenancy:read'), async (req, res) => {
  res.json(await service.getMyHome(currentScope(req)));
});

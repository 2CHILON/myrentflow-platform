import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate.js';
import { currentScope, requirePermission } from '../../middleware/authorize.js';
import { getMyBills, listBalances } from './billing.service.js';

/** The tenant's own bills, mounted at /me/bills. */
export const myBillsRouter = Router();
myBillsRouter.get('/', authenticate, requirePermission('charge:read'), async (req, res) => {
  res.json(await getMyBills(currentScope(req)));
});

const balancesQuerySchema = z.object({ propertyId: z.string().optional() });

/** Who owes what, within the caller's reach. */
export const balanceRouter = Router();
balanceRouter.get('/', authenticate, requirePermission('charge:read'), async (req, res) => {
  const { propertyId } = balancesQuerySchema.parse(req.query);
  res.json(await listBalances(currentScope(req), propertyId));
});

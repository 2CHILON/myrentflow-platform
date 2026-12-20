import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate.js';
import { currentScope, requirePermission } from '../../middleware/authorize.js';
import { toPeriod } from '../billing/bill-calculator.js';
import { getReceivedReport } from './received-report.service.js';
import { getRefundReport } from './refund-report.service.js';
import { getRepairReport } from './repair-report.service.js';
import { getRentReport } from './rent-report.service.js';

const reportQuerySchema = z.object({
  period: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a month such as 2027-01')
    .optional(),
});

const day = z.iso.date('Use a date such as 2027-01-31');
const receivedQuerySchema = z.object({ from: day, to: day }).refine(({ from, to }) => from <= to, {
  path: ['to'],
  message: 'The last day is before the first day',
});

/** Reports for landlords (their properties) and property managers (all of them). */
export const reportRouter = Router();
reportRouter.use(authenticate);

reportRouter.get('/rent', requirePermission('report:rent'), async (req, res) => {
  const { period = toPeriod(new Date()) } = reportQuerySchema.parse(req.query);
  res.json(await getRentReport(currentScope(req), period));
});

reportRouter.get('/received', requirePermission('report:rent'), async (req, res) => {
  const { from, to } = receivedQuerySchema.parse(req.query);
  res.json(await getReceivedReport(currentScope(req), from, to));
});

reportRouter.get('/repairs', requirePermission('report:repair_costs'), async (req, res) => {
  const { period } = reportQuerySchema.parse(req.query); // left out: since the beginning
  res.json(await getRepairReport(currentScope(req), period));
});

reportRouter.get('/refunds', requirePermission('moveout:approve'), async (req, res) => {
  const { period } = reportQuerySchema.parse(req.query); // left out: since the beginning
  res.json(await getRefundReport(currentScope(req), period));
});

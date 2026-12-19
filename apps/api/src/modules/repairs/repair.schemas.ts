import { isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { REPAIR_STATUSES } from './repair.model.js';

const id = z.string().refine((value) => isValidObjectId(value), 'Invalid id');
const amount = z.number().int('Use whole amounts').min(0).max(100_000_000);

export const createRepairSchema = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(3).max(2000),
  /** Staff say where: a unit, or only the property for a shared area. Tenants leave both out. */
  unitId: id.optional(),
  propertyId: id.optional(),
});
export type CreateRepairInput = z.infer<typeof createRepairSchema>;

export const commentSchema = z.object({ body: z.string().trim().min(1).max(2000) });

export const estimateSchema = z.object({ estimatedCost: amount });

/** The amount the approver saw, so an estimate changed in between is not approved unseen. */
export const approveSchema = z.object({ amount: amount.min(1) });

export const closeSchema = z.object({
  cost: amount,
  resolution: z.string().trim().min(1).max(2000).optional(),
});
export type CloseRepairInput = z.infer<typeof closeSchema>;

export const listRepairsSchema = z.object({
  propertyId: id.optional(),
  status: z.enum(REPAIR_STATUSES).optional(),
});
export type ListRepairsQuery = z.infer<typeof listRepairsSchema>;

import { isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { kenyanPhone } from './payment.schemas.js';

const businessNumber = z
  .string()
  .trim()
  .regex(/^\d{5,8}$/, 'Enter the number, digits only');
const key = z.string().trim().min(1).max(500);

export const saveAccountSchema = z
  .object({
    /** Left out: the default for every property without an account of its own. */
    propertyId: z
      .string()
      .refine((value) => isValidObjectId(value), 'Invalid id')
      .optional(),
    kind: z.enum(['till', 'paybill']),
    number: businessNumber,
    storeNumber: businessNumber.optional(),
    /** Left out: tenants pay the number themselves and staff record it. */
    keys: z.object({ consumerKey: key, consumerSecret: key, passkey: key }).optional(),
  })
  .refine((input) => input.kind !== 'till' || !input.keys || input.storeNumber, {
    path: ['storeNumber'],
    message: 'A Till needs its store number for automatic payments',
  });
export type SaveAccountInput = z.infer<typeof saveAccountSchema>;

export const testAccountSchema = z.object({ phone: kenyanPhone });

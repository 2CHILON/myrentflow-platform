import { z } from 'zod';

const amount = z.number().int('Use whole amounts').min(0).max(100_000_000);

export const updateTermsSchema = z
  .object({ rentAmount: amount, depositAmount: amount, serviceCharge: amount })
  .partial()
  .refine((terms) => Object.keys(terms).length > 0, 'Give at least one amount to change');

export type UpdateTermsInput = z.infer<typeof updateTermsSchema>;

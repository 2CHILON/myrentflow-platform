import { z } from 'zod';

const amount = z.number().int('Use whole amounts').min(0).max(100_000_000);

export const updateTermsSchema = z
  .object({
    rentAmount: amount,
    depositAmount: amount,
    serviceCharge: amount,
    rentDueDay: z.number().int().min(1).max(28, 'Choose a day from 1 to 28'),
  })
  .partial()
  .refine((terms) => Object.keys(terms).length > 0, 'Give at least one thing to change');

export type UpdateTermsInput = z.infer<typeof updateTermsSchema>;

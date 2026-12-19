import { isValidObjectId } from 'mongoose';
import { z } from 'zod';

/** Accepts 0712..., 0112..., +254712... and 254712...; stores 254XXXXXXXXX. */
export const kenyanPhone = z
  .string()
  .transform((value) => value.replace(/[\s-]/g, '').replace(/^(\+?254|0)/, '254'))
  .pipe(z.string().regex(/^254[17]\d{8}$/, 'Enter a Kenyan mobile number, e.g. 0712345678'));

export const startPaymentSchema = z.object({
  /** Left out: the phone number on the tenant's profile. */
  phone: kenyanPhone.optional(),
  /** Left out: everything owed now. 250,000 is M-Pesa's limit for one payment. */
  amount: z.number().int('Use whole amounts').min(1).max(250_000).optional(),
});
export type StartPaymentInput = z.infer<typeof startPaymentSchema>;

/** "I've paid": a payment made to the Till or Paybill without our prompt. */
export const reportPaymentSchema = z.object({
  mpesaCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{10}$/, 'Enter the 10-character code from the M-Pesa message'),
  amount: z.number().int('Use whole amounts').min(1).max(250_000),
  /** Left out: today. */
  paidOn: z.iso.date('Use a date such as 2027-01-31').optional(),
});
export type ReportPaymentInput = z.infer<typeof reportPaymentSchema>;

export const recordPaymentSchema = reportPaymentSchema.extend({
  tenancyId: z.string().refine((value) => isValidObjectId(value), 'Invalid id'),
});
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;

export const reasonSchema = z.object({
  reason: z.string().trim().min(3, 'Give a reason').max(200),
});

/** The parts we use of the confirmation Safaricom posts to us. */
export const stkCallbackSchema = z.object({
  Body: z.object({
    stkCallback: z.object({
      CheckoutRequestID: z.string(),
      ResultCode: z.coerce.number(),
      CallbackMetadata: z
        .object({
          Item: z.array(
            z.object({ Name: z.string(), Value: z.union([z.string(), z.number()]).optional() }),
          ),
        })
        .optional(),
    }),
  }),
});
export type StkCallback = z.infer<typeof stkCallbackSchema>;

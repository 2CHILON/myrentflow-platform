import { isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { kenyanPhone } from '../payments/payment.schemas.js';
import { MOVE_OUT_STATUSES } from './move-out.model.js';

const id = z.string().refine((value) => isValidObjectId(value), 'Invalid id');
const date = z.iso.date('Use a date such as 2027-01-31');
const amount = z.number().int('Use whole amounts').min(0).max(100_000_000);
const line = z.string().trim().min(2).max(80);

export const refundToSchema = z.discriminatedUnion('method', [
  z.object({ method: z.literal('mpesa'), phone: kenyanPhone }),
  z.object({
    method: z.literal('bank'),
    bankName: line,
    accountName: line,
    accountNumber: z
      .string()
      .trim()
      .regex(/^[0-9A-Za-z-]{4,34}$/, 'Enter the account number'),
  }),
]);
export type RefundTo = z.infer<typeof refundToSchema>;

export const giveNoticeSchema = z.object({
  moveOutDate: date,
  reason: z.string().trim().max(500).optional(),
  /** Left out: M-Pesa, to the phone number on the tenant's profile. */
  refundTo: refundToSchema.optional(),
});
export type GiveNoticeInput = z.infer<typeof giveNoticeSchema>;

export const endTenancySchema = z.object({
  tenancyId: id,
  moveOutDate: date,
  reason: z.string().trim().min(3, 'Give a reason').max(500),
});
export type EndTenancyInput = z.infer<typeof endTenancySchema>;

export const cancelSchema = z.object({
  reason: z.string().trim().min(3, 'Give a reason').max(200),
});

/** The whole list every time, so removing a line is sending the list without it. */
export const deductionsSchema = z.object({
  deductions: z
    .array(z.object({ reason: z.string().trim().min(3).max(200), amount: amount.min(1) }))
    .max(50),
  /** Only for deposits paid before MyRentFlow: what was really paid. */
  depositHeld: amount.optional(),
});
export type DeductionsInput = z.infer<typeof deductionsSchema>;

export const completeSchema = z
  .object({
    /** What was sent; it must be exactly the refund in the breakdown. */
    amount,
    method: z.enum(['mpesa', 'bank']).optional(),
    transactionCode: z.string().trim().toUpperCase().min(4).max(40).optional(),
    /** Left out: today. */
    paidOn: date.optional(),
  })
  .refine((input) => input.amount === 0 || (input.method && input.transactionCode), {
    path: ['transactionCode'],
    message: 'Enter how the refund was paid and its transaction code',
  })
  .refine(
    ({ method, transactionCode }) =>
      method !== 'mpesa' || !transactionCode || /^[A-Z0-9]{10}$/.test(transactionCode),
    { path: ['transactionCode'], message: 'Enter the 10-character code from the M-Pesa message' },
  );
export type CompleteInput = z.infer<typeof completeSchema>;

export const listMoveOutsSchema = z.object({
  propertyId: id.optional(),
  status: z.enum(MOVE_OUT_STATUSES).optional(),
});
export type ListMoveOutsQuery = z.infer<typeof listMoveOutsSchema>;

import { isValidObjectId } from 'mongoose';
import { z } from 'zod';

const email = z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address'));
const id = z.string().refine((value) => isValidObjectId(value), 'Invalid id');
const amount = z.number().int('Use whole amounts').min(0).max(100_000_000);

/** Amounts left out are copied from the unit (its own amount or the property default). */
export const inviteTenantSchema = z.object({
  email,
  unitId: id,
  startDate: z.iso.date('Use a date such as 2027-01-31'),
  rentAmount: amount.optional(),
  depositAmount: amount.optional(),
  serviceCharge: amount.optional(),
  /** Left out: the day of the month of the start date, or the 28th after it. */
  rentDueDay: z.number().int().min(1).max(28, 'Choose a day from 1 to 28').optional(),
  /** Paid once, with the first payment, such as a key fee. */
  fees: z
    .array(
      z.object({
        label: z.string().trim().min(1, 'Name the fee').max(60),
        amount: amount.min(1, 'A fee needs an amount'),
      }),
    )
    .max(10)
    .optional(),
});

export const inviteStaffSchema = z.discriminatedUnion('role', [
  z.object({
    email,
    role: z.enum(['caretaker', 'landlord']),
    propertyIds: z.array(id).min(1, 'Choose at least one property').max(200),
  }),
  z.object({ email, role: z.literal('property_manager') }),
]);

export type InviteTenantInput = z.infer<typeof inviteTenantSchema>;
export type InviteStaffInput = z.infer<typeof inviteStaffSchema>;

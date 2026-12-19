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

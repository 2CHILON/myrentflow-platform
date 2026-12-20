import { isValidObjectId } from 'mongoose';
import { z } from 'zod';

/** Query values arrive as text, so `limit` is converted to a number first. */
export const listNotificationsSchema = z.object({
  before: z
    .string()
    .refine((value) => isValidObjectId(value), 'Invalid id')
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type ListNotificationsQuery = z.infer<typeof listNotificationsSchema>;

/** One switch per topic in EMAIL_TOPICS. Unknown names are refused, not ignored. */
export const emailSettingsSchema = z
  .strictObject({
    rent_paid: z.boolean(),
    payments_to_confirm: z.boolean(),
    repairs: z.boolean(),
    move_outs: z.boolean(),
    calendar: z.boolean(),
  })
  .partial();
export type EmailSettings = z.infer<typeof emailSettingsSchema>;

import { z } from 'zod';
import { METER_TYPES } from './reading.model.js';

export const recordReadingSchema = z.object({
  type: z.enum(METER_TYPES),
  value: z.number().min(0).max(99_999_999).multipleOf(0.01, 'Use at most 2 decimals'),
  /** Left out: today. */
  readAt: z.iso.date('Use a date such as 2027-01-31').optional(),
  /** A new meter starts again from a low number. */
  meterReplaced: z.boolean().default(false),
});

export const voidReadingSchema = z.object({
  reason: z.string().trim().min(3, 'Say why the reading is wrong').max(200),
});

export type RecordReadingInput = z.infer<typeof recordReadingSchema>;

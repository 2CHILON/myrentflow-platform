import { z } from 'zod';

const day = z.iso.date('Use a date such as 2027-01-31');
const DAY = 24 * 60 * 60 * 1000;
const MOST_DAYS = 100;

/** A month on the screen is at most 6 weeks; more than this is not a calendar page. */
export const listNotesSchema = z
  .object({ from: day, to: day })
  .refine(({ from, to }) => from <= to, {
    path: ['to'],
    message: 'The last day is before the first day',
  })
  .refine(({ from, to }) => (Date.parse(to) - Date.parse(from)) / DAY < MOST_DAYS, {
    path: ['to'],
    message: `Ask for at most ${MOST_DAYS} days`,
  });
export type ListNotesQuery = z.infer<typeof listNotesSchema>;

/** Used to create and to replace a note, so a field left out is empty. */
export const noteSchema = z.strictObject({
  title: z.string().trim().min(1, 'Title is required').max(120),
  body: z.string().trim().max(2000).default(''),
  day,
  remindAt: z.iso
    .datetime({ offset: true, error: 'Use a moment such as 2027-01-31T08:00:00Z' })
    .nullable()
    .default(null),
});
export type NoteInput = z.infer<typeof noteSchema>;

import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';

/**
 * A private note on a day. It belongs to a person, not to an organization, so it
 * has no scope fields: every query must filter on `userId` (see
 * docs/architecture/multi-tenancy.md).
 */
const calendarNoteSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, default: '', trim: true, maxlength: 2000 },
    /** "2027-01-31": a day on the calendar, the same one in every time zone. */
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    /** The moment of the reminder, worked out by the app from the reader's own clock. */
    remindAt: { type: Date, default: null },
    remindedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

calendarNoteSchema.index({ userId: 1, day: 1 });
calendarNoteSchema.index(
  { remindAt: 1 },
  { partialFilterExpression: { remindAt: { $type: 'date' }, remindedAt: null } },
);

export type CalendarNote = InferSchemaType<typeof calendarNoteSchema>;
export type CalendarNoteDocument = HydratedDocument<CalendarNote>;

export const CalendarNoteModel = model('CalendarNote', calendarNoteSchema);

export function toNoteView(note: CalendarNoteDocument) {
  return {
    id: note.id as string,
    title: note.title,
    body: note.body,
    day: note.day,
    remindAt: note.remindAt ?? null,
    reminded: Boolean(note.remindedAt),
  };
}

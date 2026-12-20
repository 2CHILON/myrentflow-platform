import { hasPermission, ROLES } from '@myrentflow/shared';
import { isValidObjectId } from 'mongoose';
import { AppError } from '../../errors/app-error.js';
import { MembershipModel } from '../memberships/membership.model.js';
import { NotificationModel } from '../notifications/notification.model.js';
import { notify } from '../notifications/notify.js';
import { UserModel } from '../users/user.model.js';
import { CalendarNoteModel, toNoteView } from './calendar-note.model.js';
import type { ListNotesQuery, NoteInput } from './calendar.schemas.js';

/**
 * Every function takes the signed-in person's id and filters on it. There is no
 * role or scope that widens this: a note is only ever its owner's.
 */
export async function listNotes(userId: string, { from, to }: ListNotesQuery) {
  const notes = await CalendarNoteModel.find({ userId, day: { $gte: from, $lte: to } }).sort({
    day: 1,
    _id: 1,
  });
  return notes.map(toNoteView);
}

/** Someone else's note answers 404, as if it did not exist. */
async function getOwn(userId: string, noteId: string) {
  const note = isValidObjectId(noteId)
    ? await CalendarNoteModel.findOne({ _id: noteId, userId })
    : null;
  if (!note) throw AppError.notFound();
  return note;
}

export const getNote = async (userId: string, noteId: string) =>
  toNoteView(await getOwn(userId, noteId));

function checkReminder(remindAt: Date | null) {
  if (remindAt && remindAt <= new Date()) {
    throw AppError.badRequest('The reminder is in the past; choose a later time');
  }
}

export async function createNote(userId: string, input: NoteInput) {
  const remindAt = input.remindAt ? new Date(input.remindAt) : null;
  checkReminder(remindAt);
  return toNoteView(await CalendarNoteModel.create({ ...input, remindAt, userId }));
}

/** A reminder that was already sent may stay as it is; a new time is sent again. */
export async function replaceNote(userId: string, noteId: string, input: NoteInput) {
  const note = await getOwn(userId, noteId);
  const remindAt = input.remindAt ? new Date(input.remindAt) : null;
  const moved = remindAt?.getTime() !== note.remindAt?.getTime();
  if (moved) checkReminder(remindAt);
  note.set({ ...input, remindAt, ...(moved ? { remindedAt: null } : {}) });
  await note.save();
  return toNoteView(note);
}

/** Its reminders repeat what the note said, so they go too. */
export async function deleteNote(userId: string, noteId: string) {
  const note = await getOwn(userId, noteId);
  await note.deleteOne();
  await NotificationModel.deleteMany({ userId, 'link.type': 'calendar_note', 'link.id': note._id });
}

const ROLES_WITH_CALENDAR = ROLES.filter((role) => hasPermission(role, 'calendar:manage'));

const formatDay = (day: string) =>
  new Date(day).toLocaleDateString('en-GB', { dateStyle: 'full', timeZone: 'UTC' });

/** System job: sends the reminders whose time has come. Returns how many. */
export async function sendReminders(now = new Date()) {
  const due = await CalendarNoteModel.find({
    remindAt: { $type: 'date', $lte: now },
    remindedAt: null,
  });
  let sent = 0;
  for (const note of due) {
    // Only the server that marks the note sends it, if several are running.
    const claimed = await CalendarNoteModel.updateOne(
      { _id: note._id, remindAt: note.remindAt, remindedAt: null },
      { remindedAt: now },
    );
    if (claimed.modifiedCount === 0) continue;
    const { userId } = note;
    const [user, canOpen] = await Promise.all([
      UserModel.findOne({ _id: userId, status: 'active' }),
      MembershipModel.exists({ userId, status: 'active', role: { $in: ROLES_WITH_CALENDAR } }),
    ]);
    if (!user || !canOpen) continue;
    await notify(null, { type: 'calendar_note', id: note._id }, () =>
      Promise.resolve({
        to: [user],
        title: `Reminder: ${note.title}`,
        body: [`For ${formatDay(note.day)}.`, note.body].filter(Boolean).join('\n\n'),
        emailTopic: 'calendar',
      }),
    );
    sent += 1;
  }
  return sent;
}

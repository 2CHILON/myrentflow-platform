import { isValidObjectId } from 'mongoose';
import { AppError } from '../../errors/app-error.js';
import { MembershipModel } from '../memberships/membership.model.js';
import { EMAIL_TOPICS, UserModel, type UserDocument } from '../users/user.model.js';
import { NotificationModel, toNotificationView } from './notification.model.js';
import type { EmailSettings, ListNotificationsQuery } from './notification.schemas.js';

/**
 * A person's own notifications, from organizations they still belong to: a
 * caretaker who has left no longer sees what happened there. `null` is for their
 * own reminders, which belong to no organization.
 */
async function own(userId: string) {
  const organizationIds = await MembershipModel.distinct('organizationId', {
    userId,
    status: 'active',
  });
  return { userId, organizationId: { $in: [...organizationIds, null] } };
}

/** Newest first. `next` is the cursor for the following page, or null at the end. */
export async function listNotifications(userId: string, query: ListNotificationsQuery) {
  const filter = await own(userId);
  const [page, unread] = await Promise.all([
    NotificationModel.find({ ...filter, ...(query.before ? { _id: { $lt: query.before } } : {}) })
      .sort({ _id: -1 })
      .limit(query.limit + 1), // one extra tells us if there is more
    NotificationModel.countDocuments({ ...filter, readAt: null }),
  ]);
  const shown = page.slice(0, query.limit);
  return {
    unread,
    notifications: shown.map(toNotificationView),
    next: page.length > query.limit ? (shown.at(-1)?.id as string) : null,
  };
}

export async function markRead(userId: string, notificationId: string) {
  if (!isValidObjectId(notificationId)) throw AppError.notFound();
  const filter = { ...(await own(userId)), _id: notificationId };
  if (!(await NotificationModel.exists(filter))) throw AppError.notFound();
  // Reading it again keeps the first time.
  await NotificationModel.updateOne({ ...filter, readAt: null }, { readAt: new Date() });
}

export async function markAllRead(userId: string) {
  await NotificationModel.updateMany(
    { ...(await own(userId)), readAt: null },
    { readAt: new Date() },
  );
}

async function getUser(userId: string) {
  const user = await UserModel.findById(userId);
  if (!user) throw AppError.unauthorized();
  return user;
}

const toSettings = (user: UserDocument) =>
  Object.fromEntries(EMAIL_TOPICS.map((topic) => [topic, !user.mutedEmails.includes(topic)]));

export async function getEmailSettings(userId: string) {
  return toSettings(await getUser(userId));
}

/** Changes only the topics that were sent. */
export async function updateEmailSettings(userId: string, changes: EmailSettings) {
  const user = await getUser(userId);
  user.mutedEmails = EMAIL_TOPICS.filter((topic) => {
    const wanted = changes[topic] ?? !user.mutedEmails.includes(topic);
    return !wanted;
  });
  await user.save();
  return toSettings(user);
}

import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';

/** What a notification is about, so the app can open the right page. */
export const LINK_TYPES = [
  'payment',
  'payment_account',
  'repair',
  'move_out',
  'calendar_note',
] as const;

/**
 * One document per person ("fan-out"): everyone has their own list and their
 * own unread marks, and reading it never needs to work out who may see what.
 */
const notificationSchema = new Schema({
  userId: { type: Types.ObjectId, ref: 'User', required: true },
  /** Empty for something of the person's own, such as a calendar reminder. */
  organizationId: { type: Types.ObjectId, ref: 'Organization', default: null },
  title: { type: String, required: true },
  body: { type: String, required: true },
  link: {
    type: new Schema(
      {
        type: { type: String, enum: LINK_TYPES, required: true },
        id: { type: Types.ObjectId, required: true },
      },
      { _id: false, id: false },
    ),
    required: true,
  },
  createdAt: { type: Date, default: () => new Date(), required: true },
  readAt: { type: Date, default: null },
});

notificationSchema.index({ userId: 1, _id: -1 });
notificationSchema.index({ userId: 1, readAt: 1 });

export type Notification = InferSchemaType<typeof notificationSchema>;
export type NotificationDocument = HydratedDocument<Notification>;

export const NotificationModel = model('Notification', notificationSchema);

export function toNotificationView(notification: NotificationDocument) {
  return {
    id: notification.id as string,
    organizationId: notification.organizationId?.toString() ?? null,
    title: notification.title,
    body: notification.body,
    link: { type: notification.link.type, id: notification.link.id.toString() },
    createdAt: notification.createdAt,
    read: Boolean(notification.readAt),
  };
}

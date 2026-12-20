import type { ClientSession, Types } from 'mongoose';
import { MembershipModel } from '../memberships/membership.model.js';
import { MoveOutModel } from '../move-outs/move-out.model.js';
import { NotificationModel } from '../notifications/notification.model.js';
import { PaymentModel } from '../payments/payment.model.js';
import { RepairCommentModel } from '../repairs/repair-comment.model.js';
import { RepairModel } from '../repairs/repair.model.js';
import { TenancyModel } from '../tenancies/tenancy.model.js';
import { DELETED_NAME, type UserDocument } from '../users/user.model.js';

/**
 * Takes a person out of the records that stay. Only what they did as a tenant
 * loses its name: what they did as staff keeps it, because a receipt must always
 * say who recorded it.
 */
export async function anonymizeRecords(user: UserDocument, session: ClientSession) {
  const userId = user._id;
  const tenancies = await TenancyModel.find({ tenantUserId: userId }).session(session);
  const inMyHomes = { tenancyId: { $in: tenancies.map(({ _id }) => _id) } };

  // Read first: the names on old records can differ from the one on the profile.
  const moveOuts = await MoveOutModel.find(inMyHomes).session(session);
  const repairs = await RepairModel.find(inMyHomes).session(session);
  const myComments = { ...inMyHomes, authorUserId: userId };
  const comments = await RepairCommentModel.find(myComments).session(session);
  const names = new Set([
    user.name,
    ...moveOuts.filter((m) => m.requestedBy?.equals(userId)).map((m) => m.requestedByName),
    ...repairs.filter((r) => r.reportedBy.equals(userId)).map((r) => r.reportedByName),
    ...comments.map((comment) => comment.authorName),
  ]);

  await PaymentModel.updateMany(inMyHomes, { $unset: { phone: 1 } }, { session });
  await MoveOutModel.updateMany(
    inMyHomes,
    {
      $unset: {
        'refundTo.phone': 1,
        'refundTo.bankName': 1,
        'refundTo.accountName': 1,
        'refundTo.accountNumber': 1,
      },
    },
    { session },
  );
  await MoveOutModel.updateMany(
    { ...inMyHomes, requestedBy: userId },
    { $set: { requestedByName: DELETED_NAME }, $unset: { reason: 1 } },
    { session },
  );
  await RepairModel.updateMany(
    { ...inMyHomes, reportedBy: userId },
    { reportedByName: DELETED_NAME },
    { session },
  );
  await RepairCommentModel.updateMany(myComments, { authorName: DELETED_NAME }, { session });
  await cleanNotifications(
    user,
    [...moveOuts, ...repairs].map(({ _id }) => _id),
    names,
    session,
  );
}

/** Staff keep their notifications, such as "Tom wrote: ...", without the name or email in it. */
async function cleanNotifications(
  { _id: userId, email }: UserDocument,
  recordIds: Types.ObjectId[],
  names: Set<string>,
  session: ClientSession,
) {
  const organizationIds = await MembershipModel.distinct('organizationId', { userId }).session(
    session,
  );
  const list = await NotificationModel.find({
    userId: { $ne: userId },
    $or: [
      { 'link.id': { $in: recordIds } },
      { organizationId: { $in: organizationIds }, 'link.type': 'payment_account' },
    ],
  }).session(session);

  for (const notification of list) {
    let body = notification.body.replaceAll(` (${email})`, '');
    if (notification.link.type !== 'payment_account') {
      const name = [...names].find((wanted) => body.startsWith(`${wanted} `));
      if (name) body = DELETED_NAME + body.slice(name.length);
      if (notification.link.type === 'move_out') body = body.replace(/\n\nReason: [^]*$/, '');
    }
    if (body === notification.body) continue;
    notification.body = body;
    await notification.save({ session });
  }
}

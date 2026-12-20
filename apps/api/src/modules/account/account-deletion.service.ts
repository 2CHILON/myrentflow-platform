import mongoose, { type ClientSession, type Types } from 'mongoose';
import { AppError } from '../../errors/app-error.js';
import { mailer } from '../../lib/mailer.js';
import { AuthCodeModel } from '../auth/auth-code.model.js';
import { CODE_TTL_MINUTES, consumeCode, issueCode } from '../auth/auth-code.service.js';
import { RefreshTokenModel } from '../auth/refresh-token.model.js';
import { CalendarNoteModel } from '../calendar/calendar-note.model.js';
import { InvitationModel } from '../invitations/invitation.model.js';
import { MembershipModel } from '../memberships/membership.model.js';
import { NotificationModel } from '../notifications/notification.model.js';
import { OrganizationModel } from '../organizations/organization.model.js';
import { PropertyModel } from '../properties/property.model.js';
import { UnitModel } from '../properties/unit.model.js';
import { TenancyModel } from '../tenancies/tenancy.model.js';
import { DELETED_NAME, UserModel, type UserDocument } from '../users/user.model.js';
import { confirmOwner, sendAfterwards } from './account-owner.js';
import { anonymizeRecords } from './anonymize.js';

interface Blocker {
  reason: 'lives_there' | 'deposit' | 'only_manager';
  message: string;
}

async function homeBlockers(userId: Types.ObjectId, session: ClientSession | null) {
  const open = await TenancyModel.find({
    tenantUserId: userId,
    status: { $ne: 'closed' },
  }).session(session);
  const blockers: Blocker[] = [];
  for (const { propertyId, unitId, status } of open) {
    const property = await PropertyModel.findById(propertyId).session(session);
    const unit = await UnitModel.findById(unitId).session(session);
    const home = `${property?.name ?? 'a property'}, ${unit?.doorNumber ?? 'unknown unit'}`;
    blockers.push(
      status === 'vacated'
        ? { reason: 'deposit', message: `The deposit of ${home} is not settled yet.` }
        : { reason: 'lives_there', message: `You still live at ${home}. Move out first.` },
    );
  }
  return blockers;
}

const managedBy = async (userId: Types.ObjectId, session: ClientSession | null) => {
  const memberships = await MembershipModel.find({
    userId,
    role: 'property_manager',
    status: 'active',
  }).session(session);
  return memberships.map(({ organizationId }) => organizationId);
};

async function managerBlockers(userId: Types.ObjectId, session: ClientSession | null) {
  const blockers: Blocker[] = [];
  for (const organizationId of await managedBy(userId, session)) {
    const other = await MembershipModel.exists({
      organizationId,
      role: 'property_manager',
      status: 'active',
      userId: { $ne: userId },
    }).session(session);
    if (other) continue;
    const organization = await OrganizationModel.findById(organizationId).session(session);
    blockers.push({
      reason: 'only_manager',
      message: `You are the only property manager of ${organization?.name ?? 'your organization'}. Invite another one first.`,
    });
  }
  return blockers;
}

/** Why this account cannot be deleted now; an empty list means that it can. */
export async function listBlockers(
  userId: Types.ObjectId,
  session: ClientSession | null = null,
): Promise<Blocker[]> {
  return [...(await homeBlockers(userId, session)), ...(await managerBlockers(userId, session))];
}

async function refuseIfBlocked(userId: Types.ObjectId, session: ClientSession | null = null) {
  const blockers = await listBlockers(userId, session);
  if (blockers.length === 0) return;
  throw new AppError(
    409,
    'ACCOUNT_IN_USE',
    blockers.map(({ message }) => message).join(' '),
    blockers,
  );
}

/** Step 1: the password, then a code by email. Nothing is deleted yet. */
export async function startDeletion(userId: string, password: string) {
  const user = await confirmOwner(userId, password);
  await refuseIfBlocked(user._id);
  const code = await issueCode(user._id, 'delete_account');
  await mailer.send({
    to: user.email,
    subject: 'Confirm that you want to delete your MyRentFlow account',
    code,
    text: `Your code to delete your account for good is ${code}. It expires in ${CODE_TTL_MINUTES} minutes. If you did not ask for this, change your password now.`,
  });
}

/**
 * Step 2: deletes the person and keeps the records. Everything happens or
 * nothing does, and the blockers are checked again inside the transaction.
 */
export async function confirmDeletion(userId: string, code: string) {
  const user = await UserModel.findOne({ _id: userId, status: 'active' });
  if (!user) throw AppError.unauthorized();
  if (!(await consumeCode(user._id, 'delete_account', code))) {
    throw new AppError(400, 'INVALID_CODE', 'The code is invalid or has expired');
  }
  await mongoose.connection.transaction((session) => deletePerson(user, session));
  await sendAfterwards(
    user.email,
    'Your MyRentFlow account was deleted',
    'Your account and your personal details were deleted. Bills, payments, receipts and repairs stay with the landlord, without your name. This is the last email you get from us.',
  );
}

async function deletePerson(user: UserDocument, session: ClientSession) {
  const { _id: userId, email } = user;
  // The same lock as removing staff: two managers who leave at the same moment
  // are handled in turn, so the second one finds that they are the last.
  await OrganizationModel.updateMany(
    { _id: { $in: await managedBy(userId, session) } },
    { $inc: { staffVersion: 1 } },
    { session },
  );
  const placeholder = `deleted-${userId.toString()}@deleted.invalid`;
  // Also pulls open invitations away from someone accepting one right now.
  await InvitationModel.updateMany(
    { email, status: 'pending' },
    { status: 'declined' },
    { session },
  );
  await InvitationModel.updateMany({ email }, { email: placeholder }, { session });
  await refuseIfBlocked(userId, session);

  await anonymizeRecords(user, session);
  await MembershipModel.updateMany(
    { userId, status: 'active' },
    { status: 'ended', endedAt: new Date(), endedBy: userId },
    { session },
  );
  await CalendarNoteModel.deleteMany({ userId }, { session });
  await NotificationModel.deleteMany({ userId }, { session });
  await AuthCodeModel.deleteMany({ userId }, { session });
  await RefreshTokenModel.deleteMany({ userId }, { session });

  // The empty record stays, because bills and receipts point to it. No password
  // matches "deleted", and the freed email can sign up again as someone new.
  await UserModel.updateOne(
    { _id: userId },
    {
      $set: {
        status: 'deleted',
        name: DELETED_NAME,
        email: placeholder,
        emailVerified: false,
        passwordHash: 'deleted',
        mutedEmails: [],
      },
      $unset: { phone: 1 },
    },
    { session },
  );
}

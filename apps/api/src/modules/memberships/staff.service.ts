import mongoose, { type ClientSession } from 'mongoose';
import { AppError } from '../../errors/app-error.js';
import { logger } from '../../lib/logger.js';
import { mailer } from '../../lib/mailer.js';
import type { Scope } from '../access/scope.js';
import { scopedRepository } from '../access/scoped-repository.js';
import { InvitationModel } from '../invitations/invitation.model.js';
import { OrganizationModel } from '../organizations/organization.model.js';
import { PropertyModel } from '../properties/property.model.js';
import { UserModel, type UserDocument } from '../users/user.model.js';
import { MembershipModel, type MembershipDocument } from './membership.model.js';

const STAFF_ROLES = ['property_manager', 'landlord', 'caretaker'] as const;

/** No property field: only organization-wide roles (property managers) get in. */
const memberships = (scope: Scope) => scopedRepository(MembershipModel, scope);
const properties = (scope: Scope) => scopedRepository(PropertyModel, scope, { property: '_id' });

const roleName = ({ role }: MembershipDocument) => role.replace('_', ' ');

function toStaffView(scope: Scope, member: MembershipDocument, user: UserDocument | null) {
  return {
    id: member.id as string,
    role: member.role,
    /** Empty for property managers, who reach every property. */
    propertyIds: member.propertyIds.map((id) => id.toString()),
    since: member.createdAt,
    isYou: member.id === scope.membershipId,
    user: user && { name: user.name, email: user.email, phone: user.phone ?? null },
  };
}

export async function listStaff(scope: Scope) {
  const members = await memberships(scope).find({
    status: 'active',
    role: { $in: STAFF_ROLES },
  });
  const users = await UserModel.find({ _id: { $in: members.map(({ userId }) => userId) } });
  const userOf = new Map(users.map((user) => [user.id as string, user]));
  return members
    .map((member) => toStaffView(scope, member, userOf.get(member.userId.toString()) ?? null))
    .sort((a, b) => (a.user?.name ?? '').localeCompare(b.user?.name ?? ''));
}

/** Tenants are not staff: their membership ends by moving out, never from here. */
async function getStaffMember(scope: Scope, membershipId: string) {
  const member = await memberships(scope).getById(membershipId);
  if (member.status !== 'active' || !STAFF_ROLES.some((role) => role === member.role)) {
    throw AppError.notFound();
  }
  return member;
}

/** The change is already saved, so a failed email must not undo it. */
async function tell(member: MembershipDocument, write: (organization: string) => string) {
  try {
    const [user, organization] = await Promise.all([
      UserModel.findById(member.userId),
      OrganizationModel.findById(member.organizationId),
    ]);
    if (!user) return;
    const name = organization?.name ?? 'your organization';
    await mailer.send({
      to: user.email,
      subject: `Your access to ${name} has changed`,
      text: `${write(name)}\n\nIf you did not expect this, ask the property manager.`,
    });
  } catch (error) {
    logger.error({ err: error, membershipId: member.id }, 'Staff email failed');
  }
}

/** Replaces the list of properties a caretaker or landlord looks after. */
export async function setProperties(scope: Scope, membershipId: string, wanted: string[]) {
  const member = await getStaffMember(scope, membershipId);
  if (member.role === 'property_manager') {
    throw AppError.conflict('A property manager already reaches every property');
  }
  const propertyIds = [...new Set(wanted)];
  const found = await properties(scope).find({ _id: { $in: propertyIds } });
  if (found.length !== propertyIds.length) throw AppError.notFound('Property not found');

  // `status` in the filter: someone removed a moment ago must not come back.
  const updated = await MembershipModel.findOneAndUpdate(
    { _id: member._id, organizationId: scope.organizationId, status: 'active' },
    { propertyIds },
    { returnDocument: 'after' },
  );
  if (!updated) throw AppError.notFound();

  const names = found.map(({ name }) => name).sort();
  await tell(
    updated,
    (organization) =>
      `As ${roleName(updated)} at ${organization} you now look after: ${names.join(', ')}.`,
  );
  return toStaffView(scope, updated, await UserModel.findById(updated.userId));
}

/**
 * Two managers could remove each other at the same moment, leaving nobody.
 * Writing to the organization first makes MongoDB handle them in turn, and the
 * second one then finds that they are no longer a manager themselves.
 */
async function lockStaff(scope: Scope, session: ClientSession) {
  await OrganizationModel.updateOne(
    { _id: scope.organizationId },
    { $inc: { staffVersion: 1 } },
    { session },
  );
  const self = await MembershipModel.exists({
    _id: scope.membershipId,
    role: 'property_manager',
    status: 'active',
  }).session(session);
  if (!self) throw AppError.forbidden();
}

/**
 * Ends someone's access. It works at once, because every request looks the
 * membership up again. The record stays, so what they did keeps their name.
 */
export async function removeStaff(scope: Scope, membershipId: string) {
  const member = await getStaffMember(scope, membershipId);
  // Whoever removes others stays, so an organization always has a manager.
  if (member.id === scope.membershipId) {
    throw AppError.conflict('You cannot remove yourself; ask another property manager');
  }

  await mongoose.connection.transaction(async (session) => {
    await lockStaff(scope, session);
    const result = await MembershipModel.updateOne(
      { _id: member._id, organizationId: scope.organizationId, status: 'active' },
      { status: 'ended', endedAt: new Date(), endedBy: scope.userId },
      { session },
    );
    if (result.modifiedCount === 0) throw AppError.notFound();

    // An old staff invitation would be a way back in.
    const user = await UserModel.findById(member.userId).session(session);
    await InvitationModel.updateMany(
      {
        organizationId: scope.organizationId,
        email: user?.email,
        role: { $in: STAFF_ROLES },
        status: 'pending',
      },
      { status: 'cancelled' },
      { session },
    );
  });
  await tell(
    member,
    (organization) => `You no longer have access to ${organization} as ${roleName(member)}.`,
  );
}

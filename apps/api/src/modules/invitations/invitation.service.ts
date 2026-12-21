import { hasPermission } from '@myrentflow/shared';
import mongoose, { type ClientSession } from 'mongoose';
import { AppError } from '../../errors/app-error.js';
import { isDuplicateKey } from '../../lib/duplicate-key.js';
import { logger } from '../../lib/logger.js';
import { mailer } from '../../lib/mailer.js';
import type { Scope } from '../access/scope.js';
import { scopedRepository } from '../access/scoped-repository.js';
import { firstPaymentPreview } from '../billing/bill-calculator.js';
import { billTenancy } from '../billing/billing.service.js';
import { MembershipModel } from '../memberships/membership.model.js';
import { OrganizationModel } from '../organizations/organization.model.js';
import { PropertyModel } from '../properties/property.model.js';
import { toUnitView, UnitModel } from '../properties/unit.model.js';
import { TenancyModel } from '../tenancies/tenancy.model.js';
import { dueDayFor } from '../tenancies/terms.js';
import { UserModel } from '../users/user.model.js';
import { InvitationModel, type InvitationDocument } from './invitation.model.js';
import type { InviteStaffInput, InviteTenantInput } from './invitation.schemas.js';

const INVITATION_DAYS = 14;

const expiryDate = () => new Date(Date.now() + INVITATION_DAYS * 24 * 60 * 60 * 1000);
const properties = (scope: Scope) => scopedRepository(PropertyModel, scope, { property: '_id' });
const units = (scope: Scope) => scopedRepository(UnitModel, scope, { property: 'propertyId' });
const invitations = (scope: Scope) =>
  scopedRepository(InvitationModel, scope, { property: 'propertyIds' });

/** Landlords handle tenant invitations only; staff invitations need `membership:manage`. */
const visibleRoles = (scope: Scope) =>
  hasPermission(scope.role, 'membership:manage') ? {} : { role: 'tenant' };

export function toInvitationView(invitation: InvitationDocument) {
  const expired = invitation.status === 'pending' && invitation.expiresAt <= new Date();
  return {
    id: invitation.id as string,
    email: invitation.email,
    role: invitation.role,
    propertyIds: invitation.propertyIds.map((id) => id.toString()),
    unitId: invitation.unitId?.toString() ?? null,
    startDate: invitation.startDate ?? null,
    terms: invitation.terms ?? null,
    status: expired ? 'expired' : invitation.status,
    expiresAt: invitation.expiresAt,
  };
}

/** The invitation is also listed in the app, so a failed email must not undo it. */
async function notify(invitation: InvitationDocument, place: string) {
  const organization = await OrganizationModel.findById(invitation.organizationId);
  const name = organization?.name ?? 'An organization';
  try {
    await mailer.send({
      to: invitation.email,
      subject: `${name} invited you to MyRentFlow`,
      text: [
        `${name} invited you to join as ${invitation.role.replace('_', ' ')}${place}.`,
        `Log in, or sign up with this email address (${invitation.email}), to accept or decline.`,
        `The invitation expires in ${INVITATION_DAYS} days. If you did not expect it, ignore this email.`,
      ].join('\n\n'),
    });
  } catch (error) {
    logger.error({ err: error, invitationId: invitation.id }, 'Invitation email failed');
  }
}

export async function inviteTenant(scope: Scope, input: InviteTenantInput) {
  const unit = await units(scope).getById(input.unitId);
  const property = await properties(scope).getById(unit.propertyId.toString());
  if (unit.status !== 'vacant') throw AppError.conflict('This unit is not vacant');

  // A lapsed offer must not keep the unit reserved.
  await InvitationModel.updateMany(
    { unitId: unit._id, status: 'pending', expiresAt: { $lte: new Date() } },
    { status: 'expired' },
  );

  const current = toUnitView(unit, property);
  let invitation: InvitationDocument;
  try {
    // Scope was checked by loading the unit above; ids come from the server.
    invitation = await InvitationModel.create({
      organizationId: scope.organizationId,
      email: input.email,
      role: 'tenant',
      propertyIds: [unit.propertyId],
      unitId: unit._id,
      startDate: new Date(input.startDate),
      terms: {
        rentAmount: input.rentAmount ?? current.rent.amount,
        depositAmount: input.depositAmount ?? current.deposit.amount,
        serviceCharge: input.serviceCharge ?? current.serviceCharge.amount,
        rentDueDay: input.rentDueDay ?? dueDayFor(input.startDate),
        fees: input.fees ?? [],
      },
      expiresAt: expiryDate(),
      invitedBy: scope.userId,
    });
  } catch (error) {
    if (isDuplicateKey(error)) {
      throw AppError.conflict('This unit already has a pending invitation; cancel it first');
    }
    throw error;
  }

  await notify(invitation, ` of unit ${unit.doorNumber}, ${property.name}`);
  return invitation;
}

export async function inviteStaff(scope: Scope, input: InviteStaffInput) {
  const propertyIds = 'propertyIds' in input ? [...new Set(input.propertyIds)] : [];
  if (propertyIds.length > 0) {
    const found = await properties(scope).countDocuments({ _id: { $in: propertyIds } });
    if (found !== propertyIds.length) throw AppError.notFound('Property not found');
  }

  const pending = await invitations(scope).findOne({
    email: input.email,
    role: input.role,
    status: 'pending',
    expiresAt: { $gt: new Date() },
  });
  if (pending) {
    throw AppError.conflict('This person already has a pending invitation; cancel it first');
  }

  const invitation = await InvitationModel.create({
    organizationId: scope.organizationId,
    email: input.email,
    role: input.role,
    propertyIds,
    expiresAt: expiryDate(),
    invitedBy: scope.userId,
  });
  await notify(invitation, '');
  return invitation;
}

export function listInvitations(scope: Scope) {
  return invitations(scope).find(visibleRoles(scope)).sort({ createdAt: -1 }).limit(200);
}

export async function cancelInvitation(scope: Scope, invitationId: string) {
  // `status` in the filter: an invitation accepted a moment ago cannot be cancelled.
  const { _id } = await getVisible(scope, invitationId);
  const result = await invitations(scope).updateOne(
    { _id, status: 'pending' },
    { status: 'cancelled' },
  );
  if (result.modifiedCount === 0) throw AppError.conflict('This invitation is no longer pending');
}

async function getVisible(scope: Scope, invitationId: string) {
  const invitation = await invitations(scope).getById(invitationId);
  if (invitation.role !== 'tenant' && !hasPermission(scope.role, 'membership:manage')) {
    throw AppError.notFound();
  }
  return invitation;
}

// --- The invited person's side: no scope yet, so everything is matched on their own email. ---

async function confirmedEmail(userId: string) {
  const user = await UserModel.findById(userId);
  if (!user?.emailVerified) throw AppError.forbidden('Confirm your email address first');
  return user.email;
}

const openFor = (email: string) => ({
  email,
  status: 'pending' as const,
  expiresAt: { $gt: new Date() },
});

const notOpen = () => AppError.notFound('This invitation does not exist or is no longer open');

export async function listMyInvitations(userId: string) {
  const list = await InvitationModel.find(openFor(await confirmedEmail(userId))).sort({
    createdAt: -1,
  });
  const [organizations, propertyList, unitList] = await Promise.all([
    OrganizationModel.find({ _id: { $in: list.map((i) => i.organizationId) } }),
    PropertyModel.find({ _id: { $in: list.flatMap((i) => i.propertyIds) } }),
    UnitModel.find({ _id: { $in: list.flatMap((i) => i.unitId ?? []) } }),
  ]);
  const nameOf = new Map([...organizations, ...propertyList].map((d) => [d.id as string, d.name]));
  const propertyOf = new Map(propertyList.map((property) => [property.id as string, property]));
  const now = new Date();

  /** What accepting would ask for first, so nobody accepts without knowing the cost. */
  const firstPayment = (invitation: InvitationDocument) => {
    const property = propertyOf.get(invitation.propertyIds[0]?.toString() ?? '');
    if (invitation.role !== 'tenant' || !invitation.startDate || !invitation.terms || !property) {
      return null;
    }
    const rules = { rentDueDay: property.rentDueDay, garbageFee: property.utilities.garbageFee };
    return firstPaymentPreview(invitation.startDate, invitation.terms, rules, now);
  };
  const doorOf = new Map(unitList.map((unit) => [unit.id as string, unit.doorNumber]));

  return list.map((invitation) => ({
    id: invitation.id as string,
    role: invitation.role,
    organization: nameOf.get(invitation.organizationId.toString()) ?? null,
    properties: invitation.propertyIds.map((id) => nameOf.get(id.toString()) ?? null),
    doorNumber: invitation.unitId ? (doorOf.get(invitation.unitId.toString()) ?? null) : null,
    startDate: invitation.startDate ?? null,
    terms: invitation.terms ?? null,
    firstPayment: firstPayment(invitation),
    expiresAt: invitation.expiresAt,
  }));
}

export async function declineInvitation(userId: string, invitationId: string) {
  const result = await InvitationModel.updateOne(
    { _id: invitationId, ...openFor(await confirmedEmail(userId)) },
    { status: 'declined' },
  );
  if (result.matchedCount === 0) throw notOpen();
}

/**
 * Accepting does several writes (invitation, unit, tenancy, membership) in one
 * transaction, including the first bills. Each step re-checks its condition inside the write itself, so if
 * two requests arrive together only one can succeed.
 */
export async function acceptInvitation(userId: string, invitationId: string) {
  const email = await confirmedEmail(userId);
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      const invitation = await InvitationModel.findOneAndUpdate(
        { _id: invitationId, ...openFor(email) },
        { status: 'accepted' },
        { session },
      );
      if (!invitation) throw notOpen();
      return invitation.role === 'tenant'
        ? startTenancy(userId, invitation, session)
        : joinStaff(userId, invitation, session);
    });
  } catch (error) {
    if (isDuplicateKey(error)) throw AppError.conflict('This unit is no longer vacant');
    throw error;
  } finally {
    await session.endSession();
  }
}

async function startTenancy(
  userId: string,
  invitation: InvitationDocument,
  session: ClientSession,
) {
  const { organizationId, startDate, terms } = invitation;
  if (!startDate || !terms) throw new Error('Tenant invitation without a start date or terms');

  const unit = await UnitModel.findOneAndUpdate(
    { _id: invitation.unitId, organizationId, status: 'vacant' },
    { status: 'occupied' },
    { session },
  );
  if (!unit) throw AppError.conflict('This unit is no longer vacant');

  const [tenancy] = await TenancyModel.create(
    [
      {
        organizationId,
        propertyId: unit.propertyId,
        unitId: unit._id,
        tenantUserId: userId,
        startDate,
        terms,
      },
    ],
    { session },
  );
  const property = await PropertyModel.findById(unit.propertyId).session(session);
  if (!property) throw new Error('Unit without a property');
  await billTenancy(tenancy!, property, new Date(), session);

  const [membership] = await MembershipModel.create(
    [{ userId, organizationId, role: 'tenant', tenancyId: tenancy!._id }],
    { session },
  );
  return membership!;
}

/** Someone who already has this role gains the new properties instead of a second membership. */
async function joinStaff(userId: string, invitation: InvitationDocument, session: ClientSession) {
  const { organizationId, role, propertyIds } = invitation;
  const membership = await MembershipModel.findOneAndUpdate(
    { userId, organizationId, role, status: 'active' },
    { $addToSet: { propertyIds: { $each: propertyIds } } },
    { session, upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
  return membership!;
}

import type { Role } from '@myrentflow/shared';
import { isValidObjectId } from 'mongoose';
import { AppError } from '../../errors/app-error.js';
import { MembershipModel, type MembershipDocument } from '../memberships/membership.model.js';

/**
 * What the current request may reach. Built on the server from the user's
 * membership, never from anything the client claims.
 */
export interface Scope {
  userId: string;
  membershipId: string;
  organizationId: string;
  role: Role;
  /** 'all' for property managers; otherwise the only properties in reach. */
  propertyIds: 'all' | string[];
  /** Set for tenants and former tenants: the one tenancy they may see. */
  tenancyId?: string;
}

export const MEMBERSHIP_HEADER = 'x-membership-id';

function toScope(membership: MembershipDocument): Scope {
  const role = membership.role;
  const scope: Scope = {
    userId: membership.userId.toString(),
    membershipId: membership.id as string,
    organizationId: membership.organizationId.toString(),
    role,
    propertyIds:
      role === 'property_manager' ? 'all' : membership.propertyIds.map((id) => id.toString()),
  };

  if (role === 'tenant' || role === 'former_tenant') {
    // A tenant membership without a tenancy would be a data bug; refuse rather than guess.
    if (!membership.tenancyId) throw AppError.forbidden('Your membership is not linked to a home');
    scope.tenancyId = membership.tenancyId.toString();
    scope.propertyIds = []; // tenants reach property data only through their tenancy
  }

  return scope;
}

/**
 * Picks the membership a request acts under. The client chooses it with the
 * `X-Membership-Id` header; if the user has exactly one active membership the
 * header can be left out.
 */
export async function resolveScope(userId: string, requestedId?: string): Promise<Scope> {
  if (requestedId !== undefined) {
    // An id that is not ours, or malformed, gets the same answer as "no access".
    if (!isValidObjectId(requestedId)) throw AppError.forbidden('Unknown membership');
    const membership = await MembershipModel.findOne({
      _id: requestedId,
      userId,
      status: 'active',
    });
    if (!membership) throw AppError.forbidden('Unknown membership');
    return toScope(membership);
  }

  const memberships = await MembershipModel.find({ userId, status: 'active' }).limit(2);
  if (memberships.length === 0) {
    throw new AppError(403, 'NO_MEMBERSHIP', 'You are not part of any organization yet');
  }
  if (memberships.length > 1) {
    throw new AppError(
      400,
      'MEMBERSHIP_REQUIRED',
      `You have several memberships; choose one with the ${MEMBERSHIP_HEADER} header`,
    );
  }
  return toScope(memberships[0]!);
}

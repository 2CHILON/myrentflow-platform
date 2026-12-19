import type { Role } from '@myrentflow/shared';
import type { Types } from 'mongoose';
import { UserModel, type UserDocument } from '../users/user.model.js';
import { MembershipModel } from './membership.model.js';

/**
 * The people with one of these roles who look after a property. Without a
 * property: everyone in the organization with the role.
 */
export async function staffMembers(
  organizationId: Types.ObjectId | string,
  roles: Role[],
  propertyId?: Types.ObjectId | string | null,
): Promise<UserDocument[]> {
  const members = await MembershipModel.find({
    organizationId,
    status: 'active',
    role: { $in: roles },
    // Property managers reach every property, so theirs are not listed.
    ...(propertyId ? { $or: [{ role: 'property_manager' }, { propertyIds: propertyId }] } : {}),
  });
  return UserModel.find({
    _id: { $in: members.map((member) => member.userId) },
    status: 'active',
  });
}

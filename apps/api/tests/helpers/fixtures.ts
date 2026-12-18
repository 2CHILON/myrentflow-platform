import type { Role } from '@myrentflow/shared';
import { Types } from 'mongoose';
import { MembershipModel } from '../../src/modules/memberships/membership.model.js';
import { OrganizationModel } from '../../src/modules/organizations/organization.model.js';
import { UserModel } from '../../src/modules/users/user.model.js';

/**
 * Two organizations with a full cast of people, used by isolation tests.
 *
 *   Acme Homes:   PM, landlord + caretaker (Sunrise only), tenant in Sunrise A-01,
 *                 tenant in Sunrise A-02, property Lakeview with nobody assigned
 *   Baraka Estates: PM, tenant
 *
 * Users exist (so access tokens work) but cannot log in with a password.
 * Properties and tenancies are plain ids for now; their collections arrive in
 * the properties branch.
 */
export async function seedTwoOrganizations() {
  const acme = await OrganizationModel.create({ name: 'Acme Homes' });
  const baraka = await OrganizationModel.create({ name: 'Baraka Estates' });

  const ids = {
    sunrise: new Types.ObjectId(),
    lakeview: new Types.ObjectId(),
    barakaTower: new Types.ObjectId(),
    tenancyA01: new Types.ObjectId(),
    tenancyA02: new Types.ObjectId(),
    tenancyBaraka: new Types.ObjectId(),
  };

  async function member(
    organizationId: Types.ObjectId,
    role: Role,
    extra: { propertyIds?: Types.ObjectId[]; tenancyId?: Types.ObjectId } = {},
  ) {
    const user = await UserModel.create({
      email: `${role}-${new Types.ObjectId().toString()}@example.com`,
      name: role,
      passwordHash: 'not-used-in-these-tests',
      emailVerified: true,
    });
    const userId = user._id;
    const membership = await MembershipModel.create({ userId, organizationId, role, ...extra });
    return { userId: userId.toString(), membershipId: membership.id as string };
  }

  return {
    acme: acme.id as string,
    baraka: baraka.id as string,
    ids,
    people: {
      acmeManager: await member(acme._id, 'property_manager'),
      acmeLandlord: await member(acme._id, 'landlord', { propertyIds: [ids.sunrise] }),
      acmeCaretaker: await member(acme._id, 'caretaker', { propertyIds: [ids.sunrise] }),
      tenantA01: await member(acme._id, 'tenant', { tenancyId: ids.tenancyA01 }),
      tenantA02: await member(acme._id, 'tenant', { tenancyId: ids.tenancyA02 }),
      barakaManager: await member(baraka._id, 'property_manager'),
      barakaTenant: await member(baraka._id, 'tenant', { tenancyId: ids.tenancyBaraka }),
    },
  };
}

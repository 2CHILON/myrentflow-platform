import type { Role } from '@myrentflow/shared';
import { staffMembers } from '../memberships/staff-contacts.js';
import { notify } from '../notifications/notify.js';
import { PropertyModel } from '../properties/property.model.js';
import { UnitModel } from '../properties/unit.model.js';
import { TenancyModel } from '../tenancies/tenancy.model.js';
import { UserModel, type UserDocument } from '../users/user.model.js';
import type { RepairDocument } from './repair.model.js';

interface Notice {
  /** Who caused it; they are not told about their own action. */
  actor: UserDocument;
  /** What happened, e.g. "Repair closed". */
  event: string;
  text: string;
  /** Left out: everyone involved, the tenant included. */
  onlyRoles?: Role[];
}

/** Nobody hears about a home once their tenancy there is closed. */
async function tenantOf({ tenancyId }: RepairDocument) {
  const tenancy = tenancyId && (await TenancyModel.findById(tenancyId));
  if (!tenancy || tenancy.status === 'closed') return [];
  const tenant = await UserModel.findById(tenancy.tenantUserId);
  return tenant ? [tenant] : [];
}

export async function notifyAboutRepair(repair: RepairDocument, notice: Notice) {
  const { actor, event, text, onlyRoles } = notice;
  const { _id, organizationId, propertyId, unitId, title } = repair;
  await notify(organizationId, { type: 'repair', id: _id }, async () => {
    const roles = onlyRoles ?? ['caretaker', 'landlord', 'property_manager'];
    const [staff, tenant, property, unit] = await Promise.all([
      staffMembers(organizationId, roles, propertyId),
      onlyRoles ? [] : tenantOf(repair),
      PropertyModel.findById(propertyId),
      unitId ? UnitModel.findById(unitId) : null,
    ]);
    const place = [property?.name ?? 'a property', unit?.doorNumber ?? 'shared area'].join(', ');
    return {
      to: [...staff, ...tenant].filter((user) => !user._id.equals(actor._id)),
      title: `${event}: ${title} (${place})`,
      body: text,
      emailTopic: 'repairs',
    };
  });
}

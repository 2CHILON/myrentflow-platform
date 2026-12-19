import type { Role } from '@myrentflow/shared';
import { logger } from '../../lib/logger.js';
import { mailer } from '../../lib/mailer.js';
import { staffEmails } from '../memberships/staff-contacts.js';
import { PropertyModel } from '../properties/property.model.js';
import { UnitModel } from '../properties/unit.model.js';
import { TenancyModel } from '../tenancies/tenancy.model.js';
import { UserModel, type UserDocument } from '../users/user.model.js';
import type { RepairDocument } from './repair.model.js';

interface Notice {
  /** Who caused it; they do not get an email about their own action. */
  actor: UserDocument;
  /** What happened, e.g. "Repair closed". */
  event: string;
  text: string;
  /** Left out: everyone involved, the tenant included. */
  onlyRoles?: Role[];
}

async function tenantEmail({ tenancyId }: RepairDocument) {
  const tenancy = tenancyId && (await TenancyModel.findById(tenancyId));
  const tenant = tenancy && (await UserModel.findById(tenancy.tenantUserId));
  return tenant ? [tenant.email] : [];
}

/** The change is already saved, so a failed email is only logged. */
export async function notifyAboutRepair(repair: RepairDocument, notice: Notice) {
  const { actor, event, text, onlyRoles } = notice;
  try {
    const { organizationId, propertyId, unitId, title } = repair;
    const roles = onlyRoles ?? ['caretaker', 'landlord', 'property_manager'];
    const [staff, tenant, property, unit] = await Promise.all([
      staffEmails(organizationId, roles, propertyId),
      onlyRoles ? [] : tenantEmail(repair),
      PropertyModel.findById(propertyId),
      unitId ? UnitModel.findById(unitId) : null,
    ]);
    const to = new Set([...staff, ...tenant]);
    to.delete(actor.email);

    const place = [property?.name ?? 'a property', unit?.doorNumber ?? 'shared area'].join(', ');
    const email = { subject: `${event}: ${title} (${place})`, text };
    await Promise.all([...to].map((address) => mailer.send({ to: address, ...email })));
  } catch (error) {
    logger.error({ err: error, repairId: repair.id as string }, 'Repair email failed');
  }
}

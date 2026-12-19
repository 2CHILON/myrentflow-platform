import type { Role } from '@myrentflow/shared';
import { logger } from '../../lib/logger.js';
import { mailer } from '../../lib/mailer.js';
import { staffEmails } from '../memberships/staff-contacts.js';
import { PropertyModel } from '../properties/property.model.js';
import { UnitModel } from '../properties/unit.model.js';
import type { MoveOutDocument } from './move-out.model.js';

export const formatDay = (date: Date) =>
  date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** e.g. "Sunrise, 101" */
export async function homeName({ propertyId, unitId }: MoveOutDocument) {
  const [property, unit] = await Promise.all([
    PropertyModel.findById(propertyId),
    UnitModel.findById(unitId),
  ]);
  return `${property?.name ?? 'a property'}, ${unit?.doorNumber ?? 'unknown unit'}`;
}

/** The change is already saved, so a failed email is only logged. */
export async function emailStaff(
  moveOut: MoveOutDocument,
  event: string,
  text: string,
  roles: Role[] = ['landlord', 'property_manager'],
) {
  try {
    const [to, home] = await Promise.all([
      staffEmails(moveOut.organizationId, roles, moveOut.propertyId),
      homeName(moveOut),
    ]);
    const email = { subject: `${event}: ${home}`, text };
    await Promise.all([...new Set(to)].map((address) => mailer.send({ to: address, ...email })));
  } catch (error) {
    logger.error({ err: error, moveOutId: moveOut.id as string }, 'Move-out email failed');
  }
}

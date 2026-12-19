import type { Role } from '@myrentflow/shared';
import { staffMembers } from '../memberships/staff-contacts.js';
import { notify, notifyTenant } from '../notifications/notify.js';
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

export const tellTenant = (moveOut: MoveOutDocument, write: Parameters<typeof notifyTenant>[2]) =>
  notifyTenant(moveOut, { type: 'move_out', id: moveOut._id }, write);

export async function tellStaff(
  moveOut: MoveOutDocument,
  event: string,
  text: string,
  {
    roles = ['landlord', 'property_manager'],
    except,
  }: { roles?: Role[]; /** Whoever did it already knows. */ except?: string } = {},
) {
  const { _id, organizationId, propertyId } = moveOut;
  await notify(organizationId, { type: 'move_out', id: _id }, async () => {
    const [staff, home] = await Promise.all([
      staffMembers(organizationId, roles, propertyId),
      homeName(moveOut),
    ]);
    return {
      to: staff.filter((user) => user.id !== except),
      title: `${event}: ${home}`,
      body: text,
      emailTopic: 'move_outs',
    };
  });
}

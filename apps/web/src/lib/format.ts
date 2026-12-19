import type { Role } from '@myrentflow/shared';

export const roleNames: Record<Role, string> = {
  tenant: 'Tenant',
  former_tenant: 'Former tenant',
  caretaker: 'Caretaker',
  landlord: 'Landlord',
  property_manager: 'Property manager',
};

/** "31 Jan 2027". Days are stored in UTC, so they must be shown in UTC too. */
export const formatDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** A moment, in the reader's own time zone. */
export const formatMoment = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

export const formatMoney = (amount: number) => `KES ${amount.toLocaleString('en-KE')}`;

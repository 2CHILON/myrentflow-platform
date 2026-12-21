import type { Role } from '@myrentflow/shared';
import type { ChargeType } from '../api/types';

export const roleNames: Record<Role, string> = {
  tenant: 'Tenant',
  former_tenant: 'Former tenant',
  caretaker: 'Caretaker',
  landlord: 'Landlord',
  property_manager: 'Property manager',
};

/** Someone who rents a home, or used to. Everyone else is staff. */
export const isTenant = (role: Role | undefined) => role === 'tenant' || role === 'former_tenant';

/** "31 Jan 2027". Days are stored in UTC, so they must be shown in UTC too. */
export const formatDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** "2027-01" becomes "January 2027". */
export const formatMonth = (period: string) =>
  new Date(`${period}-01`).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** A moment, in the reader's own time zone. */
export const formatMoment = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

export const chargeNames: Record<ChargeType, string> = {
  deposit: 'Deposit',
  rent: 'Rent',
  service: 'Service charge',
  water: 'Water',
  electricity: 'Electricity',
  garbage: 'Garbage',
  fees: 'One-off fees',
};

/** "Carol Njeri" becomes "CN". */
export const initials = (name: string) => {
  const words = name.trim().split(/\s+/);
  const letters = words.length > 1 ? [words[0], words.at(-1)] : [words[0]];
  return letters
    .map((word) => [...(word ?? '')][0] ?? '')
    .join('')
    .toUpperCase();
};

export const formatMoney = (amount: number) => `KES ${amount.toLocaleString('en-KE')}`;

/** This month and the ones before it, newest first: "2027-01", "2026-12"... */
export const lastMonths = (count: number) => {
  const now = new Date();
  return Array.from({ length: count }, (_, ago) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - ago, 1)).toISOString().slice(0, 7),
  );
};

/** The first and last day of a month: "2027-02-01" and "2027-02-28". */
export const daysOf = (month: string): [from: string, to: string] => {
  const [year, number] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(year, number, 0)); // day 0 is the last day of the month before
  return [`${month}-01`, last.toISOString().slice(0, 10)];
};

/** Today, or so many days later, as the API and date fields write it: "2027-01-31". */
export const today = (daysLater = 0) =>
  new Date(Date.now() + daysLater * 86_400_000).toISOString().slice(0, 10);

/** 1 → "1st", 22 → "22nd", 13 → "13th". */
export function dayOfMonth(day: number): string {
  const teen = day % 100 >= 11 && day % 100 <= 13;
  const suffix = teen ? 'th' : (({ 1: 'st', 2: 'nd', 3: 'rd' } as const)[day % 10] ?? 'th');
  return `${day}${suffix}`;
}

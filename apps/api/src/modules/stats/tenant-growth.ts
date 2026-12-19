export interface Stay {
  startDate: Date;
  vacatedAt?: Date | null | undefined;
}

export interface MonthGrowth {
  month: string; // e.g. "2027-01"
  movedIn: number;
  movedOut: number;
  /** Tenants living there at the end of the month (or right now, for the current month). */
  tenants: number;
}

/** Tenants living there at one moment: moved in by then, and not yet moved out. */
export function tenantsAt(stays: Stay[], moment: Date): number {
  return stays.filter(
    ({ startDate, vacatedAt }) => startDate <= moment && (!vacatedAt || vacatedAt > moment),
  ).length;
}

/**
 * Tenant growth for the last `months` months, oldest first, ending with the
 * current one. History is worked out from move-in and move-out dates, so there
 * are no monthly snapshots to store or keep correct. Months are in UTC, like
 * the stored dates.
 */
export function tenantGrowth(stays: Stay[], months: number, now = new Date()): MonthGrowth[] {
  return Array.from({ length: months }, (_, index) => {
    const offset = now.getUTCMonth() - (months - 1 - index);
    // Date.UTC rolls over years by itself: month -1 of 2027 is December 2026.
    const start = new Date(Date.UTC(now.getUTCFullYear(), offset, 1));
    const nextMonth = Date.UTC(now.getUTCFullYear(), offset + 1, 1);
    const end = new Date(Math.min(nextMonth - 1, now.getTime()));
    const within = (date?: Date | null) => Boolean(date && date >= start && date <= end);

    return {
      month: start.toISOString().slice(0, 7),
      movedIn: stays.filter((stay) => within(stay.startDate)).length,
      movedOut: stays.filter((stay) => within(stay.vacatedAt)).length,
      tenants: tenantsAt(stays, end),
    };
  });
}

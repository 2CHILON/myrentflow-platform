/**
 * Works out which bills a tenancy should have. Pure calculation, no database,
 * so every date rule can be tested on its own. Dates and months are in UTC,
 * like the stored dates.
 */

export interface BillableTenancy {
  startDate: Date;
  /** When the tenant accepted; nothing before this month is billed. */
  createdAt: Date;
  /** Last month already billed, e.g. "2027-01"; empty for a new tenancy. */
  billedThrough?: string | null | undefined;
  /** The agreed last day, if notice was given. */
  moveOutDate?: Date | null | undefined;
  terms: { rentAmount: number; depositAmount: number; serviceCharge: number };
}

/** What the property decides: when bills are due, and the monthly garbage fee. */
export interface BillingRules {
  rentDueDay: number;
  garbageFee: number;
}

export interface Bill {
  type: 'deposit' | 'rent' | 'service' | 'garbage';
  period: string; // e.g. "2027-01"
  amount: number;
  dueDate: Date;
}

const DAY = 24 * 60 * 60 * 1000;
const startOfDay = (date: Date) => new Date(Math.floor(date.getTime() / DAY) * DAY);
const later = (a: Date, b: Date) => (a > b ? a : b);

export const toPeriod = (date: Date) => date.toISOString().slice(0, 7);
const dayIn = (period: string, day: number) =>
  new Date(`${period}-${String(day).padStart(2, '0')}T00:00:00Z`);

/** The first due day after `now`, for bills made in the middle of a month. */
export function nextDueDate(dueDay: number, now: Date): Date {
  const thisMonth = dayIn(toPeriod(now), dueDay);
  return thisMonth > now ? thisMonth : dayIn(nextPeriod(toPeriod(now)), dueDay);
}

function nextPeriod(period: string): string {
  const date = dayIn(period, 1);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return toPeriod(date);
}

/** Share of the month still to come on `start`, counting that day: 20 Jan → 12/31. */
function shareOfMonth(start: Date): number {
  const days = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  return (days - start.getUTCDate() + 1) / days;
}

/**
 * The bills still missing, up to and including the current month.
 *
 * - The first month is billed on acceptance, even for a move-in next month,
 *   with the deposit and only the days left in that month.
 * - Someone who already lived there before joining MyRentFlow starts with a
 *   full current month: no old rent and no second deposit.
 * - The month of the move-out is the last one, billed in full. This holds even
 *   if billing runs just after midnight, before the move-out itself is processed.
 */
export function missingBills(tenancy: BillableTenancy, rules: BillingRules, now: Date) {
  const { startDate, createdAt, billedThrough, moveOutDate, terms } = tenancy;
  const joined = startOfDay(createdAt);
  const movingIn = toPeriod(startDate) >= toPeriod(joined);
  const firstPeriod = toPeriod(movingIn ? startDate : joined);

  const current = toPeriod(now);
  const last = moveOutDate && toPeriod(moveOutDate) < current ? toPeriod(moveOutDate) : current;

  const bills: Bill[] = [];
  let through = billedThrough ?? null;
  let period = through ? nextPeriod(through) : firstPeriod;

  while (period <= last || through === null) {
    const isFirst = period === firstPeriod;
    const share = isFirst && movingIn ? shareOfMonth(startDate) : 1;
    let dueDate = dayIn(period, rules.rentDueDay);
    // Never ask for money before the person joined or moves in.
    if (isFirst) dueDate = movingIn ? later(startOfDay(startDate), joined) : later(dueDate, joined);

    if (isFirst && movingIn) {
      bills.push({ type: 'deposit', period, amount: terms.depositAmount, dueDate });
    }
    bills.push(
      { type: 'rent', period, amount: Math.round(terms.rentAmount * share), dueDate },
      { type: 'service', period, amount: Math.round(terms.serviceCharge * share), dueDate },
      { type: 'garbage', period, amount: Math.round(rules.garbageFee * share), dueDate },
    );
    through = period;
    period = nextPeriod(period);
  }

  return { bills: bills.filter((bill) => bill.amount > 0), billedThrough: through };
}

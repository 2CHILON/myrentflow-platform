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
  terms: {
    rentAmount: number;
    depositAmount: number;
    serviceCharge: number;
    /** The tenant's own due day; older tenancies follow the property's. */
    rentDueDay?: number | null | undefined;
    fees?: { label: string; amount: number }[] | null | undefined;
  };
}

/** What the property decides: the due day of older tenancies, and the monthly garbage fee. */
export interface BillingRules {
  rentDueDay: number;
  garbageFee: number;
}

export interface Bill {
  type: 'deposit' | 'rent' | 'service' | 'garbage' | 'fees';
  period: string; // e.g. "2027-01"
  amount: number;
  dueDate: Date;
  /** One-off fees only: what the amount is made of. */
  items?: { label: string; amount: number }[];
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

/** Whether the tenant moves in now, rather than already living there before joining. */
export const movesIn = (tenancy: Pick<BillableTenancy, 'startDate' | 'createdAt'>) =>
  toPeriod(tenancy.startDate) >= toPeriod(startOfDay(tenancy.createdAt));

/**
 * The bills still missing, up to and including the current month.
 *
 * - Each tenant pays on their own day of the month, by default the day they
 *   moved in: moving in on 20 January, rent is due on the 20th.
 * - The first month is billed on acceptance, even for a move-in next month:
 *   the deposit, a full month's rent and charges, and any one-off fees, all
 *   due on the move-in day.
 * - Someone who already lived there before joining MyRentFlow starts with a
 *   full current month: no old rent and no second deposit.
 * - The month of the move-out is the last one, billed in full. This holds even
 *   if billing runs just after midnight, before the move-out itself is processed.
 */
export function missingBills(tenancy: BillableTenancy, rules: BillingRules, now: Date) {
  const { startDate, createdAt, billedThrough, moveOutDate, terms } = tenancy;
  const joined = startOfDay(createdAt);
  const movingIn = movesIn(tenancy);
  const firstPeriod = toPeriod(movingIn ? startDate : joined);

  const current = toPeriod(now);
  const last = moveOutDate && toPeriod(moveOutDate) < current ? toPeriod(moveOutDate) : current;

  const bills: Bill[] = [];
  let through = billedThrough ?? null;
  let period = through ? nextPeriod(through) : firstPeriod;

  while (period <= last || through === null) {
    const isFirst = period === firstPeriod;
    let dueDate = dayIn(period, terms.rentDueDay ?? rules.rentDueDay);
    // Never ask for money before the person joined or moves in.
    if (isFirst) dueDate = movingIn ? later(startOfDay(startDate), joined) : later(dueDate, joined);

    if (isFirst && movingIn) {
      bills.push({ type: 'deposit', period, amount: terms.depositAmount, dueDate });
    }
    bills.push(
      { type: 'rent', period, amount: terms.rentAmount, dueDate },
      { type: 'service', period, amount: terms.serviceCharge, dueDate },
      { type: 'garbage', period, amount: rules.garbageFee, dueDate },
    );
    const fees = terms.fees ?? [];
    if (isFirst && fees.length > 0) {
      const items = fees.map(({ label, amount }) => ({ label, amount }));
      const amount = items.reduce((sum, item) => sum + item.amount, 0);
      bills.push({ type: 'fees', period, amount, dueDate, items });
    }
    through = period;
    period = nextPeriod(period);
  }

  return { bills: bills.filter((bill) => bill.amount > 0), billedThrough: through };
}

/** The lines of the first payment that accepting would create, for showing before Accept. */
export function firstPaymentPreview(
  startDate: Date,
  terms: BillableTenancy['terms'],
  rules: BillingRules,
  now: Date,
) {
  const { bills } = missingBills({ startDate, createdAt: now, terms }, rules, now);
  const first = bills.filter((bill) => bill.period === bills[0]?.period);
  return {
    dueDate: first[0]?.dueDate ?? startDate,
    lines: first.map(({ type, amount, items }) => ({ type, amount, items: items ?? null })),
    total: first.reduce((sum, bill) => sum + bill.amount, 0),
  };
}

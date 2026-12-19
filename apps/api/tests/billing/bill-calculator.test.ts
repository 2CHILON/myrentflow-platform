import { describe, expect, it } from 'vitest';
import {
  missingBills,
  nextDueDate,
  type BillableTenancy,
} from '../../src/modules/billing/bill-calculator.js';

const terms = { rentAmount: 31_000, depositAmount: 20_000, serviceCharge: 310 };
const tenancy = (over: Partial<BillableTenancy> = {}): BillableTenancy => ({
  startDate: new Date('2027-01-20'),
  createdAt: new Date('2027-01-10T09:00:00Z'),
  terms,
  ...over,
});
const rules = (rentDueDay = 5, garbageFee = 0) => ({ rentDueDay, garbageFee });
const brief = (t: BillableTenancy, now: string, dueDay = 5, garbageFee = 0) =>
  missingBills(t, rules(dueDay, garbageFee), new Date(now)).bills.map(
    (b) => `${b.period} ${b.type} ${b.amount} due ${b.dueDate.toISOString().slice(0, 10)}`,
  );

describe('missingBills', () => {
  it('starts with the deposit and only the days left in the first month', () => {
    // 20 to 31 January is 12 of 31 days.
    expect(brief(tenancy(), '2027-01-10')).toEqual([
      '2027-01 deposit 20000 due 2027-01-20',
      '2027-01 rent 12000 due 2027-01-20',
      '2027-01 service 120 due 2027-01-20',
    ]);
  });

  it('bills a future move-in straight away, and nothing more until that month is over', () => {
    const future = tenancy({ startDate: new Date('2027-03-01') });

    expect(brief(future, '2027-01-10')).toContain('2027-03 rent 31000 due 2027-03-01');
    const billed = { ...future, billedThrough: '2027-03' };
    expect(missingBills(billed, rules(), new Date('2027-02-01'))).toEqual({
      bills: [],
      billedThrough: '2027-03',
    });
  });

  it('asks someone who already lived there for a full current month only', () => {
    const sitting = tenancy({ startDate: new Date('2024-06-15') });

    expect(brief(sitting, '2027-01-10')).toEqual([
      '2027-01 rent 31000 due 2027-01-10', // the 5th had already passed when they joined
      '2027-01 service 310 due 2027-01-10',
    ]);
  });

  it('catches up on missed months, across a new year, on the property’s due day', () => {
    const late = tenancy({ startDate: new Date('2026-10-01'), billedThrough: '2026-11' });
    late.createdAt = new Date('2026-10-01');

    expect(brief(late, '2027-01-02', 28).filter((bill) => bill.includes('rent'))).toEqual([
      '2026-12 rent 31000 due 2026-12-28',
      '2027-01 rent 31000 due 2027-01-28',
    ]);
  });

  it('adds the garbage fee, for the days left in the first month', () => {
    expect(brief(tenancy(), '2027-01-10', 5, 310)).toContain('2027-01 garbage 120 due 2027-01-20');
  });

  it('bills the move-out month, and nothing after it', () => {
    const leaving = tenancy({ billedThrough: '2027-01', moveOutDate: new Date('2027-02-28') });

    expect(brief(leaving, '2027-02-10')).toHaveLength(2);
    expect(brief({ ...leaving, billedThrough: '2027-02' }, '2027-03-01')).toEqual([]);
    expect(brief(leaving, '2027-04-10')).toHaveLength(2); // the server was off in February
  });

  it('makes no bill for a zero amount', () => {
    const free = tenancy({ terms: { ...terms, depositAmount: 0, serviceCharge: 0 } });

    expect(brief(free, '2027-01-10')).toEqual(['2027-01 rent 12000 due 2027-01-20']);
  });
});

it('finds the next due day, this month or the next', () => {
  const day = (now: string) => nextDueDate(5, new Date(now)).toISOString().slice(0, 10);

  expect(day('2027-01-03T10:00:00Z')).toBe('2027-01-05');
  expect(day('2027-01-05T10:00:00Z')).toBe('2027-02-05');
  expect(day('2026-12-28T10:00:00Z')).toBe('2027-01-05');
});

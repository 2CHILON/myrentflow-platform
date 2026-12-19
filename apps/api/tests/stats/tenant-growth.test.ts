import { describe, expect, it } from 'vitest';
import { tenantGrowth } from '../../src/modules/stats/tenant-growth.js';

const now = new Date('2027-02-15T12:00:00Z');
const stay = (start: string, end?: string) => ({
  startDate: new Date(start),
  vacatedAt: end ? new Date(end) : null,
});

describe('tenantGrowth', () => {
  it('counts arrivals, departures and tenants per month, across a new year', () => {
    const stays = [
      stay('2026-06-01'), // before the period, still living there
      stay('2026-12-01'),
      stay('2026-12-31', '2027-01-20'),
      stay('2027-02-01'),
    ];

    expect(tenantGrowth(stays, 3, now)).toEqual([
      { month: '2026-12', movedIn: 2, movedOut: 0, tenants: 3 },
      { month: '2027-01', movedIn: 0, movedOut: 1, tenants: 2 },
      { month: '2027-02', movedIn: 1, movedOut: 0, tenants: 3 },
    ]);
  });

  it('ignores people who have not moved in yet', () => {
    const [current] = tenantGrowth([stay('2027-02-20'), stay('2027-03-01')], 1, now);

    expect(current).toEqual({ month: '2027-02', movedIn: 0, movedOut: 0, tenants: 0 });
  });
});

import { describe, expect, it } from 'vitest';
import { calculateSettlement } from '../../src/modules/move-outs/settlement.js';

const base = { depositHeld: 10_000, credit: 0, unpaidBills: [], deductions: [] };

describe('calculateSettlement', () => {
  it('gives back the deposit minus the deductions, line by line', () => {
    const result = calculateSettlement({
      ...base,
      deductions: [{ reason: 'Wall switches', amount: 5_000 }],
    });

    expect(result.lines).toEqual([
      { label: 'Deposit', amount: 10_000 },
      { label: 'Wall switches', amount: -5_000 },
    ]);
    expect(result).toMatchObject({ refund: 5_000, stillOwed: 0 });
  });

  it('pays open bills before deductions, and says what is still owed', () => {
    const result = calculateSettlement({
      ...base,
      unpaidBills: [{ label: 'rent 2027-01', amount: 8_000 }],
      deductions: [{ reason: 'Broken door', amount: 3_000 }],
    });

    expect(result).toMatchObject({ billsPaid: 8_000, refund: 0, stillOwed: 1_000 });
    expect(result.lines[1]).toEqual({ label: 'Unpaid rent 2027-01', amount: -8_000 });
  });

  it('never pays more bills than the deposit covers, and gives back money paid ahead', () => {
    const unpaidBills = [{ label: 'rent 2027-01', amount: 12_000 }];
    expect(calculateSettlement({ ...base, unpaidBills }).billsPaid).toBe(10_000);
    expect(calculateSettlement({ ...base, credit: 700 }).refund).toBe(10_700);
  });
});

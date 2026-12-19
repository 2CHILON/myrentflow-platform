/**
 * Works out what a tenant gets back. Pure calculation, no database, so the
 * rules can be tested on their own.
 */
export interface SettlementInput {
  depositHeld: number;
  /** Money paid ahead and never used for a bill. */
  credit: number;
  unpaidBills: { label: string; amount: number }[];
  deductions: { reason: string; amount: number }[];
}

export interface Settlement {
  /** The breakdown the tenant reads: the deposit first, then everything taken off. */
  lines: { label: string; amount: number }[];
  credit: number;
  /** The part of the deposit that pays open bills; this comes before deductions. */
  billsPaid: number;
  deductions: number;
  refund: number;
  /** What the tenant owes if the deposit was not enough. */
  stillOwed: number;
}

const sum = (list: { amount: number }[]) => list.reduce((total, item) => total + item.amount, 0);

export function calculateSettlement(input: SettlementInput): Settlement {
  const { depositHeld, credit, unpaidBills, deductions } = input;
  const bills = sum(unpaidBills);
  const balance = depositHeld + credit - bills - sum(deductions);
  return {
    lines: [
      { label: 'Deposit', amount: depositHeld },
      ...(credit > 0 ? [{ label: 'Paid ahead', amount: credit }] : []),
      ...unpaidBills.map(({ label, amount }) => ({ label: `Unpaid ${label}`, amount: -amount })),
      ...deductions.map(({ reason, amount }) => ({ label: reason, amount: -amount })),
    ],
    credit,
    billsPaid: Math.min(bills, depositHeld),
    deductions: sum(deductions),
    refund: Math.max(0, balance),
    stillOwed: Math.max(0, -balance),
  };
}

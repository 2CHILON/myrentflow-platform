import type { ReceivedFigures } from '../api/types';
import { formatMoney } from './format';

/** What can be ticked to be on the paper. */
export const PARTS = {
  names: 'Who paid',
  services: 'Subtract services (service charge, water, electricity, garbage)',
  repairs: 'Subtract repair costs',
  deposits: 'Deposits received',
  outstanding: 'Still to be paid',
} as const;
export type Part = keyof typeof PARTS;

/** The grand total of several properties. */
export function addUp(list: ReceivedFigures[]): ReceivedFigures {
  const total = (key: keyof ReceivedFigures) => list.reduce((sum, item) => sum + item[key], 0);
  return {
    received: total('received'),
    rent: total('rent'),
    serviceCharge: total('serviceCharge'),
    water: total('water'),
    electricity: total('electricity'),
    garbage: total('garbage'),
    fees: total('fees'),
    paidAhead: total('paidAhead'),
    deposits: total('deposits'),
    outstanding: total('outstanding'),
    repairs: total('repairs'),
  };
}

export interface Line {
  label: string;
  value: string;
  strong?: boolean;
}

/** The lines below a property or the grand total, from what came in to what is left. */
export function linesFor(figures: ReceivedFigures, parts: ReadonlySet<Part>): Line[] {
  const { received, paidAhead, deposits, outstanding, repairs } = figures;
  // One-off fees are the landlord's income too, so they stay with the rent.
  const rent = figures.rent + figures.fees;
  const lines: Line[] = [{ label: 'Received', value: formatMoney(received), strong: true }];
  const subtract = (label: string, amount: number) => {
    if (amount > 0) lines.push({ label: `Less ${label}`, value: `− ${formatMoney(amount)}` });
  };

  if (parts.has('services')) {
    subtract('service charge', figures.serviceCharge);
    subtract('water', figures.water);
    subtract('electricity', figures.electricity);
    subtract('garbage', figures.garbage);
    subtract('money paid ahead, not used for a bill yet', paidAhead);
    const label = figures.fees > 0 ? 'Rent and one-off fees' : 'Rent only';
    lines.push({ label, value: formatMoney(rent), strong: true });
  }
  if (parts.has('repairs')) {
    const left = (parts.has('services') ? rent : received) - repairs;
    const value = left < 0 ? `− ${formatMoney(-left)}` : formatMoney(left);
    lines.push({ label: 'Less repair costs', value: `− ${formatMoney(repairs)}` });
    lines.push({ label: 'Left after repairs', value, strong: true });
  }
  if (parts.has('deposits')) {
    lines.push({
      label: 'Deposits received (held for tenants, not in the amounts above)',
      value: formatMoney(deposits),
    });
  }
  if (parts.has('outstanding')) {
    lines.push({ label: 'Still to be paid', value: formatMoney(outstanding) });
  }
  return lines;
}

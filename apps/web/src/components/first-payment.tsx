import type { FirstPaymentLine } from '../api/types';
import { chargeNames, formatDay, formatMoney } from '../lib/format';

interface Props {
  lines: (FirstPaymentLine & { amountPaid?: number })[];
  total: number;
  dueDate: string;
}

/**
 * Deposit, first month and one-off fees, line by line with the total. Shown on
 * the invitation before Accept, and on the tenant's home until it is paid.
 */
export function FirstPaymentLines({ lines, total, dueDate }: Props) {
  return (
    <>
      <ul className="divide-y divide-line">
        {lines.map(({ type, amount, amountPaid, items }) => (
          <li key={type} className="flex justify-between gap-4 py-2">
            <div>
              <p>{chargeNames[type]}</p>
              {items?.map((item) => (
                <p key={item.label} className="text-sm text-muted">
                  {item.label}: {formatMoney(item.amount)}
                </p>
              ))}
            </div>
            <p className="shrink-0 text-right tabular-nums">
              {amountPaid !== undefined && amountPaid >= amount ? (
                <span className="text-muted line-through">{formatMoney(amount)}</span>
              ) : (
                formatMoney(amount)
              )}
            </p>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex justify-between gap-4 border-t-2 border-line pt-3 text-lg font-semibold">
        <p>Total</p>
        <p className="tabular-nums">{formatMoney(total)}</p>
      </div>
      <p className="mt-1 text-sm text-muted">Due on {formatDay(dueDate)}, the day you move in.</p>
    </>
  );
}

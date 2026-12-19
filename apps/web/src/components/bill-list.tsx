import type { Charge } from '../api/types';
import { chargeNames, formatDay, formatMoney, formatMonth } from '../lib/format';
import { Badge } from './badge';
import { Card } from './card';

/** Bills by month, newest first, for the tenant and for staff. */
export function BillList({ charges }: { charges: Charge[] }) {
  const months = [...new Set(charges.map(({ period }) => period))];
  if (months.length === 0) {
    return (
      <Card>
        <p className="text-muted">No bills yet.</p>
      </Card>
    );
  }
  return months.map((month) => (
    <Card key={month} title={formatMonth(month)}>
      <ul className="divide-y divide-line">
        {charges
          .filter(({ period }) => period === month)
          .map((charge) => (
            <Bill key={charge.id} charge={charge} />
          ))}
      </ul>
    </Card>
  ));
}

function Bill({ charge }: { charge: Charge }) {
  const { type, amount, amountPaid, status, dueDate, overdue, meter } = charge;
  return (
    <li className="flex justify-between gap-4 py-3">
      <div>
        <p className="font-medium">{chargeNames[type]}</p>
        {meter && (
          <p className="text-sm text-muted">
            {meter.previous} to {meter.current}: {meter.usage} units at {formatMoney(meter.rate)}
          </p>
        )}
        {status !== 'paid' && <p className="text-sm text-muted">Due {formatDay(dueDate)}</p>}
        {status === 'partly_paid' && (
          <p className="text-sm text-muted">{formatMoney(amountPaid)} paid</p>
        )}
      </div>
      <div className="shrink-0 space-y-1 text-right">
        <p className="tabular-nums">{formatMoney(amount)}</p>
        {status === 'paid' && <Badge tone="good">Paid</Badge>}
        {status !== 'paid' && overdue && <Badge tone="bad">Overdue</Badge>}
        {status !== 'paid' && !overdue && (
          <Badge tone="warn">{status === 'partly_paid' ? 'Partly paid' : 'To pay'}</Badge>
        )}
      </div>
    </li>
  );
}

import type { Charge } from '../api/types';
import { chargeNames, formatDay, formatMoney, formatMonth } from '../lib/format';
import { Badge } from './badge';
import { Card } from './card';
import { MeterIcon } from './meter-icon';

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

export function BillStatus({ charge: { status, overdue } }: { charge: Charge }) {
  if (status === 'paid') return <Badge tone="good">Paid</Badge>;
  if (overdue) return <Badge tone="bad">Overdue</Badge>;
  return <Badge tone="warn">{status === 'partly_paid' ? 'Partly paid' : 'To pay'}</Badge>;
}

function Bill({ charge }: { charge: Charge }) {
  const { type, amount, amountPaid, status, dueDate, meter, items } = charge;
  return (
    <li className="flex justify-between gap-4 py-3">
      <div>
        <p className="font-medium">
          {(type === 'water' || type === 'electricity') && <MeterIcon type={type} />}{' '}
          {chargeNames[type]}
        </p>
        {meter && (
          <p className="text-sm text-muted">
            {meter.previous} to {meter.current}: {meter.usage} units at {formatMoney(meter.rate)}
          </p>
        )}
        {items?.map((item) => (
          <p key={item.label} className="text-sm text-muted">
            {item.label}: {formatMoney(item.amount)}
          </p>
        ))}
        {status !== 'paid' && <p className="text-sm text-muted">Due {formatDay(dueDate)}</p>}
        {status === 'partly_paid' && (
          <p className="text-sm text-muted">{formatMoney(amountPaid)} paid</p>
        )}
      </div>
      <div className="shrink-0 space-y-1 text-right">
        <p className="tabular-nums">{formatMoney(amount)}</p>
        <BillStatus charge={charge} />
      </div>
    </li>
  );
}

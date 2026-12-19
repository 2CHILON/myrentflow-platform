import { hasPermission } from '@myrentflow/shared';
import { Link } from 'react-router';
import type { Bills, Charge, Payment } from '../../api/types';
import { Badge } from '../../components/badge';
import { ButtonLink } from '../../components/button';
import { Card, Figure, PageTitle } from '../../components/card';
import { Alert, ErrorMessage, Loading } from '../../components/feedback';
import { chargeNames, formatDay, formatMoney, formatMonth } from '../../lib/format';
import { useWorkspace, useWorkspaceQuery } from '../../session/workspace';
import { paymentStatus } from './payment-status';

export function BillsPage() {
  const { current } = useWorkspace();
  const bills = useWorkspaceQuery<Bills>('/me/bills');
  if (bills.isPending) return <Loading />;
  if (bills.isError) return <ErrorMessage error={bills.error} retry={() => void bills.refetch()} />;

  const { owed, overdue, credit, awaitingConfirmation, charges } = bills.data;
  const months = [...new Set(charges.map(({ period }) => period))];
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>Bills</PageTitle>
        {current && hasPermission(current.role, 'payment:create') && (
          <ButtonLink to="/pay">Pay rent</ButtonLink>
        )}
      </div>
      {overdue > 0 && <Alert tone="bad">{formatMoney(overdue)} is overdue.</Alert>}
      {awaitingConfirmation > 0 && (
        <Alert tone="warn">
          You reported {formatMoney(awaitingConfirmation)}. It counts once your landlord or
          caretaker confirms it.
        </Alert>
      )}
      <dl className="grid grid-cols-2 gap-3">
        <Figure label="You owe" value={formatMoney(owed)} />
        <Figure label="Paid ahead" value={formatMoney(credit)} />
      </dl>
      {months.length === 0 && (
        <Card>
          <p className="text-muted">No bills yet.</p>
        </Card>
      )}
      {months.map((month) => (
        <Card key={month} title={formatMonth(month)}>
          <ul className="divide-y divide-line">
            {charges
              .filter(({ period }) => period === month)
              .map((charge) => (
                <Bill key={charge.id} charge={charge} />
              ))}
          </ul>
        </Card>
      ))}
      <Payments />
    </>
  );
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

function Payments() {
  const list = useWorkspaceQuery<{ payments: Payment[] }>('/payments');
  if (list.isPending) return <Loading />;
  if (list.isError) return <ErrorMessage error={list.error} retry={() => void list.refetch()} />;
  const { payments } = list.data;
  return (
    <Card title="Payments and receipts">
      {payments.length === 0 && <p className="text-muted">No payments yet.</p>}
      <ul className="divide-y divide-line">
        {payments.map(({ id, amount, status, createdAt, receipt }) => (
          <li key={id}>
            <Link
              to={`/payments/${id}`}
              className="flex items-center justify-between gap-4 py-3 hover:text-brand"
            >
              <span>
                <span className="font-medium tabular-nums">{formatMoney(amount)}</span>
                <span className="block text-sm text-muted">
                  {formatDay(receipt?.paidAt ?? createdAt)}
                  {receipt && `, ${receipt.number}`}
                </span>
              </span>
              <Badge tone={paymentStatus[status].tone}>{paymentStatus[status].label}</Badge>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

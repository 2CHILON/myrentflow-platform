import { hasPermission } from '@myrentflow/shared';
import type { Bills, Payment } from '../../api/types';
import { BillList } from '../../components/bill-list';
import { ButtonLink } from '../../components/button';
import { Card, Figure, PageTitle } from '../../components/card';
import { Alert, ErrorMessage, Loading } from '../../components/feedback';
import { formatMoney } from '../../lib/format';
import { useWorkspace, useWorkspaceQuery } from '../../session/workspace';
import { PaymentList } from '../payment-list';

export function BillsPage() {
  const { current } = useWorkspace();
  const bills = useWorkspaceQuery<Bills>('/me/bills');
  if (bills.isPending) return <Loading />;
  if (bills.isError) return <ErrorMessage error={bills.error} retry={() => void bills.refetch()} />;

  const { owed, overdue, credit, awaitingConfirmation, charges } = bills.data;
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
      <BillList charges={charges} />
      <Payments />
    </>
  );
}

function Payments() {
  const list = useWorkspaceQuery<{ payments: Payment[] }>('/payments');
  if (list.isPending) return <Loading />;
  if (list.isError) return <ErrorMessage error={list.error} retry={() => void list.refetch()} />;
  return (
    <Card title="Payments and receipts">
      <PaymentList payments={list.data.payments} />
    </Card>
  );
}

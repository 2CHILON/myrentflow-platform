import { Link, useParams } from 'react-router';
import type { Payment } from '../../api/types';
import { Badge } from '../../components/badge';
import { Button } from '../../components/button';
import { Card, PageTitle } from '../../components/card';
import { Details } from '../../components/details';
import { ErrorMessage, Loading } from '../../components/feedback';
import { chargeNames, formatDay, formatMoment, formatMoney, formatMonth } from '../../lib/format';
import { useWorkspace, useWorkspaceQuery } from '../../session/workspace';
import { paymentStatus } from './payment-status';

const methods = { mpesa: 'M-Pesa', bank: 'Bank', deposit: 'From your deposit' };

/** Follows one payment; once it is confirmed this is the receipt. */
export function PaymentPage() {
  const { paymentId } = useParams();
  const { user, current } = useWorkspace();
  const query = useWorkspaceQuery<{ payment: Payment }>(`/payments/${paymentId}`, {
    // Keeps looking only while something is about to happen.
    refetchInterval: (data) => (data?.payment.status === 'pending' ? 3000 : false),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorMessage error={query.error} retry={() => void query.refetch()} />;

  const { amount, status, method, failureReason, createdAt, reportedCode, receipt } =
    query.data.payment;
  const { label, tone, explanation } = paymentStatus[status];
  return (
    <>
      <PageTitle>{receipt ? `Receipt ${receipt.number}` : 'Payment'}</PageTitle>
      <Card>
        <div aria-live="polite" className="space-y-2">
          <p className="text-3xl font-semibold tabular-nums">{formatMoney(amount)}</p>
          <Badge tone={tone}>{label}</Badge>
          <p className="text-muted">{explanation}</p>
          {failureReason && <p>Reason: {failureReason}</p>}
        </div>
      </Card>
      <Card title="Details">
        <Details
          rows={[
            ['Tenant', user.name],
            ['Organization', current?.organization.name],
            ['Method', methods[method]],
            ['M-Pesa code', receipt?.mpesaReceipt ?? reportedCode],
            ['Paid on', receipt?.paidAt ? formatDay(receipt.paidAt) : null],
            ['Sent', receipt ? null : formatMoment(createdAt)],
            ['Confirmed', receipt?.recordedAt ? formatMoment(receipt.recordedAt) : null],
            ['Confirmed by', receipt?.recordedBy],
          ]}
        />
      </Card>
      {receipt && (receipt.paidFor.length > 0 || receipt.credit > 0 || receipt.refunded > 0) && (
        <Card title="Used for">
          <Details
            rows={[
              ...receipt.paidFor.map(({ type, period, amount: part }): [string, string] => [
                `${chargeNames[type]}, ${formatMonth(period)}`,
                formatMoney(part),
              ]),
              ['Paid ahead', receipt.credit > 0 ? formatMoney(receipt.credit) : null],
              ['Paid back', receipt.refunded > 0 ? formatMoney(receipt.refunded) : null],
            ]}
          />
        </Card>
      )}
      <div className="flex flex-wrap items-center gap-5 print:hidden">
        {receipt && (
          <Button variant="secondary" onClick={() => window.print()}>
            Print or save as PDF
          </Button>
        )}
        <Link to="/bills" className="text-brand underline underline-offset-4">
          All bills and payments
        </Link>
      </div>
    </>
  );
}

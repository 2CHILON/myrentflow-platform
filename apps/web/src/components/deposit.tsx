import type { MoveOut, RefundTo } from '../api/types';
import { formatDay, formatMoney } from '../lib/format';
import { Details } from './details';

/** The breakdown of a deposit, the same for the tenant and the landlord. */
export function SettlementDetails({
  settlement: { lines, refund, stillOwed },
  forTenant = false,
}: {
  settlement: NonNullable<MoveOut['settlement']>;
  forTenant?: boolean;
}) {
  return (
    <Details
      rows={[
        ...lines.map((line): [string, string] => [line.label, formatMoney(line.amount)]),
        [
          forTenant ? 'Refund to you' : 'Refund',
          <strong key="refund">{formatMoney(refund)}</strong>,
        ],
        [
          forTenant ? 'You still owe' : 'The tenant still owes',
          stillOwed > 0 ? formatMoney(stillOwed) : null,
        ],
      ]}
    />
  );
}

export function RefundToDetails({ refundTo }: { refundTo: RefundTo }) {
  return (
    <Details
      rows={
        refundTo.method === 'mpesa'
          ? [['M-Pesa', refundTo.phone || 'No number yet']]
          : [
              ['Bank', refundTo.bankName],
              ['Name on the account', refundTo.accountName],
              ['Account number', refundTo.accountNumber],
            ]
      }
    />
  );
}

export function RefundPaidDetails({ refund }: { refund: NonNullable<MoveOut['refund']> }) {
  return (
    <Details
      rows={[
        ['Amount', formatMoney(refund.amount)],
        ['Method', refund.method === 'bank' ? 'Bank' : 'M-Pesa'],
        ['Transaction code', refund.transactionCode],
        ['Paid on', refund.paidOn ? formatDay(refund.paidOn) : null],
      ]}
    />
  );
}

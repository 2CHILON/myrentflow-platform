import type { Payment } from '../api/types';
import { Badge } from '../components/badge';
import { LinkRow, Rows } from '../components/rows';
import { Who } from '../components/who';
import { formatDay, formatMoney } from '../lib/format';
import { paymentStatus } from './payment-status';

/** Staff also see who paid. */
export function PaymentList({
  payments,
  withTenant = false,
}: {
  payments: Payment[];
  withTenant?: boolean;
}) {
  if (payments.length === 0) return <p className="text-muted">No payments yet.</p>;
  return (
    <Rows>
      {payments.map(({ id, tenancyId, amount, status, createdAt, receipt, reversal }) => {
        const number = receipt?.number ?? reversal?.number;
        return (
          <LinkRow
            key={id}
            to={`/payments/${id}`}
            title={formatMoney(amount)}
            below={
              <>
                {withTenant && (
                  <span className="block">
                    <Who tenancyId={tenancyId} />
                  </span>
                )}
                {formatDay(receipt?.paidAt ?? createdAt)}
                {number && `, ${number}`}
              </>
            }
            beside={<Badge tone={paymentStatus[status].tone}>{paymentStatus[status].label}</Badge>}
          />
        );
      })}
    </Rows>
  );
}

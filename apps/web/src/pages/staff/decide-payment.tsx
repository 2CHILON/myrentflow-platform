import { hasPermission } from '@myrentflow/shared';
import { api } from '../../api/client';
import type { Payment } from '../../api/types';
import { Card } from '../../components/card';
import { Field, Form } from '../../components/form';
import { Reveal } from '../../components/reveal';
import { formatMoney } from '../../lib/format';
import { useReload, useWorkspace } from '../../session/workspace';

/** What staff can do with a payment: confirm or reject a report, or undo a mistake. */
export function DecidePayment({ payment }: { payment: Payment }) {
  const { current } = useWorkspace();
  const reload = useReload();
  const { id, amount, status, method, reportedCode, handledBy } = payment;
  if (!current || !hasPermission(current.role, 'payment:confirm')) return null;

  const send = async (step: string, body?: object) => {
    await api(`/payments/${id}/${step}`, { method: 'POST', body });
    await reload();
  };
  if (status === 'reported') {
    return (
      <Card title="Did the money arrive?">
        <p className="mb-4">
          Look for <strong>{reportedCode}</strong> on your M-Pesa statement. The amount must be
          exactly <strong>{formatMoney(amount)}</strong>.
        </p>
        <Form submitLabel="Yes, it arrived" onSubmit={() => send('confirm')} />
        <Reveal label="No, or the amount is different">
          <Form submitLabel="Reject" onSubmit={({ reason }) => send('reject', { reason })}>
            <ReasonField hint="The tenant reads this." />
          </Form>
        </Reveal>
      </Card>
    );
  }
  // What M-Pesa itself confirmed, or what the deposit paid, cannot be undone here.
  if (status === 'confirmed' && handledBy && method !== 'deposit') {
    return (
      <Reveal label="Confirmed by mistake?">
        <p className="text-muted">
          This opens the bills again and tells the tenant. Both entries stay visible.
        </p>
        <Form
          submitLabel="Cancel this payment"
          onSubmit={({ reason }) => send('reverse', { reason })}
        >
          <ReasonField hint="The tenant reads this." />
        </Form>
      </Reveal>
    );
  }
  return null;
}

export function ReasonField({ hint }: { hint: string }) {
  return <Field label="Reason" name="reason" hint={hint} minLength={3} maxLength={200} required />;
}

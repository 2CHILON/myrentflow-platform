import { hasPermission } from '@myrentflow/shared';
import { useNavigate } from 'react-router';
import { api } from '../../api/client';
import type { Repair } from '../../api/types';
import { Card } from '../../components/card';
import { Details } from '../../components/details';
import { Alert } from '../../components/feedback';
import { Form, MoneyField, TextArea } from '../../components/form';
import { Reveal } from '../../components/reveal';
import { formatMoney } from '../../lib/format';
import { useReload, useWorkspace } from '../../session/workspace';

/** The staff side of a repair: what it costs, who agrees, and how far the work is. */
export function RepairWork({
  repair: { id, status },
  costs: { estimated, approved, approvedBy, needsApproval, final },
}: {
  repair: Repair;
  costs: NonNullable<Repair['costs']>;
}) {
  const { current } = useWorkspace();
  const navigate = useNavigate();
  const reload = useReload();
  const mayApprove = current !== null && hasPermission(current.role, 'repair:approve');
  const mayDelete = current !== null && hasPermission(current.role, 'repair:delete');

  const send = async (step: string, body?: object, method: 'POST' | 'PUT' = 'POST') => {
    await api(`/repairs/${id}/${step}`, { method, body });
    await reload();
  };
  return (
    <Card title="Cost and work">
      <p className="text-sm text-muted">
        Only staff see the costs. The tenant reads the messages below, so do not write costs there.
      </p>
      <Details
        rows={[
          ['Estimate', estimated === null ? 'None yet' : formatMoney(estimated)],
          ['Approved', approvedBy ? `${formatMoney(approved)} by ${approvedBy}` : null],
          ['Final cost', final === null ? null : formatMoney(final)],
        ]}
      />
      {status !== 'closed' && (
        <div className="mt-3 space-y-3">
          {needsApproval && !mayApprove && (
            <Alert tone="warn">Work can start once the landlord approves the cost.</Alert>
          )}
          {needsApproval && mayApprove && estimated !== null && (
            <Form
              submitLabel={`Approve ${formatMoney(estimated)}`}
              onSubmit={() => send('approve', { amount: estimated })}
            />
          )}
          {!needsApproval && status !== 'in_progress' && (
            <Form submitLabel="Start the work" onSubmit={() => send('start')} />
          )}
          <Reveal label={estimated === null ? 'Enter an estimate' : 'Change the estimate'}>
            <Form
              submitLabel="Save estimate"
              onSubmit={({ estimatedCost }) =>
                send('estimate', { estimatedCost: Number(estimatedCost) }, 'PUT')
              }
            >
              <MoneyField
                label="Estimated cost (KES)"
                name="estimatedCost"
                min={0}
                defaultValue={estimated ?? undefined}
                hint={
                  mayApprove
                    ? 'You may approve costs, so saving it also approves it.'
                    : 'The landlord is asked to approve it.'
                }
                required
              />
            </Form>
          </Reveal>
          <Reveal label="Close this repair">
            <Form
              submitLabel="Close repair"
              onSubmit={({ cost, resolution }) =>
                send('close', { cost: Number(cost), ...(resolution ? { resolution } : {}) })
              }
            >
              <MoneyField
                label="What it cost in the end (KES)"
                name="cost"
                min={0}
                defaultValue={approved}
                hint="0 if it was free."
                required
              />
              <TextArea
                label="What was done? The tenant reads this. (optional)"
                name="resolution"
                maxLength={2000}
              />
            </Form>
          </Reveal>
        </div>
      )}
      {mayDelete && (
        <Reveal label="Delete this repair">
          <p className="text-muted">
            It disappears for everyone, also for the tenant. A final cost stays in the reports.
          </p>
          <Form
            submitLabel="Delete for everyone"
            onSubmit={async () => {
              await api(`/repairs/${id}`, { method: 'DELETE' });
              await navigate('/repairs', { replace: true });
            }}
          />
        </Reveal>
      )}
    </Card>
  );
}

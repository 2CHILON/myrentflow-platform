import { hasPermission } from '@myrentflow/shared';
import { Link, useParams } from 'react-router';
import { api } from '../../api/client';
import type { StaffMoveOut } from '../../api/types';
import { Badge, type Tone } from '../../components/badge';
import { Card, PageTitle } from '../../components/card';
import { RefundPaidDetails, SettlementDetails } from '../../components/deposit';
import { ErrorMessage, Loading } from '../../components/feedback';
import { Form } from '../../components/form';
import { Reveal } from '../../components/reveal';
import { LinkRow, Rows } from '../../components/rows';
import { Who } from '../../components/who';
import { formatDay } from '../../lib/format';
import { useReload, useWorkspace, useWorkspaceQuery } from '../../session/workspace';
import { ReasonField } from './decide-payment';
import { SettleDeposit } from './settle-deposit';

type Status = StaffMoveOut['status'];
const statuses: Record<Status, { label: string; tone: Tone; explanation: string }> = {
  requested: {
    label: 'Needs an answer',
    tone: 'warn',
    explanation: 'This is shorter than the normal notice, so a landlord or manager decides.',
  },
  scheduled: {
    label: 'Date is fixed',
    tone: 'neutral',
    explanation: 'Read the meters on or before the last day; later readings are not billed.',
  },
  settling: {
    label: 'Deposit to settle',
    tone: 'warn',
    explanation: 'The tenant has left. Check the house, then settle the deposit.',
  },
  completed: { label: 'Completed', tone: 'good', explanation: 'Everything is settled.' },
  cancelled: { label: 'Cancelled', tone: 'neutral', explanation: 'The tenant is staying.' },
};
const isOver = ({ status }: StaffMoveOut) => status === 'completed' || status === 'cancelled';

export function MoveOutsPage() {
  const list = useWorkspaceQuery<{ moveOuts: StaffMoveOut[] }>('/move-outs');
  if (list.isPending) return <Loading />;
  if (list.isError) return <ErrorMessage error={list.error} retry={() => void list.refetch()} />;

  const { moveOuts } = list.data;
  const rows = (some: StaffMoveOut[]) => (
    <Rows>
      {some.map(({ id, tenancyId, status, moveOutDate }) => (
        <LinkRow
          key={id}
          to={`/move-outs/${id}`}
          title={<Who tenancyId={tenancyId} />}
          below={`Last day ${formatDay(moveOutDate)}`}
          beside={<Badge tone={statuses[status].tone}>{statuses[status].label}</Badge>}
        />
      ))}
    </Rows>
  );
  const now = moveOuts.filter((moveOut) => !isOver(moveOut));
  const before = moveOuts.filter(isOver);
  return (
    <>
      <PageTitle>Moving out</PageTitle>
      <Card title="Now">
        {now.length === 0 && <p className="text-muted">Nobody is moving out.</p>}
        {rows(now)}
      </Card>
      {before.length > 0 && <Card title="Earlier">{rows(before)}</Card>}
    </>
  );
}

export function MoveOutPage() {
  const { moveOutId } = useParams();
  const { current } = useWorkspace();
  const reload = useReload();
  const query = useWorkspaceQuery<{ moveOut: StaffMoveOut }>(`/move-outs/${moveOutId}`);
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorMessage error={query.error} retry={() => void query.refetch()} />;

  const { moveOut } = query.data;
  const { id, tenancyId, status, moveOutDate, noticeDays, reason, cancelReason, requestedBy } =
    moveOut;
  const { settlement, refund } = moveOut;
  const { label, tone, explanation } = statuses[status];
  const mayDecide = current !== null && hasPermission(current.role, 'moveout:approve');
  const send = async (step: string, body?: object) => {
    await api(`/move-outs/${id}/${step}`, { method: 'POST', body });
    await reload();
  };
  return (
    <>
      <PageTitle>
        <Who tenancyId={tenancyId} />
      </PageTitle>
      <Card>
        <div className="space-y-2">
          <Badge tone={tone}>{label}</Badge>
          <p className="text-xl font-semibold">Last day: {formatDay(moveOutDate)}</p>
          <p className="text-muted">{explanation}</p>
          {reason && <p>Reason: {reason}</p>}
          {cancelReason && <p>Cancelled: {cancelReason}</p>}
          <p className="text-sm text-muted">
            Entered by {requestedBy}. Normal notice: {noticeDays} days.
          </p>
          <Link
            to={`/tenants/${tenancyId}`}
            className="inline-block text-brand underline underline-offset-4"
          >
            Bills and contact details
          </Link>
        </div>
        {mayDecide && status === 'requested' && (
          <div className="mt-4">
            <Form
              submitLabel={`Accept ${formatDay(moveOutDate)}`}
              onSubmit={() => send('approve')}
            />
          </div>
        )}
        {mayDecide && (status === 'requested' || status === 'scheduled') && (
          <Reveal label={status === 'requested' ? 'Decline' : 'Cancel this move-out'}>
            <Form
              submitLabel={status === 'requested' ? 'Decline, the tenant stays' : 'Cancel move-out'}
              onSubmit={({ reason: why }) => send('cancel', { reason: why })}
            >
              <ReasonField hint="The tenant reads this." />
            </Form>
          </Reveal>
        )}
      </Card>
      {status === 'settling' && mayDecide && <SettleDeposit moveOut={moveOut} />}
      {status === 'completed' && settlement && (
        <Card title="Deposit">
          <SettlementDetails settlement={settlement} />
        </Card>
      )}
      {refund && refund.amount > 0 && (
        <Card title="Refund paid">
          <RefundPaidDetails refund={refund} />
        </Card>
      )}
    </>
  );
}

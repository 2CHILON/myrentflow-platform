import { hasPermission } from '@myrentflow/shared';
import type { OccupancyReport, Payment, Repair, StaffMoveOut } from '../../api/types';
import { Badge } from '../../components/badge';
import { ButtonLink } from '../../components/button';
import { Card, Figure } from '../../components/card';
import { ErrorMessage, Loading } from '../../components/feedback';
import { LinkRow, Rows } from '../../components/rows';
import { formatMonth } from '../../lib/format';
import { useWorkspace, useWorkspaceQuery } from '../../session/workspace';

export function StaffHome() {
  const report = useWorkspaceQuery<OccupancyReport>('/stats/occupancy?months=6');
  if (report.isPending) return <Loading />;
  if (report.isError) {
    return <ErrorMessage error={report.error} retry={() => void report.refetch()} />;
  }

  const { totals, properties, growth } = report.data;
  return (
    <>
      <ToDo />
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure label="Units filled" value={`${totals.filled} of ${totals.units}`} />
        <Figure label="Empty" value={totals.vacant} />
        <Figure label="Soon empty" value={totals.soonEmpty} />
        <Figure label="Tenants" value={totals.tenants} />
      </dl>
      <Card title="Properties">
        {properties.length === 0 && <NoProperties />}
        <Rows>
          {properties.map((property) => (
            <LinkRow
              key={property.id}
              to={`/properties/${property.id}`}
              title={property.name}
              below={property.location.city}
              beside={
                <>
                  {property.occupancyPercent}%
                  <span className="block text-sm text-muted">
                    {property.filled} of {property.units} filled
                  </span>
                </>
              }
            />
          ))}
        </Rows>
      </Card>
      <Growth growth={growth} />
    </>
  );
}

/** The first thing someone sees after creating an organization. */
function NoProperties() {
  const { current } = useWorkspace();
  if (!current || !hasPermission(current.role, 'property:manage')) {
    return <p className="text-muted">No properties yet.</p>;
  }
  return (
    <div className="space-y-4">
      <p className="text-muted">
        Add your first building. After that you can invite the people who live there.
      </p>
      <ButtonLink to="/properties/new">Add a property</ButtonLink>
    </div>
  );
}

/** What is waiting for this person. */
function ToDo() {
  const { current } = useWorkspace();
  const payments = useWorkspaceQuery<{ payments: Payment[] }>('/payments');
  const repairs = useWorkspaceQuery<{ repairs: Repair[] }>('/repairs');
  const moveOuts = useWorkspaceQuery<{ moveOuts: StaffMoveOut[] }>('/move-outs');
  if (!current) return null;
  const failed = [payments, repairs, moveOuts].find(({ isError }) => isError);
  if (failed?.error) {
    return <ErrorMessage error={failed.error} retry={() => void failed.refetch()} />;
  }
  if (!payments.data || !repairs.data || !moveOuts.data) return <Loading />;

  const reported = payments.data.payments.filter(({ status }) => status === 'reported').length;
  const open = repairs.data.repairs.filter(({ status }) => status !== 'closed');
  const toApprove = open.filter(({ costs }) => costs?.needsApproval).length;
  const leaving = moveOuts.data.moveOuts;
  const inStatus = (wanted: StaffMoveOut['status']) =>
    leaving.filter(({ status }) => status === wanted).length;
  const mayApprove = hasPermission(current.role, 'repair:approve');
  const maySettle = hasPermission(current.role, 'moveout:approve');
  const waiting = [
    { to: '/payments', title: 'Payments to confirm', count: reported },
    { to: '/repairs', title: 'Repair costs to approve', count: mayApprove ? toApprove : 0 },
    { to: '/repairs', title: 'Open repairs', count: open.length },
    {
      to: '/move-outs',
      title: 'Early move-outs to answer',
      count: maySettle ? inStatus('requested') : 0,
    },
    { to: '/move-outs', title: 'Deposits to settle', count: maySettle ? inStatus('settling') : 0 },
  ].filter(({ count }) => count > 0);
  return (
    <Card title="Waiting for you">
      {waiting.length === 0 && <p className="text-muted">Nothing right now.</p>}
      <Rows>
        {waiting.map(({ to, title, count }) => (
          <LinkRow
            key={title}
            to={to}
            title={title}
            beside={<Badge tone="warn">{String(count)}</Badge>}
          />
        ))}
      </Rows>
    </Card>
  );
}

function Growth({ growth }: { growth: OccupancyReport['growth'] }) {
  return (
    <Card title="Tenants over time">
      <table className="w-full text-right tabular-nums">
        <thead className="text-sm text-muted">
          <tr>
            <th className="py-2 text-left font-normal">Month</th>
            <th className="font-normal">In</th>
            <th className="font-normal">Out</th>
            <th className="font-normal">Tenants</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {[...growth].reverse().map(({ month, movedIn, movedOut, tenants }) => (
            <tr key={month}>
              <th className="py-2 text-left font-normal">{formatMonth(month)}</th>
              <td>{movedIn}</td>
              <td>{movedOut}</td>
              <td className="font-medium">{tenants}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

import type { MyHome, OccupancyReport } from '../api/types';
import { Card, Figure, PageTitle } from '../components/card';
import { Alert, ErrorMessage, Loading } from '../components/feedback';
import { formatDay, formatMoney } from '../lib/format';
import { useWorkspace, useWorkspaceQuery } from '../session/workspace';
import { Invitations } from './invitations';

export function HomePage() {
  const { user, current } = useWorkspace();
  const isTenant = current?.role === 'tenant' || current?.role === 'former_tenant';
  return (
    <>
      <PageTitle>Hello, {user.name.split(' ')[0]}</PageTitle>
      <Invitations />
      {isTenant ? <TenantHome /> : <StaffHome />}
    </>
  );
}

function TenantHome() {
  const home = useWorkspaceQuery<MyHome>('/me/home');
  const bills = useWorkspaceQuery<{ owed: number; credit: number }>('/me/bills');

  if (home.isPending) return <Loading />;
  if (home.isError) return <ErrorMessage error={home.error} retry={() => void home.refetch()} />;

  const { tenancy, property, unit } = home.data;
  const place = `${property.name ?? 'your home'}, ${unit.doorNumber ?? ''}`;
  return (
    <>
      {tenancy.status === 'notice_given' && tenancy.moveOutDate && (
        <Alert tone="info">You are moving out on {formatDay(tenancy.moveOutDate)}.</Alert>
      )}
      {tenancy.vacatedAt && (
        <Alert tone="info">
          You vacated {place} on {formatDay(tenancy.vacatedAt)}. Your records stay available here.
        </Alert>
      )}
      {tenancy.status === 'vacated' && (
        <Alert tone="warn">We are processing your deposit refund.</Alert>
      )}
      <Card title={place}>
        {property.location && (
          <p className="text-muted">
            {[property.location.address, property.location.city].filter(Boolean).join(', ')}
          </p>
        )}
        <p className="text-muted">Tenant since {formatDay(tenancy.startDate)}</p>
      </Card>
      {bills.isError && <ErrorMessage error={bills.error} retry={() => void bills.refetch()} />}
      {bills.data && (
        <dl className="grid grid-cols-2 gap-3">
          <Figure label="You owe" value={formatMoney(bills.data.owed)} />
          <Figure label="Paid ahead" value={formatMoney(bills.data.credit)} />
        </dl>
      )}
    </>
  );
}

function StaffHome() {
  const report = useWorkspaceQuery<OccupancyReport>('/stats/occupancy?months=1');
  if (report.isPending) return <Loading />;
  if (report.isError) {
    return <ErrorMessage error={report.error} retry={() => void report.refetch()} />;
  }

  const { totals, properties } = report.data;
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure label="Units filled" value={`${totals.filled} of ${totals.units}`} />
        <Figure label="Empty" value={totals.vacant} />
        <Figure label="Soon empty" value={totals.soonEmpty} />
        <Figure label="Tenants" value={totals.tenants} />
      </dl>
      <Card title="Properties">
        {properties.length === 0 && <p className="text-muted">No properties yet.</p>}
        <ul className="divide-y divide-line">
          {properties.map((property) => (
            <li key={property.id} className="flex justify-between gap-4 py-3">
              <span>
                <span className="font-medium">{property.name}</span>
                <span className="block text-sm text-muted">{property.location.city}</span>
              </span>
              <span className="text-right tabular-nums">
                {property.occupancyPercent}%
                <span className="block text-sm text-muted">
                  {property.filled} of {property.units} filled
                </span>
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

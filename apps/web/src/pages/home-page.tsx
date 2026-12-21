import { hasPermission } from '@myrentflow/shared';
import { Link } from 'react-router';
import type { Bills, MyHome } from '../api/types';
import { ButtonLink } from '../components/button';
import { Card, Figure, PageTitle } from '../components/card';
import { FirstPaymentLines } from '../components/first-payment';
import { Alert, ErrorMessage, Loading } from '../components/feedback';
import { Photos } from '../components/photos';
import { dayOfMonth, formatDay, formatMoney, isTenant } from '../lib/format';
import { useWorkspace, useWorkspaceQuery } from '../session/workspace';
import { Invitations } from './invitations';
import { StaffHome } from './staff/staff-home';

export function HomePage() {
  const { user, current } = useWorkspace();
  return (
    <>
      <PageTitle>Hello, {user.name.split(' ')[0]}</PageTitle>
      <Invitations />
      {isTenant(current?.role) ? <TenantHome /> : <StaffHome />}
    </>
  );
}

function TenantHome() {
  const { current } = useWorkspace();
  const livesHere = current !== null && hasPermission(current.role, 'payment:create');
  const home = useWorkspaceQuery<MyHome>('/me/home');
  const bills = useWorkspaceQuery<Bills>('/me/bills');

  if (home.isPending) return <Loading />;
  if (home.isError) return <ErrorMessage error={home.error} retry={() => void home.refetch()} />;

  const { tenancy, property, unit, images, firstPayment } = home.data;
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
        <Alert tone="warn">
          We are processing your deposit refund.{' '}
          <Link to="/moving-out" className="font-medium underline underline-offset-4">
            Follow it here
          </Link>
        </Alert>
      )}
      {firstPayment && (
        <Card title="Your first payment">
          <p className="mb-2 text-muted">
            Welcome! This is what you pay to move in: the deposit, your first month and any one-off
            fees.
          </p>
          <FirstPaymentLines {...firstPayment} />
          {firstPayment.owed < firstPayment.total && (
            <p className="mt-2 font-medium">Still to pay: {formatMoney(firstPayment.owed)}</p>
          )}
          {livesHere && (
            <div className="mt-4">
              <ButtonLink to="/pay">Pay now</ButtonLink>
            </div>
          )}
        </Card>
      )}
      <Card title={place}>
        {property.location && (
          <p className="text-muted">
            {[property.location.address, property.location.city].filter(Boolean).join(', ')}
          </p>
        )}
        <p className="text-muted">Tenant since {formatDay(tenancy.startDate)}</p>
        {home.data.rentDueDay && livesHere && (
          <p className="text-muted">
            Rent is due on the {dayOfMonth(home.data.rentDueDay)} of every month
          </p>
        )}
        {images.length > 0 && (
          <div className="mt-4">
            <Photos photos={images} />
          </div>
        )}
      </Card>
      {bills.isError && <ErrorMessage error={bills.error} retry={() => void bills.refetch()} />}
      {bills.data && bills.data.overdue > 0 && (
        <Alert tone="bad">{formatMoney(bills.data.overdue)} is overdue.</Alert>
      )}
      {bills.data && (
        <dl className="grid grid-cols-2 gap-3">
          <Figure label="You owe" value={formatMoney(bills.data.owed)} />
          <Figure label="Paid ahead" value={formatMoney(bills.data.credit)} />
        </dl>
      )}
      <div className="flex flex-wrap gap-3">
        {livesHere && (
          <>
            <ButtonLink to="/pay">Pay rent</ButtonLink>
            <ButtonLink to="/repairs/new" variant="secondary">
              Report a repair
            </ButtonLink>
            <ButtonLink to="/calendar" variant="secondary">
              Calendar
            </ButtonLink>
          </>
        )}
        <ButtonLink to="/moving-out" variant="secondary">
          {livesHere ? 'Moving out' : 'Your deposit'}
        </ButtonLink>
      </div>
    </>
  );
}

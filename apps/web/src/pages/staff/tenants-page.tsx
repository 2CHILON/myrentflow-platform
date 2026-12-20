import { hasPermission } from '@myrentflow/shared';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { api } from '../../api/client';
import type { Balances, Bills, MoveOut, Tenancy } from '../../api/types';
import { Badge } from '../../components/badge';
import { BillList } from '../../components/bill-list';
import { ButtonLink } from '../../components/button';
import { Card, Figure, PageTitle } from '../../components/card';
import { Details } from '../../components/details';
import { Alert, ErrorMessage, Loading } from '../../components/feedback';
import { Field, Form, MoneyField } from '../../components/form';
import { Reveal } from '../../components/reveal';
import { LinkRow, Rows } from '../../components/rows';
import { Place, useTenancies } from '../../components/who';
import { formatDay, formatMoney, today } from '../../lib/format';
import { useReload, useWorkspace, useWorkspaceQuery } from '../../session/workspace';
import { ReasonField } from './decide-payment';

const livesThere = ({ status }: Tenancy) => status === 'active' || status === 'notice_given';

export function TenantsPage() {
  const list = useTenancies();
  const balances = useWorkspaceQuery<Balances>('/balances');
  const [search, setSearch] = useState('');
  if (list.isPending) return <Loading />;
  if (list.isError) return <ErrorMessage error={list.error} retry={() => void list.refetch()} />;

  const wanted = search.trim().toLowerCase();
  const found = list.data.tenancies
    .filter(({ tenant, doorNumber }) =>
      `${tenant?.name ?? ''} ${doorNumber ?? ''} ${tenant?.phone ?? ''}`
        .toLowerCase()
        .includes(wanted),
    )
    .sort((a, b) =>
      (a.doorNumber ?? '').localeCompare(b.doorNumber ?? '', undefined, { numeric: true }),
    );
  const owedBy = new Map(balances.data?.balances.map(({ tenancyId, owed }) => [tenancyId, owed]));
  const rows = (tenancies: Tenancy[]) => (
    <Rows>
      {tenancies.map(({ id, tenant, propertyId, unitId, status }) => (
        <LinkRow
          key={id}
          to={`/tenants/${id}`}
          title={tenant?.name ?? 'Unknown'}
          below={<Place propertyId={propertyId} unitId={unitId} />}
          beside={
            <>
              {owedBy.has(id) && (
                <span className="block text-sm">Owes {formatMoney(owedBy.get(id) ?? 0)}</span>
              )}
              {status === 'notice_given' && <Badge tone="warn">Moving out</Badge>}
            </>
          }
        />
      ))}
    </Rows>
  );
  const current = found.filter(livesThere);
  const left = found.filter((tenancy) => !livesThere(tenancy));
  return (
    <>
      <PageTitle>Tenants</PageTitle>
      <Field
        label="Search"
        name="search"
        type="search"
        placeholder="Name, door or phone"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <Card title="Living there">
        {current.length === 0 && <p className="text-muted">No tenants found.</p>}
        {rows(current)}
      </Card>
      {left.length > 0 && <Card title="Moved out">{rows(left)}</Card>}
    </>
  );
}

export function TenantPage() {
  const { tenancyId } = useParams();
  const { current } = useWorkspace();
  const list = useTenancies();
  const bills = useWorkspaceQuery<Bills>(`/tenancies/${tenancyId}/bills`);
  if (list.isPending || bills.isPending) return <Loading />;
  if (list.isError || bills.isError) {
    const error = list.error ?? bills.error ?? new Error('Something went wrong');
    const retry = () => void Promise.all([list.refetch(), bills.refetch()]);
    return <ErrorMessage error={error} retry={retry} />;
  }
  const tenancy = list.data.tenancies.find(({ id }) => id === tenancyId);
  if (!tenancy) return <ErrorMessage error={new Error('We could not find this tenant.')} />;

  const { tenant, terms, status, moveOutDate, vacatedAt } = tenancy;
  const { owed, overdue, credit, charges } = bills.data;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>{tenant?.name ?? 'Unknown'}</PageTitle>
        {status !== 'closed' && (
          <ButtonLink to={`/payments/new?tenant=${tenancy.id}`}>Record a payment</ButtonLink>
        )}
      </div>
      {status === 'notice_given' && moveOutDate && (
        <Alert tone="warn">Moving out on {formatDay(moveOutDate)}.</Alert>
      )}
      {overdue > 0 && <Alert tone="bad">{formatMoney(overdue)} is overdue.</Alert>}
      <dl className="grid grid-cols-2 gap-3">
        <Figure label="Owes" value={formatMoney(owed)} />
        <Figure label="Paid ahead" value={formatMoney(credit)} />
      </dl>
      <Card title="Details">
        <Details
          rows={[
            ['Home', <Place key="home" propertyId={tenancy.propertyId} unitId={tenancy.unitId} />],
            [
              'Phone',
              tenant?.phone && (
                <a href={`tel:${tenant.phone}`} className="text-brand underline underline-offset-4">
                  {tenant.phone}
                </a>
              ),
            ],
            ['Email', tenant?.email],
            ['Tenant since', formatDay(tenancy.startDate)],
            ['Moved out', vacatedAt && formatDay(vacatedAt)],
            ['Rent', formatMoney(terms.rentAmount)],
            ['Service charge', terms.serviceCharge > 0 ? formatMoney(terms.serviceCharge) : null],
            ['Deposit', formatMoney(terms.depositAmount)],
          ]}
        />
        {livesThere(tenancy) && current && hasPermission(current.role, 'lease_terms:manage') && (
          <ChangeTerms tenancy={tenancy} />
        )}
        {status === 'active' && current && hasPermission(current.role, 'account:close') && (
          <EndTenancy tenancyId={tenancy.id} />
        )}
      </Card>
      <BillList charges={charges} />
    </>
  );
}

/** What this tenant agreed to pay. The rent of the unit is only for whoever comes next. */
function ChangeTerms({ tenancy }: { tenancy: Tenancy }) {
  const reload = useReload();
  const [saved, setSaved] = useState(false);
  const { id, terms } = tenancy;
  return (
    <>
      <Reveal label="Change what they pay">
        <p className="text-muted">
          The new amounts count from the next bill; bills that exist already stay as they are.
          MyRentFlow does not tell the tenant, so agree on it with them first.
        </p>
        <Form
          submitLabel="Save amounts"
          onSubmit={async ({ rentAmount, depositAmount, serviceCharge }) => {
            setSaved(false);
            await api(`/tenancies/${id}/terms`, {
              method: 'PATCH',
              body: {
                rentAmount: Number(rentAmount),
                depositAmount: Number(depositAmount),
                serviceCharge: Number(serviceCharge),
              },
            });
            await reload();
            setSaved(true);
          }}
        >
          <MoneyField
            label="Rent per month"
            name="rentAmount"
            min={0}
            defaultValue={terms.rentAmount}
            required
          />
          <MoneyField
            label="Service charge per month"
            name="serviceCharge"
            min={0}
            defaultValue={terms.serviceCharge}
            required
          />
          <MoneyField
            label="Deposit"
            name="depositAmount"
            min={0}
            defaultValue={terms.depositAmount}
            required
          />
        </Form>
      </Reveal>
      <div aria-live="polite">
        {saved && <Alert tone="good">Saved. The next bill has the new amounts.</Alert>}
      </div>
    </>
  );
}

/** For example when the tenant gave notice in person. */
function EndTenancy({ tenancyId }: { tenancyId: string }) {
  const navigate = useNavigate();
  return (
    <Reveal label="End this tenancy">
      <p className="text-muted">
        The tenant is told at once. You can cancel it until the last day is over.
      </p>
      <Form
        submitLabel="End tenancy"
        onSubmit={async ({ moveOutDate, reason }) => {
          const { moveOut } = await api<{ moveOut: MoveOut }>('/move-outs/by-staff', {
            method: 'POST',
            body: { tenancyId, moveOutDate, reason },
          });
          await navigate(`/move-outs/${moveOut.id}`);
        }}
      >
        <Field
          label="Last day"
          name="moveOutDate"
          type="date"
          min={today()}
          max={today(365)}
          required
        />
        <ReasonField hint="The tenant reads this." />
      </Form>
    </Reveal>
  );
}

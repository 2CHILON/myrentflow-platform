import { useNavigate, useSearchParams } from 'react-router';
import { api } from '../../api/client';
import type { Balances, Payment } from '../../api/types';
import { Badge } from '../../components/badge';
import { ButtonLink } from '../../components/button';
import { Card, Figure, PageTitle } from '../../components/card';
import { ErrorMessage, Loading } from '../../components/feedback';
import { Field, Form, MoneyField, Select } from '../../components/form';
import { LinkRow, Rows } from '../../components/rows';
import { useTenancies } from '../../components/who';
import { formatMoney, today } from '../../lib/format';
import { useWorkspaceQuery } from '../../session/workspace';
import { PaymentList } from '../payment-list';

export function PaymentsPage() {
  const list = useWorkspaceQuery<{ payments: Payment[] }>('/payments');
  const balances = useWorkspaceQuery<Balances>('/balances');
  if (list.isPending || balances.isPending) return <Loading />;
  if (list.isError || balances.isError) {
    const error = list.error ?? balances.error ?? new Error('Something went wrong');
    const retry = () => void Promise.all([list.refetch(), balances.refetch()]);
    return <ErrorMessage error={error} retry={retry} />;
  }

  const { payments } = list.data;
  const toConfirm = payments.filter(({ status }) => status === 'reported');
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>Payments</PageTitle>
        <ButtonLink to="/payments/new">Record a payment</ButtonLink>
      </div>
      {toConfirm.length > 0 && (
        <Card title="To confirm">
          <PaymentList payments={toConfirm} withTenant />
        </Card>
      )}
      <dl className="grid grid-cols-2 gap-3">
        <Figure label="Still to be paid" value={formatMoney(balances.data.owed)} />
        <Figure label="Overdue" value={formatMoney(balances.data.overdue)} />
      </dl>
      <Card title="Who owes">
        {balances.data.balances.length === 0 && <p className="text-muted">Nobody owes anything.</p>}
        <Rows>
          {balances.data.balances.map(({ tenancyId, tenantName, doorNumber, owed, overdue }) => (
            <LinkRow
              key={tenancyId}
              to={`/tenants/${tenancyId}`}
              title={tenantName}
              below={doorNumber}
              beside={
                <>
                  <span className="block">{formatMoney(owed)}</span>
                  {overdue > 0 && <Badge tone="bad">{`${formatMoney(overdue)} overdue`}</Badge>}
                </>
              }
            />
          ))}
        </Rows>
      </Card>
      <Card title="All payments">
        <PaymentList payments={payments} withTenant />
      </Card>
    </>
  );
}

/** For money that arrived without the tenant reporting it. */
export function RecordPaymentPage() {
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const list = useTenancies();
  if (list.isPending) return <Loading />;
  if (list.isError) return <ErrorMessage error={list.error} retry={() => void list.refetch()} />;

  const tenants = list.data.tenancies.filter(({ status }) => status !== 'closed');
  return (
    <>
      <PageTitle>Record a payment</PageTitle>
      <Card>
        <p className="mb-4 text-muted">
          Only record money you see on your M-Pesa statement. The tenant gets a receipt with your
          name on it.
        </p>
        <Form
          submitLabel="Record payment"
          onSubmit={async ({ tenancyId, mpesaCode, amount, paidOn }) => {
            const { payment } = await api<{ payment: Payment }>('/payments/records', {
              method: 'POST',
              body: { tenancyId, mpesaCode, amount: Number(amount), paidOn },
            });
            await navigate(`/payments/${payment.id}`, { replace: true });
          }}
        >
          <Select
            label="Tenant"
            name="tenancyId"
            defaultValue={search.get('tenant') ?? ''}
            options={[
              ['', 'Choose a tenant'],
              ...tenants.map(
                ({ id, doorNumber, tenant }) =>
                  [id, `${doorNumber ?? ''} ${tenant?.name ?? 'Unknown'}`] as const,
              ),
            ]}
            required
          />
          <Field
            label="M-Pesa code"
            name="mpesaCode"
            autoComplete="off"
            autoCapitalize="characters"
            placeholder="TLJ7ABC123"
            minLength={10}
            maxLength={10}
            required
          />
          <MoneyField label="Amount (KES)" name="amount" max={250_000} required />
          <Field
            label="Paid on"
            name="paidOn"
            type="date"
            max={today()}
            defaultValue={today()}
            required
          />
        </Form>
      </Card>
    </>
  );
}

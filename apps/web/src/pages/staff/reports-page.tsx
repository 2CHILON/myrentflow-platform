import { useState } from 'react';
import type { Collected, RefundReport, RentReport, RepairReport } from '../../api/types';
import { Card, Figure, PageTitle } from '../../components/card';
import { Details } from '../../components/details';
import { ErrorMessage, Loading } from '../../components/feedback';
import { Select } from '../../components/form';
import { LinkRow, Rows } from '../../components/rows';
import { formatMoney, formatMonth, lastMonths } from '../../lib/format';
import { useWorkspaceQuery } from '../../session/workspace';
import { RentIn } from './rent-in';

export function ReportsPage() {
  const months = lastMonths(24);
  const [period, setPeriod] = useState(months[0]!);
  return (
    <>
      <div className="print:hidden">
        <PageTitle>Reports</PageTitle>
      </div>
      <RentIn />
      <div className="space-y-5 pt-4 print:hidden">
        <h2 className="text-xl font-semibold">Overview of a month</h2>
        <Select
          label="Month"
          value={period}
          onChange={(event) => setPeriod(event.target.value)}
          options={months.map((month) => [month, formatMonth(month)] as const)}
        />
        <Bills period={period} />
        <Repairs period={period} />
        <Refunds period={period} />
      </div>
    </>
  );
}

/** Says both amounts in words: "12,000 of 50,000" is easy to misread. */
const paidAndOpen = ({ collected, outstanding }: Collected) =>
  outstanding > 0
    ? `${formatMoney(collected)} paid, ${formatMoney(outstanding)} still to be paid`
    : `${formatMoney(collected)} paid`;

function Bills({ period }: { period: string }) {
  const query = useWorkspaceQuery<RentReport>(`/reports/rent?period=${period}`);
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorMessage error={query.error} retry={() => void query.refetch()} />;

  const { totals, properties } = query.data;
  const kinds = [
    ['Rent', totals.rent],
    ['Service charge', totals.serviceCharge],
    ['Water, electricity and garbage', totals.utilities],
    ...(totals.fees.expected > 0 ? [['One-off fees', totals.fees] as const] : []),
    ['Deposits (held for tenants, not in the total)', totals.deposits],
  ] as const;
  return (
    <>
      <p className="text-muted">
        The bills of this month, and what has been paid on them, whenever the money arrived. So it
        can differ from the money that came in this month.
      </p>
      <dl className="grid gap-3 sm:grid-cols-3">
        <Figure label="Billed" value={formatMoney(totals.total.expected)} />
        <Figure label="Paid so far" value={formatMoney(totals.total.collected)} />
        <Figure label="Still to be paid" value={formatMoney(totals.total.outstanding)} />
      </dl>
      <Card title="By property">
        {properties.length === 0 && <p className="text-muted">No properties yet.</p>}
        <Rows>
          {properties.map(({ id, name, total }) => (
            <li key={id} className="py-3">
              <p className="font-medium">{name}</p>
              <p className="tabular-nums">{paidAndOpen(total)}</p>
            </li>
          ))}
        </Rows>
      </Card>
      <Card title="By kind">
        <Details rows={kinds.map(([label, amounts]) => [label, paidAndOpen(amounts)])} />
      </Card>
    </>
  );
}

function Repairs({ period }: { period: string }) {
  const month = useWorkspaceQuery<RepairReport>(`/reports/repairs?period=${period}`);
  const always = useWorkspaceQuery<RepairReport>('/reports/repairs');
  if (month.isPending) return <Loading />;
  if (month.isError) return <ErrorMessage error={month.error} retry={() => void month.refetch()} />;

  const { totals, properties } = month.data;
  return (
    <Card title="Repair costs">
      <Details
        rows={[
          ...properties
            .filter(({ repairs }) => repairs > 0)
            .map(({ name, repairs, cost }): [string, string] => [
              `${name} (${repairs} closed)`,
              formatMoney(cost),
            ]),
          ['This month', <strong key="month">{formatMoney(totals.cost)}</strong>],
          ['Since the beginning', always.data && formatMoney(always.data.totals.cost)],
        ]}
      />
    </Card>
  );
}

function Refunds({ period }: { period: string }) {
  const query = useWorkspaceQuery<RefundReport>(`/reports/refunds?period=${period}`);
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorMessage error={query.error} retry={() => void query.refetch()} />;

  const { totals, refunds } = query.data;
  if (refunds.length === 0) {
    return (
      <Card title="Deposits paid back">
        <p className="text-muted">None this month.</p>
      </Card>
    );
  }
  return (
    <Card title="Deposits paid back">
      <Rows>
        {refunds.map(({ moveOutId, tenantName, doorNumber, transactionCode, refunded }) => (
          <LinkRow
            key={moveOutId}
            to={`/move-outs/${moveOutId}`}
            title={tenantName ?? 'Unknown'}
            below={[doorNumber, transactionCode].filter(Boolean).join(', ')}
            beside={formatMoney(refunded)}
          />
        ))}
      </Rows>
      <Details
        rows={[
          ['Kept for damage', formatMoney(totals.deductions)],
          ['Paid back', <strong key="refunded">{formatMoney(totals.refunded)}</strong>],
        ]}
      />
    </Card>
  );
}

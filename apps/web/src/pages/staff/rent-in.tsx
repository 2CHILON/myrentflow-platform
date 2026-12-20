import { useState, type ReactNode } from 'react';
import type { ReceivedFigures, ReceivedProperty } from '../../api/types';
import { Button } from '../../components/button';
import { Card } from '../../components/card';
import { ErrorMessage, Loading } from '../../components/feedback';
import { Field, Select } from '../../components/form';
import {
  daysOf,
  formatDay,
  formatMoment,
  formatMoney,
  formatMonth,
  lastMonths,
  today,
} from '../../lib/format';
import { addUp, linesFor, PARTS, type Part } from '../../lib/rent-in';
import { useWorkspace, useWorkspaceQuery } from '../../session/workspace';

const DATES = 'dates';

/** A new set with the item in it, or without it if it was there. */
function toggled<T>(set: ReadonlySet<T>, item: T): ReadonlySet<T> {
  const next = new Set(set);
  if (!next.delete(item)) next.add(item);
  return next;
}

/** The money that came in, on a paper whose reader only sees what was ticked. */
export function RentIn() {
  const months = lastMonths(24);
  const [choice, setChoice] = useState(months[0]!);
  const [dates, setDates] = useState({ from: daysOf(months[0]!)[0], to: today() });
  const [parts, setParts] = useState<ReadonlySet<Part>>(new Set());
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(new Set());

  const byDates = choice === DATES;
  const [from, to] = byDates ? [dates.from, dates.to] : daysOf(choice);
  const wrongOrder = from > to;
  const ready = from !== '' && to !== '' && !wrongOrder;
  const query = useWorkspaceQuery<{ properties: ReceivedProperty[] }>(
    `/reports/received?from=${from}&to=${to}`,
    { enabled: ready },
  );
  const all = query.data?.properties ?? [];
  const chosen = all.filter(({ id }) => !leftOut.has(id));

  return (
    <>
      <div className="print:hidden">
        <Card title="Rent in">
          <p className="mb-4 text-muted">
            The money that came in, by the day it arrived. Choose what is on the paper, then print
            it.
          </p>
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <Select
                label="Money received in"
                value={choice}
                onChange={(event) => setChoice(event.target.value)}
                options={[
                  ...months.map((month) => [month, formatMonth(month)] as const),
                  [DATES, 'Between two dates…'],
                ]}
              />
              {byDates && (
                <>
                  <Field
                    label="First day"
                    name="from"
                    type="date"
                    value={dates.from}
                    onChange={(event) => setDates({ ...dates, from: event.target.value })}
                  />
                  <Field
                    label="Last day"
                    name="to"
                    type="date"
                    value={dates.to}
                    onChange={(event) => setDates({ ...dates, to: event.target.value })}
                  />
                </>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {all.length > 1 && (
                <Ticks legend="Properties">
                  {all.map(({ id, name }) => (
                    <Tick
                      key={id}
                      label={name}
                      checked={!leftOut.has(id)}
                      onChange={() => setLeftOut(toggled(leftOut, id))}
                    />
                  ))}
                </Ticks>
              )}
              <Ticks legend="Also show">
                {(Object.keys(PARTS) as Part[]).map((part) => (
                  <Tick
                    key={part}
                    label={PARTS[part]}
                    checked={parts.has(part)}
                    onChange={() => setParts(toggled(parts, part))}
                  />
                ))}
              </Ticks>
            </div>
            <Button disabled={!query.data || chosen.length === 0} onClick={() => window.print()}>
              Print or save as PDF
            </Button>
          </div>
        </Card>
      </div>

      {wrongOrder && <p className="text-bad">The last day is before the first day.</p>}
      {ready && query.isPending && <Loading />}
      {query.isError && <ErrorMessage error={query.error} retry={() => void query.refetch()} />}
      {query.data && all.length === 0 && <p className="text-muted">No properties yet.</p>}
      {all.length > 0 && chosen.length === 0 && (
        <p className="text-muted">Tick at least one property.</p>
      )}
      {query.data && chosen.length > 0 && (
        <Paper
          period={byDates ? `${formatDay(from)} to ${formatDay(to)}` : formatMonth(choice)}
          lastDay={to}
          madeAt={new Date(query.dataUpdatedAt).toISOString()}
          properties={chosen}
          parts={parts}
        />
      )}
    </>
  );
}

function Ticks({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-1 font-medium">{legend}</legend>
      {children}
    </fieldset>
  );
}

interface TickProps {
  label: string;
  checked: boolean;
  onChange: () => void;
}

function Tick({ label, checked, onChange }: TickProps) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        className="size-5 shrink-0 accent-brand"
      />
      {label}
    </label>
  );
}

interface PaperProps {
  period: string;
  lastDay: string;
  madeAt: string;
  properties: ReceivedProperty[];
  parts: ReadonlySet<Part>;
}

/** Looks like the printed page on the screen too, so there are no surprises. */
function Paper({ period, lastDay, madeAt, properties, parts }: PaperProps) {
  const { user, current } = useWorkspace();
  return (
    <article
      aria-label="Report"
      className="space-y-6 rounded-sm border border-line bg-surface p-5 shadow-sm sm:p-8 print:border-0 print:p-0 print:shadow-none"
    >
      <header>
        <p className="text-xl font-semibold">{current?.organization.name}</p>
        <p>Rent in, {period}</p>
      </header>
      {properties.map((property) => (
        <section key={property.id}>
          <h3 className="text-lg font-semibold break-after-avoid">{property.name}</h3>
          {parts.has('names') && <Payers payments={property.payments} />}
          <Sums figures={property} parts={parts} />
        </section>
      ))}
      {properties.length > 1 && (
        <section className="border-t-2 border-ink pt-3">
          <h3 className="text-lg font-semibold break-after-avoid">
            Grand total, {properties.length} properties
          </h3>
          <Sums figures={addUp(properties)} parts={parts} />
        </section>
      )}
      <footer className="space-y-1 border-t border-line pt-3 text-sm text-muted">
        {parts.has('outstanding') && (
          <p>Still to be paid: bills due up to {formatDay(lastDay)} that are open now.</p>
        )}
        <p>
          Made by {user.name}, {formatMoment(madeAt)}
        </p>
      </footer>
    </article>
  );
}

function Sums({ figures, parts }: { figures: ReceivedFigures; parts: ReadonlySet<Part> }) {
  return (
    <dl className="break-inside-avoid">
      {linesFor(figures, parts).map(({ label, value, strong }) => (
        <div
          key={label}
          className={`flex justify-between gap-4 py-1 ${strong ? 'font-semibold' : 'text-muted'}`}
        >
          <dt>{label}</dt>
          <dd className="shrink-0 tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Payers({ payments }: Pick<ReceivedProperty, 'payments'>) {
  if (payments.length === 0) return <p className="py-1 text-muted">No payments.</p>;
  return (
    // A browser repeats the heading of a table on every printed page.
    <table className="my-2 w-full text-left">
      <thead className="text-sm text-muted">
        <tr className="border-b border-line">
          <th className="py-1 pr-3 font-medium">Unit</th>
          <th className="py-1 pr-3 font-medium">Paid by</th>
          <th className="py-1 pr-3 font-medium">Date</th>
          <th className="py-1 text-right font-medium">Amount</th>
        </tr>
      </thead>
      <tbody>
        {payments.map(({ id, doorNumber, tenantName, mpesaReceipt, paidAt, amount }) => (
          <tr key={id} className="break-inside-avoid border-b border-line align-top">
            <td className="py-1.5 pr-3">{doorNumber}</td>
            <td className="py-1.5 pr-3 wrap-anywhere">
              {tenantName ?? 'Unknown'}
              {mpesaReceipt && (
                <span className="block text-xs whitespace-nowrap text-muted">{mpesaReceipt}</span>
              )}
            </td>
            <td className="py-1.5 pr-3 whitespace-nowrap">{formatDay(paidAt)}</td>
            <td className="py-1.5 text-right whitespace-nowrap tabular-nums">
              {formatMoney(amount)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

import type { MeterType, MyMeter, MyMeters } from '../../api/types';
import { BillStatus } from '../../components/bill-list';
import { PageTitle } from '../../components/card';
import { ErrorMessage, Loading } from '../../components/feedback';
import { meterIcons } from '../../components/meter-icon';
import { Rows } from '../../components/rows';
import { chargeNames, formatDay, formatMoney } from '../../lib/format';
import { useWorkspaceQuery } from '../../session/workspace';

/** Full class names, because Tailwind only creates the ones it can read in the code. */
const looks: Record<MeterType, { header: string; bar: string }> = {
  water: { header: 'bg-linear-to-br from-water-dark to-water text-white', bar: 'bg-water' },
  electricity: { header: 'bg-linear-to-br from-power to-power-light text-ink', bar: 'bg-power' },
};

export function MyMetersPage() {
  const query = useWorkspaceQuery<MyMeters>('/me/meters');
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorMessage error={query.error} retry={() => void query.refetch()} />;

  return (
    <>
      <PageTitle>Meters</PageTitle>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <MeterCard type="water" meter={query.data.water} />
        <MeterCard type="electricity" meter={query.data.electricity} />
      </div>
    </>
  );
}

function MeterCard({ type, meter: { price, readings } }: { type: MeterType; meter: MyMeter }) {
  const Icon = meterIcons[type];
  const { header, bar } = looks[type];
  const latest = readings[0]; // newest first
  const highest = Math.max(...readings.map(({ usage }) => usage ?? 0));
  return (
    <section
      aria-label={chargeNames[type]}
      className="overflow-hidden rounded-xl border border-line bg-surface"
    >
      <div className={`relative overflow-hidden p-5 ${header}`}>
        <Icon
          aria-hidden
          className="absolute -right-5 -bottom-6 size-36 fill-current opacity-15"
          strokeWidth={1}
        />
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Icon aria-hidden className="size-6 fill-current" />
          {chargeNames[type]}
        </h2>
        <p className="mt-4 text-4xl font-semibold tabular-nums">{latest ? latest.value : '–'}</p>
        <p className="text-sm">
          {latest ? `On the meter, ${formatDay(latest.readAt)}` : 'No readings yet'}
        </p>
        {price !== null && (
          <p className="mt-3 font-medium">
            {price > 0 ? `${formatMoney(price)} per unit` : 'Not billed through MyRentFlow'}
          </p>
        )}
      </div>
      {readings.length > 0 && (
        <div className="px-5 py-2">
          <Rows>
            {readings.map(({ id, value, readAt, usage, bill }) => (
              <li key={id} className="py-3">
                <div className="flex justify-between gap-4">
                  <div>
                    <p className="font-medium">
                      {usage === null ? 'Starting number' : `${usage} units used`}
                    </p>
                    <p className="text-sm text-muted">
                      {formatDay(readAt)}, meter at {value}
                    </p>
                  </div>
                  {bill && (
                    <div className="shrink-0 space-y-1 text-right">
                      <p className="tabular-nums">{formatMoney(bill.amount)}</p>
                      <BillStatus charge={bill} />
                    </div>
                  )}
                </div>
                {usage !== null && highest > 0 && (
                  // Compares the months at a glance; the number is in the text above.
                  <div aria-hidden className="mt-2 h-2 rounded-full bg-page">
                    <div
                      className={`h-full rounded-full ${bar}`}
                      style={{ width: `${(usage / highest) * 100}%` }}
                    />
                  </div>
                )}
              </li>
            ))}
          </Rows>
        </div>
      )}
    </section>
  );
}

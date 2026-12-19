import { hasPermission } from '@myrentflow/shared';
import { useState } from 'react';
import { useParams } from 'react-router';
import { api } from '../../api/client';
import type { Meters, MeterType, Reading } from '../../api/types';
import { Badge } from '../../components/badge';
import { Card, PageTitle } from '../../components/card';
import { Details } from '../../components/details';
import { Alert, ErrorMessage, Loading } from '../../components/feedback';
import { Field, Form, Select } from '../../components/form';
import { PropertySelect, UnitSelect, usePropertyChoice } from '../../components/place-fields';
import { Reveal } from '../../components/reveal';
import { LinkRow, Rows } from '../../components/rows';
import { chargeNames, formatDay, formatMoney, today } from '../../lib/format';
import { useReload, useWorkspace, useWorkspaceQuery } from '../../session/workspace';
import { ReasonField } from './decide-payment';

const meterTypes = ['water', 'electricity'] as const;

export function MetersPage() {
  const { current } = useWorkspace();
  const choice = usePropertyChoice();
  const reload = useReload();
  const [saved, setSaved] = useState<Reading | null>(null);
  const [count, setCount] = useState(0);
  return (
    <>
      <PageTitle>Meters</PageTitle>
      <Card title="New reading">
        {saved && (
          <div className="mb-4">
            <SavedReading key={saved.id} reading={saved} onVoided={() => setSaved(null)} />
          </div>
        )}
        <div className="mb-4">
          <PropertySelect choice={choice} />
        </div>
        <Form
          key={count} // an empty form after each reading, ready for the next door
          submitLabel="Save reading"
          onSubmit={async ({ unitId, type, value, readAt, meterReplaced }) => {
            const { reading } = await api<{ reading: Reading }>(`/meters/${unitId}/readings`, {
              method: 'POST',
              body: { type, value: Number(value), readAt, meterReplaced: meterReplaced === 'on' },
            });
            setSaved(reading);
            setCount((n) => n + 1);
            await reload();
          }}
        >
          <UnitSelect propertyId={choice.propertyId} />
          <Select
            label="Meter"
            name="type"
            defaultValue={saved?.type}
            options={meterTypes.map((type) => [type, chargeNames[type]] as const)}
          />
          <Field
            label="Number on the meter"
            name="value"
            type="number"
            inputMode="decimal"
            min={0}
            step={0.01}
            required
          />
          <Field
            label="Read on"
            name="readAt"
            type="date"
            max={today()}
            defaultValue={today()}
            required
          />
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              name="meterReplaced"
              className="mt-1 size-5 shrink-0 accent-brand"
            />
            This is a new meter that started again from a low number
          </label>
        </Form>
      </Card>
      {choice.propertyId && current && hasPermission(current.role, 'meter:read') && (
        <LatestReadings propertyId={choice.propertyId} />
      )}
    </>
  );
}

function SavedReading({ reading, onVoided }: { reading: Reading; onVoided: () => void }) {
  const { type, value, usage, billed } = reading;
  return (
    <>
      <Alert tone="good">
        {chargeNames[type]} {value} saved.{' '}
        {billed
          ? `${usage} units used; the tenant has the bill.`
          : 'No bill was made from this reading.'}
      </Alert>
      <VoidReading reading={reading} onVoided={onVoided} />
    </>
  );
}

/** Wrong numbers are taken back, never edited, so it stays visible what happened. */
function VoidReading({ reading, onVoided }: { reading: Reading; onVoided?: () => void }) {
  const reload = useReload();
  return (
    <Reveal label="Wrong number?">
      <Form
        submitLabel="Take this reading back"
        onSubmit={async ({ reason }) => {
          await api(`/meters/readings/${reading.id}/void`, { method: 'POST', body: { reason } });
          onVoided?.();
          await reload();
        }}
      >
        <ReasonField hint="Its bill is removed too. Then enter the right number." />
      </Form>
    </Reveal>
  );
}

function LatestReadings({ propertyId }: { propertyId: string }) {
  const query = useWorkspaceQuery<Meters>(`/meters?propertyId=${propertyId}`);
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorMessage error={query.error} retry={() => void query.refetch()} />;

  const { utilities, units } = query.data;
  const price = (amount: number, per: string) =>
    amount > 0 ? `${formatMoney(amount)} per ${per}` : 'Not billed';
  const show = (reading: Reading | null) =>
    reading ? `${reading.value} on ${formatDay(reading.readAt)}` : 'no reading';
  return (
    <>
      <Card title="Prices">
        <Details
          rows={[
            ['Water', price(utilities.waterRate, 'unit')],
            ['Electricity', price(utilities.electricityRate, 'unit')],
            ['Garbage', price(utilities.garbageFee, 'month')],
          ]}
        />
      </Card>
      <Card title="Latest readings">
        <Rows>
          {units.map(({ id, doorNumber, water, electricity }) => (
            <LinkRow
              key={id}
              to={`/meters/${id}`}
              title={doorNumber}
              below={
                <>
                  <span className="block">Water: {show(water)}</span>
                  Electricity: {show(electricity)}
                </>
              }
            />
          ))}
        </Rows>
      </Card>
    </>
  );
}

/** Every reading of one unit. Only the latest of each meter can be taken back. */
export function UnitReadingsPage() {
  const { unitId } = useParams();
  const query = useWorkspaceQuery<{ readings: Reading[] }>(`/meters/${unitId}/readings`);
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorMessage error={query.error} retry={() => void query.refetch()} />;

  const { readings } = query.data; // newest first
  const latest = (wanted: MeterType) =>
    readings.find(({ type, voided }) => type === wanted && !voided)?.id;
  return (
    <>
      <PageTitle>Meter readings</PageTitle>
      {meterTypes.map((type) => {
        const ofMeter = readings.filter((reading) => reading.type === type);
        return (
          <Card key={type} title={chargeNames[type]}>
            {ofMeter.length === 0 && <p className="text-muted">No readings yet.</p>}
            <Rows>
              {ofMeter.map((reading) => (
                <li key={reading.id} className="py-3">
                  <div className="flex justify-between gap-4">
                    <div>
                      <p className="font-medium tabular-nums">{reading.value}</p>
                      <p className="text-sm text-muted">
                        {formatDay(reading.readAt)}
                        {reading.usage !== null && `, ${reading.usage} units used`}
                      </p>
                      {reading.voided && (
                        <p className="text-sm text-muted">Reason: {reading.voided.reason}</p>
                      )}
                    </div>
                    <div>
                      {reading.voided && <Badge tone="bad">Taken back</Badge>}
                      {!reading.voided && reading.billed && <Badge tone="good">Billed</Badge>}
                    </div>
                  </div>
                  {reading.id === latest(type) && <VoidReading reading={reading} />}
                </li>
              ))}
            </Rows>
          </Card>
        );
      })}
    </>
  );
}

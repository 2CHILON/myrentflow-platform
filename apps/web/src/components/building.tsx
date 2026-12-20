import { RotateCcw, RotateCw, ZoomIn, ZoomOut, type LucideIcon } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import type { Unit } from '../api/types';
import { formatMoney } from '../lib/format';
import { levelName, tenancyIn, unitStatus } from '../lib/units';
import { Badge } from './badge';
import { ButtonLink } from './button';
import type { SceneHandle } from './building-scene';
import { Card } from './card';
import { Loading } from './feedback';
import { useTenancies } from './who';

const Unavailable = () => (
  <p className="p-8 text-center text-muted">
    The 3D view does not work in this browser. All units are in the list below.
  </p>
);

// Without a connection this file cannot be loaded; the rest of the page still works.
const BuildingScene = lazy(() =>
  import('./building-scene').catch(() => ({ default: Unavailable })),
);

const has3d = () => Boolean(document.createElement('canvas').getContext('webgl2'));

/** The building in 3D, coloured by status. Everything in it is in the list of units too. */
export function Building({ units }: { units: Unit[] }) {
  const [supported] = useState(has3d);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [scene, setScene] = useState<SceneHandle | null>(null);
  const selected = units.find(({ id }) => id === selectedId);

  const buttons: [label: string, icon: LucideIcon, press: () => void][] = [
    ['Turn left', RotateCw, () => scene?.turn(-30)],
    ['Turn right', RotateCcw, () => scene?.turn(30)],
    ['Closer', ZoomIn, () => scene?.zoom(0.8)],
    ['Further away', ZoomOut, () => scene?.zoom(1.25)],
  ];
  return (
    <Card title="Building">
      <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {Object.entries(unitStatus).map(([status, { label, color }]) => (
          <li key={status} className="flex items-center gap-2">
            <span aria-hidden className="size-3 rounded-sm" style={{ backgroundColor: color }} />
            {label}: {units.filter((unit) => unit.status === status).length}
          </li>
        ))}
      </ul>
      {supported ? (
        <>
          <div
            role="img"
            aria-label="3D view of the building. The list below has the same units."
            className="h-80 cursor-grab overflow-hidden rounded-lg bg-linear-to-b from-sky to-surface active:cursor-grabbing lg:h-112"
          >
            <Suspense fallback={<Loading />}>
              <BuildingScene
                ref={setScene}
                units={units}
                selectedId={selectedId}
                onSelect={setSelectedId}
              />
            </Suspense>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {buttons.map(([label, Icon, press]) => (
              <button
                key={label}
                type="button"
                aria-label={label}
                title={label}
                onClick={press}
                className="grid size-11 place-items-center rounded-lg border border-line hover:bg-brand-soft"
              >
                <Icon aria-hidden className="size-5" />
              </button>
            ))}
            <span className="text-sm text-muted">Drag to turn, click a unit to see it.</span>
          </div>
        </>
      ) : (
        <Unavailable />
      )}
      <div aria-live="polite">{selected && <Selected unit={selected} />}</div>
    </Card>
  );
}

function Selected({ unit }: { unit: Unit }) {
  const tenancies = useTenancies();
  const tenancy = tenancyIn(unit, tenancies.data?.tenancies ?? []);
  const { label, tone } = unitStatus[unit.status];
  return (
    <div className="mt-4 flex items-center justify-between gap-4 rounded-lg bg-page p-4">
      <div className="min-w-0">
        <p className="font-medium wrap-anywhere">
          {unit.doorNumber} <Badge tone={tone}>{label}</Badge>
        </p>
        <p className="text-sm text-muted">
          {levelName(unit.floor)}, {tenancy?.tenant?.name ?? formatMoney(unit.rent.amount)}
        </p>
      </div>
      <ButtonLink variant="secondary" to={`/properties/${unit.propertyId}/units/${unit.id}`}>
        Open
      </ButtonLink>
    </div>
  );
}

import type { Tone } from '../components/badge';
import type { Tenancy, Unit } from '../api/types';

/**
 * How a unit's status looks, in lists and in the 3D building. Three.js cannot
 * read the colour names of index.css, so the colours are written out here.
 */
export const unitStatus: Record<Unit['status'], { label: string; tone: Tone; color: string }> = {
  occupied: { label: 'Filled', tone: 'good', color: '#2f855a' },
  vacant: { label: 'Empty', tone: 'neutral', color: '#cbd5d1' },
  notice_given: { label: 'Moving out', tone: 'warn', color: '#f59e0b' },
};

/** Who lives there now. Earlier tenants of the unit are still in the list. */
export const tenancyIn = (unit: Unit, tenancies: Tenancy[]) =>
  tenancies.find(
    ({ unitId, status }) =>
      unitId === unit.id && (status === 'active' || status === 'notice_given'),
  );

/** Floor 0 is at the bottom. Owners name floors differently, so this only counts them. */
export const levelName = (floor: number) => `Level ${floor + 1}${floor === 0 ? ' (ground)' : ''}`;

/** The units of each floor, from the ground up and in order of position. */
export function byFloor(units: Unit[]): [floor: number, units: Unit[]][] {
  const floors = new Map<number, Unit[]>();
  for (const unit of units) floors.set(unit.floor, [...(floors.get(unit.floor) ?? []), unit]);
  return [...floors]
    .sort(([a], [b]) => a - b)
    .map(([floor, list]) => [floor, list.sort((a, b) => a.position - b.position)]);
}

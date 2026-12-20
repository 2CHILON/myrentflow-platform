/**
 * The ways to number doors that most owners use. The API takes a template, so
 * any other way is possible there; see docs/api/properties.md.
 */
const styles = {
  hundreds: {
    label: '101, 102 … then 201, 202',
    template: '{floor}{unit:02}',
    floors: (count: number) => Array.from({ length: count }, (_, i) => String(i + 1)),
  },
  ground: {
    label: 'G-01, G-02 … then 1-01, 1-02',
    template: '{floor}-{unit:02}',
    floors: (count: number) => Array.from({ length: count }, (_, i) => (i ? String(i) : 'G')),
  },
  letters: {
    label: 'A1, A2 … then B1, B2 (up to 26 floors)',
    template: '{floor}{unit}',
    floors: (count: number) => [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].slice(0, count),
  },
  plain: {
    label: '1, 2, 3 … (houses on one level)',
    template: '{unit}',
    floors: (count: number) => (count === 1 ? ['1'] : []),
  },
};
export type NumberingStyle = keyof typeof styles;

export const numberingOptions = Object.entries(styles).map(
  ([key, { label }]) => [key as NumberingStyle, label] as const,
);

/** What to send to the API, or null if the building has too many floors for this style. */
export function numberingFor(style: NumberingStyle, floors: number) {
  const { template, floors: labelsFor } = styles[style];
  const floorLabels = labelsFor(floors);
  return floorLabels.length === floors ? { template, floorLabels } : null;
}

/** The first and last door, to check the choice before anything is made. */
export function firstAndLastDoor(style: NumberingStyle, floors: number, unitsPerFloor: number) {
  const numbering = numberingFor(style, floors);
  if (!numbering || floors < 1 || unitsPerFloor < 1) return null;
  const door = (floor: string, unit: number) =>
    numbering.template
      .replace('{floor}', floor)
      .replace('{unit:02}', String(unit).padStart(2, '0'))
      .replace('{unit}', String(unit));
  return [door(numbering.floorLabels[0]!, 1), door(numbering.floorLabels.at(-1)!, unitsPerFloor)];
}

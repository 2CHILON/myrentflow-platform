import { AppError } from '../../errors/app-error.js';

/**
 * Generates door numbers for a new building from a small template, so every
 * owner can use their own convention:
 *
 *   template "{floor}{unit:02}"                         → 101, 102 … 706  (default)
 *   template "{floor}-{unit:02}", floorLabels G,1,2…    → G-01, G-02 … 6-06
 *   template "Block A {floor}{unit}"                    → Block A 11 …
 *
 * Tokens: {floor} is the floor label (or number, from 1); {unit} is the unit's
 * position on the floor, from 1; {unit:02} pads it to 2 digits. Every number
 * can still be renamed afterwards.
 */

export interface NumberingOptions {
  floors: number;
  unitsPerFloor: number;
  template?: string | undefined;
  /** One label per floor, bottom to top, e.g. ["G", "1", "2"]. */
  floorLabels?: string[] | undefined;
}

export interface GeneratedUnit {
  doorNumber: string;
  floor: number; // 0-based index from the bottom
  position: number; // 1-based position on the floor
}

export const DEFAULT_TEMPLATE = '{floor}{unit:02}';
const TOKEN = /\{(floor|unit)(?::(\d+))?\}/g;

export function generateDoorNumbers({
  floors,
  unitsPerFloor,
  template = DEFAULT_TEMPLATE,
  floorLabels,
}: NumberingOptions): GeneratedUnit[] {
  if (!template.includes('{unit')) {
    throw AppError.badRequest('The numbering template must contain {unit}');
  }
  if (floorLabels && floorLabels.length !== floors) {
    throw AppError.badRequest(`Give exactly one floor label per floor (${floors})`);
  }

  const units: GeneratedUnit[] = [];
  for (let floor = 0; floor < floors; floor += 1) {
    const floorLabel = floorLabels?.[floor] ?? String(floor + 1);
    for (let position = 1; position <= unitsPerFloor; position += 1) {
      const doorNumber = template.replace(TOKEN, (_match, token: string, width?: string) => {
        const value = token === 'floor' ? floorLabel : String(position);
        return width ? value.padStart(Number(width), '0') : value;
      });
      units.push({ doorNumber: doorNumber.trim(), floor, position });
    }
  }

  const unique = new Set(units.map((unit) => unit.doorNumber));
  if (unique.size !== units.length) {
    throw AppError.badRequest(
      'The numbering template produces duplicate door numbers; include {floor} for multi-storey buildings',
    );
  }
  return units;
}

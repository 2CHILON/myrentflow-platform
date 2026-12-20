import type { Unit } from '../api/types';
import { byFloor } from './units';

const UNIT_WIDTH = 3;
const UNIT_DEPTH = 4;
export const FLOOR_HEIGHT = 2.6;
/** With more units on a floor, half of them are at the back, as in a real block. */
const MOST_IN_ONE_ROW = 4;

/** Where one unit is in the 3D building. The middle of the ground is 0, 0, 0. */
export interface Box {
  unit: Unit;
  x: number;
  y: number;
  z: number;
  width: number;
  depth: number;
  /** The side with the windows: 1 is the front, -1 the back. */
  side: 1 | -1;
}

/**
 * Turns a list of units into boxes. Only arithmetic, without any 3D library, so
 * it can be tested on its own. Each row fills the whole width: a floor with
 * fewer units, such as a penthouse, gets wider ones instead of holes.
 */
export function layOut(units: Unit[]) {
  const floors = byFloor(units);
  const twoRows = floors.some(([, list]) => list.length > MOST_IN_ONE_ROW);
  const rowsOf = (list: Unit[]) => {
    if (!twoRows || list.length < 2) return [list];
    const half = Math.ceil(list.length / 2);
    return [list.slice(0, half), list.slice(half)];
  };
  const width = UNIT_WIDTH * Math.max(1, ...floors.map(([, list]) => rowsOf(list)[0]!.length));
  const depth = UNIT_DEPTH * (twoRows ? 2 : 1);

  const boxes = floors.flatMap(([, list], level) =>
    rowsOf(list).flatMap((row, index, rows) =>
      row.map((unit, place): Box => {
        const side = index === 0 ? 1 : -1;
        const boxWidth = width / row.length;
        const boxDepth = depth / rows.length;
        return {
          unit,
          x: -width / 2 + boxWidth * (place + 0.5),
          y: FLOOR_HEIGHT * (level + 0.5),
          z: rows.length === 1 ? 0 : (side * boxDepth) / 2,
          width: boxWidth,
          depth: boxDepth,
          side,
        };
      }),
    ),
  );
  return { boxes, width, depth, levels: floors.length, height: floors.length * FLOOR_HEIGHT };
}

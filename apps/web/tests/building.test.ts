import { describe, expect, it } from 'vitest';
import type { Unit } from '../src/api/types';
import { layOut } from '../src/lib/building';
import { firstAndLastDoor, numberingFor } from '../src/lib/door-numbers';

const amount = { amount: 0, custom: false };
const floorOf = (floor: number, count: number): Unit[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `${floor}-${index}`,
    propertyId: 'h1',
    doorNumber: `${floor}${index}`,
    floor,
    position: index + 1,
    status: 'vacant' as const,
    rent: amount,
    deposit: amount,
    serviceCharge: amount,
  }));

describe('the 3D building', () => {
  it('puts a small floor in one row, side by side and without gaps', () => {
    const { boxes, width, levels } = layOut([...floorOf(1, 3), ...floorOf(0, 3)]);
    expect(levels).toBe(2);
    expect(boxes.map(({ unit }) => unit.id)).toEqual(['0-0', '0-1', '0-2', '1-0', '1-1', '1-2']);
    expect(boxes.slice(0, 3).map(({ x }) => x)).toEqual([-3, 0, 3]);
    expect(width).toBe(9);
    expect(boxes[3]!.y).toBeGreaterThan(boxes[0]!.y);
    expect(boxes.every(({ side }) => side === 1)).toBe(true);
  });

  it('puts half of a large floor at the back', () => {
    const { boxes, depth } = layOut(floorOf(0, 6));
    expect(boxes.map(({ side }) => side)).toEqual([1, 1, 1, -1, -1, -1]);
    expect(boxes.map(({ z }) => z)).toEqual([2, 2, 2, -2, -2, -2]);
    expect(depth).toBe(8);
  });

  it('lets a penthouse fill its floor, and leaves no hole for floors without units', () => {
    const { boxes, levels, width, depth } = layOut([...floorOf(0, 6), ...floorOf(9, 1)]);
    expect(levels).toBe(2);
    expect(boxes.at(-1)).toMatchObject({ x: 0, z: 0, width, depth });
  });
});

describe('door numbers', () => {
  it('shows the first and last door of each style', () => {
    expect(firstAndLastDoor('hundreds', 7, 6)).toEqual(['101', '706']);
    expect(firstAndLastDoor('ground', 3, 12)).toEqual(['G-01', '2-12']);
    expect(firstAndLastDoor('letters', 2, 4)).toEqual(['A1', 'B4']);
    expect(firstAndLastDoor('plain', 1, 8)).toEqual(['1', '8']);
  });

  it('refuses a style that does not fit the number of floors', () => {
    expect(numberingFor('plain', 2)).toBeNull();
    expect(numberingFor('letters', 27)).toBeNull();
    expect(firstAndLastDoor('hundreds', 0, 3)).toBeNull();
  });
});

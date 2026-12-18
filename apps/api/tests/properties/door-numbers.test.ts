import { describe, expect, it } from 'vitest';
import { generateDoorNumbers } from '../../src/modules/properties/door-numbers.js';

const doors = (options: Parameters<typeof generateDoorNumbers>[0]) =>
  generateDoorNumbers(options).map((unit) => unit.doorNumber);

describe('generateDoorNumbers', () => {
  it('numbers a 7-storey, 6-per-floor building 101 to 706 by default', () => {
    const list = doors({ floors: 7, unitsPerFloor: 6 });

    expect(list).toHaveLength(42);
    expect(list.slice(0, 6)).toEqual(['101', '102', '103', '104', '105', '106']);
    expect(list.at(-1)).toBe('706');
  });

  it('supports custom conventions such as G-01 for the ground floor', () => {
    const list = doors({
      floors: 3,
      unitsPerFloor: 2,
      template: '{floor}-{unit:02}',
      floorLabels: ['G', '1', '2'],
    });

    expect(list).toEqual(['G-01', 'G-02', '1-01', '1-02', '2-01', '2-02']);
  });

  it('records each unit’s floor (0 = ground) and position', () => {
    const units = generateDoorNumbers({ floors: 2, unitsPerFloor: 2 });

    expect(units[2]).toEqual({ doorNumber: '201', floor: 1, position: 1 });
  });

  it('rejects templates that would give two units the same number', () => {
    expect(() => doors({ floors: 2, unitsPerFloor: 3, template: 'A{unit}' })).toThrow(/duplicate/);
    expect(() => doors({ floors: 1, unitsPerFloor: 3, template: 'Flat' })).toThrow(/\{unit\}/);
  });

  it('needs exactly one floor label per floor', () => {
    expect(() => doors({ floors: 3, unitsPerFloor: 1, floorLabels: ['G', '1'] })).toThrow(
      /one floor label per floor/,
    );
  });
});

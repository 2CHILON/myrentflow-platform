import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { open, seal } from '../../src/lib/secret-box.js';

const key = randomBytes(32);

describe('secret box', () => {
  it('opens with the same key and context, and looks different every time', () => {
    const box = seal('consumer secret é', key, 'account:1');

    expect(box).not.toContain('consumer');
    expect(open(box, key, 'account:1')).toBe('consumer secret é');
    expect(seal('consumer secret é', key, 'account:1')).not.toBe(box);
  });

  it('stays closed for another key, another record, or after a change', () => {
    const box = seal('secret', key, 'account:1');
    const [version, iv, tag, data] = box.split('.');
    const changed = Buffer.from(data!, 'base64url');
    changed[0]! ^= 1;

    expect(() => open(box, randomBytes(32), 'account:1')).toThrow();
    expect(() => open(box, key, 'account:2')).toThrow();
    const tampered = [version, iv, tag, changed.toString('base64url')].join('.');
    expect(() => open(tampered, key, 'account:1')).toThrow();
    expect(() => open('not a box', key, 'account:1')).toThrow('Unknown secret format');
  });
});

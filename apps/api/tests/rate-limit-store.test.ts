import type { Options } from 'express-rate-limit';
import { describe, expect, it } from 'vitest';
import { DatabaseStore, RateLimitModel } from '../src/middleware/rate-limit-store.js';
import { useTestDatabase } from './helpers/db.js';

useTestDatabase();

function copyOfTheApi(prefix = 'auth:') {
  const store = new DatabaseStore(prefix);
  store.init({ windowMs: 60_000 } as Options);
  return store;
}
const hits = async (store: DatabaseStore, ip = '203.0.113.7') =>
  (await store.increment(ip)).totalHits;

describe('DatabaseStore', () => {
  it('counts together with the other copies of the API', async () => {
    expect(await hits(copyOfTheApi())).toBe(1);
    expect(await hits(copyOfTheApi())).toBe(2);
  });

  it('loses no request when many arrive at once', async () => {
    const store = copyOfTheApi();
    const counts = await Promise.all(Array.from({ length: 20 }, () => hits(store)));
    expect(counts.sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it('keeps visitors and limits apart', async () => {
    await hits(copyOfTheApi());
    expect(await hits(copyOfTheApi(), '203.0.113.8')).toBe(1);
    expect(await hits(copyOfTheApi('code:'))).toBe(1);
  });

  it('starts again when the time is over, even before the old count is cleaned up', async () => {
    const store = copyOfTheApi();
    await hits(store);
    await RateLimitModel.updateMany({}, { resetAt: new Date(Date.now() - 1) });

    const { totalHits, resetTime } = await store.increment('203.0.113.7');
    expect(totalHits).toBe(1);
    expect(resetTime!.getTime()).toBeGreaterThan(Date.now() + 50_000);
  });

  it('can take back a count and forget a visitor', async () => {
    const store = copyOfTheApi();
    await hits(store);
    await store.decrement('203.0.113.7');
    expect(await hits(store)).toBe(1);
    await store.resetKey('203.0.113.7');
    expect(await hits(store)).toBe(1);
  });
});

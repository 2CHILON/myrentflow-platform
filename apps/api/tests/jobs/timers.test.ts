import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runJob } from '../../src/jobs/jobs.js';
import { startTimers } from '../../src/jobs/timers.js';

vi.mock('../../src/jobs/jobs.js', () => ({ runJob: vi.fn(() => Promise.resolve(true)) }));

const MINUTE = 60_000;
const runs = (job: string) => vi.mocked(runJob).mock.calls.filter(([name]) => name === job).length;

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(runJob).mockClear();
});
afterEach(() => vi.useRealTimers());

it('catches up on bills at the start, then runs each job at its own pace until stopped', async () => {
  const stop = startTimers();
  expect([runs('billing'), runs('moveOuts'), runs('calendar')]).toEqual([1, 1, 0]);

  await vi.advanceTimersByTimeAsync(60 * MINUTE);
  expect([runs('billing'), runs('moveOuts'), runs('calendar')]).toEqual([1, 2, 60]);

  stop();
  await vi.advanceTimersByTimeAsync(60 * MINUTE);
  expect(runs('calendar')).toBe(60);
});

it('does not start a job again while it is still running', async () => {
  let finish = (_done: boolean) => {};
  vi.mocked(runJob).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  const stop = startTimers(['payments']);

  await vi.advanceTimersByTimeAsync(3 * MINUTE);
  expect(runs('payments')).toBe(1);

  finish(true);
  await vi.advanceTimersByTimeAsync(MINUTE);
  expect(runs('payments')).toBe(2);
  stop();
});

import { setTimeout as sleep } from 'node:timers/promises';
import { env } from '../config/env.js';
import { logger } from './logger.js';

const SHORTEST_ANSWER_MS = env.NODE_ENV === 'test' ? 0 : 3_000;

/**
 * For requests anyone can make about any email address. Sending an email takes a
 * second or two and can fail, so a quick answer or an error would give away
 * whether the address has an account. Every answer therefore takes at least the
 * same time, and a failure is only logged.
 */
export async function sameAnswer(
  work: () => Promise<void>,
  shortestMs = SHORTEST_ANSWER_MS,
): Promise<void> {
  const quietWork = work().catch((error: unknown) => {
    logger.error({ err: error }, 'Work behind a neutral answer failed');
  });
  await Promise.all([quietWork, sleep(shortestMs)]);
}

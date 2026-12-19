import { logger } from '../../lib/logger.js';
import { runMoveOuts } from './move-out.service.js';

const ONE_HOUR = 60 * 60 * 1000;

async function run() {
  try {
    const result = await runMoveOuts();
    if (result.movedOut + result.failed > 0) logger.info(result, 'Move-outs finished');
  } catch (error) {
    logger.error({ err: error }, 'Move-outs failed; they will be tried again');
  }
}

/** Looks for tenants whose last day is over, at startup and every hour. Returns a stop function. */
export function startMoveOutSchedule(): () => void {
  void run();
  const timer = setInterval(() => void run(), ONE_HOUR);
  return () => clearInterval(timer);
}

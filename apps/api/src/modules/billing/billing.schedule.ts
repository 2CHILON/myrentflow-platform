import { logger } from '../../lib/logger.js';
import { runMonthlyBilling } from './billing.service.js';

const SIX_HOURS = 6 * 60 * 60 * 1000;

async function run() {
  try {
    const result = await runMonthlyBilling();
    if (result.billed + result.failed > 0) logger.info(result, 'Monthly billing finished');
  } catch (error) {
    logger.error({ err: error }, 'Monthly billing failed; it will be tried again');
  }
}

/**
 * Checks for missing bills at startup and every 6 hours. Checking often instead
 * of "at midnight on the 1st" means a server that was off that night catches up
 * by itself. Returns a function that stops the schedule.
 */
export function startBillingSchedule(): () => void {
  void run();
  const timer = setInterval(() => void run(), SIX_HOURS);
  return () => clearInterval(timer);
}

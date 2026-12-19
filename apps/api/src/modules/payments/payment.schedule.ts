import { logger } from '../../lib/logger.js';
import { remindAboutReports } from './payment-reminders.js';
import { checkOpenPayments } from './payment.service.js';

const ONE_MINUTE = 60_000;

/**
 * Every minute, asks Safaricom about payments it has not confirmed, and sends
 * staff the reminders that are due. Returns a stop function.
 */
export function startPaymentSchedule(): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return; // a slow round must not overlap the next one
    running = true;
    checkOpenPayments()
      .then(() => remindAboutReports())
      .catch((error: unknown) => logger.error({ err: error }, 'Checking payments failed'))
      .finally(() => {
        running = false;
      });
  }, ONE_MINUTE);
  return () => clearInterval(timer);
}

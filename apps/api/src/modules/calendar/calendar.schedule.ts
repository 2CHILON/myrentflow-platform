import { logger } from '../../lib/logger.js';
import { sendReminders } from './calendar.service.js';

const ONE_MINUTE = 60_000;

/** Every minute, sends the reminders that are due. Returns a stop function. */
export function startCalendarSchedule(): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return; // a slow round must not overlap the next one
    running = true;
    sendReminders()
      .catch((error: unknown) => logger.error({ err: error }, 'Sending reminders failed'))
      .finally(() => {
        running = false;
      });
  }, ONE_MINUTE);
  return () => clearInterval(timer);
}

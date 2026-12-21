import mongoose from 'mongoose';
import { logger } from '../lib/logger.js';
import { runMonthlyBilling } from '../modules/billing/billing.service.js';
import { sendReminders } from '../modules/calendar/calendar.service.js';
import { runMoveOuts } from '../modules/move-outs/move-out.service.js';
import { remindAboutReports } from '../modules/payments/payment-reminders.js';
import { checkOpenPayments } from '../modules/payments/payment.service.js';
import { backUpDatabase } from './backup.js';

/**
 * Work that nobody asks for with a request. On a server, timers.ts runs these;
 * on AWS Lambda, the scheduler calls lambda/jobs.ts. Every job may run twice, or
 * at the same time as another copy of itself, without doing anything twice.
 */
export const JOBS = {
  /** Makes the bills that are missing, so a month in which the API was off is caught up. */
  billing: async () => ({ ...(await runMonthlyBilling()) }),

  /** Closes the tenancies whose last day is over. */
  moveOuts: async () => ({ ...(await runMoveOuts()) }),

  /** Asks Safaricom about open payments, and staff about reported ones. */
  payments: async () => {
    await checkOpenPayments();
    await remindAboutReports();
    return {};
  },

  /** Sends the calendar reminders that are due. */
  calendar: async () => ({ sent: await sendReminders() }),

  /** Stores a copy of the whole database. Only on AWS. */
  backup: () => backUpDatabase(),

  /**
   * Creates the indexes. A server does this whenever it starts. On Lambda that
   * would slow down every cold start, so it runs once after each new version.
   */
  prepareDatabase: async () => {
    const models = Object.values(mongoose.models);
    for (const model of models) await model.createIndexes();
    return { collections: models.length };
  },
} satisfies Record<string, () => Promise<Record<string, number>>>;

export type JobName = keyof typeof JOBS;
export const JOB_NAMES = Object.keys(JOBS) as JobName[];

/** Runs one job and logs what it did. False when it failed; the next run tries again. */
export async function runJob(job: JobName): Promise<boolean> {
  try {
    const result: Record<string, number> = await JOBS[job]();
    const didSomething = Object.values(result).some((count) => count > 0);
    if (didSomething) logger.info({ job, ...result }, 'Job finished');
    return true;
  } catch (error) {
    logger.error({ err: error, job }, 'Job failed; it will be tried again');
    return false;
  }
}

import { createApp } from './app.js';
import { env } from './config/env.js';
import { connectToDatabase, disconnectFromDatabase } from './db/mongo.js';
import { GmailMailer } from './lib/gmail-mailer.js';
import { logger } from './lib/logger.js';
import { setMailer } from './lib/mailer.js';
import { startBillingSchedule } from './modules/billing/billing.schedule.js';
import { startCalendarSchedule } from './modules/calendar/calendar.schedule.js';
import { startMoveOutSchedule } from './modules/move-outs/move-out.schedule.js';
import { startPaymentSchedule } from './modules/payments/payment.schedule.js';

async function main() {
  await connectToDatabase(env.MONGODB_URI);

  const { GMAIL_USER: user, GMAIL_APP_PASSWORD: appPassword } = env;
  const gmail = user && appPassword ? new GmailMailer({ user, appPassword }) : null;
  if (gmail) setMailer(gmail);
  logger.info(gmail ? 'Emails are sent through Gmail' : 'Emails are printed here, not sent');

  const server = createApp().listen(env.PORT, () => {
    logger.info(`API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });

  const stopBilling = startBillingSchedule();
  const stopPayments = startPaymentSchedule();
  const stopMoveOuts = startMoveOutSchedule();
  const stopCalendar = startCalendarSchedule();

  // Graceful shutdown: stop accepting requests, finish in-flight ones, close the DB.
  // Hosting platforms send SIGTERM before stopping a container.
  const shutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    stopBilling();
    stopPayments();
    stopMoveOuts();
    stopCalendar();
    server.close(async () => {
      gmail?.close();
      await disconnectFromDatabase();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((error: unknown) => {
  logger.fatal({ err: error }, 'API failed to start');
  process.exit(1);
});

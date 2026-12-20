import { createApp } from './app.js';
import { env } from './config/env.js';
import { connectToDatabase, disconnectFromDatabase } from './db/mongo.js';
import { startTimers } from './jobs/timers.js';
import { connectGmail } from './lib/gmail-mailer.js';
import { logger } from './lib/logger.js';

/**
 * Starts the API as a program that stays on: on a developer's computer or on a
 * normal server. On AWS Lambda, src/lambda/ starts it instead.
 */
async function main() {
  await connectToDatabase(env.MONGODB_URI);

  const gmail = connectGmail();
  logger.info(gmail ? 'Emails are sent through Gmail' : 'Emails are printed here, not sent');

  const server = createApp().listen(env.PORT, () => {
    logger.info(`API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });

  const stopTimers = startTimers();

  // Graceful shutdown: stop accepting requests, finish in-flight ones, close the DB.
  // Hosting platforms send SIGTERM before stopping a container.
  const shutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    stopTimers();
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

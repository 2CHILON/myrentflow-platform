import { env } from '../config/env.js';
import { connectToDatabase } from '../db/mongo.js';
import { connectGmail } from '../lib/gmail-mailer.js';

let connection: Promise<void> | undefined;

/** Connects on the first call of a copy and keeps the connection for the next ones. */
function database(): Promise<void> {
  connection ??= connectToDatabase(env.MONGODB_URI, {
    // Each copy handles one request at a time, and the free database allows 500 in total.
    maxPoolSize: 5,
    // Indexes are made by the job prepareDatabase instead of at every cold start.
    autoIndex: false,
    autoCreate: false,
  }).catch((error: unknown) => {
    connection = undefined; // so that the next call tries again
    throw error;
  });
  return connection;
}

/**
 * What every call to a Lambda function needs. Gmail is opened and closed per
 * call, because a connection that is left open dies while the copy is frozen,
 * and the next login code would be lost.
 */
export async function withConnections<T>(work: () => Promise<T>): Promise<T> {
  await database();
  const gmail = connectGmail();
  try {
    return await work();
  } finally {
    gmail?.close();
  }
}

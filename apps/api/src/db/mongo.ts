import mongoose from 'mongoose';
import { logger } from '../lib/logger.js';

// Reject query filters on fields that are not in the schema, instead of silently
// ignoring them. A typo in a scope filter (e.g. `organisationId`) must never turn
// into "no filter at all".
mongoose.set('strictQuery', true);

export type DbStatus = 'connected' | 'connecting' | 'disconnected' | 'disconnecting';

const STATES: Record<number, DbStatus> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

export function dbStatus(): DbStatus {
  return STATES[mongoose.connection.readyState] ?? 'disconnected';
}

export async function connectToDatabase(uri: string): Promise<void> {
  mongoose.connection.on('connected', () => logger.info('MongoDB connected'));
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('error', (error) => logger.error({ err: error }, 'MongoDB error'));

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
}

export async function disconnectFromDatabase(): Promise<void> {
  await mongoose.disconnect();
}

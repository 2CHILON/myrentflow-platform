import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, inject } from 'vitest';

/**
 * Gives a test file its own empty database inside the shared in-memory MongoDB
 * started by tests/global-setup.ts. Collections are emptied after every test,
 * so tests cannot affect each other. Call once at the top level of a test file.
 */
export function useTestDatabase(): void {
  beforeAll(async () => {
    await mongoose.connect(inject('mongoUri'), { dbName: `test-${randomUUID()}` });
    await mongoose.connection.syncIndexes(); // unique and TTL indexes, as in production
  });

  afterEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((collection) => collection.deleteMany({})));
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
}

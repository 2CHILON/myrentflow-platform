import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll } from 'vitest';

/**
 * Gives a test file its own throw-away MongoDB that lives only in memory.
 * Every test starts with empty collections, so tests cannot affect each other.
 * Call once at the top level of a test file.
 */
export function useTestDatabase(): void {
  let server: MongoMemoryServer;

  beforeAll(async () => {
    server = await MongoMemoryServer.create();
    await mongoose.connect(server.getUri());
    await mongoose.connection.syncIndexes(); // unique and TTL indexes, as in production
  }, 120_000); // the first run downloads the MongoDB binary

  afterEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((collection) => collection.deleteMany({})));
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await server.stop();
  });
}

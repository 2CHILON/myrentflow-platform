import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { TestProject } from 'vitest/node';

/**
 * Runs once before all test files: starts ONE throw-away MongoDB for the whole
 * run. Each test file then uses its own database inside it (see helpers/db.ts).
 * Starting a separate server per file was slow and, with several starting at
 * once, crashed on Windows.
 *
 * It runs as a one-member replica set because MongoDB only supports
 * transactions on replica sets (Atlas always is one).
 */
let server: MongoMemoryReplSet | undefined;

export async function setup(project: TestProject) {
  server = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  project.provide('mongoUri', server.getUri());
}

export async function teardown() {
  await server?.stop();
}

declare module 'vitest' {
  export interface ProvidedContext {
    mongoUri: string;
  }
}

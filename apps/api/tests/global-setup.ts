import { MongoMemoryServer } from 'mongodb-memory-server';
import type { TestProject } from 'vitest/node';

/**
 * Runs once before all test files: starts ONE throw-away MongoDB for the whole
 * run. Each test file then uses its own database inside it (see helpers/db.ts).
 * Starting a separate server per file was slow and, with several starting at
 * once, crashed on Windows.
 */
let server: MongoMemoryServer | undefined;

export async function setup(project: TestProject) {
  server = await MongoMemoryServer.create();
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

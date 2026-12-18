import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Worker threads instead of the default child processes: on Windows the
    // process pool crashed intermittently (exit code 0xC0000409) with several
    // test files running at once; threads were stable over repeated runs.
    pool: 'threads',
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/global-setup.ts'],
    hookTimeout: 120_000, // first run downloads the MongoDB binary
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/myrentflow-test',
      JWT_ACCESS_SECRET: 'test-only-secret-that-is-at-least-32-characters-long',
    },
  },
});

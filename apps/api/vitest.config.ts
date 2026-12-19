import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Worker threads instead of the default child processes. Both crash now and
    // then on Windows (exit code 0xC0000409); scripts/run-tests.mjs retries that.
    pool: 'threads',
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/global-setup.ts'],
    hookTimeout: 120_000, // first run downloads the MongoDB binary
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/myrentflow-test',
      MPESA_SANDBOX_CONSUMER_KEY: 'test-key',
      MPESA_SANDBOX_CONSUMER_SECRET: 'test-secret',
      MPESA_SANDBOX_PASSKEY: 'test-passkey',
      MPESA_CALLBACK_BASE_URL: 'https://api.example.test',
      PAYMENT_KEYS_SECRET: Buffer.alloc(32, 'test').toString('base64'),
      JWT_ACCESS_SECRET: 'test-only-secret-that-is-at-least-32-characters-long',
    },
  },
});

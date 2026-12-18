import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';

const SECRET = 'x'.repeat(32);

describe('loadEnv', () => {
  it('applies defaults and parses CORS origins', () => {
    const env = loadEnv({
      MONGODB_URI: 'mongodb://localhost/test',
      JWT_ACCESS_SECRET: SECRET,
      CORS_ORIGINS: 'http://localhost:5173, https://app.myrentflow.com',
    });

    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:5173', 'https://app.myrentflow.com']);
    expect(env.ACCESS_TOKEN_TTL_MINUTES).toBe(15);
    expect(env.REFRESH_TOKEN_TTL_DAYS).toBe(30);
  });

  it('fails fast with a readable message when MONGODB_URI is missing', () => {
    expect(() => loadEnv({})).toThrow(/MONGODB_URI/);
  });

  it('rejects an invalid port', () => {
    expect(() =>
      loadEnv({ MONGODB_URI: 'mongodb://localhost/test', JWT_ACCESS_SECRET: SECRET, PORT: 'abc' }),
    ).toThrow(/PORT/);
  });

  it('rejects a short JWT secret', () => {
    expect(() =>
      loadEnv({ MONGODB_URI: 'mongodb://localhost/test', JWT_ACCESS_SECRET: 'too-short' }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });
});

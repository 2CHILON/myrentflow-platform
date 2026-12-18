import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';

describe('loadEnv', () => {
  it('applies defaults and parses CORS origins', () => {
    const env = loadEnv({
      MONGODB_URI: 'mongodb://localhost/test',
      CORS_ORIGINS: 'http://localhost:5173, https://app.myrentflow.com',
    });

    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:5173', 'https://app.myrentflow.com']);
  });

  it('fails fast with a readable message when MONGODB_URI is missing', () => {
    expect(() => loadEnv({})).toThrow(/MONGODB_URI/);
  });

  it('rejects an invalid port', () => {
    expect(() => loadEnv({ MONGODB_URI: 'mongodb://localhost/test', PORT: 'abc' })).toThrow(/PORT/);
  });
});

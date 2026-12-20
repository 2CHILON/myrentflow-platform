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

  describe('Gmail', () => {
    const base = { MONGODB_URI: 'mongodb://localhost/test', JWT_ACCESS_SECRET: SECRET };
    const gmail = { GMAIL_USER: 'a@example.com', GMAIL_APP_PASSWORD: 'abcd efgh ijkl mnop' };

    it('is optional while developing, and accepts the spaces Google shows', () => {
      expect(loadEnv({ ...base, GMAIL_USER: '', GMAIL_APP_PASSWORD: '' }).GMAIL_USER).toBe(
        undefined,
      );
      expect(loadEnv({ ...base, ...gmail }).GMAIL_APP_PASSWORD).toBe('abcdefghijklmnop');
    });

    it('needs both the address and the app password', () => {
      expect(() => loadEnv({ ...base, GMAIL_USER: gmail.GMAIL_USER })).toThrow(/belong together/);
    });

    it('refuses something else than an app password, without repeating it', () => {
      const load = () => loadEnv({ ...base, ...gmail, GMAIL_APP_PASSWORD: 'my-own-password' });
      expect(load).toThrow(/16 letters/);
      expect(load).not.toThrow(/my-own-password/);
    });

    it('is required in production, so that login codes never end up in the logs', () => {
      const production = { ...base, NODE_ENV: 'production' };
      expect(() => loadEnv(production)).toThrow(/required in production/);
      expect(loadEnv({ ...production, ...gmail }).NODE_ENV).toBe('production');
    });
  });
});

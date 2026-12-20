import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Mongo from '../../src/db/mongo.js';
import { connectToDatabase } from '../../src/db/mongo.js';
import { createHttpHandler } from '../../src/lambda/http-handler.js';
import { RefreshTokenModel } from '../../src/modules/auth/refresh-token.model.js';
import { createApp } from '../../src/app.js';
import { createVerifiedUser, PASSWORD } from '../helpers/auth.js';
import { useTestDatabase } from '../helpers/db.js';
import { context, webEvent } from '../helpers/lambda.js';
import { useTestMailer } from '../helpers/mailer.js';

vi.hoisted(() => {
  process.env.ORIGIN_SECRET = 'only-cloudfront-knows-this-secret-value';
  process.env.API_BASE_PATH = '/api';
});
// The test already has a database; only "cannot connect" is pretended.
vi.mock('../../src/db/mongo.js', async (original) => ({
  ...(await original<typeof Mongo>()),
  connectToDatabase: vi.fn(() => Promise.resolve()),
}));

useTestDatabase();
const mail = useTestMailer();
const email = 'tom@example.com';
const handler = createHttpHandler();

async function call(request: Parameters<typeof webEvent>[0]) {
  const { body, ...rest } = await handler(webEvent(request), context);
  return { ...rest, body: JSON.parse(body || 'null') };
}

async function logIn(headers?: Record<string, string>) {
  const login = { email, password: PASSWORD };
  const first = await call({ method: 'POST', path: '/api/auth/login', body: login });
  const code = { mfaTicket: first.body.mfaTicket, code: mail.codeFor(email) };
  return call({ method: 'POST', path: '/api/auth/mfa/verify', body: code, headers });
}

beforeEach(() => createVerifiedUser(createApp(), mail, email));

describe('the function behind the web address', () => {
  it('tries the database again after it could not connect', async () => {
    vi.mocked(connectToDatabase).mockRejectedValueOnce(new Error('No route to host'));
    const down = await call({ path: '/api/health' });
    expect(down.statusCode).toBe(503);
    expect(JSON.stringify(down.body)).not.toContain('route');

    expect(await call({ path: '/api/health' })).toMatchObject({
      statusCode: 200,
      body: { database: 'connected' },
    });
  });

  it.each([undefined, 'a guess'])('refuses whoever goes around CloudFront (%s)', async (secret) => {
    const event = webEvent({ path: '/api/health' });
    if (secret) event.headers['x-origin-secret'] = secret;
    else delete event.headers['x-origin-secret'];
    expect((await handler(event, context)).statusCode).toBe(403);
  });

  it('keeps someone logged in: the cookie goes out and comes back', async () => {
    const { statusCode, cookies } = await logIn();
    expect(statusCode).toBe(200);
    expect(cookies).toHaveLength(1);
    expect(cookies![0]).toContain('Path=/api/auth;');

    const again = await call({
      method: 'POST',
      path: '/api/auth/refresh',
      cookies: [cookies![0]!.split(';')[0]!],
    });
    expect(again.statusCode).toBe(200);
    expect(again.body.accessToken).toEqual(expect.any(String));
  });

  it.each([
    ['203.0.113.7:46532', '203.0.113.7'],
    ['2001:db8::17:46532', '2001:db8::17'],
  ])('sees the visitor at %s, not CloudFront or an invented address', async (viewer, ip) => {
    await logIn({ 'cloudfront-viewer-address': viewer, 'x-forwarded-for': '1.2.3.4' });
    expect((await RefreshTokenModel.findOne())?.ip).toBe(ip);
  });

  it('answers unknown addresses like the normal API', async () => {
    const { statusCode, body } = await call({ path: '/api/nothing' });
    expect(statusCode).toBe(404);
    expect(body.error.message).toBe('Route GET /nothing not found');
  });
});

import { SignJWT } from 'jose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { REFRESH_COOKIE } from '../../src/modules/auth/session-cookie.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { createVerifiedUser, loginWithMfa, refreshCookieFrom } from '../helpers/auth.js';
import { useTestDatabase } from '../helpers/db.js';
import { useTestMailer } from '../helpers/mailer.js';

useTestDatabase();
const mail = useTestMailer();
const app = createApp();

const email = 'otieno@example.com';
const refresh = (token: string) =>
  request(app).post('/auth/refresh').set('Cookie', `${REFRESH_COOKIE}=${token}`);
const me = (accessToken: string) =>
  request(app).get('/me').set('Authorization', `Bearer ${accessToken}`);

beforeEach(async () => {
  await createVerifiedUser(app, mail, email, 'Otieno Ouma');
});

describe('GET /me (authenticate middleware)', () => {
  it('returns the signed-in user without secrets', async () => {
    const { accessToken } = await loginWithMfa(app, mail, email);

    const res = await me(accessToken);

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email, name: 'Otieno Ouma', emailVerified: true });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|argon2/);
  });

  it('rejects missing, malformed and tampered tokens', async () => {
    const { accessToken } = await loginWithMfa(app, mail, email);
    const [header, payload, signature] = accessToken.split('.');
    const tampered = `${header}.${payload}.${signature!.slice(0, -2)}xx`;

    expect((await request(app).get('/me')).status).toBe(401);
    expect((await me('not-a-jwt')).status).toBe(401);
    expect((await me(tampered)).status).toBe(401);
  });

  it('rejects an expired token with TOKEN_EXPIRED', async () => {
    const user = await UserModel.findOne({ email });
    const secret = new TextEncoder().encode(process.env.JWT_ACCESS_SECRET);
    const expired = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user!.id as string)
      .setIssuer('myrentflow')
      .setAudience('myrentflow:access')
      .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(secret);

    const res = await me(expired);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');
  });
});

describe('POST /auth/refresh', () => {
  it('rotates: returns a new access token and a new refresh token', async () => {
    const { refreshToken } = await loginWithMfa(app, mail, email);

    const res = await refresh(refreshToken);

    expect(res.status).toBe(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    const next = refreshCookieFrom(res);
    expect(next).toEqual(expect.any(String));
    expect(next).not.toBe(refreshToken);
    expect((await me(res.body.accessToken)).status).toBe(200);
  });

  it('detects reuse of an old refresh token and ends the whole session', async () => {
    const { refreshToken: first } = await loginWithMfa(app, mail, email);
    const second = refreshCookieFrom(await refresh(first))!;

    const replay = await refresh(first); // attacker replays a stolen, already-used token
    const legit = await refresh(second); // the newer token is now revoked as well

    expect(replay.status).toBe(401);
    expect(legit.status).toBe(401);
  });

  it('keeps other sessions alive when one session is compromised', async () => {
    const phone = await loginWithMfa(app, mail, email);
    const laptop = await loginWithMfa(app, mail, email);
    await refresh(phone.refreshToken);
    await refresh(phone.refreshToken); // reuse on the phone session

    expect((await refresh(laptop.refreshToken)).status).toBe(200);
  });

  it('answers 401 without a cookie', async () => {
    const res = await request(app).post('/auth/refresh');
    expect(res.status).toBe(401);
  });
});

describe('POST /auth/logout', () => {
  it('ends the session so the refresh token stops working', async () => {
    const { refreshToken } = await loginWithMfa(app, mail, email);

    const res = await request(app)
      .post('/auth/logout')
      .set('Cookie', `${REFRESH_COOKIE}=${refreshToken}`);

    expect(res.status).toBe(204);
    expect((await refresh(refreshToken)).status).toBe(401);
  });
});

describe('password reset signs out everywhere', () => {
  it('invalidates existing access and refresh tokens', async () => {
    const { accessToken, refreshToken } = await loginWithMfa(app, mail, email);

    await request(app).post('/auth/password/forgot').send({ email });
    await request(app)
      .post('/auth/password/reset')
      .send({ email, code: mail.codeFor(email), newPassword: 'a whole new passphrase' });

    const meRes = await me(accessToken);
    expect(meRes.status).toBe(401);
    expect(meRes.body.error.code).toBe('SESSION_EXPIRED');
    expect((await refresh(refreshToken)).status).toBe(401);
  });
});

import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { createVerifiedUser, loginWithMfa, PASSWORD, refreshCookieFrom } from '../helpers/auth.js';
import { useTestDatabase } from '../helpers/db.js';
import { useTestMailer } from '../helpers/mailer.js';

useTestDatabase();
const mail = useTestMailer();
const app = createApp();

const email = 'wanjiru@example.com';

beforeEach(async () => {
  await createVerifiedUser(app, mail, email, 'Wanjiru Mwangi');
});

describe('POST /auth/login', () => {
  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrongPassword = await request(app)
      .post('/auth/login')
      .send({ email, password: 'not the password' });
    const unknownEmail = await request(app)
      .post('/auth/login')
      .send({ email: 'ghost@example.com', password: PASSWORD });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(unknownEmail.body).toEqual(wrongPassword.body);
    expect(wrongPassword.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('asks for MFA: emails a code and returns a ticket, but no session yet', async () => {
    const res = await request(app).post('/auth/login').send({ email, password: PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ mfaRequired: true, mfaTicket: expect.any(String) });
    expect(res.body.accessToken).toBeUndefined();
    expect(refreshCookieFrom(res)).toBeUndefined();
    expect(mail.sent.at(-1)?.subject).toMatch(/login code/);
  });

  it('refuses login until the email is confirmed', async () => {
    await request(app)
      .post('/auth/signup')
      .send({ email: 'new@example.com', password: PASSWORD, name: 'New' });

    const res = await request(app)
      .post('/auth/login')
      .send({ email: 'new@example.com', password: PASSWORD });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('skips the MFA step for users who turned MFA off', async () => {
    await UserModel.updateOne({ email }, { mfaEnabled: false });

    const res = await request(app).post('/auth/login').send({ email, password: PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
  });
});

describe('POST /auth/mfa/verify', () => {
  it('starts a session with the right code', async () => {
    const { response, accessToken, refreshToken } = await loginWithMfa(app, mail, email);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
    expect(accessToken).toEqual(expect.any(String));
    expect(refreshToken).toEqual(expect.any(String));
  });

  it('sets the refresh cookie as httpOnly, SameSite=Strict, limited to /auth', async () => {
    const { response } = await loginWithMfa(app, mail, email);
    const cookie = ([] as string[]).concat(response.headers['set-cookie'] ?? [])[0] ?? '';

    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/auth/);
  });

  it('rejects a wrong code', async () => {
    const step1 = await request(app).post('/auth/login').send({ email, password: PASSWORD });
    const wrong = mail.codeFor(email) === '000000' ? '111111' : '000000';

    const res = await request(app)
      .post('/auth/mfa/verify')
      .send({ mfaTicket: step1.body.mfaTicket, code: wrong });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_CODE');
  });

  it('rejects a forged ticket', async () => {
    const res = await request(app)
      .post('/auth/mfa/verify')
      .send({ mfaTicket: 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.', code: '123456' });

    expect(res.status).toBe(401);
  });

  it('does not accept an MFA ticket as an access token', async () => {
    const step1 = await request(app).post('/auth/login').send({ email, password: PASSWORD });

    const res = await request(app)
      .get('/me')
      .set('Authorization', `Bearer ${step1.body.mfaTicket}`);

    expect(res.status).toBe(401);
  });
});

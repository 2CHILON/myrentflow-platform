import type { Express } from 'express';
import request from 'supertest';
import { REFRESH_COOKIE } from '../../src/modules/auth/session-cookie.js';
import type { useTestMailer } from './mailer.js';

type Mail = ReturnType<typeof useTestMailer>;

export const PASSWORD = 'correct horse battery';

/** Signs up and confirms a user, ready to log in. */
export async function createVerifiedUser(
  app: Express,
  mail: Mail,
  email: string,
  name = 'Test User',
) {
  await request(app).post('/auth/signup').send({ email, password: PASSWORD, name });
  await request(app)
    .post('/auth/verify-email')
    .send({ email, code: mail.codeFor(email) });
}

/** Reads the refresh token out of a response's Set-Cookie header. */
export function refreshCookieFrom(res: request.Response): string | undefined {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const cookie = cookies.find((value) => value.startsWith(`${REFRESH_COOKIE}=`));
  const token = cookie?.split(';')[0]?.slice(REFRESH_COOKIE.length + 1);
  return token || undefined;
}

/** Full login: password, then the emailed MFA code. Returns both tokens. */
export async function loginWithMfa(app: Express, mail: Mail, email: string) {
  const step1 = await request(app).post('/auth/login').send({ email, password: PASSWORD });
  const step2 = await request(app)
    .post('/auth/mfa/verify')
    .send({ mfaTicket: step1.body.mfaTicket, code: mail.codeFor(email) });

  return {
    response: step2,
    accessToken: step2.body.accessToken as string,
    refreshToken: refreshCookieFrom(step2)!,
  };
}

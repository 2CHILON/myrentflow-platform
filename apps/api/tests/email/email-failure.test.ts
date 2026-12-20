import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { AppError } from '../../src/errors/app-error.js';
import { setMailer } from '../../src/lib/mailer.js';
import { sameAnswer } from '../../src/lib/same-answer.js';
import { createVerifiedUser, PASSWORD } from '../helpers/auth.js';
import { useTestDatabase } from '../helpers/db.js';
import { useTestMailer } from '../helpers/mailer.js';

useTestDatabase();
const mail = useTestMailer();
const app = createApp();
const email = 'tom@example.com';

const post = (path: string, body: object) => request(app).post(path).send(body);

function breakEmail() {
  setMailer({
    send: () => Promise.reject(new AppError(503, 'EMAIL_NOT_SENT', 'We could not send the email')),
  });
}

beforeEach(() => createVerifiedUser(app, mail, email));

describe('when emails cannot be sent', () => {
  it('login says so, because the person is waiting for a code', async () => {
    breakEmail();
    const res = await post('/auth/login', { email, password: PASSWORD });

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('EMAIL_NOT_SENT');
  });

  it('a forgotten password does not reveal who has an account', async () => {
    breakEmail();
    const known = await post('/auth/password/forgot', { email });
    const unknown = await post('/auth/password/forgot', { email: 'nobody@example.com' });

    expect(known.status).toBe(202);
    expect([known.status, known.body]).toEqual([unknown.status, unknown.body]);
  });

  it('asking for a new code does not reveal who signed up', async () => {
    await post('/auth/signup', { email: 'new@example.com', password: PASSWORD, name: 'New' });
    breakEmail();
    const known = await post('/auth/resend-code', { email: 'new@example.com' });
    const unknown = await post('/auth/resend-code', { email: 'nobody@example.com' });

    expect(known.status).toBe(202);
    expect([known.status, known.body]).toEqual([unknown.status, unknown.body]);
  });

  it('a new password that is already saved still counts', async () => {
    await post('/auth/password/forgot', { email });
    const code = mail.codeFor(email);
    breakEmail();
    const reset = await post('/auth/password/reset', { email, code, newPassword: 'another one 1' });

    expect(reset.status).toBe(200);
  });
});

describe('sameAnswer', () => {
  it.each([
    ['quick work', () => Promise.resolve()],
    ['failing work', () => Promise.reject(new Error('No connection'))],
  ])('takes the same time for %s', async (_name, work) => {
    const start = performance.now();
    await sameAnswer(work, 100);
    // Timers may fire a moment early.
    expect(performance.now() - start).toBeGreaterThan(95);
  });
});

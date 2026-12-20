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

const OLD = 'amina@example.com';
const NEW = 'amina.new@example.com';
let token: string;
let refreshToken: string;
beforeEach(async () => {
  await createVerifiedUser(app, mail, OLD, 'Amina');
  ({ accessToken: token, refreshToken } = await loginWithMfa(app, mail, OLD));
});

const post = (path: string, body: object, as = token) =>
  request(app).post(`/me/account/email${path}`).set('Authorization', `Bearer ${as}`).send(body);
const start = (email = NEW, password = PASSWORD) => post('', { email, password });
const me = (as: string) => request(app).get('/me').set('Authorization', `Bearer ${as}`);
const refresh = (cookie: string) =>
  request(app).post('/auth/refresh').set('Cookie', `mrf_refresh=${cookie}`);
const login = (email: string) =>
  request(app).post('/auth/login').send({ email, password: PASSWORD });
const subjectsTo = (to: string) => mail.sent.filter((m) => m.to === to).map((m) => m.subject);

describe('changing the email', () => {
  it('works after the code from the new inbox, and tells the old one', async () => {
    expect((await start(` ${NEW.toUpperCase()} `)).status).toBe(202);
    expect((await me(token)).body.user.email).toBe(OLD); // nothing changed yet
    expect((await login(OLD)).status).toBe(200);

    const done = await post('/confirm', { email: NEW, code: mail.codeFor(NEW) });
    expect(done.status).toBe(200);
    expect((await me(done.body.accessToken)).body.user.email).toBe(NEW);
    expect((await login(NEW)).status).toBe(200);
    expect((await login(OLD)).status).toBe(401);
    expect(subjectsTo(OLD).at(-1)).toBe('Your MyRentFlow email was changed');
  });

  it('logs out every other device, but not this one', async () => {
    await UserModel.updateOne({ email: OLD }, { mfaEnabled: false });
    const other = refreshCookieFrom(await login(OLD))!;
    await start();
    // Tokens are dated in whole seconds: let the old one become clearly older.
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const done = await post('/confirm', { email: NEW, code: mail.codeFor(NEW) });

    expect((await me(token)).status).toBe(401);
    expect((await refresh(other)).status).toBe(401);
    expect((await refresh(refreshToken)).status).toBe(401);
    expect((await me(done.body.accessToken)).status).toBe(200);
    expect((await refresh(refreshCookieFrom(done)!)).status).toBe(200);
  });

  it('cancels a password reset that is waiting in the old inbox', async () => {
    await start();
    const code = mail.codeFor(NEW);
    await request(app).post('/auth/password/forgot').send({ email: OLD });
    const reset = mail.codeFor(OLD);
    await post('/confirm', { email: NEW, code });
    const body = { email: NEW, code: reset, newPassword: 'another long password' };
    expect((await request(app).post('/auth/password/reset').send(body)).status).toBe(400);
  });

  it('needs the password, a login and a different address', async () => {
    const wrong = await start(NEW, 'not my password');
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('WRONG_PASSWORD');
    expect((await start(OLD)).status).toBe(400);
    expect((await start('not-an-email')).status).toBe(400);
    expect((await post('', { email: NEW, password: PASSWORD }, 'x')).status).toBe(401);
    expect(subjectsTo(NEW)).toEqual([]);
  });

  it('only accepts the code for the address it was sent to', async () => {
    await start();
    const code = mail.codeFor(NEW);
    expect((await post('/confirm', { email: 'boss@example.com', code })).status).toBe(400);
    expect((await me(token)).body.user.email).toBe(OLD);
  });

  it('does not reveal that an address is taken, and tells its owner', async () => {
    await createVerifiedUser(app, mail, NEW, 'Someone else');
    const taken = await start();
    const free = await start('free@example.com');
    expect([taken.status, taken.body]).toEqual([free.status, free.body]);
    expect(subjectsTo(NEW).at(-1)).toMatch(/^Someone tried to use your email/);
    expect((await post('/confirm', { email: NEW, code: '123456' })).status).toBe(400);
    expect(await UserModel.countDocuments({ email: NEW })).toBe(1);
  });

  it('wins from a signup that was never confirmed', async () => {
    await request(app)
      .post('/auth/signup')
      .send({ email: NEW, password: PASSWORD, name: 'Squatter' });
    await start();
    const done = await post('/confirm', { email: NEW, code: mail.codeFor(NEW) });
    expect(done.status).toBe(200);
    expect(await UserModel.find({ email: NEW })).toMatchObject([{ name: 'Amina' }]);
  });
});

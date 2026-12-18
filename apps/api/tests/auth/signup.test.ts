import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { verifyPassword } from '../../src/lib/password.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { useTestDatabase } from '../helpers/db.js';
import { useTestMailer } from '../helpers/mailer.js';

useTestDatabase();
const mail = useTestMailer();
const app = createApp();

const amina = {
  email: 'Amina@Example.com ',
  password: 'correct horse battery',
  name: 'Amina Otieno',
};

describe('POST /auth/signup', () => {
  it('creates an unverified user with a hashed password and emails a code', async () => {
    const res = await request(app).post('/auth/signup').send(amina);

    expect(res.status).toBe(202);
    const user = await UserModel.findOne({ email: 'amina@example.com' }).select('+passwordHash');
    expect(user?.emailVerified).toBe(false);
    expect(user?.passwordHash).not.toContain(amina.password);
    expect(await verifyPassword(user!.passwordHash, amina.password)).toBe(true);
    expect(mail.codeFor('amina@example.com')).toMatch(/^\d{6}$/);
  });

  it('rejects weak or malformed input with 400', async () => {
    const res = await request(app)
      .post('/auth/signup')
      .send({ email: 'not-an-email', password: 'short', name: '' });

    expect(res.status).toBe(400);
    const fields = res.body.error.details.map((issue: { path: string[] }) => issue.path[0]);
    expect(fields).toEqual(expect.arrayContaining(['email', 'password', 'name']));
  });

  it('answers the same for a registered email, and warns the owner by email', async () => {
    await request(app).post('/auth/signup').send(amina);
    await request(app)
      .post('/auth/verify-email')
      .send({ email: amina.email, code: mail.codeFor('amina@example.com') });

    const res = await request(app)
      .post('/auth/signup')
      .send({ ...amina, password: 'attacker password 1' });

    expect(res.status).toBe(202);
    expect(mail.sent.at(-1)?.subject).toMatch(/tried to create/);
    expect(await UserModel.countDocuments()).toBe(1);
  });

  it('lets the real inbox owner take over an unconfirmed signup', async () => {
    await request(app)
      .post('/auth/signup')
      .send({ ...amina, password: 'squatter password 1' });
    await request(app).post('/auth/signup').send(amina);

    const user = await UserModel.findOne({ email: 'amina@example.com' }).select('+passwordHash');
    expect(await verifyPassword(user!.passwordHash, amina.password)).toBe(true);
  });
});

describe('POST /auth/verify-email', () => {
  it('confirms the email with the right code, only once', async () => {
    await request(app).post('/auth/signup').send(amina);
    const code = mail.codeFor('amina@example.com');

    const ok = await request(app).post('/auth/verify-email').send({ email: amina.email, code });
    const again = await request(app).post('/auth/verify-email').send({ email: amina.email, code });

    expect(ok.status).toBe(200);
    expect(again.status).toBe(400);
    expect((await UserModel.findOne({ email: 'amina@example.com' }))?.emailVerified).toBe(true);
  });

  it('destroys the code after 5 wrong attempts', async () => {
    await request(app).post('/auth/signup').send(amina);
    const code = mail.codeFor('amina@example.com');
    const wrong = code === '000000' ? '111111' : '000000';

    for (let i = 0; i < 5; i += 1) {
      await request(app).post('/auth/verify-email').send({ email: amina.email, code: wrong });
    }
    const res = await request(app).post('/auth/verify-email').send({ email: amina.email, code });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_CODE');
  });

  it('gives the same error for an unknown email', async () => {
    const res = await request(app)
      .post('/auth/verify-email')
      .send({ email: 'nobody@example.com', code: '123456' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_CODE');
  });
});

describe('POST /auth/resend-code', () => {
  it('sends a new code that replaces the old one', async () => {
    await request(app).post('/auth/signup').send(amina);
    const first = mail.codeFor('amina@example.com');

    await request(app).post('/auth/resend-code').send({ email: amina.email });
    const second = mail.codeFor('amina@example.com');

    if (first !== second) {
      const old = await request(app)
        .post('/auth/verify-email')
        .send({ email: amina.email, code: first });
      expect(old.status).toBe(400);
    }
    const res = await request(app)
      .post('/auth/verify-email')
      .send({ email: amina.email, code: second });
    expect(res.status).toBe(200);
  });

  it('answers 202 for unknown emails without sending anything', async () => {
    const res = await request(app).post('/auth/resend-code').send({ email: 'nobody@example.com' });

    expect(res.status).toBe(202);
    expect(mail.sent).toHaveLength(0);
  });
});

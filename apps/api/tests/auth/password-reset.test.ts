import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { verifyPassword } from '../../src/lib/password.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { useTestDatabase } from '../helpers/db.js';
import { useTestMailer } from '../helpers/mailer.js';

useTestDatabase();
const mail = useTestMailer();
const app = createApp();

const email = 'brian@example.com';

beforeEach(async () => {
  await request(app)
    .post('/auth/signup')
    .send({ email, password: 'original password', name: 'Brian Kamau' });
  await request(app)
    .post('/auth/verify-email')
    .send({ email, code: mail.codeFor(email) });
});

describe('password reset', () => {
  it('changes the password with a valid code and records when', async () => {
    await request(app).post('/auth/password/forgot').send({ email });
    const code = mail.codeFor(email);

    const res = await request(app)
      .post('/auth/password/reset')
      .send({ email, code, newPassword: 'brand new password' });

    expect(res.status).toBe(200);
    const user = await UserModel.findOne({ email }).select('+passwordHash');
    expect(await verifyPassword(user!.passwordHash, 'brand new password')).toBe(true);
    expect(user?.passwordChangedAt).toBeInstanceOf(Date);
    expect(mail.sent.at(-1)?.subject).toMatch(/password was changed/);
  });

  it('rejects a wrong code and keeps the old password', async () => {
    await request(app).post('/auth/password/forgot').send({ email });
    const wrong = mail.codeFor(email) === '000000' ? '111111' : '000000';

    const res = await request(app)
      .post('/auth/password/reset')
      .send({ email, code: wrong, newPassword: 'brand new password' });

    expect(res.status).toBe(400);
    const user = await UserModel.findOne({ email }).select('+passwordHash');
    expect(await verifyPassword(user!.passwordHash, 'original password')).toBe(true);
  });

  it('does not accept an email-confirmation code as a reset code', async () => {
    await request(app).post('/auth/signup').send({
      email: 'new@example.com',
      password: 'some password 1',
      name: 'New',
    });
    const verifyCode = mail.codeFor('new@example.com');

    const res = await request(app)
      .post('/auth/password/reset')
      .send({ email: 'new@example.com', code: verifyCode, newPassword: 'hijacked password' });

    expect(res.status).toBe(400);
  });

  it('answers 202 for unknown emails without sending anything', async () => {
    const before = mail.sent.length;
    const res = await request(app).post('/auth/password/forgot').send({ email: 'x@example.com' });

    expect(res.status).toBe(202);
    expect(mail.sent).toHaveLength(before);
  });
});

import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { useTestDatabase } from '../helpers/db.js';

useTestDatabase();
const app = createApp();

async function newUser(email: string) {
  const user = await UserModel.create({
    ...{ email, name: 'Amina', phone: '0712345678', passwordHash: 'unused' },
    emailVerified: true,
  });
  const token = await signAccessToken(user.id as string);
  const patch = (body: object) =>
    request(app).patch('/me').set('Authorization', `Bearer ${token}`).send(body);
  return { id: user.id as string, patch };
}

describe('PATCH /me', () => {
  it('changes only what was sent, and only for the signed-in person', async () => {
    const amina = await newUser('amina@example.com');
    const other = await newUser('other@example.com');

    const renamed = await amina.patch({ name: '  Amina Otieno ' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.user).toMatchObject({ name: 'Amina Otieno', phone: '0712345678' });
    expect((await amina.patch({ phone: '0112 345 678' })).body.user.phone).toBe('0112 345 678');
    expect((await amina.patch({ phone: '' })).body.user.phone).toBeNull();

    expect(await UserModel.findById(other.id)).toMatchObject({
      name: 'Amina',
      phone: '0712345678',
    });
  });

  it('refuses bad values and fields that are not part of the profile', async () => {
    const { id, patch } = await newUser('amina@example.com');
    const refused = [
      { name: ' ' },
      { phone: 'call me' },
      { email: 'new@example.com' },
      { mfaEnabled: false },
    ];
    for (const body of refused) expect((await patch(body)).status).toBe(400);
    expect(await UserModel.findById(id)).toMatchObject({
      ...{ name: 'Amina', email: 'amina@example.com', mfaEnabled: true },
    });
    expect((await request(app).patch('/me').send({ name: 'X' })).status).toBe(401);
  });
});

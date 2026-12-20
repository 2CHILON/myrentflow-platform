import type { Role } from '@myrentflow/shared';
import { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { hashPassword } from '../../src/lib/password.js';
import { createSession } from '../../src/modules/auth/session.service.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { CalendarNoteModel } from '../../src/modules/calendar/calendar-note.model.js';
import { MembershipModel } from '../../src/modules/memberships/membership.model.js';
import { MoveOutModel } from '../../src/modules/move-outs/move-out.model.js';
import { runMoveOuts } from '../../src/modules/move-outs/move-out.service.js';
import { NotificationModel } from '../../src/modules/notifications/notification.model.js';
import { PaymentModel } from '../../src/modules/payments/payment.model.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { PASSWORD } from '../helpers/auth.js';
import { useTestDatabase } from '../helpers/db.js';
import { useTestMailer } from '../helpers/mailer.js';

useTestDatabase();
const mail = useTestMailer();
const app = createApp();

const DAY = 24 * 60 * 60_000;
const day = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
const passwordHash = await hashPassword(PASSWORD);

async function newUser(name: string) {
  const email = `${new Types.ObjectId().toString()}@example.com`;
  const user = await UserModel.create({
    ...{ email, name, phone: '0712345678', passwordHash },
    emailVerified: true,
  });
  return { id: user.id as string, email, token: await signAccessToken(user.id as string) };
}
type TestUser = Awaited<ReturnType<typeof newUser>>;

const call = (user: TestUser, method: 'get' | 'post' | 'put' | 'patch', url: string) =>
  request(app)[method](url).set('Authorization', `Bearer ${user.token}`);
async function must(user: TestUser, method: 'get' | 'post' | 'put', url: string, body?: object) {
  const res = await call(user, method, url).send(body);
  if (res.status >= 300) throw new Error(`${method} ${url}: ${res.status} ${res.text}`);
  return res.body;
}
async function staff(organizationId: string, role: Role, propertyIds: string[], name: string) {
  const user = await newUser(name);
  await MembershipModel.create({ userId: user.id, organizationId, role, propertyIds });
  return user;
}

const start = (user: TestUser, password = PASSWORD) =>
  call(user, 'post', '/me/account/deletion').send({ password });
const confirm = (user: TestUser, code: string) =>
  call(user, 'post', '/me/account/deletion/confirm').send({ code });
async function remove(user: TestUser) {
  expect((await start(user)).status).toBe(202);
  return confirm(user, mail.codeFor(user.email));
}
const reasons = async (user: TestUser) =>
  (await must(user, 'get', '/me/account/deletion')).blockers.map(
    (blocker: { reason: string }) => blocker.reason,
  );

/** Mary manages Sunrise, where Liz is the landlord and Tom rents since today. */
async function newHome() {
  const manager = await newUser('Mary Manager');
  const { organization } = await must(manager, 'post', '/organizations', { name: 'Acme' });
  const { property } = await must(manager, 'post', '/properties', {
    name: 'Sunrise',
    location: { city: 'Nairobi' },
    building: { floors: 1, unitsPerFloor: 1 },
    defaults: { rentAmount: 12_000, depositAmount: 10_000, serviceCharge: 0 },
  });
  const { units } = await must(manager, 'get', `/properties/${property.id}/units`);
  const tenant = await newUser('Tom Tenant');
  const { invitation } = await must(manager, 'post', '/invitations/tenants', {
    email: tenant.email,
    unitId: units[0].id,
    startDate: '2025-03-01',
  });
  await must(tenant, 'post', `/me/invitations/${invitation.id}/accept`);
  const landlord = await staff(organization.id, 'landlord', [property.id], 'Liz Landlord');
  const tenancyId = (await must(tenant, 'get', '/me/home')).tenancy.id as string;
  return { manager, landlord, tenant, organizationId: organization.id as string, tenancyId };
}
let home: Awaited<ReturnType<typeof newHome>>;
beforeEach(async () => {
  home = await newHome();
});

/** Tom leaves traces everywhere, then moves out. */
async function moveOut() {
  const { tenant, landlord, tenancyId } = home;
  const { repair } = await must(tenant, 'post', '/repairs', { title: 'Tap', description: 'Drips' });
  await must(tenant, 'post', `/repairs/${repair.id}/comments`, { body: 'Please hurry' });
  await must(landlord, 'post', `/repairs/${repair.id}/comments`, { body: 'On my way' });
  await must(landlord, 'post', '/payments/records', {
    ...{ tenancyId, amount: 12_000, mpesaCode: 'TLJ7TEST01' },
  });
  await PaymentModel.updateMany({ tenancyId }, { phone: '254712345678' });
  const { moveOut } = await must(tenant, 'post', '/move-outs', {
    moveOutDate: day(40),
    reason: 'New job in Kisumu',
    refundTo: {
      ...{ method: 'bank', bankName: 'KCB' },
      ...{ accountName: 'Tom Tenant', accountNumber: '1234567890' },
    },
  });
  await runMoveOuts(new Date(Date.now() + 42 * DAY));
  return { repairId: repair.id as string, moveOutId: moveOut.id as string };
}
async function settle(moveOutId: string) {
  const { moveOut } = await must(home.landlord, 'get', `/move-outs/${moveOutId}`);
  await must(home.landlord, 'post', `/move-outs/${moveOutId}/complete`, {
    amount: moveOut.settlement.refund,
    ...(moveOut.settlement.refund > 0 ? { method: 'bank', transactionCode: 'BANK123456' } : {}),
  });
  // The refund logged Tom out; he logs in again.
  await UserModel.updateOne({ _id: home.tenant.id }, { $unset: { passwordChangedAt: 1 } });
}

describe('deleting an account', () => {
  it('waits until the tenant has left and the deposit is settled', async () => {
    const { tenant } = home;
    expect(await reasons(tenant)).toEqual(['lives_there']);
    const refused = await start(tenant);
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toBe('You still live at Sunrise, 101. Move out first.');

    const { moveOutId } = await moveOut();
    expect(await reasons(tenant)).toEqual(['deposit']);
    await settle(moveOutId);
    expect(await reasons(tenant)).toEqual([]);
  });

  it('removes the person and keeps the records without their name', async () => {
    const { tenant, landlord, tenancyId } = home;
    const { repairId, moveOutId } = await moveOut();
    await settle(moveOutId);
    await CalendarNoteModel.create({ userId: tenant.id, title: 'Secret', day: '2027-01-01' });
    await createSession(tenant.id, {});
    const paid = await PaymentModel.countDocuments({ tenancyId });
    expect((await remove(tenant)).status).toBe(204);

    const user = await UserModel.findById(tenant.id).select('+passwordHash');
    expect(user).toMatchObject({
      name: 'Deleted user',
      status: 'deleted',
      passwordHash: 'deleted',
    });
    expect(user?.phone).toBeUndefined();
    expect(await CalendarNoteModel.countDocuments()).toBe(0);
    expect(await NotificationModel.countDocuments({ userId: tenant.id })).toBe(0);
    expect(await MembershipModel.countDocuments({ userId: tenant.id, status: 'active' })).toBe(0);

    const { tenancies } = await must(landlord, 'get', '/tenancies');
    expect(tenancies[0].tenant).toEqual({ name: 'Deleted user', email: null, phone: null });
    const { payments } = await must(landlord, 'get', '/payments');
    expect(payments).toHaveLength(paid);
    expect(payments.every((p: { phone: null }) => p.phone === null)).toBe(true);
    expect(JSON.stringify(payments)).toContain('Liz Landlord');
    const { repair } = await must(landlord, 'get', `/repairs/${repairId}`);
    expect(repair.reportedBy).toBe('Deleted user');
    expect(repair.comments.map((c: { author: string }) => c.author)).toEqual([
      'Deleted user',
      'Liz Landlord',
    ]);
    const left = await MoveOutModel.findById(moveOutId).lean();
    expect(left).toMatchObject({ requestedByName: 'Deleted user', refundTo: { method: 'bank' } });

    // Nothing of him is left anywhere, not even in what others were told.
    const everything = JSON.stringify(
      await Promise.all(
        Object.values(UserModel.db.collections).map((collection) => collection.find().toArray()),
      ),
    );
    for (const trace of [tenant.email, 'Tom Tenant', '345678', '1234567890', 'Kisumu', 'Secret']) {
      // Liz and Mary have the same example phone number on their own profile.
      const found = everything.split(trace).length - 1;
      expect([trace, found]).toEqual([trace, trace === '345678' ? 2 : 0]);
    }
  });

  it('ends every login, and the email can start again as someone new', async () => {
    const person = await newUser('Ian');
    const { refreshToken } = await createSession(person.id, {});
    await remove(person);

    expect((await call(person, 'get', '/me')).status).toBe(401);
    const cookie = `mrf_refresh=${refreshToken}`;
    expect((await request(app).post('/auth/refresh').set('Cookie', cookie)).status).toBe(401);
    const credentials = { email: person.email, password: PASSWORD };
    expect((await request(app).post('/auth/login').send(credentials)).status).toBe(401);
    expect(mail.sent.at(-1)).toMatchObject({
      to: person.email,
      subject: 'Your MyRentFlow account was deleted',
    });

    await request(app)
      .post('/auth/signup')
      .send({ ...credentials, name: 'Ian again' });
    expect(mail.codeFor(person.email)).toMatch(/^\d{6}$/);
  });

  it('needs the right password and the right code', async () => {
    const person = await newUser('Ian');
    expect((await start(person, 'wrong password')).body.error.code).toBe('WRONG_PASSWORD');
    expect(mail.sent.filter(({ to }) => to === person.email)).toEqual([]);
    expect((await confirm(person, '000000')).status).toBe(400);
    expect((await call(person, 'get', '/me')).status).toBe(200);
    expect((await request(app).get('/me/account/deletion')).status).toBe(401);
  });

  it('keeps the name of staff on the receipts they recorded', async () => {
    const { landlord, manager, tenancyId } = home;
    await must(landlord, 'post', '/payments/records', {
      ...{ tenancyId, amount: 1_000, mpesaCode: 'TLJ7TEST02' },
    });
    expect((await remove(landlord)).status).toBe(204);
    expect(JSON.stringify(await must(manager, 'get', '/payments'))).toContain('Liz Landlord');
    expect((await must(manager, 'get', '/staff')).staff).toHaveLength(1);
  });

  it('declines open invitations', async () => {
    const person = await newUser('Ian');
    const { organizationId, manager } = home;
    await must(manager, 'post', '/invitations/staff', {
      ...{ email: person.email, role: 'property_manager' },
    });
    await remove(person);
    expect((await must(manager, 'get', '/invitations')).invitations).not.toContainEqual(
      expect.objectContaining({ status: 'pending' }),
    );
    expect(await MembershipModel.countDocuments({ organizationId, userId: person.id })).toBe(0);
  });

  it('never leaves an organization without a property manager', async () => {
    const { manager, organizationId } = home;
    expect(await reasons(manager)).toEqual(['only_manager']);
    const second = await staff(organizationId, 'property_manager', [], 'Max Manager');
    expect(await reasons(manager)).toEqual([]);

    // Both at the same moment: one of them has to stay.
    await Promise.all([start(manager), start(second)]);
    const codes = [manager, second].map(({ email }) => mail.codeFor(email));
    const results = await Promise.all([confirm(manager, codes[0]!), confirm(second, codes[1]!)]);
    expect(results.map(({ status }) => status).sort()).toEqual([204, 409]);
    expect(
      await MembershipModel.countDocuments({
        ...{ organizationId, role: 'property_manager', status: 'active' },
      }),
    ).toBe(1);
  });
});

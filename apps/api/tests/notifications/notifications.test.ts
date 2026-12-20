import type { Role } from '@myrentflow/shared';
import { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { setMailer } from '../../src/lib/mailer.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { MembershipModel } from '../../src/modules/memberships/membership.model.js';
import { NotificationModel } from '../../src/modules/notifications/notification.model.js';
import { TenancyModel } from '../../src/modules/tenancies/tenancy.model.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { useTestDatabase } from '../helpers/db.js';
import { useTestMailer } from '../helpers/mailer.js';

useTestDatabase();
const mail = useTestMailer();
const app = createApp();

async function newUser(name: string) {
  const email = `${new Types.ObjectId().toString()}@example.com`;
  const user = await UserModel.create({
    email,
    name,
    passwordHash: 'unused',
    emailVerified: true,
  });
  return { id: user.id as string, email, token: await signAccessToken(user.id as string) };
}
type TestUser = Awaited<ReturnType<typeof newUser>>;

const call = (user: TestUser, method: 'get' | 'post' | 'put' | 'patch', url: string) =>
  request(app)[method](url).set('Authorization', `Bearer ${user.token}`);

async function staff(organizationId: string, role: Role, propertyIds: string[], name: string) {
  const user = await newUser(name);
  await MembershipModel.create({ userId: user.id, organizationId, role, propertyIds });
  return user;
}

async function newHome() {
  const manager = await newUser('Mary Manager');
  const org = await call(manager, 'post', '/organizations').send({ name: 'Acme' });
  const organizationId = org.body.organization.id as string;
  const property = await call(manager, 'post', '/properties').send({
    name: 'Sunrise',
    location: { city: 'Nairobi' },
    building: { floors: 1, unitsPerFloor: 1 },
    defaults: { rentAmount: 10_000, depositAmount: 0, serviceCharge: 0 },
  });
  const propertyId = property.body.property.id as string;
  const units = await call(manager, 'get', `/properties/${propertyId}/units`);
  const tenant = await newUser('Tom Tenant');
  const invited = await call(manager, 'post', '/invitations/tenants').send({
    email: tenant.email,
    unitId: units.body.units[0].id,
    startDate: '2020-01-01',
  });
  await call(tenant, 'post', `/me/invitations/${invited.body.invitation.id}/accept`).expect(200);
  return {
    ...{ manager, tenant, organizationId },
    tenancyId: (await call(tenant, 'get', '/me/home')).body.tenancy.id as string,
    landlord: await staff(organizationId, 'landlord', [propertyId], 'Liz Landlord'),
    caretaker: await staff(organizationId, 'caretaker', [propertyId], 'Carl Caretaker'),
  };
}

let home: Awaited<ReturnType<typeof newHome>>;
beforeEach(async () => {
  home = await newHome();
  mail.sent.length = 0;
});

const inbox = async (user: TestUser, query = '') =>
  (await call(user, 'get', `/me/notifications${query}`).expect(200)).body as {
    unread: number;
    next: string | null;
    notifications: { id: string; title: string; body: string; read: boolean; link: object }[];
  };
const titles = async (user: TestUser) => (await inbox(user)).notifications.map((n) => n.title);
const mailsTo = (user: TestUser) =>
  mail.sent.filter((email) => email.to === user.email).map((email) => email.subject);
const mute = (user: TestUser, topics: object) =>
  call(user, 'patch', '/me/notifications/settings').send(topics);

const reportRepair = async (title = 'Leaking tap') => {
  const body = { title, description: 'It drips all night' };
  const res = await call(home.tenant, 'post', '/repairs').send(body).expect(201);
  return res.body.repair.id as string;
};
const recordPayment = (by: TestUser, mpesaCode = 'TLJ7ABC123') =>
  call(by, 'post', '/payments/records').send({
    tenancyId: home.tenancyId,
    amount: 10_000,
    mpesaCode,
  });

describe('the notification list', () => {
  it('shows what happened, with a link, to everyone except who did it', async () => {
    const id = await reportRepair();

    for (const person of [home.caretaker, home.landlord, home.manager]) {
      expect(await inbox(person)).toMatchObject({
        unread: 1,
        next: null,
        notifications: [
          {
            title: 'New repair: Leaking tap (Sunrise, 101)',
            body: 'Tom Tenant reported: It drips all night',
            link: { type: 'repair', id },
            read: false,
          },
        ],
      });
    }
    expect(await titles(home.tenant)).toEqual([]);
  });

  it('counts unread ones per person', async () => {
    await reportRepair('First');
    await reportRepair('Second');
    const [latest] = (await inbox(home.landlord)).notifications;
    const read = () => call(home.landlord, 'post', `/me/notifications/${latest!.id}/read`);
    await read().expect(204);
    await read().expect(204); // twice does no harm

    const after = await inbox(home.landlord);
    expect(after.unread).toBe(1);
    expect(after.notifications.map((n) => n.read)).toEqual([true, false]);
    expect((await inbox(home.caretaker)).unread).toBe(2);

    await call(home.landlord, 'post', '/me/notifications/read-all').expect(204);
    expect((await inbox(home.landlord)).unread).toBe(0);
    expect((await inbox(home.caretaker)).unread).toBe(2);
  });

  it('comes in pages, newest first', async () => {
    for (const title of ['One 1', 'Two 2', 'Three 3']) await reportRepair(title);

    const first = await inbox(home.landlord, '?limit=2');
    const second = await inbox(home.landlord, `?limit=2&before=${first.next}`);
    expect(first.notifications.map((n) => n.title.split(' ')[2])).toEqual(['Three', 'Two']);
    expect(second.notifications.map((n) => n.title.split(' ')[2])).toEqual(['One']);
    expect(second.next).toBeNull();
    await call(home.landlord, 'get', '/me/notifications?before=nonsense').expect(400);
  });

  it('is private, and closed to people who left the organization', async () => {
    await reportRepair();
    const other = await newHome();
    const [notification] = (await inbox(home.landlord)).notifications;

    expect(await titles(other.landlord)).toEqual([]);
    const url = `/me/notifications/${notification!.id}/read`;
    expect((await call(other.landlord, 'post', url)).status).toBe(404);
    expect((await call(home.caretaker, 'post', url)).status).toBe(404);
    expect((await request(app).get('/me/notifications')).status).toBe(401);

    await MembershipModel.updateOne({ userId: home.landlord.id }, { status: 'ended' });
    expect(await inbox(home.landlord)).toMatchObject({ unread: 0, notifications: [] });
    expect((await call(home.landlord, 'post', url)).status).toBe(404);
  });
});

describe('rent paid', () => {
  it('gives the tenant a receipt and tells staff, but not who recorded it', async () => {
    await recordPayment(home.caretaker).expect(201);

    expect(await titles(home.tenant)).toEqual(['Receipt MRF-000001: KES 10000']);
    const received = 'Payment received: Sunrise, 101, KES 10000';
    expect(await titles(home.landlord)).toEqual([received]);
    expect(await titles(home.manager)).toEqual([received]);
    expect(await titles(home.caretaker)).toEqual([]);
    expect(mailsTo(home.landlord)).toEqual([received]);
  });
});

describe('email settings', () => {
  it('are all on at first, and change one at a time', async () => {
    const all = {
      rent_paid: true,
      payments_to_confirm: true,
      repairs: true,
      move_outs: true,
      calendar: true,
    };
    const url = '/me/notifications/settings';
    expect((await call(home.landlord, 'get', url)).body.emails).toEqual(all);

    await mute(home.landlord, { rent_paid: false }).expect(200);
    await mute(home.landlord, { repairs: false }).expect(200);
    const res = await mute(home.landlord, { rent_paid: true });
    expect(res.body.emails).toEqual({ ...all, repairs: false });
  });

  it('stop the email but not the notification, for that person only', async () => {
    await mute(home.landlord, { repairs: false });
    await reportRepair();

    expect(mailsTo(home.landlord)).toEqual([]);
    expect(await titles(home.landlord)).toHaveLength(1);
    expect(mailsTo(home.caretaker)).toHaveLength(1);
  });

  it('cannot stop receipts or security messages', async () => {
    expect((await mute(home.tenant, { receipts: false })).status).toBe(400);
    const off = {
      rent_paid: false,
      payments_to_confirm: false,
      repairs: false,
      move_outs: false,
      calendar: false,
    };
    await mute(home.tenant, off).expect(200);
    await mute(home.landlord, off).expect(200);

    await recordPayment(home.caretaker).expect(201);
    await call(home.manager, 'put', '/payment-accounts')
      .send({ kind: 'till', number: '555111' })
      .expect(200);
    expect(mailsTo(home.tenant)).toEqual(['Receipt MRF-000001: KES 10000']);
    expect(mailsTo(home.landlord)).toEqual([
      'Payment account changed: all properties without their own account',
    ]);
  });
});

describe('when something goes wrong', () => {
  it('one failing email stops neither the others nor the request', async () => {
    const sent: string[] = [];
    setMailer({
      send: ({ to }) => {
        if (to === home.landlord.email) return Promise.reject(new Error('Mailbox full'));
        sent.push(to);
        return Promise.resolve();
      },
    });
    await reportRepair();

    expect(sent.sort()).toEqual([home.caretaker.email, home.manager.email].sort());
    expect(await titles(home.landlord)).toHaveLength(1);
  });

  it('the refund is the last message: nothing follows a closed tenancy', async () => {
    const id = await reportRepair();
    await TenancyModel.updateOne({ _id: home.tenancyId }, { status: 'closed' });
    await call(home.landlord, 'post', `/repairs/${id}/comments`).send({ body: 'Fixed' });

    expect(await NotificationModel.countDocuments({ userId: home.tenant.id })).toBe(0);
    expect(mailsTo(home.tenant)).toEqual([]);
  });
});

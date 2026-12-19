import type { Role } from '@myrentflow/shared';
import { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { MembershipModel } from '../../src/modules/memberships/membership.model.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { useTestDatabase } from '../helpers/db.js';
import { useTestMailer } from '../helpers/mailer.js';

useTestDatabase();
const mail = useTestMailer();
const app = createApp();

async function newUser(name = 'Someone') {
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

const call = (user: TestUser, method: 'get' | 'post' | 'put' | 'delete', url: string) =>
  request(app)[method](url).set('Authorization', `Bearer ${user.token}`);

async function newProperty(manager: TestUser, name: string) {
  const res = await call(manager, 'post', '/properties').send({
    name,
    location: { city: 'Nairobi' },
    building: { floors: 1, unitsPerFloor: 1 },
    defaults: { rentAmount: 10_000, depositAmount: 10_000 },
  });
  return res.body.property.id as string;
}

async function newOrganization(name: string) {
  const manager = await newUser('Mary Manager');
  const org = await call(manager, 'post', '/organizations').send({ name });
  return { manager, id: org.body.organization.id as string };
}

async function join(organizationId: string, role: Role, propertyIds: string[], name?: string) {
  const user = await newUser(name);
  const member = await MembershipModel.create({
    userId: user.id,
    organizationId,
    role,
    propertyIds,
    ...(role === 'tenant' ? { tenancyId: new Types.ObjectId() } : {}),
  });
  return { ...user, membershipId: member.id as string };
}

const seenBy = async (user: TestUser) =>
  ((await call(user, 'get', '/properties')).body.properties as { name: string }[]).map(
    ({ name }) => name,
  );

let acme: Awaited<ReturnType<typeof newOrganization>>;
let sunrise: string;
let palm: string;
let carol: Awaited<ReturnType<typeof join>>;
beforeEach(async () => {
  acme = await newOrganization('Acme');
  sunrise = await newProperty(acme.manager, 'Sunrise');
  palm = await newProperty(acme.manager, 'Palm');
  carol = await join(acme.id, 'caretaker', [sunrise], 'Carol Caretaker');
});

const setProperties = (propertyIds: string[], member = carol, by = acme.manager) =>
  call(by, 'put', `/staff/${member.membershipId}/properties`).send({ propertyIds });
const remove = (membershipId: string, by = acme.manager) =>
  call(by, 'delete', `/staff/${membershipId}`);

describe('GET /staff', () => {
  it('lists active staff, without tenants', async () => {
    await join(acme.id, 'tenant', []);
    const { staff } = (await call(acme.manager, 'get', '/staff')).body;
    expect(staff).toMatchObject([
      { role: 'caretaker', propertyIds: [sunrise], isYou: false, user: { email: carol.email } },
      { role: 'property_manager', propertyIds: [], isYou: true, user: { name: 'Mary Manager' } },
    ]);
  });
});

describe('changing properties', () => {
  it('gives and takes away access at once, and emails the person', async () => {
    expect(await seenBy(carol)).toEqual(['Sunrise']);
    expect((await setProperties([sunrise, palm, palm])).body.member.propertyIds).toEqual([
      sunrise,
      palm,
    ]);
    expect(await seenBy(carol)).toEqual(['Palm', 'Sunrise']);
    expect(mail.sent.at(-1)).toMatchObject({ to: carol.email });
    expect(mail.sent.at(-1)?.text).toContain('you now look after: Palm, Sunrise');

    await setProperties([palm]).expect(200);
    expect(await seenBy(carol)).toEqual(['Palm']);
  });

  it('refuses an empty list, unknown properties, and managers', async () => {
    const other = await newOrganization('Other');
    const theirs = await newProperty(other.manager, 'Lakeview');
    const manager = await join(acme.id, 'property_manager', []);

    expect((await setProperties([])).status).toBe(400);
    expect((await setProperties([sunrise, theirs])).status).toBe(404);
    expect((await setProperties([sunrise], manager)).status).toBe(409);
    expect(await seenBy(carol)).toEqual(['Sunrise']);
  });
});

describe('removing someone', () => {
  it('ends their access at once but keeps the record, and closes the way back', async () => {
    await call(acme.manager, 'post', '/invitations/staff')
      .send({ email: carol.email, role: 'landlord', propertyIds: [palm] })
      .expect(201);

    await remove(carol.membershipId).expect(204);
    expect((await call(carol, 'get', '/properties')).status).toBe(403);
    expect((await call(carol, 'get', '/me')).body.memberships).toEqual([]);
    expect((await call(carol, 'get', '/me/invitations')).body.invitations).toEqual([]);
    expect(await MembershipModel.findById(carol.membershipId)).toMatchObject({ status: 'ended' });
    expect(mail.sent.at(-1)?.text).toContain('You no longer have access to Acme as caretaker');

    expect((await remove(carol.membershipId)).status).toBe(404);
    expect((await setProperties([palm])).status).toBe(404);
  });

  it('lets them come back with a new invitation', async () => {
    await remove(carol.membershipId).expect(204);
    const invited = await call(acme.manager, 'post', '/invitations/staff').send({
      email: carol.email,
      role: 'caretaker',
      propertyIds: [palm],
    });
    const url = `/me/invitations/${invited.body.invitation.id}/accept`;
    await call(carol, 'post', url).expect(200);
    expect(await seenBy(carol)).toEqual(['Palm']);
  });

  it('never leaves an organization without a manager', async () => {
    const { staff } = (await call(acme.manager, 'get', '/staff')).body;
    const mary = staff.find((member: { isYou: boolean }) => member.isYou).id as string;
    expect((await remove(mary)).status).toBe(409);

    const second = await join(acme.id, 'property_manager', []);
    const both = await Promise.all([remove(second.membershipId), remove(mary, second)]);
    expect(both.filter(({ status }) => status === 204)).toHaveLength(1);
    const left = await MembershipModel.find({ role: 'property_manager', status: 'active' });
    expect(left).toHaveLength(1);
  });
});

describe('who may manage staff', () => {
  it('is only for managers of the same organization, and never touches tenants', async () => {
    const landlord = await join(acme.id, 'landlord', [sunrise]);
    const tenant = await join(acme.id, 'tenant', []);
    for (const user of [landlord, carol, tenant]) {
      expect((await call(user, 'get', '/staff')).status).toBe(403);
      expect((await setProperties([palm], carol, user)).status).toBe(403);
      expect((await remove(carol.membershipId, user)).status).toBe(403);
    }

    const other = await newOrganization('Other');
    expect((await setProperties([palm], carol, other.manager)).status).toBe(404);
    expect((await remove(carol.membershipId, other.manager)).status).toBe(404);
    expect((await remove(tenant.membershipId)).status).toBe(404);
    expect((await remove('not-an-id')).status).toBe(404);
    expect(await seenBy(carol)).toEqual(['Sunrise']);
  });
});

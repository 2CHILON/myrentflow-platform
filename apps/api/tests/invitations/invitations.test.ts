import type { Role } from '@myrentflow/shared';
import { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { InvitationModel } from '../../src/modules/invitations/invitation.model.js';
import { MembershipModel } from '../../src/modules/memberships/membership.model.js';
import { PropertyModel } from '../../src/modules/properties/property.model.js';
import { UnitModel } from '../../src/modules/properties/unit.model.js';
import { TenancyModel } from '../../src/modules/tenancies/tenancy.model.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { useTestDatabase } from '../helpers/db.js';
import { useTestMailer } from '../helpers/mailer.js';

useTestDatabase();
const mail = useTestMailer();
const app = createApp();

async function newUser(email = `${new Types.ObjectId().toString()}@example.com`) {
  const user = await UserModel.create({
    email,
    name: 'Someone',
    passwordHash: 'unused',
    emailVerified: true,
  });
  return { id: user.id as string, email, token: await signAccessToken(user.id as string) };
}
type TestUser = Awaited<ReturnType<typeof newUser>>;

function call(user: TestUser, method: 'get' | 'post' | 'patch' | 'delete', url: string) {
  return request(app)[method](url).set('Authorization', `Bearer ${user.token}`);
}

async function newOrganization(name: string) {
  const owner = await newUser();
  const org = await call(owner, 'post', '/organizations').send({ name });
  const created = await call(owner, 'post', '/properties').send({
    name: `${name} House`,
    location: { city: 'Nairobi' },
    building: { floors: 1, unitsPerFloor: 2 },
    defaults: { rentAmount: 10_000, depositAmount: 10_000, serviceCharge: 500 },
  });
  const propertyId = created.body.property.id as string;
  const units = await UnitModel.find({ propertyId }).sort({ position: 1 });
  return {
    owner,
    organizationId: org.body.organization.id as string,
    propertyId,
    unitIds: units.map((unit) => unit.id as string),
  };
}

async function addMember(organizationId: string, role: Role, propertyIds: string[]) {
  const user = await newUser();
  await MembershipModel.create({ userId: user.id, organizationId, role, propertyIds });
  return user;
}

let acme: Awaited<ReturnType<typeof newOrganization>>;
let tenant: TestUser;

const inviteTenant = (from: TestUser, extra: object = {}) =>
  call(from, 'post', '/invitations/tenants').send({
    email: tenant.email,
    unitId: acme.unitIds[0],
    startDate: '2027-01-01',
    ...extra,
  });
const accept = (user: TestUser, id: string) => call(user, 'post', `/me/invitations/${id}/accept`);

async function moveIn() {
  const invited = await inviteTenant(acme.owner);
  await accept(tenant, invited.body.invitation.id);
}

beforeEach(async () => {
  acme = await newOrganization('Acme');
  tenant = await newUser();
});

describe('inviting a tenant', () => {
  it('copies the unit’s amounts unless others are given, and emails the person', async () => {
    const res = await inviteTenant(acme.owner, { rentAmount: 9_000 });

    expect(res.status).toBe(201);
    expect(res.body.invitation).toMatchObject({
      status: 'pending',
      terms: { rentAmount: 9_000, depositAmount: 10_000, serviceCharge: 500 },
    });
    expect(mail.sent.at(-1)).toMatchObject({ to: tenant.email });
    expect(mail.sent.at(-1)?.text).toContain('unit 101, Acme House');
  });

  it('allows one pending invitation per unit, until it is cancelled', async () => {
    const first = await inviteTenant(acme.owner);
    expect((await inviteTenant(acme.owner)).status).toBe(409);

    const url = `/invitations/${first.body.invitation.id}`;
    expect((await call(acme.owner, 'delete', url)).status).toBe(204);
    expect((await accept(tenant, first.body.invitation.id)).status).toBe(404);
    expect((await inviteTenant(acme.owner)).status).toBe(201);
  });

  it('frees the unit when an invitation expires', async () => {
    const first = await inviteTenant(acme.owner);
    await InvitationModel.updateOne(
      { _id: first.body.invitation.id },
      { expiresAt: new Date(Date.now() - 1000) },
    );

    expect((await accept(tenant, first.body.invitation.id)).status).toBe(404);
    expect((await inviteTenant(acme.owner)).status).toBe(201);
  });

  it('is open to landlords for their own properties, but not to caretakers', async () => {
    const landlord = await addMember(acme.organizationId, 'landlord', [acme.propertyId]);
    const elsewhere = await addMember(acme.organizationId, 'landlord', []);
    const caretaker = await addMember(acme.organizationId, 'caretaker', [acme.propertyId]);

    expect((await inviteTenant(caretaker)).status).toBe(403);
    expect((await inviteTenant(elsewhere)).status).toBe(404);
    expect((await inviteTenant(landlord)).status).toBe(201);
  });
});

describe('answering an invitation', () => {
  it('accepting creates the tenancy, occupies the unit and opens "My home"', async () => {
    const invited = await inviteTenant(acme.owner);
    const mine = await call(tenant, 'get', '/me/invitations');
    expect(mine.body.invitations).toMatchObject([
      { organization: 'Acme', properties: ['Acme House'], doorNumber: '101' },
    ]);

    const res = await accept(tenant, invited.body.invitation.id);

    expect(res.status).toBe(200);
    expect(res.body.membership.role).toBe('tenant');
    expect((await UnitModel.findById(acme.unitIds[0]))?.status).toBe('occupied');
    const home = await call(tenant, 'get', '/me/home');
    expect(home.body).toMatchObject({
      tenancy: { status: 'active', terms: { rentAmount: 10_000 } },
      property: { name: 'Acme House', noticeDays: 30 },
      unit: { doorNumber: '101' },
    });
  });

  it('belongs to the invited email only', async () => {
    const invited = await inviteTenant(acme.owner);
    const stranger = await newUser();

    expect((await call(stranger, 'get', '/me/invitations')).body.invitations).toEqual([]);
    expect((await accept(stranger, invited.body.invitation.id)).status).toBe(404);
  });

  it('creates one tenancy even when accept is sent twice at the same moment', async () => {
    const invited = await inviteTenant(acme.owner);
    const id = invited.body.invitation.id;

    const results = await Promise.all([accept(tenant, id), accept(tenant, id)]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 404]);
    expect(await TenancyModel.countDocuments()).toBe(1);
    expect(await MembershipModel.countDocuments({ userId: tenant.id })).toBe(1);
  });

  it('changes nothing if the unit was taken in the meantime', async () => {
    const invited = await inviteTenant(acme.owner);
    await UnitModel.updateOne({ _id: acme.unitIds[0] }, { status: 'occupied' });

    expect((await accept(tenant, invited.body.invitation.id)).status).toBe(409);
    const after = await InvitationModel.findById(invited.body.invitation.id);
    expect(after?.status).toBe('pending'); // the whole transaction was undone
    expect(await TenancyModel.countDocuments()).toBe(0);
  });

  it('can be declined, which leaves the unit vacant', async () => {
    const invited = await inviteTenant(acme.owner);
    const url = `/me/invitations/${invited.body.invitation.id}/decline`;

    expect((await call(tenant, 'post', url)).status).toBe(204);
    expect((await accept(tenant, invited.body.invitation.id)).status).toBe(404);
    expect((await UnitModel.findById(acme.unitIds[0]))?.status).toBe('vacant');
  });
});

describe('inviting staff', () => {
  const inviteStaff = (from: TestUser, body: object) =>
    call(from, 'post', '/invitations/staff').send(body);

  it('gives a caretaker only the chosen properties, and adds later ones', async () => {
    const helper = await newUser();
    const body = { email: helper.email, role: 'caretaker', propertyIds: [acme.propertyId] };
    const first = await inviteStaff(acme.owner, body);
    expect((await inviteStaff(acme.owner, body)).status).toBe(409);
    expect((await accept(helper, first.body.invitation.id)).status).toBe(200);

    const second = await PropertyModel.create({
      organizationId: acme.organizationId,
      name: 'Second House',
      location: { city: 'Thika' },
      building: { floors: 1, unitsPerFloor: 1 },
      defaults: { rentAmount: 1, depositAmount: 1 },
    });
    const list = async () => (await call(helper, 'get', '/properties')).body.properties;
    expect(await list()).toHaveLength(1);

    const more = await inviteStaff(acme.owner, { ...body, propertyIds: [second.id] });
    await accept(helper, more.body.invitation.id);
    expect(await list()).toHaveLength(2);
    expect(await MembershipModel.countDocuments({ userId: helper.id })).toBe(1);
  });

  it('is for property managers only, and hidden from landlords', async () => {
    const landlord = await addMember(acme.organizationId, 'landlord', [acme.propertyId]);
    const body = { email: 'a@example.com', role: 'caretaker', propertyIds: [acme.propertyId] };

    expect((await inviteStaff(landlord, body)).status).toBe(403);
    const sent = await inviteStaff(acme.owner, body);
    expect((await call(landlord, 'get', '/invitations')).body.invitations).toEqual([]);
    const url = `/invitations/${sent.body.invitation.id}`;
    expect((await call(landlord, 'delete', url)).status).toBe(404);
  });
});

describe('agreed rent', () => {
  it('is separate from the unit’s advertised rent and changed on purpose', async () => {
    await moveIn();
    await call(acme.owner, 'patch', `/units/${acme.unitIds[0]}`).send({ rentAmount: 12_000 });
    const before = await call(tenant, 'get', '/me/home');
    expect(before.body.tenancy.terms.rentAmount).toBe(10_000);

    const url = `/tenancies/${before.body.tenancy.id}/terms`;
    expect((await call(tenant, 'patch', url).send({ rentAmount: 1 })).status).toBe(403);
    const res = await call(acme.owner, 'patch', url).send({ rentAmount: 12_000 });
    expect(res.body.tenancy.terms).toMatchObject({ rentAmount: 12_000, depositAmount: 10_000 });
  });
});

describe('isolation', () => {
  it('keeps invitations, units and tenancies inside their organization', async () => {
    const invited = await inviteTenant(acme.owner, { unitId: acme.unitIds[1] });
    await moveIn();
    const { owner: other } = await newOrganization('Baraka');
    const tenancy = await TenancyModel.findOne();

    expect((await inviteTenant(other)).status).toBe(404);
    expect((await call(other, 'get', '/invitations')).body.invitations).toEqual([]);
    const cancel = `/invitations/${invited.body.invitation.id}`;
    expect((await call(other, 'delete', cancel)).status).toBe(404);
    expect((await call(other, 'get', '/tenancies')).body.tenancies).toEqual([]);
    const terms = `/tenancies/${tenancy!.id as string}/terms`;
    expect((await call(other, 'patch', terms).send({ rentAmount: 1 })).status).toBe(404);
  });

  it('shows a tenant only their own tenancy', async () => {
    await moveIn();
    const neighbour = await newUser();
    const invited = await inviteTenant(acme.owner, {
      email: neighbour.email,
      unitId: acme.unitIds[1],
    });
    await accept(neighbour, invited.body.invitation.id);

    const list = await call(tenant, 'get', '/tenancies');
    expect(list.body.tenancies).toMatchObject([{ doorNumber: '101' }]);
    const staff = await call(acme.owner, 'get', '/tenancies');
    expect(staff.body.tenancies).toHaveLength(2);
  });

  it('gives a former tenant their record but no images of the house', async () => {
    await moveIn();
    await PropertyModel.updateOne({ _id: acme.propertyId }, { images: [{ key: 'front.jpg' }] });
    expect((await call(tenant, 'get', '/me/home')).body.images).toHaveLength(1);

    await MembershipModel.updateOne({ userId: tenant.id }, { role: 'former_tenant' });
    const home = await call(tenant, 'get', '/me/home');
    expect(home.body.images).toEqual([]);
    expect(home.body.unit.doorNumber).toBe('101');
  });
});

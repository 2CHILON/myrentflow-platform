import type { Role } from '@myrentflow/shared';
import { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { MembershipModel } from '../../src/modules/memberships/membership.model.js';
import { UnitModel } from '../../src/modules/properties/unit.model.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { useTestDatabase } from '../helpers/db.js';

useTestDatabase();
const app = createApp();

async function newUser() {
  const user = await UserModel.create({
    email: `${new Types.ObjectId().toString()}@example.com`,
    name: 'Someone',
    passwordHash: 'unused',
    emailVerified: true,
  });
  return { id: user.id as string, token: await signAccessToken(user.id as string) };
}

const as = (token: string) => ({
  get: (url: string) => request(app).get(url).set('Authorization', `Bearer ${token}`),
  post: (url: string) => request(app).post(url).set('Authorization', `Bearer ${token}`),
  patch: (url: string) => request(app).patch(url).set('Authorization', `Bearer ${token}`),
  delete: (url: string) => request(app).delete(url).set('Authorization', `Bearer ${token}`),
});

const sunrise = {
  name: 'Sunrise Apartments',
  location: { address: 'Ngong Road', city: 'Nairobi' },
  building: { floors: 7, unitsPerFloor: 6 },
  defaults: { rentAmount: 10_000, depositAmount: 10_000, serviceCharge: 500 },
};

async function ownerWithOrganization(name = 'Acme Homes') {
  const owner = await newUser();
  const res = await as(owner.token).post('/organizations').send({ name });
  return { ...owner, organizationId: res.body.organization.id as string };
}

async function addMember(organizationId: string, role: Role, propertyIds: string[] = []) {
  const user = await newUser();
  await MembershipModel.create({ userId: user.id, organizationId, role, propertyIds });
  return user;
}

let owner: Awaited<ReturnType<typeof ownerWithOrganization>>;
beforeEach(async () => {
  owner = await ownerWithOrganization();
});

describe('POST /organizations', () => {
  it('makes the creator the owner, with property manager powers', async () => {
    const someone = await newUser();
    const res = await as(someone.token).post('/organizations').send({ name: 'Baraka Estates' });

    expect(res.status).toBe(201);
    expect(res.body.organization).toMatchObject({ country: 'KE', currency: 'KES' });
    expect(res.body.membership.role).toBe('property_manager');
  });
});

describe('creating a property', () => {
  it('creates the property and all 42 units numbered 101 to 706', async () => {
    const res = await as(owner.token).post('/properties').send(sunrise);

    expect(res.status).toBe(201);
    expect(res.body.unitCount).toBe(42);
    const units = await as(owner.token).get(`/properties/${res.body.property.id}/units`);
    const doors = units.body.units.map((u: { doorNumber: string }) => u.doorNumber);
    expect(doors.slice(0, 3)).toEqual(['101', '102', '103']);
    expect(doors.at(-1)).toBe('706');
    expect(units.body.units[0]).toMatchObject({
      status: 'vacant',
      rent: { amount: 10_000, custom: false },
    });
  });

  it('accepts a custom numbering convention', async () => {
    const res = await as(owner.token)
      .post('/properties')
      .send({
        ...sunrise,
        building: { floors: 2, unitsPerFloor: 2 },
        numbering: { template: '{floor}-{unit:02}', floorLabels: ['G', '1'] },
      });

    const units = await as(owner.token).get(`/properties/${res.body.property.id}/units`);
    expect(units.body.units.map((u: { doorNumber: string }) => u.doorNumber)).toEqual([
      'G-01',
      'G-02',
      '1-01',
      '1-02',
    ]);
  });

  it('rejects fractional money amounts', async () => {
    const res = await as(owner.token)
      .post('/properties')
      .send({ ...sunrise, defaults: { rentAmount: 10_000.5, depositAmount: 0 } });

    expect(res.status).toBe(400);
  });

  it('is not allowed for caretakers or landlords', async () => {
    const caretaker = await addMember(owner.organizationId, 'caretaker');
    const landlord = await addMember(owner.organizationId, 'landlord');

    expect((await as(caretaker.token).post('/properties').send(sunrise)).status).toBe(403);
    expect((await as(landlord.token).post('/properties').send(sunrise)).status).toBe(403);
  });
});

describe('editing rents and door numbers', () => {
  let propertyId: string;
  let firstUnitId: string;

  beforeEach(async () => {
    const res = await as(owner.token).post('/properties').send(sunrise);
    propertyId = res.body.property.id;
    const units = await as(owner.token).get(`/properties/${propertyId}/units`);
    firstUnitId = units.body.units[0].id;
  });

  it('lets one unit have its own rent, e.g. 10,000 → 12,000', async () => {
    const res = await as(owner.token).patch(`/units/${firstUnitId}`).send({ rentAmount: 12_000 });

    expect(res.status).toBe(200);
    expect(res.body.unit.rent).toEqual({ amount: 12_000, custom: true });
  });

  it('re-prices every unit without its own rent when the default changes', async () => {
    await as(owner.token).patch(`/units/${firstUnitId}`).send({ rentAmount: 12_000 });
    await as(owner.token)
      .patch(`/properties/${propertyId}`)
      .send({ defaults: { rentAmount: 11_000 } });

    const units = (await as(owner.token).get(`/properties/${propertyId}/units`)).body.units;
    expect(units[0].rent).toEqual({ amount: 12_000, custom: true });
    expect(units[1].rent).toEqual({ amount: 11_000, custom: false });
  });

  it('returns a unit to the default rent when its own amount is cleared', async () => {
    await as(owner.token).patch(`/units/${firstUnitId}`).send({ rentAmount: 12_000 });
    const res = await as(owner.token).patch(`/units/${firstUnitId}`).send({ rentAmount: null });

    expect(res.body.unit.rent).toEqual({ amount: 10_000, custom: false });
  });

  it('renames a unit, but not to a door number already in use', async () => {
    const renamed = await as(owner.token)
      .patch(`/units/${firstUnitId}`)
      .send({ doorNumber: 'G-01' });
    const clash = await as(owner.token).patch(`/units/${firstUnitId}`).send({ doorNumber: '102' });

    expect(renamed.body.unit.doorNumber).toBe('G-01');
    expect(clash.status).toBe(409);
  });

  it('adds an extra unit and removes vacant units only', async () => {
    const added = await as(owner.token)
      .post(`/properties/${propertyId}/units`)
      .send({ doorNumber: 'PH-1', floor: 7, rentAmount: 25_000 });
    expect(added.status).toBe(201);

    await UnitModel.updateOne({ _id: firstUnitId }, { status: 'occupied' });
    expect((await as(owner.token).delete(`/units/${firstUnitId}`)).status).toBe(409);
    expect((await as(owner.token).delete(`/units/${added.body.unit.id}`)).status).toBe(204);
  });
});

describe('isolation', () => {
  let propertyId: string;

  beforeEach(async () => {
    propertyId = (await as(owner.token).post('/properties').send(sunrise)).body.property.id;
  });

  it('hides a property from another organization (404, not 403)', async () => {
    const other = await ownerWithOrganization('Baraka Estates');

    expect((await as(other.token).get(`/properties/${propertyId}`)).status).toBe(404);
    expect((await as(other.token).get(`/properties/${propertyId}/units`)).status).toBe(404);
    expect((await as(other.token).get('/properties')).body.properties).toEqual([]);
  });

  it('stops another organization changing units it does not own', async () => {
    const other = await ownerWithOrganization('Baraka Estates');
    const unitId = (await UnitModel.findOne({ propertyId }))!.id as string;

    const res = await as(other.token).patch(`/units/${unitId}`).send({ rentAmount: 1 });

    expect(res.status).toBe(404);
    expect((await UnitModel.findById(unitId))?.rentAmount).toBeNull();
  });

  it('shows caretakers only the properties they are assigned to', async () => {
    const lakeview = (
      await as(owner.token)
        .post('/properties')
        .send({ ...sunrise, name: 'Lakeview' })
    ).body.property.id;
    const caretaker = await addMember(owner.organizationId, 'caretaker', [propertyId]);

    const list = await as(caretaker.token).get('/properties');

    expect(list.body.properties.map((p: { name: string }) => p.name)).toEqual([
      'Sunrise Apartments',
    ]);
    expect((await as(caretaker.token).get(`/properties/${lakeview}`)).status).toBe(404);
  });
});

import type { Role } from '@myrentflow/shared';
import { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { MembershipModel } from '../../src/modules/memberships/membership.model.js';
import { PropertyModel } from '../../src/modules/properties/property.model.js';
import { UnitModel } from '../../src/modules/properties/unit.model.js';
import { TenancyModel } from '../../src/modules/tenancies/tenancy.model.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { useTestDatabase } from '../helpers/db.js';

useTestDatabase();
const app = createApp();
const acme = new Types.ObjectId();
const baraka = new Types.ObjectId();

async function member(organizationId: Types.ObjectId, role: Role, scope: object = {}) {
  const user = await UserModel.create({
    email: `${new Types.ObjectId().toString()}@example.com`,
    name: 'Someone',
    passwordHash: 'unused',
    emailVerified: true,
  });
  await MembershipModel.create({ userId: user._id, organizationId, role, ...scope });
  return signAccessToken(user.id as string);
}

type Status = 'vacant' | 'occupied' | 'notice_given';

/** One unit per status; lived-in units get a tenancy that started in 2020. */
async function property(organizationId: Types.ObjectId, name: string, statuses: Status[]) {
  const created = await PropertyModel.create({
    organizationId,
    name,
    location: { city: 'Nairobi' },
    building: { floors: 1, unitsPerFloor: statuses.length },
    defaults: { rentAmount: 1, depositAmount: 1 },
  });
  const ids = { organizationId, propertyId: created._id };
  for (const [index, status] of statuses.entries()) {
    const unit = await UnitModel.create({
      ...ids,
      doorNumber: `10${index + 1}`,
      floor: 0,
      position: index + 1,
      status,
    });
    if (status === 'vacant') continue;
    await TenancyModel.create({
      ...ids,
      unitId: unit._id,
      tenantUserId: new Types.ObjectId(),
      startDate: new Date('2020-01-01'),
      terms: { rentAmount: 1, depositAmount: 1, serviceCharge: 0 },
      status: status === 'occupied' ? 'active' : 'notice_given',
    });
  }
  return created.id as string;
}

const occupancy = (token: string, query = '') =>
  request(app).get(`/stats/occupancy${query}`).set('Authorization', `Bearer ${token}`);

let sunrise: string;
let lakeview: string;
beforeEach(async () => {
  sunrise = await property(acme, 'Sunrise', ['occupied', 'occupied', 'notice_given', 'vacant']);
  lakeview = await property(acme, 'Lakeview', ['vacant', 'vacant']);
  await property(baraka, 'Baraka House', ['occupied']);
});

describe('GET /stats/occupancy', () => {
  it('gives a manager totals, each property and 12 months of growth', async () => {
    const res = await occupancy(await member(acme, 'property_manager'));

    expect(res.status).toBe(200);
    expect(res.body.totals).toEqual({
      units: 6,
      filled: 3,
      vacant: 3,
      soonEmpty: 1,
      occupancyPercent: 50,
      tenants: 3,
    });
    expect(res.body.properties).toMatchObject([
      { name: 'Lakeview', units: 2, filled: 0, occupancyPercent: 0 },
      { name: 'Sunrise', units: 4, filled: 3, soonEmpty: 1, occupancyPercent: 75 },
    ]);
    expect(res.body.growth).toHaveLength(12);
    expect(res.body.growth.at(-1).tenants).toBe(3);
  });

  it('can be narrowed to one property and another period', async () => {
    const manager = await member(acme, 'property_manager');
    const res = await occupancy(manager, `?propertyId=${lakeview}&months=3`);

    expect(res.body.totals.units).toBe(2);
    expect(res.body.growth).toHaveLength(3);
    expect((await occupancy(manager, '?months=0')).status).toBe(400);
  });

  it('counts only the properties a caretaker is assigned to', async () => {
    const caretaker = await member(acme, 'caretaker', { propertyIds: [sunrise] });

    const res = await occupancy(caretaker);
    expect(res.body.totals.units).toBe(4);
    expect(res.body.properties).toHaveLength(1);
    expect((await occupancy(caretaker, `?propertyId=${lakeview}`)).status).toBe(404);
  });

  it('never counts another organization, and is closed to tenants', async () => {
    const other = await member(baraka, 'property_manager');
    expect((await occupancy(other)).body.totals.units).toBe(1);
    expect((await occupancy(other, `?propertyId=${sunrise}`)).status).toBe(404);

    const tenant = await member(acme, 'tenant', { tenancyId: new Types.ObjectId() });
    expect((await occupancy(tenant)).status).toBe(403);
  });
});

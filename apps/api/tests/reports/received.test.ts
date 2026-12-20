import { hasPermission, type Role } from '@myrentflow/shared';
import { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { ChargeModel } from '../../src/modules/billing/charge.model.js';
import { PaymentModel } from '../../src/modules/payments/payment.model.js';
import { PropertyModel } from '../../src/modules/properties/property.model.js';
import { UnitModel } from '../../src/modules/properties/unit.model.js';
import { RepairModel } from '../../src/modules/repairs/repair.model.js';
import { TenancyModel } from '../../src/modules/tenancies/tenancy.model.js';
import { useTestDatabase } from '../helpers/db.js';
import { seedTwoOrganizations } from '../helpers/fixtures.js';

useTestDatabase();
const app = createApp();

let seed: Awaited<ReturnType<typeof seedTwoOrganizations>>;
const unitId = new Types.ObjectId();
beforeEach(async () => {
  seed = await seedTwoOrganizations();
  const { acme, baraka, ids, people } = seed;
  // Written straight into the collections: only the fields that the report reads.
  await PropertyModel.collection.insertMany([
    { _id: ids.sunrise, organizationId: new Types.ObjectId(acme), name: 'Sunrise' },
    { _id: ids.lakeview, organizationId: new Types.ObjectId(acme), name: 'Lakeview' },
    { _id: ids.barakaTower, organizationId: new Types.ObjectId(baraka), name: 'Baraka Tower' },
  ] as never[]);
  await UnitModel.collection.insertOne({ _id: unitId, doorNumber: 'A-01' } as never);
  await TenancyModel.collection.insertOne({
    _id: ids.tenancyA01,
    tenantUserId: new Types.ObjectId(people.tenantA01.userId),
  } as never);
});

type Parts = Partial<Record<'rent' | 'service' | 'water' | 'garbage' | 'deposit', number>>;

/** A confirmed payment in Sunrise; what is not used for a bill is paid ahead. */
async function paid(amount: number, parts: Parts, over: object = {}) {
  const allocations = Object.entries(parts).map(([type, part]) => ({
    ...{ type, amount: part, period: '2027-01', chargeId: new Types.ObjectId() },
  }));
  await PaymentModel.create({
    organizationId: seed.acme,
    propertyId: seed.ids.sunrise,
    unitId,
    tenancyId: seed.ids.tenancyA01,
    method: 'mpesa',
    status: 'confirmed',
    paidOn: new Date('2027-01-05'),
    amount,
    allocations,
    unallocated: amount - Object.values(parts).reduce((sum, part) => sum + part, 0),
    ...over,
  });
}

async function report(
  who: keyof typeof seed.people = 'acmeManager',
  days = 'from=2027-01-01&to=2027-01-31',
) {
  const { userId, membershipId } = seed.people[who];
  return request(app)
    .get(`/reports/received?${days}`)
    .set('Authorization', `Bearer ${await signAccessToken(userId)}`)
    .set('X-Membership-Id', membershipId);
}
const sunrise = async (days?: string) =>
  (await report('acmeLandlord', days)).body.properties[0] as Record<string, unknown>;

describe('GET /reports/received', () => {
  it('splits what came in, and keeps deposits apart', async () => {
    await paid(14_000, { rent: 12_000, service: 500, water: 900, garbage: 300 });
    await paid(15_000, { deposit: 12_000, rent: 3_000 }, { mpesaReceipt: 'TLJ7AAA111' });
    await paid(9_000, { deposit: 9_000 });

    const property = await sunrise();
    expect(property).toMatchObject({
      name: 'Sunrise',
      received: 17_000,
      rent: 15_000,
      serviceCharge: 500,
      water: 900,
      electricity: 0,
      garbage: 300,
      paidAhead: 300,
      deposits: 21_000,
    });
    // Who paid adds up to what was received, so a deposit alone is not listed.
    expect(property.payments).toMatchObject([
      { doorNumber: 'A-01', tenantName: 'tenant', amount: 14_000, mpesaReceipt: null },
      { amount: 3_000, mpesaReceipt: 'TLJ7AAA111' },
    ]);
  });

  it('counts the day the money arrived, with both days and Kenyan midnight', async () => {
    await paid(1, {}, { paidOn: new Date('2026-12-31') });
    await paid(10, {}, { paidOn: new Date('2027-01-01') });
    await paid(100, {}, { paidOn: new Date('2027-01-31') });
    await paid(1_000, {}, { paidOn: new Date('2027-02-01') });
    // Confirmed by Safaricom, so there is only a moment: 23:59 and 00:01 in Nairobi.
    const at = (moment: string) => ({ paidOn: undefined, confirmedAt: new Date(moment) });
    await paid(10_000, {}, at('2027-01-31T20:59:00Z'));
    await paid(100_000, {}, at('2027-01-31T21:01:00Z'));

    expect((await sunrise()).received).toBe(10_110);
    expect((await sunrise('from=2027-02-01&to=2027-02-01')).received).toBe(101_000);
  });

  it('leaves out reversed and waiting payments, and bills paid from a deposit', async () => {
    await paid(1_000, { rent: 1_000 });
    for (const status of ['reversed', 'reversal', 'reported', 'failed']) {
      await paid(5_000, { rent: 5_000 }, { status });
    }
    await paid(7_000, { rent: 7_000 }, { method: 'deposit' });
    expect(await sunrise()).toMatchObject({ received: 1_000, rent: 1_000 });
  });

  it('shows what is still to be paid, and repairs closed in these days', async () => {
    const { acme, ids } = seed;
    const place = { organizationId: acme, propertyId: ids.sunrise, unitId };
    const bill = (type: 'rent' | 'deposit', period: string, amountPaid: number) => ({
      ...{ ...place, tenancyId: ids.tenancyA01, type, period, amount: 12_000, amountPaid },
      dueDate: new Date(`${period}-05`),
    });
    await ChargeModel.create([
      bill('rent', '2026-12', 12_000),
      bill('rent', '2027-01', 5_000),
      bill('rent', '2027-02', 0),
      bill('deposit', '2027-01', 0),
    ]);
    const organizationId = new Types.ObjectId(acme);
    const closed = { organizationId, propertyId: ids.sunrise, status: 'closed' };
    await RepairModel.collection.insertMany([
      { ...closed, cost: 2_500, closedAt: new Date('2027-01-10') },
      { ...closed, cost: 4_000, closedAt: new Date('2027-02-10') },
    ] as never[]);

    expect(await sunrise()).toMatchObject({ outstanding: 7_000, repairs: 2_500 });
  });

  it('stays within the properties of each person', async () => {
    const { ids, baraka } = seed;
    await paid(1_000, {});
    await paid(2_000, {}, { propertyId: ids.lakeview });
    await paid(4_000, {}, { propertyId: ids.barakaTower, organizationId: baraka });

    const seen = async (who: keyof typeof seed.people) =>
      (await report(who)).body.properties.map((p: { name: string; received: number }) => [
        p.name,
        p.received,
      ]);
    expect(await seen('acmeManager')).toEqual([
      ['Lakeview', 2_000],
      ['Sunrise', 1_000],
    ]);
    expect(await seen('acmeLandlord')).toEqual([['Sunrise', 1_000]]);
    expect(await seen('barakaManager')).toEqual([['Baraka Tower', 4_000]]);
    expect((await report('acmeCaretaker')).status).toBe(403);
    expect((await report('tenantA01')).status).toBe(403);
  });

  it('is only for roles that may also see repair costs, which it contains', () => {
    const roles: Role[] = ['tenant', 'former_tenant', 'caretaker', 'landlord', 'property_manager'];
    const allowed = roles.filter((role) => hasPermission(role, 'report:rent'));
    expect(allowed.every((role) => hasPermission(role, 'report:repair_costs'))).toBe(true);
  });

  it('refuses missing, impossible and swapped days', async () => {
    for (const days of ['', 'from=2027-01-01', 'from=2027-02-30&to=2027-03-01']) {
      expect((await report('acmeManager', days)).status).toBe(400);
    }
    expect((await report('acmeManager', 'from=2027-02-01&to=2027-01-01')).status).toBe(400);
  });
});

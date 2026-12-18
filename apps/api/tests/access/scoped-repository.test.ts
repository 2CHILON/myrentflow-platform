import { model, Schema, Types } from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import { resolveScope, type Scope } from '../../src/modules/access/scope.js';
import { scopedRepository } from '../../src/modules/access/scoped-repository.js';
import { useTestDatabase } from '../helpers/db.js';
import { seedTwoOrganizations } from '../helpers/fixtures.js';

useTestDatabase();

/**
 * A stand-in for real tenant data (bills, repairs...), which arrives in later
 * branches. It has every scope field a real record has.
 */
const ProbeModel = model(
  'IsolationProbe',
  new Schema({
    organizationId: { type: Types.ObjectId, required: true },
    propertyId: { type: Types.ObjectId },
    tenancyId: { type: Types.ObjectId },
    label: String,
  }),
);
const FIELDS = { property: 'propertyId', tenancy: 'tenancyId' };

let world: Awaited<ReturnType<typeof seedTwoOrganizations>>;
const scopeOf = (person: { userId: string; membershipId: string }) =>
  resolveScope(person.userId, person.membershipId);
const labels = async (scope: Scope, filter = {}) =>
  (await scopedRepository(ProbeModel, scope, FIELDS).find(filter)).map((doc) => doc.label).sort();

beforeEach(async () => {
  world = await seedTwoOrganizations();
  const { ids } = world;
  await ProbeModel.create([
    {
      organizationId: world.acme,
      propertyId: ids.sunrise,
      tenancyId: ids.tenancyA01,
      label: 'A-01 bill',
    },
    {
      organizationId: world.acme,
      propertyId: ids.sunrise,
      tenancyId: ids.tenancyA02,
      label: 'A-02 bill',
    },
    { organizationId: world.acme, propertyId: ids.lakeview, label: 'Lakeview meter' },
    {
      organizationId: world.baraka,
      propertyId: ids.barakaTower,
      tenancyId: ids.tenancyBaraka,
      label: 'Baraka bill',
    },
  ]);
});

describe('who sees what', () => {
  it('property manager: the whole organization, nothing from another one', async () => {
    expect(await labels(await scopeOf(world.people.acmeManager))).toEqual([
      'A-01 bill',
      'A-02 bill',
      'Lakeview meter',
    ]);
  });

  it('caretaker and landlord: only their assigned properties', async () => {
    const expected = ['A-01 bill', 'A-02 bill'];
    expect(await labels(await scopeOf(world.people.acmeCaretaker))).toEqual(expected);
    expect(await labels(await scopeOf(world.people.acmeLandlord))).toEqual(expected);
  });

  it('tenant: only their own tenancy, not their neighbour', async () => {
    expect(await labels(await scopeOf(world.people.tenantA01))).toEqual(['A-01 bill']);
    expect(await labels(await scopeOf(world.people.tenantA02))).toEqual(['A-02 bill']);
  });

  it('another organization: only its own data', async () => {
    expect(await labels(await scopeOf(world.people.barakaManager))).toEqual(['Baraka bill']);
    expect(await labels(await scopeOf(world.people.barakaTenant))).toEqual(['Baraka bill']);
  });
});

describe('client filters cannot widen the scope', () => {
  it('ignores attempts to point at another tenancy or organization', async () => {
    const tenant = await scopeOf(world.people.tenantA01);

    expect(await labels(tenant, { tenancyId: world.ids.tenancyA02 })).toEqual([]);
    expect(await labels(tenant, { organizationId: world.baraka })).toEqual([]);
    expect(
      await labels(tenant, { $or: [{ label: 'A-02 bill' }, { label: 'Baraka bill' }] }),
    ).toEqual([]);
  });

  it('answers 404 for a record outside the scope, and for malformed ids', async () => {
    const tenant = await scopeOf(world.people.tenantA01);
    const neighbour = await ProbeModel.findOne({ label: 'A-02 bill' });
    const repo = scopedRepository(ProbeModel, tenant, FIELDS);

    await expect(repo.getById(neighbour!.id as string)).rejects.toMatchObject({ statusCode: 404 });
    await expect(repo.getById('not-an-id')).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('writes', () => {
  it('stamps scope from the server, ignoring what the client sent', async () => {
    const tenant = await scopeOf(world.people.tenantA01);

    const created = await scopedRepository(ProbeModel, tenant, FIELDS).create({
      label: 'sneaky',
      organizationId: world.baraka,
      tenancyId: world.ids.tenancyBaraka,
    });

    expect(created.organizationId.toString()).toBe(world.acme);
    expect(created.tenancyId?.toString()).toBe(world.ids.tenancyA01.toString());
  });

  it('stops a caretaker creating records on a property they are not assigned to', async () => {
    const caretaker = await scopeOf(world.people.acmeCaretaker);
    const repo = scopedRepository(ProbeModel, caretaker, FIELDS);

    await expect(repo.create({ propertyId: world.ids.lakeview.toString() })).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(repo.create({ propertyId: world.ids.sunrise.toString() })).resolves.toBeTruthy();
  });

  it('cannot update or delete records outside the scope', async () => {
    const tenant = await scopeOf(world.people.tenantA01);
    const repo = scopedRepository(ProbeModel, tenant, FIELDS);

    const updated = await repo.updateOne({ label: 'A-02 bill' }, { $set: { label: 'hacked' } });
    const deleted = await repo.deleteOne({ label: 'Baraka bill' });

    expect(updated.matchedCount).toBe(0);
    expect(deleted.deletedCount).toBe(0);
    expect(await ProbeModel.countDocuments({ label: 'hacked' })).toBe(0);
  });

  it('refuses updates that would move a record to another scope', async () => {
    const manager = await scopeOf(world.people.acmeManager);
    const repo = scopedRepository(ProbeModel, manager, FIELDS);

    await expect(
      repo.updateOne({ label: 'A-01 bill' }, { $set: { organizationId: world.baraka } }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('organization-wide collections (no property or tenancy field)', () => {
  it('are visible to property managers only', async () => {
    const orgWide = async (person: { userId: string; membershipId: string }) =>
      scopedRepository(ProbeModel, await scopeOf(person), {}).countDocuments();

    expect(await orgWide(world.people.acmeManager)).toBe(3);
    expect(await orgWide(world.people.acmeCaretaker)).toBe(0);
    expect(await orgWide(world.people.tenantA01)).toBe(0);
  });
});

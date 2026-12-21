import { randomUUID } from 'node:crypto';
import type { Role } from '@myrentflow/shared';
import { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { photoStore } from '../../src/lib/photo-store.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { MembershipModel } from '../../src/modules/memberships/membership.model.js';
import { PropertyModel } from '../../src/modules/properties/property.model.js';
import { RepairModel } from '../../src/modules/repairs/repair.model.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { useTestDatabase } from '../helpers/db.js';
import { useTestMailer } from '../helpers/mailer.js';

useTestDatabase();
useTestMailer();
const app = createApp();

async function newUser(name: string) {
  const email = `${new Types.ObjectId().toString()}@example.com`;
  const user = await UserModel.create({ email, name, passwordHash: 'unused', emailVerified: true });
  return { id: user.id as string, email, token: await signAccessToken(user.id as string) };
}
type TestUser = Awaited<ReturnType<typeof newUser>>;

const call = (user: TestUser, method: 'get' | 'post' | 'delete', url: string) =>
  request(app)[method](url).set('Authorization', `Bearer ${user.token}`);

async function staff(organizationId: string, role: Role, propertyIds: string[], name: string) {
  const user = await newUser(name);
  await MembershipModel.create({ userId: user.id, organizationId, role, propertyIds });
  return user;
}

/** Two properties; a tenant in each unit of the first one. */
async function newHome() {
  const manager = await newUser('Mary Manager');
  const org = await call(manager, 'post', '/organizations').send({ name: 'Acme' });
  const organizationId = org.body.organization.id as string;
  const newProperty = async (name: string) =>
    (
      await call(manager, 'post', '/properties').send({
        name,
        location: { city: 'Nairobi' },
        building: { floors: 1, unitsPerFloor: 2 },
        defaults: { rentAmount: 10_000, depositAmount: 0, serviceCharge: 0 },
      })
    ).body.property.id as string;
  const propertyId = await newProperty('Sunrise');
  const otherPropertyId = await newProperty('Lakeview');
  const units = await call(manager, 'get', `/properties/${propertyId}/units`);
  const unitIds = units.body.units.map((unit: { id: string }) => unit.id) as string[];
  const tenants: TestUser[] = [];
  for (const [index, unitId] of unitIds.entries()) {
    const tenant = await newUser(`Tenant ${index + 1}`);
    const invited = await call(manager, 'post', '/invitations/tenants').send({
      email: tenant.email,
      unitId,
      startDate: '2020-01-01',
    });
    await call(tenant, 'post', `/me/invitations/${invited.body.invitation.id}/accept`).expect(200);
    tenants.push(tenant);
  }
  return {
    ...{ manager, organizationId, propertyId, otherPropertyId },
    tenant: tenants[0]!,
    neighbour: tenants[1]!,
    caretaker: await staff(organizationId, 'caretaker', [propertyId], 'Carl Caretaker'),
    otherCaretaker: await staff(organizationId, 'caretaker', [otherPropertyId], 'Olga'),
  };
}

let home: Awaited<ReturnType<typeof newHome>>;
let removed: string[];
beforeEach(async () => {
  home = await newHome();
  removed = [];
  // A pretend bucket: every upload arrives, and links show where the photo is.
  vi.spyOn(photoStore, 'uploadForm').mockImplementation(() =>
    Promise.resolve({ uploadId: randomUUID(), url: 'https://bucket.test/', fields: {} }),
  );
  vi.spyOn(photoStore, 'keep').mockImplementation((uploadId, organizationId) =>
    Promise.resolve(`photos/${organizationId}/${uploadId}.jpg`),
  );
  vi.spyOn(photoStore, 'link').mockImplementation((key) => Promise.resolve(`https://link/${key}`));
  vi.spyOn(photoStore, 'remove').mockImplementation((key) => {
    removed.push(key);
    return Promise.resolve();
  });
});

/** Asks for an upload, "uploads", and keeps the photo. */
async function addPhoto(user: TestUser, to: string, caption?: string) {
  const start = await call(user, 'post', `${to}/photos/uploads`);
  if (start.status !== 201) return start;
  return call(user, 'post', `${to}/photos`).send({ uploadId: start.body.uploadId, caption });
}
const sunrise = () => `/properties/${home.propertyId}`;

describe('property photos', () => {
  it('are added by staff and seen by the tenants of that property', async () => {
    const added = await addPhoto(home.caretaker, sunrise(), 'The gate');
    expect(added.status).toBe(201);
    expect(added.body.photo).toEqual({
      id: expect.any(String),
      url: expect.stringContaining(`photos/${home.organizationId}/`),
      caption: 'The gate',
      yours: true,
    });

    const property = await call(home.manager, 'get', sunrise());
    expect(property.body.property.images).toEqual([{ ...added.body.photo, yours: false }]);
    const myHome = await call(home.tenant, 'get', '/me/home');
    expect(myHome.body.images).toEqual([{ ...added.body.photo, yours: false }]);
  });

  it('cannot be added by tenants, or by staff of another property', async () => {
    expect((await addPhoto(home.tenant, sunrise())).status).toBe(403);
    expect((await addPhoto(home.otherCaretaker, sunrise())).status).toBe(404);
  });

  it('stop at 20', async () => {
    const twenty = Array.from({ length: 20 }, () => ({ key: 'photos/x.jpg' }));
    await PropertyModel.updateOne({ _id: home.propertyId }, { images: twenty });
    const full = await addPhoto(home.manager, sunrise());
    expect(full.status).toBe(409);
    expect(full.body.error.message).toBe('There is room for 20 photos at most');
  });

  it('lose the photo when two uploads finish at the same moment and only one fits', async () => {
    const nineteen = Array.from({ length: 19 }, () => ({ key: 'photos/x.jpg' }));
    await PropertyModel.updateOne({ _id: home.propertyId }, { images: nineteen });
    const starts = await Promise.all(
      [1, 2].map(() => call(home.manager, 'post', `${sunrise()}/photos/uploads`)),
    );
    // Both see room for one more: the bucket answers only once both are waiting for it.
    let arrive!: () => void;
    const bothWaiting = new Promise<void>((resolve) => (arrive = resolve));
    let waiting = 0;
    vi.mocked(photoStore.keep).mockImplementation(async (uploadId, organizationId) => {
      if (++waiting === 2) arrive();
      await bothWaiting;
      return `photos/${organizationId}/${uploadId}.jpg`;
    });
    const keeps = await Promise.all(
      starts.map((start) =>
        call(home.manager, 'post', `${sunrise()}/photos`).send({ uploadId: start.body.uploadId }),
      ),
    );
    expect(keeps.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(removed).toHaveLength(1);
    expect((await PropertyModel.findById(home.propertyId))!.images).toHaveLength(20);
  });

  it('are deleted from the property and the bucket', async () => {
    const { photo } = (await addPhoto(home.caretaker, sunrise())).body;
    await call(home.tenant, 'delete', `${sunrise()}/photos/${photo.id}`).expect(403);
    await call(home.caretaker, 'delete', `${sunrise()}/photos/${photo.id}`).expect(204);
    expect(removed).toEqual([expect.stringContaining('.jpg')]);
    expect((await call(home.manager, 'get', sunrise())).body.property.images).toEqual([]);
  });
});

describe('repair photos', () => {
  const newRepair = async (user = home.tenant) =>
    `/repairs/${(await call(user, 'post', '/repairs').send({ title: 'Leaking tap', description: 'It drips', ...(user === home.tenant ? {} : { propertyId: home.propertyId }) })).body.repair.id}`;

  it('are added by the tenant who reported it and by staff, and seen by both', async () => {
    const repair = await newRepair();
    expect((await addPhoto(home.tenant, repair, 'The tap')).status).toBe(201);
    expect((await addPhoto(home.caretaker, repair, 'After the fix')).status).toBe(201);

    for (const person of [home.tenant, home.manager]) {
      const { images } = (await call(person, 'get', repair)).body.repair;
      expect(images.map(({ caption }: { caption: string }) => caption)).toEqual([
        'The tap',
        'After the fix',
      ]);
    }
  });

  it('tells the app who may add photos', async () => {
    const tenants = await newRepair();
    const staffs = await newRepair(home.caretaker);
    const may = async (user: TestUser, repair: string) =>
      (await call(user, 'get', repair)).body.repair.mayAddPhotos as boolean;
    expect(await may(home.tenant, tenants)).toBe(true);
    expect(await may(home.caretaker, tenants)).toBe(true);
    expect(await may(home.caretaker, staffs)).toBe(true);
    expect(await may(home.manager, staffs)).toBe(true);
  });

  it('cannot be added by a neighbour, who does not even see the repair', async () => {
    const repair = await newRepair();
    expect((await addPhoto(home.neighbour, repair)).status).toBe(404);
  });

  it('stop at 4, and once the repair is closed', async () => {
    const repair = await newRepair();
    for (let i = 0; i < 4; i += 1) {
      expect((await addPhoto(home.tenant, repair)).status).toBe(201);
    }
    expect((await addPhoto(home.tenant, repair)).status).toBe(409);

    const other = await newRepair();
    await call(home.caretaker, 'post', `${other}/close`).send({ cost: 0 }).expect(200);
    expect((await addPhoto(home.tenant, other)).status).toBe(409);
  });

  it('are deleted by whoever added them, or by staff', async () => {
    const repair = await newRepair();
    const mine = (await addPhoto(home.tenant, repair)).body.photo;
    const staffs = (await addPhoto(home.caretaker, repair)).body.photo;

    await call(home.tenant, 'delete', `${repair}/photos/${staffs.id}`).expect(403);
    await call(home.tenant, 'delete', `${repair}/photos/${mine.id}`).expect(204);
    await call(home.manager, 'delete', `${repair}/photos/${staffs.id}`).expect(204);
    expect(removed).toHaveLength(2);
    const id = repair.split('/').at(-1);
    expect((await RepairModel.findById(id))!.images).toEqual([]);
  });

  it('accept only a real upload id', async () => {
    const repair = await newRepair();
    const res = await call(home.tenant, 'post', `${repair}/photos`).send({ uploadId: '../x' });
    expect(res.status).toBe(400);
  });
});

describe('without a photo bucket', () => {
  it('says that photos are switched off', async () => {
    vi.mocked(photoStore.uploadForm).mockRestore();
    const res = await call(home.manager, 'post', `${sunrise()}/photos/uploads`);
    expect(res.status).toBe(503);
    expect(res.body.error.message).toBe('Photos are not set up here');
  });
});

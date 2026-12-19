import type { Role } from '@myrentflow/shared';
import { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { toPeriod } from '../../src/modules/billing/bill-calculator.js';
import { MembershipModel } from '../../src/modules/memberships/membership.model.js';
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

const call = (user: TestUser, method: 'get' | 'post' | 'put' | 'delete', url: string) =>
  request(app)[method](url).set('Authorization', `Bearer ${user.token}`);

async function staff(organizationId: string, role: Role, propertyIds: string[], name: string) {
  const user = await newUser(name);
  await MembershipModel.create({ userId: user.id, organizationId, role, propertyIds });
  return user;
}

/** A property with two units; a tenant lives in the first one. */
async function newHome() {
  const manager = await newUser('Mary Manager');
  const org = await call(manager, 'post', '/organizations').send({ name: 'Acme' });
  const organizationId = org.body.organization.id as string;
  const property = await call(manager, 'post', '/properties').send({
    name: 'Sunrise',
    location: { city: 'Nairobi' },
    building: { floors: 1, unitsPerFloor: 2 },
    defaults: { rentAmount: 10_000, depositAmount: 0, serviceCharge: 0 },
  });
  const propertyId = property.body.property.id as string;
  const units = await call(manager, 'get', `/properties/${propertyId}/units`);
  const [unitId, emptyUnitId] = units.body.units.map((unit: { id: string }) => unit.id) as string[];
  const tenant = await newUser('Tom Tenant');
  const invited = await call(manager, 'post', '/invitations/tenants').send({
    email: tenant.email,
    unitId,
    startDate: '2020-01-01',
  });
  await call(tenant, 'post', `/me/invitations/${invited.body.invitation.id}/accept`).expect(200);
  return {
    ...{ manager, tenant, organizationId, propertyId },
    unitId: unitId!,
    emptyUnitId: emptyUnitId!,
    landlord: await staff(organizationId, 'landlord', [propertyId], 'Liz Landlord'),
    caretaker: await staff(organizationId, 'caretaker', [propertyId], 'Carl Caretaker'),
  };
}

let home: Awaited<ReturnType<typeof newHome>>;
beforeEach(async () => {
  home = await newHome();
  mail.sent.length = 0;
});

const leak = { title: 'Leaking tap', description: 'The kitchen tap drips all night' };
const report = (user = home.tenant, body: object = {}) =>
  call(user, 'post', '/repairs').send({ ...leak, ...body });
const newRepair = async () => (await report()).body.repair.id as string;
const act = (user: TestUser, id: string, action: string, body: object = {}) =>
  call(user, 'post', `/repairs/${id}/${action}`).send(body);
const estimate = (user: TestUser, id: string, estimatedCost: number) =>
  call(user, 'put', `/repairs/${id}/estimate`).send({ estimatedCost });
const mailsTo = (user: TestUser) =>
  mail.sent.filter((email) => email.to === user.email).map((email) => email.subject);

describe('reporting a repair', () => {
  it('links it to the tenant’s home and tells all staff, but not the reporter', async () => {
    const res = await report();
    expect(res.status).toBe(201);
    expect(res.body.repair).toMatchObject({
      status: 'open',
      unitId: home.unitId,
      propertyId: home.propertyId,
      reportedBy: 'Tom Tenant',
      images: [],
    });

    for (const person of [home.caretaker, home.landlord, home.manager]) {
      expect(mailsTo(person)).toEqual(['New repair: Leaking tap (Sunrise, 101)']);
    }
    expect(mailsTo(home.tenant)).toEqual([]);
  });

  it('lets staff report for a tenant, an empty unit or a shared area', async () => {
    await report(home.caretaker, { unitId: home.unitId, title: 'Broken lock' });
    await report(home.caretaker, { unitId: home.emptyUnitId, title: 'Repaint' });
    await report(home.caretaker, { propertyId: home.propertyId, title: 'Dark stairs' });
    expect((await report(home.caretaker)).status).toBe(400);

    const titles = async (user: TestUser) =>
      (await call(user, 'get', '/repairs')).body.repairs.map((r: { title: string }) => r.title);
    expect(await titles(home.landlord)).toEqual(['Dark stairs', 'Repaint', 'Broken lock']);
    expect(await titles(home.tenant)).toEqual(['Broken lock']);
  });

  it('keeps a comment thread between the tenant and staff', async () => {
    const id = await newRepair();
    await act(home.caretaker, id, 'comments', { body: 'I will come at 4 pm' }).expect(201);
    await act(home.tenant, id, 'comments', { body: 'Thank you' }).expect(201);

    const res = await call(home.tenant, 'get', `/repairs/${id}`);
    expect(res.body.repair.comments).toMatchObject([
      { author: 'Carl Caretaker', body: 'I will come at 4 pm' },
      { author: 'Tom Tenant', body: 'Thank you' },
    ]);
    expect(mailsTo(home.tenant)).toEqual(['New comment: Leaking tap (Sunrise, 101)']);
  });
});

describe('approval', () => {
  it('is not needed when the repair is free', async () => {
    const id = await newRepair();
    expect((await act(home.caretaker, id, 'start')).body.repair.status).toBe('in_progress');

    const closed = await act(home.caretaker, id, 'close', { cost: 0, resolution: 'Tightened' });
    expect(closed.body.repair).toMatchObject({ status: 'closed', resolution: 'Tightened' });
    expect((await act(home.caretaker, id, 'close', { cost: 0 })).status).toBe(409);
  });

  it('is needed before work that costs money starts', async () => {
    const id = await newRepair();
    mail.sent.length = 0;
    const asked = await estimate(home.caretaker, id, 2_500);
    expect(asked.body.repair.costs).toMatchObject({ estimated: 2_500, needsApproval: true });
    expect(mailsTo(home.landlord)).toEqual(['Approval needed: Leaking tap (Sunrise, 101)']);
    expect(mailsTo(home.manager)).toHaveLength(1);
    expect(mailsTo(home.tenant)).toEqual([]);

    expect((await act(home.caretaker, id, 'start')).status).toBe(409);
    expect((await act(home.caretaker, id, 'approve', { amount: 2_500 })).status).toBe(403);
    const approved = await act(home.landlord, id, 'approve', { amount: 2_500 });
    expect(approved.body.repair).toMatchObject({
      status: 'approved',
      costs: { approved: 2_500, approvedBy: 'Liz Landlord', needsApproval: false },
    });
    expect((await act(home.caretaker, id, 'start')).status).toBe(200);
  });

  it('counts only for the amount the landlord saw', async () => {
    const id = await newRepair();
    await estimate(home.caretaker, id, 2_500);
    await estimate(home.caretaker, id, 9_000);

    expect((await act(home.landlord, id, 'approve', { amount: 2_500 })).status).toBe(409);
    expect((await act(home.landlord, id, 'approve', { amount: 9_000 })).status).toBe(200);
  });

  it('is needed again when the repair costs more than approved', async () => {
    const id = await newRepair();
    await estimate(home.caretaker, id, 2_500);
    await act(home.landlord, id, 'approve', { amount: 2_500 });
    await act(home.caretaker, id, 'start');

    expect((await act(home.caretaker, id, 'close', { cost: 4_000 })).status).toBe(409);
    await estimate(home.caretaker, id, 4_000);
    await act(home.landlord, id, 'approve', { amount: 4_000 }).expect(200);
    const closed = await act(home.caretaker, id, 'close', { cost: 4_000 });
    expect(closed.body.repair).toMatchObject({ status: 'closed', costs: { final: 4_000 } });
  });

  it('is given by a landlord who enters the cost themselves', async () => {
    const id = await newRepair();
    const res = await estimate(home.landlord, id, 2_500);
    expect(res.body.repair).toMatchObject({
      status: 'approved',
      costs: { approved: 2_500, approvedBy: 'Liz Landlord' },
    });

    const closed = await act(home.landlord, id, 'close', { cost: 3_000 });
    expect(closed.body.repair.costs).toMatchObject({ approved: 3_000, final: 3_000 });
  });

  it('happens once when two people act at the same moment', async () => {
    const id = await newRepair();
    const both = await Promise.all([
      act(home.caretaker, id, 'close', { cost: 0 }),
      act(home.landlord, id, 'close', { cost: 500 }),
    ]);
    expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
  });
});

describe('who sees what', () => {
  it('keeps costs from the tenant, in the app and in emails', async () => {
    const id = await newRepair();
    await estimate(home.landlord, id, 2_500);
    await act(home.landlord, id, 'close', { cost: 2_500 });

    const res = await call(home.tenant, 'get', `/repairs/${id}`);
    const emails = mail.sent.filter((email) => email.to === home.tenant.email);
    expect(res.body.repair.costs).toBeUndefined();
    expect(mailsTo(home.tenant)).toHaveLength(2);
    expect(JSON.stringify([res.body, emails])).not.toMatch(/2,?500/);
  });

  it('keeps other tenants, properties and organizations out', async () => {
    const id = await newRepair();
    const other = await newHome();
    const elsewhere = await staff(home.organizationId, 'caretaker', [], 'Eve Elsewhere');

    for (const person of [other.manager, other.tenant, elsewhere]) {
      expect((await call(person, 'get', `/repairs/${id}`)).status).toBe(404);
      expect((await act(person, id, 'comments', { body: 'Hello' })).status).toBe(404);
      expect((await call(person, 'get', '/repairs')).body.repairs).toEqual([]);
    }
    expect((await act(elsewhere, id, 'close', { cost: 0 })).status).toBe(404);
    expect((await report(elsewhere, { unitId: home.unitId })).status).toBe(404);
    expect((await act(home.tenant, id, 'close', { cost: 0 })).status).toBe(403);
  });

  it('lets someone who moved out read their repairs, and nothing more', async () => {
    const id = await newRepair();
    await MembershipModel.updateOne({ userId: home.tenant.id }, { role: 'former_tenant' });

    expect((await call(home.tenant, 'get', `/repairs/${id}`)).status).toBe(200);
    expect((await act(home.tenant, id, 'comments', { body: 'Hello' })).status).toBe(403);
    expect((await report()).status).toBe(403);
  });
});

describe('deleting and the cost report', () => {
  it('hides a deleted repair but keeps its cost', async () => {
    const id = await newRepair();
    await act(home.landlord, id, 'close', { cost: 2_500 });
    await newRepair(); // still open, so not a cost yet

    expect((await call(home.caretaker, 'delete', `/repairs/${id}`)).status).toBe(403);
    await call(home.landlord, 'delete', `/repairs/${id}`).expect(204);
    expect((await call(home.landlord, 'get', `/repairs/${id}`)).status).toBe(404);
    expect((await call(home.tenant, 'get', '/repairs')).body.repairs).toHaveLength(1);

    const costs = { repairs: 1, cost: 2_500 };
    const all = await call(home.landlord, 'get', '/reports/repairs');
    expect(all.body).toMatchObject({
      period: null,
      totals: costs,
      properties: [{ name: 'Sunrise', ...costs }],
    });
    const month = (period: string) =>
      call(home.landlord, 'get', `/reports/repairs?period=${period}`);
    expect((await month(toPeriod(new Date()))).body.totals).toEqual(costs);
    expect((await month('2021-01')).body.totals).toEqual({ repairs: 0, cost: 0 });
  });

  it('is for landlords and managers, each within their reach', async () => {
    const id = await newRepair();
    await act(home.landlord, id, 'close', { cost: 2_500 });
    const other = await newHome();

    expect((await call(home.caretaker, 'get', '/reports/repairs')).status).toBe(403);
    expect((await call(other.manager, 'get', '/reports/repairs')).body.totals.cost).toBe(0);
  });
});

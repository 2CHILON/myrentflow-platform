import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { authenticate } from '../../src/middleware/authenticate.js';
import { currentScope, requirePermission } from '../../src/middleware/authorize.js';
import { errorHandler } from '../../src/middleware/error-handler.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { MembershipModel } from '../../src/modules/memberships/membership.model.js';
import { useTestDatabase } from '../helpers/db.js';
import { seedTwoOrganizations } from '../helpers/fixtures.js';

useTestDatabase();

/** A tiny app with one route that needs `repair:approve`. */
const app = express();
app.post('/repairs/approve', authenticate, requirePermission('repair:approve'), (req, res) => {
  const scope = currentScope(req);
  res.json({ role: scope.role, organizationId: scope.organizationId });
});
app.use(errorHandler);

let world: Awaited<ReturnType<typeof seedTwoOrganizations>>;
beforeEach(async () => {
  world = await seedTwoOrganizations();
});

async function approveAs(person: { userId: string }, membershipId?: string) {
  const req = request(app)
    .post('/repairs/approve')
    .set('Authorization', `Bearer ${await signAccessToken(person.userId)}`);
  return membershipId ? req.set('X-Membership-Id', membershipId) : req;
}

describe('requirePermission', () => {
  it('lets a landlord approve repairs, with their scope attached', async () => {
    const res = await approveAs(world.people.acmeLandlord);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ role: 'landlord', organizationId: world.acme });
  });

  it('refuses a caretaker and a tenant with 403', async () => {
    expect((await approveAs(world.people.acmeCaretaker)).status).toBe(403);
    expect((await approveAs(world.people.tenantA01)).status).toBe(403);
  });

  it('refuses requests without a token with 401', async () => {
    expect((await request(app).post('/repairs/approve')).status).toBe(401);
  });

  it('cannot borrow someone else’s membership', async () => {
    const res = await approveAs(world.people.acmeCaretaker, world.people.acmeManager.membershipId);

    expect(res.status).toBe(403);
  });

  it('asks which membership to use when a user has several', async () => {
    const caretaker = world.people.acmeCaretaker;
    const second = await MembershipModel.create({
      userId: caretaker.userId,
      organizationId: world.baraka,
      role: 'landlord',
    });

    const withoutHeader = await approveAs(caretaker);
    const asCaretaker = await approveAs(caretaker, caretaker.membershipId);
    const asLandlord = await approveAs(caretaker, second.id as string);

    expect(withoutHeader.status).toBe(400);
    expect(withoutHeader.body.error.code).toBe('MEMBERSHIP_REQUIRED');
    expect(asCaretaker.status).toBe(403);
    expect(asLandlord.status).toBe(200);
    expect(asLandlord.body.organizationId).toBe(world.baraka);
  });

  it('ignores ended memberships', async () => {
    await MembershipModel.updateOne(
      { _id: world.people.acmeLandlord.membershipId },
      { status: 'ended' },
    );

    const res = await approveAs(world.people.acmeLandlord);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('NO_MEMBERSHIP');
  });
});

describe('GET /me memberships', () => {
  it('lists the user’s active memberships with organization names', async () => {
    const res = await request(createApp())
      .get('/me')
      .set('Authorization', `Bearer ${await signAccessToken(world.people.tenantA01.userId)}`);

    expect(res.status).toBe(200);
    expect(res.body.memberships).toEqual([
      {
        id: world.people.tenantA01.membershipId,
        role: 'tenant',
        organization: { id: world.acme, name: 'Acme Homes' },
      },
    ]);
  });
});

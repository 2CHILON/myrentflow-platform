import { Router, type Request } from 'express';
import { isValidObjectId } from 'mongoose';
import { AppError } from '../../errors/app-error.js';
import { authenticate, currentUserId } from '../../middleware/authenticate.js';
import { currentScope, requirePermission } from '../../middleware/authorize.js';
import { inviteLimiter } from '../../middleware/rate-limit.js';
import { pathParam, validateBody } from '../../middleware/validate.js';
import { inviteStaffSchema, inviteTenantSchema } from './invitation.schemas.js';
import * as service from './invitation.service.js';

/** Sending side: landlords and managers invite tenants; only managers invite staff. */
export const invitationRouter = Router();
invitationRouter.use(authenticate);

invitationRouter.post(
  '/tenants',
  inviteLimiter,
  requirePermission('tenant:invite'),
  validateBody(inviteTenantSchema),
  async (req, res) => {
    const invitation = await service.inviteTenant(currentScope(req), req.body);
    res.status(201).json({ invitation: service.toInvitationView(invitation) });
  },
);

invitationRouter.post(
  '/staff',
  inviteLimiter,
  requirePermission('membership:manage'),
  validateBody(inviteStaffSchema),
  async (req, res) => {
    const invitation = await service.inviteStaff(currentScope(req), req.body);
    res.status(201).json({ invitation: service.toInvitationView(invitation) });
  },
);

invitationRouter.get('/', requirePermission('tenant:invite'), async (req, res) => {
  const list = await service.listInvitations(currentScope(req));
  res.json({ invitations: list.map(service.toInvitationView) });
});

invitationRouter.delete('/:invitationId', requirePermission('tenant:invite'), async (req, res) => {
  await service.cancelInvitation(currentScope(req), pathParam(req, 'invitationId'));
  res.status(204).end();
});

/**
 * Receiving side, mounted at /me/invitations. There is no role to check: the
 * invited person may not belong to any organization yet.
 */
export const myInvitationRouter = Router();
myInvitationRouter.use(authenticate);

function invitationId(req: Request): string {
  const id = pathParam(req, 'invitationId');
  if (!isValidObjectId(id)) throw AppError.notFound();
  return id;
}

myInvitationRouter.get('/', async (req, res) => {
  res.json({ invitations: await service.listMyInvitations(currentUserId(req)) });
});

myInvitationRouter.post('/:invitationId/accept', async (req, res) => {
  const membership = await service.acceptInvitation(currentUserId(req), invitationId(req));
  res.json({ membership: { id: membership.id as string, role: membership.role } });
});

myInvitationRouter.post('/:invitationId/decline', async (req, res) => {
  await service.declineInvitation(currentUserId(req), invitationId(req));
  res.status(204).end();
});

import { Router } from 'express';
import { AppError } from '../../errors/app-error.js';
import { authenticate, currentUserId } from '../../middleware/authenticate.js';
import { MembershipModel } from '../memberships/membership.model.js';
import { OrganizationModel } from '../organizations/organization.model.js';
import { toPublicUser, UserModel } from './user.model.js';

/**
 * The signed-in user's own account and memberships. The client shows the
 * memberships as "workspaces" to switch between and sends the chosen id in the
 * X-Membership-Id header. An empty list means "No home yet".
 */
export const meRouter = Router();

meRouter.use(authenticate);

meRouter.get('/', async (req, res) => {
  const userId = currentUserId(req);
  const user = await UserModel.findById(userId);
  if (!user) throw AppError.unauthorized();

  const memberships = await MembershipModel.find({ userId, status: 'active' });
  const organizations = await OrganizationModel.find({
    _id: { $in: memberships.map((m) => m.organizationId) },
  });
  const orgName = new Map(organizations.map((org) => [org.id as string, org.name]));

  res.json({
    user: toPublicUser(user),
    memberships: memberships.map((m) => ({
      id: m.id as string,
      role: m.role,
      organization: {
        id: m.organizationId.toString(),
        name: orgName.get(m.organizationId.toString()) ?? null,
      },
    })),
  });
});

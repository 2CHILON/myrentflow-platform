import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../../errors/app-error.js';
import { authenticate, currentUserId } from '../../middleware/authenticate.js';
import { validateBody } from '../../middleware/validate.js';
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

/**
 * A field left out stays as it is; an empty phone removes the number. The email
 * is not here: it is the login, so a new one is confirmed first (/me/account/email).
 */
const profileSchema = z.strictObject({
  name: z.string().trim().min(1, 'Name is required').max(120).optional(),
  phone: z
    .string()
    .trim()
    .regex(/^(\+?[\d\s-]{7,20})?$/, 'Enter a phone number, e.g. 0712345678')
    .optional(),
});

meRouter.patch('/', validateBody(profileSchema), async (req, res) => {
  const { name, phone } = req.body as z.infer<typeof profileSchema>;
  const user = await UserModel.findByIdAndUpdate(
    currentUserId(req),
    {
      $set: { ...(name ? { name } : {}), ...(phone ? { phone } : {}) },
      ...(phone === '' ? { $unset: { phone: 1 } } : {}),
    },
    { returnDocument: 'after' },
  );
  if (!user) throw AppError.unauthorized();
  res.json({ user: toPublicUser(user) });
});

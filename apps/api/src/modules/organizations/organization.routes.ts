import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { authenticate, currentUserId } from '../../middleware/authenticate.js';
import { validateBody } from '../../middleware/validate.js';
import { MembershipModel } from '../memberships/membership.model.js';
import { OrganizationModel } from './organization.model.js';

const createOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  country: z
    .string()
    .trim()
    .length(2, 'Use a 2-letter country code, e.g. KE')
    .toUpperCase()
    .default('KE'),
  currency: z
    .string()
    .trim()
    .length(3, 'Use a 3-letter currency code, e.g. KES')
    .toUpperCase()
    .default('KES'),
});

export const organizationRouter = Router();

/**
 * Any signed-in user can create an organization (a landlord business or a
 * property management company). The creator becomes its owner, with property
 * manager powers, so an independent landlord can add their own houses.
 */
organizationRouter.post(
  '/',
  authenticate,
  validateBody(createOrganizationSchema),
  async (req, res) => {
    const userId = currentUserId(req);

    // A transaction makes both writes succeed or neither: we never end up with
    // an organization that nobody can manage.
    const session = await mongoose.startSession();
    try {
      const result = await session.withTransaction(async () => {
        const [organization] = await OrganizationModel.create([req.body], { session });
        const [membership] = await MembershipModel.create(
          [{ userId, organizationId: organization!._id, role: 'property_manager' }],
          { session },
        );
        return { organization: organization!, membership: membership! };
      });

      res.status(201).json({
        organization: {
          id: result.organization.id as string,
          name: result.organization.name,
          country: result.organization.country,
          currency: result.organization.currency,
        },
        membership: { id: result.membership.id as string, role: result.membership.role },
      });
    } finally {
      await session.endSession();
    }
  },
);

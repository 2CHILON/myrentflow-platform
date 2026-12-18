import { Router } from 'express';
import { AppError } from '../../errors/app-error.js';
import { authenticate, currentUserId } from '../../middleware/authenticate.js';
import { toPublicUser, UserModel } from './user.model.js';

/** The signed-in user's own account. Memberships and homes are added later. */
export const meRouter = Router();

meRouter.use(authenticate);

meRouter.get('/', async (req, res) => {
  const user = await UserModel.findById(currentUserId(req));
  if (!user) throw AppError.unauthorized();
  res.json({ user: toPublicUser(user) });
});

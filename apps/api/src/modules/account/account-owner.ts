import { AppError } from '../../errors/app-error.js';
import { logger } from '../../lib/logger.js';
import { mailer } from '../../lib/mailer.js';
import { verifyPassword } from '../../lib/password.js';
import { UserModel } from '../users/user.model.js';

/**
 * Asks for the password again before a step that could lock the owner out: an
 * unlocked phone must not be enough. The answer is 400 and not 401, because the
 * session itself is fine.
 */
export async function confirmOwner(userId: string, password: string) {
  const user = await UserModel.findOne({ _id: userId, status: 'active' }).select('+passwordHash');
  if (!user) throw AppError.unauthorized();
  if (!(await verifyPassword(user.passwordHash, password))) {
    throw new AppError(400, 'WRONG_PASSWORD', 'The password is incorrect');
  }
  return user;
}

/** For after the change: it is already saved, so a failed email must not undo it. */
export async function sendAfterwards(to: string, subject: string, text: string) {
  try {
    await mailer.send({ to, subject, text });
  } catch (error) {
    logger.error({ err: error }, 'Account email failed');
  }
}

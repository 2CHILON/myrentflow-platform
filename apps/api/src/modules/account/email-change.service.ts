import mongoose from 'mongoose';
import { AppError } from '../../errors/app-error.js';
import { isDuplicateKey } from '../../lib/duplicate-key.js';
import { mailer } from '../../lib/mailer.js';
import { AuthCodeModel } from '../auth/auth-code.model.js';
import { CODE_TTL_MINUTES, consumeCode, issueCode } from '../auth/auth-code.service.js';
import { createSession, revokeAllSessions, type ClientInfo } from '../auth/session.service.js';
import { UserModel } from '../users/user.model.js';
import { confirmOwner, sendAfterwards } from './account-owner.js';
import type { ChangeEmailInput, ConfirmEmailInput } from './account.schemas.js';

/**
 * Step 1: emails a code to the new address. Nothing changes yet. If someone else
 * already uses the address, only they are told; the answer is the same, so that
 * nobody can find out who has an account.
 */
export async function startEmailChange(userId: string, { email, password }: ChangeEmailInput) {
  const user = await confirmOwner(userId, password);
  if (email === user.email) throw AppError.badRequest('This is already your email');

  if (await UserModel.exists({ email, emailVerified: true })) {
    await mailer.send({
      to: email,
      subject: 'Someone tried to use your email for their MyRentFlow account',
      text: 'This address already has its own account, so nothing was changed. You can ignore this email.',
    });
    return;
  }
  const code = await issueCode(user._id, 'change_email', email);
  await mailer.send({
    to: email,
    subject: 'Confirm your new MyRentFlow email',
    code,
    text: `Your code to use this address for MyRentFlow is ${code}. It expires in ${CODE_TTL_MINUTES} minutes. If you did not ask for this, you can ignore this email.`,
  });
}

/**
 * Step 2: the code proves that the new inbox is theirs. Every other device is
 * signed out, and this one continues with the new session that is returned.
 */
export async function confirmEmailChange(
  userId: string,
  { email, code }: ConfirmEmailInput,
  client: ClientInfo,
) {
  const user = await UserModel.findOne({ _id: userId, status: 'active' });
  if (!user) throw AppError.unauthorized();
  if (!(await consumeCode(user._id, 'change_email', code, email))) {
    throw new AppError(400, 'INVALID_CODE', 'The code is invalid or has expired');
  }

  const oldEmail = user.email;
  try {
    await mongoose.connection.transaction(async (session) => {
      // A signup that was never confirmed does not own the address.
      await UserModel.deleteOne({ email, emailVerified: false }, { session });
      await UserModel.updateOne(
        { _id: user._id },
        // One second back, because access tokens are dated in whole seconds and the
        // new one below must count as later.
        { email, passwordChangedAt: new Date(Date.now() - 1000) },
        { session },
      );
    });
  } catch (error) {
    if (isDuplicateKey(error)) throw AppError.conflict('This email can no longer be used');
    throw error;
  }
  // A password reset code in the old inbox must not work any more either.
  await AuthCodeModel.deleteMany({ userId: user._id });
  await revokeAllSessions(user._id);

  await sendAfterwards(
    oldEmail,
    'Your MyRentFlow email was changed',
    'Your account now uses another email address, and you can no longer log in with this one. If this was not you, contact support immediately.',
  );
  return createSession(user._id, client);
}

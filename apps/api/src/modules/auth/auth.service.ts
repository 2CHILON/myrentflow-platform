import { AppError } from '../../errors/app-error.js';
import { mailer } from '../../lib/mailer.js';
import { hashPassword } from '../../lib/password.js';
import { sameAnswer } from '../../lib/same-answer.js';
import { sendAfterwards } from '../account/account-owner.js';
import { UserModel } from '../users/user.model.js';
import { CODE_TTL_MINUTES, consumeCode, issueCode } from './auth-code.service.js';
import { revokeAllSessions } from './session.service.js';
import type { ResetPasswordInput, SignupInput, VerifyEmailInput } from './auth.schemas.js';

/**
 * Account flows: signup, email confirmation and password reset.
 *
 * Several functions deliberately return nothing and behave the same whether or
 * not the email is registered. This prevents "account enumeration": an attacker
 * must not be able to learn who uses MyRentFlow by trying email addresses.
 */

const invalidCode = () => new AppError(400, 'INVALID_CODE', 'The code is invalid or has expired');

async function sendVerificationCode(to: string) {
  const user = await UserModel.findOne({ email: to });
  if (!user) return;
  const code = await issueCode(user._id, 'verify_email');
  await mailer.send({
    to,
    subject: 'Confirm your MyRentFlow email',
    code,
    text: `Your confirmation code is ${code}. It expires in ${CODE_TTL_MINUTES} minutes.`,
  });
}

export async function signup(input: SignupInput): Promise<void> {
  const existing = await UserModel.findOne({ email: input.email });

  if (existing?.emailVerified) {
    // Tell the real owner, by email, instead of telling the requester.
    await mailer.send({
      to: input.email,
      subject: 'Someone tried to create a MyRentFlow account with your email',
      text: 'You already have an account. If this was you, log in or reset your password.',
    });
    return;
  }

  const passwordHash = await hashPassword(input.password);

  if (existing) {
    // Unconfirmed account: whoever proves they own the inbox wins. Replacing the
    // details stops someone "squatting" an email they do not own.
    existing.set({ passwordHash, name: input.name, phone: input.phone });
    await existing.save();
  } else {
    try {
      await UserModel.create({
        email: input.email,
        name: input.name,
        phone: input.phone,
        passwordHash,
      });
    } catch (error) {
      // Two signups for the same email at the same moment: the unique index
      // rejected the second one, which is fine.
      if ((error as { code?: number }).code !== 11000) throw error;
    }
  }

  await sendVerificationCode(input.email);
}

export async function resendVerification(email: string): Promise<void> {
  await sameAnswer(async () => {
    const user = await UserModel.findOne({ email });
    if (!user || user.emailVerified) return;
    await sendVerificationCode(email);
  });
}

export async function verifyEmail({ email, code }: VerifyEmailInput): Promise<void> {
  const user = await UserModel.findOne({ email });
  if (!user || user.emailVerified) throw invalidCode();

  if (!(await consumeCode(user._id, 'verify_email', code))) throw invalidCode();

  user.emailVerified = true;
  await user.save();
}

export async function forgotPassword(email: string): Promise<void> {
  await sameAnswer(async () => {
    const user = await UserModel.findOne({ email, status: 'active' });
    if (!user?.emailVerified) return;

    const code = await issueCode(user._id, 'reset_password');
    await mailer.send({
      to: email,
      subject: 'Reset your MyRentFlow password',
      code,
      text: `Your password reset code is ${code}. It expires in ${CODE_TTL_MINUTES} minutes. If you did not ask for this, you can ignore this email.`,
    });
  });
}

export async function resetPassword({ email, code, newPassword }: ResetPasswordInput) {
  const user = await UserModel.findOne({ email, status: 'active' });
  if (!user?.emailVerified) throw invalidCode();

  if (!(await consumeCode(user._id, 'reset_password', code))) throw invalidCode();

  user.passwordHash = await hashPassword(newPassword);
  user.passwordChangedAt = new Date(); // access tokens issued before this are rejected
  await user.save();
  await revokeAllSessions(user._id); // and every refresh token stops working

  await sendAfterwards(
    email,
    'Your MyRentFlow password was changed',
    'Your password was just changed. If this was not you, reset it immediately and contact support.',
  );
}

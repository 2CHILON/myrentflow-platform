import { AppError } from '../../errors/app-error.js';
import { mailer } from '../../lib/mailer.js';
import { burnPasswordCheck, verifyPassword } from '../../lib/password.js';
import { UserModel } from '../users/user.model.js';
import { CODE_TTL_MINUTES, consumeCode, issueCode } from './auth-code.service.js';
import type { LoginInput, MfaVerifyInput } from './auth.schemas.js';
import { createSession, type ClientInfo, type Session } from './session.service.js';
import { signMfaTicket, verifyMfaTicket } from './tokens.js';

export type LoginResult =
  { mfaRequired: true; mfaTicket: string } | ({ mfaRequired: false } & Session);

const invalidCredentials = () =>
  new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');

/**
 * Step 1 of login: check the password. With MFA on (the default), this only
 * emails a code and returns a short-lived MFA ticket; no session exists yet.
 */
export async function login(
  { email, password }: LoginInput,
  client: ClientInfo,
): Promise<LoginResult> {
  const user = await UserModel.findOne({ email, status: 'active' }).select('+passwordHash');

  if (!user) {
    await burnPasswordCheck(password); // same response time as a wrong password
    throw invalidCredentials();
  }
  if (!(await verifyPassword(user.passwordHash, password))) throw invalidCredentials();

  // Only reachable with the right password, so this reveals nothing to a stranger.
  if (!user.emailVerified) {
    throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Please confirm your email before logging in');
  }

  if (!user.mfaEnabled) return { mfaRequired: false, ...(await createSession(user._id, client)) };

  const code = await issueCode(user._id, 'mfa');
  await mailer.send({
    to: user.email,
    subject: 'Your MyRentFlow login code',
    code,
    text: `Your login code is ${code}. It expires in ${CODE_TTL_MINUTES} minutes. If you did not try to log in, change your password.`,
  });

  return { mfaRequired: true, mfaTicket: await signMfaTicket(user.id as string) };
}

/** Step 2 of login: exchange the MFA ticket and emailed code for a session. */
export async function verifyMfa(
  { mfaTicket, code }: MfaVerifyInput,
  client: ClientInfo,
): Promise<Session> {
  const { userId } = await verifyMfaTicket(mfaTicket);
  const user = await UserModel.findOne({ _id: userId, status: 'active' });
  if (!user) throw AppError.unauthorized('Invalid token');

  if (!(await consumeCode(user._id, 'mfa', code))) {
    throw new AppError(400, 'INVALID_CODE', 'The code is invalid or has expired');
  }

  return createSession(user._id, client);
}

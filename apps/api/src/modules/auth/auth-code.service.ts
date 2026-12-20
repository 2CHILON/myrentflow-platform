import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import type { Types } from 'mongoose';
import { AuthCodeModel, type CodePurpose } from './auth-code.model.js';

export const CODE_TTL_MINUTES = 10;
export const MAX_CODE_ATTEMPTS = 5;

function hashCode(
  userId: Types.ObjectId,
  purpose: CodePurpose,
  code: string,
  subject: string,
): string {
  // Mixing in the user and purpose means the same 6 digits hash differently
  // for every user and every kind of code.
  return createHash('sha256')
    .update(`${userId.toString()}:${purpose}:${code}:${subject}`)
    .digest('hex');
}

/**
 * Creates a fresh 6-digit code and returns it in plain text so it can be emailed.
 * Any earlier code for the same purpose stops working. With a `subject`, such as
 * a new email address, the code only works for exactly that.
 */
export async function issueCode(
  userId: Types.ObjectId,
  purpose: CodePurpose,
  subject = '',
): Promise<string> {
  const code = randomInt(0, 1_000_000).toString().padStart(6, '0'); // crypto-secure random

  await AuthCodeModel.deleteMany({ userId, purpose });
  await AuthCodeModel.create({
    userId,
    purpose,
    codeHash: hashCode(userId, purpose, code, subject),
    expiresAt: new Date(Date.now() + CODE_TTL_MINUTES * 60_000),
  });

  return code;
}

/**
 * Checks a code and consumes it on success. After MAX_CODE_ATTEMPTS wrong tries
 * the code is destroyed, so guessing all one million combinations is impossible.
 */
export async function consumeCode(
  userId: Types.ObjectId,
  purpose: CodePurpose,
  code: string,
  subject = '',
): Promise<boolean> {
  const record = await AuthCodeModel.findOne({ userId, purpose, expiresAt: { $gt: new Date() } });
  if (!record) return false;

  const expected = Buffer.from(record.codeHash, 'hex');
  const actual = Buffer.from(hashCode(userId, purpose, code, subject), 'hex');

  // timingSafeEqual takes the same time whether the first or last byte differs,
  // so response timing reveals nothing about the code.
  if (timingSafeEqual(expected, actual)) {
    await record.deleteOne();
    return true;
  }

  record.attempts += 1;
  if (record.attempts >= MAX_CODE_ATTEMPTS) await record.deleteOne();
  else await record.save();
  return false;
}

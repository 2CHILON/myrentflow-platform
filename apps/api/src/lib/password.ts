import argon2 from 'argon2';

/**
 * Passwords are hashed with Argon2id, the algorithm OWASP recommends first.
 * It is deliberately slow and memory-hungry, so guessing passwords from a
 * stolen database is expensive. The hash string stores its own salt and
 * parameters, so nothing else needs to be saved.
 */
const OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456, // 19 MiB, OWASP minimum for Argon2id
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, OPTIONS);
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false; // malformed hash: treat as a failed match, never as a crash
  }
}

/**
 * A real hash of a random value, used to spend the same time checking a password
 * when the email is not registered. Without it, "unknown email" would answer
 * faster than "wrong password" and reveal which emails have accounts.
 */
let dummyHash: Promise<string> | undefined;
export async function burnPasswordCheck(plain: string): Promise<void> {
  dummyHash ??= hashPassword(crypto.randomUUID());
  await verifyPassword(await dummyHash, plain);
}

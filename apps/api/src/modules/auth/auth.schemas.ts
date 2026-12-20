import { z } from 'zod';

// Trim and lowercase first, then validate, so ' Amina@Example.com' is accepted as 'amina@example.com'.
export const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Enter a valid email address'));

/**
 * Length matters more than complexity rules (NIST SP 800-63B), so we ask for at
 * least 10 characters and allow long passphrases. 128 caps the hashing cost.
 */
const password = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password must be at most 128 characters');

export const code = z.string().regex(/^\d{6}$/, 'Code must be 6 digits');

export const signupSchema = z.object({
  email,
  password,
  name: z.string().trim().min(1, 'Name is required').max(120),
  phone: z.string().trim().max(20).optional(),
});

export const verifyEmailSchema = z.object({ email, code });

export const emailOnlySchema = z.object({ email });

export const resetPasswordSchema = z.object({ email, code, newPassword: password });

// Login only checks the password is non-empty: length rules apply when it is set,
// and telling an attacker "too short" would help them.
export const loginSchema = z.object({ email, password: z.string().min(1).max(128) });

export const mfaVerifySchema = z.object({ mfaTicket: z.string().min(1).max(2000), code });

export type LoginInput = z.infer<typeof loginSchema>;
export type MfaVerifyInput = z.infer<typeof mfaVerifySchema>;
export type SignupInput = z.infer<typeof signupSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

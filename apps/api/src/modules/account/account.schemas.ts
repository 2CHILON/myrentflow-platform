import { z } from 'zod';
import { code, email } from '../auth/auth.schemas.js';

/** Like at login, the password is only checked for being there. */
const password = z.string().min(1, 'Enter your password').max(128);

export const changeEmailSchema = z.strictObject({ email, password });
export const confirmEmailSchema = z.strictObject({ email, code });
export const startDeletionSchema = z.strictObject({ password });
export const confirmDeletionSchema = z.strictObject({ code });

export type ChangeEmailInput = z.infer<typeof changeEmailSchema>;
export type ConfirmEmailInput = z.infer<typeof confirmEmailSchema>;

import { z } from 'zod';

/**
 * All configuration comes from environment variables and is validated once at startup.
 * If anything is missing or malformed the process exits immediately with a clear message,
 * instead of failing later in some unrelated place.
 */
/** A blank line in .env means "not set". */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),
  MONGODB_URI: z.string().startsWith('mongodb', 'MONGODB_URI must be a MongoDB connection string'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  /** Signs access tokens. Long and random; generate one with the command in docs/guides/local-setup.md. */
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  /** Safaricom's test account; M-Pesa stays switched off while these are blank. */
  MPESA_SANDBOX_CONSUMER_KEY: optional(z.string()),
  MPESA_SANDBOX_CONSUMER_SECRET: optional(z.string()),
  MPESA_SANDBOX_PASSKEY: optional(z.string()),
  MPESA_SANDBOX_SHORTCODE: z.string().regex(/^\d+$/).default('174379'),
  /** Public https address of this API, without a final slash; Safaricom sends confirmations there. */
  MPESA_CALLBACK_BASE_URL: optional(
    z.string().regex(/^https:\/\/.*[^/]$/, 'must start with https:// and not end with /'),
  ),
  /** Encrypts landlords' M-Pesa keys. Losing it means every landlord must enter them again. */
  PAYMENT_KEYS_SECRET: optional(
    z
      .string()
      .refine(
        (value) => Buffer.from(value, 'base64').length === 32,
        'must be 32 random bytes in base64',
      ),
  ),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return result.data;
}

export const env = loadEnv();

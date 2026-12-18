import { pino } from 'pino';
import { env } from '../config/env.js';

/**
 * Structured JSON logger. In production every log line is a JSON object, which
 * CloudWatch can search and filter. In development the output is prettified.
 * Secrets are redacted so they never end up in logs.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      '*.password',
      '*.token',
    ],
    censor: '[REDACTED]',
  },
  ...(env.NODE_ENV === 'development' && {
    transport: { target: 'pino-pretty', options: { colorize: true } },
  }),
});

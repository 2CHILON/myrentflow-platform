import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';

/**
 * Validates `req.body` against a Zod schema before the route handler runs.
 * On success the body is replaced by the parsed value (trimmed, lowercased,
 * unknown fields removed); on failure the ZodError goes to the error handler,
 * which answers 400 with the list of problems.
 */
export function validateBody(schema: ZodType): RequestHandler {
  return (req, _res, next) => {
    req.body = schema.parse(req.body);
    next();
  };
}

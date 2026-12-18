import type { Request, RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { AppError } from '../errors/app-error.js';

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

/** A route parameter such as `:propertyId`, guaranteed to be a single string. */
export function pathParam(req: Request, name: string): string {
  const value: unknown = req.params[name];
  if (typeof value !== 'string' || value.length === 0) {
    throw AppError.badRequest(`Missing path parameter: ${name}`);
  }
  return value;
}

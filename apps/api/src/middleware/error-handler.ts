import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../errors/app-error.js';

export interface ErrorBody {
  error: { code: string; message: string; details?: unknown };
}

/** Any request that reached the end of the router without a match. */
export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(AppError.notFound(`Route ${req.method} ${req.path} not found`));
};

/**
 * The single place where errors become HTTP responses. Express recognises an error
 * handler by its four arguments, so `_next` must stay even though it is unused.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let error: AppError;

  if (err instanceof AppError) {
    error = err;
  } else if (err instanceof ZodError) {
    error = AppError.badRequest('Validation failed', err.issues);
  } else if (err instanceof SyntaxError && 'body' in err) {
    error = AppError.badRequest('Malformed JSON body');
  } else {
    // Unexpected: log everything, reveal nothing.
    req.log.error({ err }, 'Unhandled error');
    error = new AppError(500, 'INTERNAL_ERROR', 'Something went wrong');
  }

  const body: ErrorBody = { error: { code: error.code, message: error.message } };
  if (error.details !== undefined) body.error.details = error.details;

  res.status(error.statusCode).json(body);
};

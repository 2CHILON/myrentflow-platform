/**
 * An error we expect and know how to describe to the client (bad input, not found,
 * forbidden...). Anything that is NOT an AppError is treated as a bug: it is logged
 * in full, and the client only sees a generic 500 message.
 */
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }

  static badRequest(message = 'Bad request', details?: unknown) {
    return new AppError(400, 'BAD_REQUEST', message, details);
  }

  static unauthorized(message = 'Authentication required') {
    return new AppError(401, 'UNAUTHORIZED', message);
  }

  static forbidden(message = 'You do not have permission to do this') {
    return new AppError(403, 'FORBIDDEN', message);
  }

  /** Also used for records outside the user's scope, so their existence is not revealed. */
  static notFound(message = 'Not found') {
    return new AppError(404, 'NOT_FOUND', message);
  }

  static conflict(message = 'Conflict') {
    return new AppError(409, 'CONFLICT', message);
  }
}

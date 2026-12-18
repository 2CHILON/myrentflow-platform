// Adds our own fields to Express's Request type ("declaration merging"),
// so `req.auth` is known to TypeScript in every route.
declare global {
  namespace Express {
    interface Request {
      /** Set by the `authenticate` middleware once the access token is verified. */
      auth?: { userId: string };
    }
  }
}

export {};

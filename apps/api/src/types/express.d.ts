import type { Scope } from '../modules/access/scope.js';

// Adds our own fields to Express's Request type ("declaration merging"),
// so `req.auth` and `req.scope` are known to TypeScript in every route.
declare global {
  namespace Express {
    interface Request {
      /** Set by the `authenticate` middleware once the access token is verified. */
      auth?: { userId: string };
      /** Set by `requirePermission`: the organization, properties or tenancy in reach. */
      scope?: Scope;
    }
  }
}

export {};

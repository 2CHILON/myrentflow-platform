import { hasPermission, type Permission } from '@myrentflow/shared';
import type { Request, RequestHandler } from 'express';
import { AppError } from '../errors/app-error.js';
import { MEMBERSHIP_HEADER, resolveScope, type Scope } from '../modules/access/scope.js';
import { currentUserId } from './authenticate.js';

/**
 * Allows the request only if the user's active membership has `permission`.
 * Must run after `authenticate`. Also attaches the resolved scope to the
 * request, so the route can only query data inside it.
 *
 *   router.post('/repairs/:id/approve', authenticate, requirePermission('repair:approve'), ...)
 */
export function requirePermission(permission: Permission): RequestHandler {
  return async (req, _res, next) => {
    const scope = await resolveScope(currentUserId(req), req.get(MEMBERSHIP_HEADER));
    if (!hasPermission(scope.role, permission)) throw AppError.forbidden();
    req.scope = scope;
    next();
  };
}

/** The scope attached by `requirePermission`. */
export function currentScope(req: Request): Scope {
  if (!req.scope) throw AppError.forbidden();
  return req.scope;
}

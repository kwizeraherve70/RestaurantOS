import type { RequestHandler } from 'express';

import type { Role } from '@resto/shared';

import { AppError } from '@/lib/app-error';

/** Allows the request only for the listed roles. Mount after `requireAuth`. */
export function requireRole(...roles: [Role, ...Role[]]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(AppError.unauthenticated());
    if (!roles.includes(req.user.role)) return next(AppError.forbidden());
    next();
  };
}

import type { RequestHandler } from 'express';

import { AppError } from '@/lib/app-error';
import { SESSION_COOKIE } from '@/modules/auth/auth.cookie';
import type { AuthService } from '@/modules/auth/auth.service';

function readToken(cookies: unknown, authorization: string | undefined): string | null {
  if (authorization?.startsWith('Bearer ')) return authorization.slice('Bearer '.length);
  if (typeof cookies === 'object' && cookies !== null && SESSION_COOKIE in cookies) {
    const value = (cookies as Record<string, unknown>)[SESSION_COOKIE];
    return typeof value === 'string' && value.length > 0 ? value : null;
  }
  return null;
}

/** Resolves the staff session (cookie or Bearer token) into `req.user`, or responds 401. */
export function requireAuth(authService: AuthService): RequestHandler {
  return async (req, _res, next) => {
    const token = readToken(req.cookies, req.headers.authorization);
    if (!token) return next(AppError.unauthenticated());
    try {
      req.user = await authService.verifySession(token);
      next();
    } catch (error) {
      next(error);
    }
  };
}

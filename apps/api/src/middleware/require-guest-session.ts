import type { RequestHandler } from 'express';

import { AppError } from '@/lib/app-error';
import { GUEST_COOKIE } from '@/modules/auth/auth.cookie';
import type { AuthService } from '@/modules/auth/auth.service';
import type { TablesService } from '@/modules/tables/tables.service';

/**
 * Resolves the guest cookie into `req.guest`, or responds 401. The session must still be open
 * and its table active, so closing a session or deactivating a table cuts guests off at once.
 */
export function requireGuestSession(
  authService: Pick<AuthService, 'verifyGuestToken'>,
  tablesService: Pick<TablesService, 'resolveGuestSession'>,
): RequestHandler {
  return async (req, _res, next) => {
    const cookies: unknown = req.cookies;
    const token =
      typeof cookies === 'object' && cookies !== null
        ? (cookies as Record<string, unknown>)[GUEST_COOKIE]
        : undefined;
    if (typeof token !== 'string' || token.length === 0) {
      return next(AppError.unauthenticated('Scan the table code to start'));
    }
    try {
      const claims = await authService.verifyGuestToken(token);
      req.guest = await tablesService.resolveGuestSession(claims);
      next();
    } catch (error) {
      next(error);
    }
  };
}

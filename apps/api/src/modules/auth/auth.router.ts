import { Router } from 'express';

import { loginRequestSchema } from '@resto/shared';
import type { AuthSessionResponse } from '@resto/shared';

import { AppError } from '@/lib/app-error';
import { createRateLimit } from '@/middleware/rate-limit';
import { requireAuth } from '@/middleware/require-auth';

import { SESSION_COOKIE, sessionCookieOptions } from './auth.cookie';
import type { AuthService } from './auth.service';

export interface AuthRouterOptions {
  authService: AuthService;
  cookieSecure: boolean;
  loginRateLimit?: { windowMs: number; limit: number };
}

export function createAuthRouter(options: AuthRouterOptions): Router {
  const { authService, cookieSecure } = options;
  const router = Router();
  const loginLimiter = createRateLimit(
    options.loginRateLimit ?? { windowMs: 15 * 60 * 1000, limit: 10 },
  );

  router.post('/login', loginLimiter, async (req, res) => {
    const input = loginRequestSchema.parse(req.body);
    const result = await authService.login(input);
    res.cookie(
      SESSION_COOKIE,
      result.token,
      sessionCookieOptions(cookieSecure, result.expiresInSeconds * 1000),
    );
    const body: AuthSessionResponse = { user: result.user };
    res.json(body);
  });

  router.post('/logout', (_req, res) => {
    const { maxAge: _maxAge, ...clearOptions } = sessionCookieOptions(cookieSecure, 0);
    res.clearCookie(SESSION_COOKIE, clearOptions);
    res.status(204).end();
  });

  router.get('/me', requireAuth(authService), (req, res) => {
    if (!req.user) throw AppError.unauthenticated();
    const body: AuthSessionResponse = { user: req.user };
    res.json(body);
  });

  return router;
}

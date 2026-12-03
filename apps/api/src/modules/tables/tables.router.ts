import { Router } from 'express';
import type { Request, RequestHandler } from 'express';
import { z } from 'zod';

import { createTableInputSchema, qrTokenSchema, updateTableInputSchema } from '@resto/shared';
import type {
  GuestSessionResponse,
  ManagedTable,
  ManagedTableListResponse,
  StaffTableListResponse,
} from '@resto/shared';

import { AppError } from '@/lib/app-error';
import { createRateLimit } from '@/middleware/rate-limit';
import { requireAuth } from '@/middleware/require-auth';
import { requireGuestSession } from '@/middleware/require-guest-session';
import { requireRole } from '@/middleware/require-role';
import { GUEST_COOKIE, sessionCookieOptions } from '@/modules/auth/auth.cookie';
import type { AuthService } from '@/modules/auth/auth.service';

import type { TablesService } from './tables.service';

export interface TablesRouterOptions {
  tablesService: TablesService;
  authService: AuthService;
  cookieSecure: boolean;
  guestRateLimit?: { windowMs: number; limit: number };
}

const idParamsSchema = z.object({ id: z.string().min(1).max(64) });
const tokenParamsSchema = z.object({ qrToken: qrTokenSchema });

function actorId(req: Request): string {
  if (!req.user) throw AppError.unauthenticated();
  return req.user.id;
}

/**
 * Access:
 * - `GET /` — waiter, manager, owner (no QR tokens).
 * - `POST /:id/close-session` — waiter, manager, owner.
 * - `GET /manage` and changes to tables — manager, owner.
 * - `/by-token/:qrToken` — public, rate-limited; `GET /guest/session` — guest cookie.
 */
export function createTablesRouter(options: TablesRouterOptions): Router {
  const { tablesService, authService, cookieSecure } = options;
  const router = Router();
  const authenticated = requireAuth(authService);
  const floorStaff: RequestHandler[] = [authenticated, requireRole('waiter', 'manager', 'owner')];
  const manager: RequestHandler[] = [authenticated, requireRole('manager', 'owner')];
  // QR tokens are 144-bit random, so this only bounds abuse, it is not what keeps them secret.
  const guestLimiter = createRateLimit(options.guestRateLimit ?? { windowMs: 60_000, limit: 60 });

  // ─── Guests ─────────────────────────────────────────────────────────────

  router.get('/by-token/:qrToken', guestLimiter, async (req, res) => {
    const { qrToken } = tokenParamsSchema.parse(req.params);
    res.json(await tablesService.getGuestTable(qrToken));
  });

  router.post('/by-token/:qrToken/session', guestLimiter, async (req, res) => {
    const { qrToken } = tokenParamsSchema.parse(req.params);
    const result = await tablesService.joinSession(qrToken);
    const { token, expiresInSeconds } = await authService.issueGuestToken({
      tableSessionId: result.session.id,
      tableId: result.table.id,
    });
    res.cookie(GUEST_COOKIE, token, sessionCookieOptions(cookieSecure, expiresInSeconds * 1000));
    const body: GuestSessionResponse = result;
    res.json(body);
  });

  router.get('/guest/session', requireGuestSession(authService, tablesService), (req, res) => {
    if (!req.guest) throw AppError.unauthenticated();
    const body: GuestSessionResponse = req.guest;
    res.json(body);
  });

  // ─── Staff ──────────────────────────────────────────────────────────────

  router.get('/', ...floorStaff, async (_req, res) => {
    const body: StaffTableListResponse = { tables: await tablesService.listForStaff() };
    res.json(body);
  });

  router.post('/:id/close-session', ...floorStaff, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    await tablesService.closeSession(id);
    res.status(204).end();
  });

  router.get('/manage', ...manager, async (_req, res) => {
    const body: ManagedTableListResponse = { tables: await tablesService.listManaged() };
    res.json(body);
  });

  router.post('/', ...manager, async (req, res) => {
    const input = createTableInputSchema.parse(req.body);
    const body: ManagedTable = await tablesService.create(input);
    res.status(201).json(body);
  });

  router.patch('/:id', ...manager, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = updateTableInputSchema.parse(req.body);
    const body: ManagedTable = await tablesService.update(id, input);
    res.json(body);
  });

  router.post('/:id/rotate-qr', ...manager, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const body: ManagedTable = await tablesService.rotateQrToken(id, actorId(req));
    res.json(body);
  });

  router.delete('/:id', ...manager, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    await tablesService.delete(id);
    res.status(204).end();
  });

  return router;
}

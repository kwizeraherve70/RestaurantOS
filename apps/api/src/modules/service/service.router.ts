import { Router } from 'express';
import type { Request, RequestHandler } from 'express';
import { z } from 'zod';

import { createAssistanceRequestInputSchema } from '@resto/shared';
import type {
  AssistanceRequest,
  AssistanceRequestListResponse,
  GuestSessionResponse,
  StaffUser,
} from '@resto/shared';

import { AppError } from '@/lib/app-error';
import { createRateLimit } from '@/middleware/rate-limit';
import { requireAuth } from '@/middleware/require-auth';
import { requireGuestSession } from '@/middleware/require-guest-session';
import { requireRole } from '@/middleware/require-role';
import type { AuthService } from '@/modules/auth/auth.service';
import type { TablesService } from '@/modules/tables/tables.service';

import type { ServiceService } from './service.service';

export interface ServiceRouterOptions {
  serviceService: ServiceService;
  authService: AuthService;
  tablesService: TablesService;
  assistanceRateLimit?: { windowMs: number; limit: number };
}

const idParamsSchema = z.object({ id: z.string().min(1).max(64) });

function guestOf(req: Request): GuestSessionResponse {
  if (!req.guest) throw AppError.unauthenticated();
  return req.guest;
}

function staffOf(req: Request): StaffUser {
  if (!req.user) throw AppError.unauthenticated();
  return req.user;
}

/**
 * Access:
 * - `/guest/requests` — the guest's own table session (guest cookie).
 * - `/requests` — waiter, manager, owner.
 */
export function createServiceRouter(options: ServiceRouterOptions): Router {
  const { serviceService, authService, tablesService } = options;
  const router = Router();
  const guest = requireGuestSession(authService, tablesService);
  const floorStaff: RequestHandler[] = [
    requireAuth(authService),
    requireRole('waiter', 'manager', 'owner'),
  ];
  const createLimiter = createRateLimit(
    options.assistanceRateLimit ?? { windowMs: 60_000, limit: 30 },
  );

  router.post('/guest/requests', createLimiter, guest, async (req, res) => {
    const input = createAssistanceRequestInputSchema.parse(req.body);
    const { request, created } = await serviceService.createForGuest(guestOf(req), input);
    const body: AssistanceRequest = request;
    res.status(created ? 201 : 200).json(body);
  });

  router.get('/guest/requests', guest, async (req, res) => {
    const body: AssistanceRequestListResponse = {
      requests: await serviceService.listForSession(guestOf(req).session.id),
    };
    res.json(body);
  });

  router.get('/requests', ...floorStaff, async (_req, res) => {
    const body: AssistanceRequestListResponse = { requests: await serviceService.listActive() };
    res.json(body);
  });

  router.post('/requests/:id/acknowledge', ...floorStaff, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const body: AssistanceRequest = await serviceService.acknowledge(id, staffOf(req));
    res.json(body);
  });

  router.post('/requests/:id/resolve', ...floorStaff, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const body: AssistanceRequest = await serviceService.resolve(id, staffOf(req));
    res.json(body);
  });

  return router;
}

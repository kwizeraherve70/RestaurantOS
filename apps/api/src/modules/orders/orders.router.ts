import { Router } from 'express';
import type { Request, RequestHandler } from 'express';
import { z } from 'zod';

import {
  changeOrderStatusInputSchema,
  guestCancelOrderInputSchema,
  listOrdersQuerySchema,
  orderHistoryQuerySchema,
  placeOrderInputSchema,
} from '@resto/shared';
import type {
  GuestSessionResponse,
  Order,
  OrderHistoryResponse,
  OrderListResponse,
  StaffUser,
} from '@resto/shared';

import { AppError } from '@/lib/app-error';
import { createRateLimit } from '@/middleware/rate-limit';
import { requireAuth } from '@/middleware/require-auth';
import { requireGuestSession } from '@/middleware/require-guest-session';
import { requireRole } from '@/middleware/require-role';
import type { AuthService } from '@/modules/auth/auth.service';
import type { TablesService } from '@/modules/tables/tables.service';

import type { OrdersService } from './orders.service';

export interface OrdersRouterOptions {
  ordersService: OrdersService;
  authService: AuthService;
  tablesService: TablesService;
  placeOrderRateLimit?: { windowMs: number; limit: number };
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
 * - `/guest/*` — the guest's own table session (guest cookie).
 * - `GET /history` — manager, owner.
 * - `GET /`, `GET /:id`, `POST /:id/status` — all staff; which status changes each role may
 *   make is decided by the orders state machine, not here.
 */
export function createOrdersRouter(options: OrdersRouterOptions): Router {
  const { ordersService, authService, tablesService } = options;
  const router = Router();
  const guest = requireGuestSession(authService, tablesService);
  const staff: RequestHandler[] = [
    requireAuth(authService),
    requireRole('kitchen', 'waiter', 'manager', 'owner'),
  ];
  // Per IP; guests on restaurant Wi-Fi share one, so this is deliberately generous.
  const placeLimiter = createRateLimit(
    options.placeOrderRateLimit ?? { windowMs: 60_000, limit: 30 },
  );

  // ─── Guests ─────────────────────────────────────────────────────────────

  router.post('/guest', placeLimiter, guest, async (req, res) => {
    const input = placeOrderInputSchema.parse(req.body);
    const { order, created } = await ordersService.placeOrder(guestOf(req), input);
    const body: Order = order;
    res.status(created ? 201 : 200).json(body);
  });

  router.get('/guest', guest, async (req, res) => {
    const body: OrderListResponse = {
      orders: await ordersService.listForSession(guestOf(req).session.id),
    };
    res.json(body);
  });

  router.get('/guest/:id', guest, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const body: Order = await ordersService.getForSession(guestOf(req).session.id, id);
    res.json(body);
  });

  router.post('/guest/:id/cancel', guest, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const { reason } = guestCancelOrderInputSchema.parse(req.body ?? {});
    const body: Order = await ordersService.changeStatus(
      id,
      { status: 'CANCELLED', reason },
      { kind: 'guest', tableSessionId: guestOf(req).session.id },
    );
    res.json(body);
  });

  // ─── Staff ──────────────────────────────────────────────────────────────

  router.get('/', ...staff, async (req, res) => {
    const query = listOrdersQuerySchema.parse(req.query);
    const body: OrderListResponse = { orders: await ordersService.list(query) };
    res.json(body);
  });

  // Before `/:id`. Past orders and their totals are for managers only.
  router.get(
    '/history',
    requireAuth(authService),
    requireRole('manager', 'owner'),
    async (req, res) => {
      const query = orderHistoryQuerySchema.parse(req.query);
      const body: OrderHistoryResponse = await ordersService.history(query);
      res.json(body);
    },
  );

  router.get('/:id', ...staff, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const body: Order = await ordersService.get(id);
    res.json(body);
  });

  router.post('/:id/status', ...staff, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = changeOrderStatusInputSchema.parse(req.body);
    const body: Order = await ordersService.changeStatus(id, input, {
      kind: 'staff',
      user: staffOf(req),
    });
    res.json(body);
  });

  return router;
}

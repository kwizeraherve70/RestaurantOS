import express, { Router } from 'express';
import type { Request, RequestHandler } from 'express';
import { z } from 'zod';

import {
  listPaymentsQuerySchema,
  paymentReasonInputSchema,
  recordPaymentInputSchema,
  startCheckoutInputSchema,
} from '@resto/shared';
import type {
  GuestCheckoutResponse,
  GuestPayment,
  GuestSessionResponse,
  OrderPaymentsResponse,
  Payment,
  PaymentListResponse,
  ReconciliationResponse,
  StaffUser,
} from '@resto/shared';

import { AppError } from '@/lib/app-error';
import { createRateLimit } from '@/middleware/rate-limit';
import { requireAuth } from '@/middleware/require-auth';
import { requireGuestSession } from '@/middleware/require-guest-session';
import { requireRole } from '@/middleware/require-role';
import type { AuthService } from '@/modules/auth/auth.service';
import type { TablesService } from '@/modules/tables/tables.service';

import type { PaymentsService } from './payments.service';

export interface PaymentsRouterOptions {
  paymentsService: PaymentsService;
  authService: AuthService;
  tablesService: TablesService;
  checkoutRateLimit?: { windowMs: number; limit: number };
}

const idParamsSchema = z.object({ id: z.string().min(1).max(64) });
const orderParamsSchema = z.object({ orderId: z.string().min(1).max(64) });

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
 * - `/orders/:orderId` — waiter, manager, owner (see and record payments at the table).
 * - everything else — manager, owner.
 */
export function createPaymentsRouter(options: PaymentsRouterOptions): Router {
  const { paymentsService, authService, tablesService } = options;
  const router = Router();
  const guest = requireGuestSession(authService, tablesService);
  const floorStaff: RequestHandler[] = [
    requireAuth(authService),
    requireRole('waiter', 'manager', 'owner'),
  ];
  const managers: RequestHandler[] = [requireAuth(authService), requireRole('manager', 'owner')];
  const checkoutLimiter = createRateLimit(
    options.checkoutRateLimit ?? { windowMs: 60_000, limit: 20 },
  );
  // The orders page polls a pending payment every few seconds after the redirect back.
  const statusLimiter = createRateLimit({ windowMs: 60_000, limit: 60 });

  // ─── Guests ─────────────────────────────────────────────────────────────

  router.post('/guest/checkout', checkoutLimiter, guest, async (req, res) => {
    const input = startCheckoutInputSchema.parse(req.body);
    const body: GuestCheckoutResponse = await paymentsService.startGuestCheckout(
      guestOf(req),
      input,
    );
    res.status(201).json(body);
  });

  router.get('/guest/:id', statusLimiter, guest, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const body: GuestPayment = await paymentsService.refreshGuestPayment(guestOf(req), id);
    res.json(body);
  });

  // ─── Floor staff ────────────────────────────────────────────────────────

  router.get('/orders/:orderId', ...floorStaff, async (req, res) => {
    const { orderId } = orderParamsSchema.parse(req.params);
    const body: OrderPaymentsResponse = {
      payments: await paymentsService.listForOrder(orderId),
    };
    res.json(body);
  });

  router.post('/orders/:orderId', ...floorStaff, async (req, res) => {
    const { orderId } = orderParamsSchema.parse(req.params);
    const input = recordPaymentInputSchema.parse(req.body);
    const body: Payment = await paymentsService.recordPayment(staffOf(req), orderId, input);
    res.status(201).json(body);
  });

  // ─── Managers ───────────────────────────────────────────────────────────

  router.get('/', ...managers, async (req, res) => {
    const query = listPaymentsQuerySchema.parse(req.query);
    const body: PaymentListResponse = await paymentsService.list(query);
    res.json(body);
  });

  router.get('/reconciliation', ...managers, async (_req, res) => {
    const body: ReconciliationResponse = await paymentsService.reconciliation();
    res.json(body);
  });

  router.post('/:id/sync', ...managers, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const body: Payment = await paymentsService.sync(id);
    res.json(body);
  });

  router.post('/:id/void', ...managers, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = paymentReasonInputSchema.parse(req.body);
    const body: Payment = await paymentsService.voidPayment(staffOf(req), id, input);
    res.json(body);
  });

  router.post('/:id/refund', ...managers, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = paymentReasonInputSchema.parse(req.body);
    const body: Payment = await paymentsService.refund(staffOf(req), id, input);
    res.json(body);
  });

  return router;
}

/**
 * `POST /payments/webhooks/:provider` — gateway callbacks. Mounted before the JSON parser:
 * signatures cover the exact bytes, so the body is read raw.
 */
export function createPaymentWebhookRouter(paymentsService: PaymentsService): Router {
  const router = Router();
  router.post('/dodo', express.raw({ type: () => true, limit: '1mb' }), async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    const headers: Record<string, string> = {};
    for (const name of ['webhook-id', 'webhook-signature', 'webhook-timestamp']) {
      const value = req.headers[name];
      if (typeof value === 'string') headers[name] = value;
    }
    await paymentsService.handleWebhook(rawBody, headers);
    res.json({ received: true });
  });
  return router;
}

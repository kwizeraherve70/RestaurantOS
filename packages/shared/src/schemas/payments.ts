import { z } from 'zod';

import { ORDER_STATUSES } from '../enums/order-status';

export const PAYMENT_METHODS = ['CASH', 'MOBILE_MONEY', 'CARD', 'ONLINE'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Methods staff record by hand; ONLINE payments only come from the gateway. */
export const MANUAL_PAYMENT_METHODS = ['CASH', 'MOBILE_MONEY', 'CARD'] as const;
export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = [
  'PENDING',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
  'REFUNDED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Online payments still PENDING after this long are listed for reconciliation. */
export const STALE_PAYMENT_MINUTES = 30;

const isoDate = z.string();

// ─── Responses ────────────────────────────────────────────────────────────

export const paymentSchema = z.object({
  id: z.string(),
  order: z.object({
    id: z.string(),
    number: z.number().int(),
    status: z.enum(ORDER_STATUSES),
    total: z.number().int(),
    amountPaid: z.number().int(),
  }),
  table: z.object({ id: z.string(), label: z.string() }),
  provider: z.string(),
  method: z.enum(PAYMENT_METHODS),
  status: z.enum(PAYMENT_STATUSES),
  /** In the order's currency. */
  amount: z.number().int(),
  currency: z.string(),
  /** What the gateway charged when its currency differs (smallest unit), else null. */
  chargeAmount: z.number().int().nullable(),
  chargeCurrency: z.string().nullable(),
  providerRef: z.string().nullable(),
  note: z.string().nullable(),
  failureReason: z.string().nullable(),
  recordedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  refundRequestedAt: isoDate.nullable(),
  paidAt: isoDate.nullable(),
  cancelledAt: isoDate.nullable(),
  refundedAt: isoDate.nullable(),
  createdAt: isoDate,
});

export type Payment = z.infer<typeof paymentSchema>;

/** What a guest may see about one of their payments. */
export const guestPaymentSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  status: z.enum(PAYMENT_STATUSES),
  amount: z.number().int(),
  currency: z.string(),
});

export type GuestPayment = z.infer<typeof guestPaymentSchema>;

export const guestCheckoutResponseSchema = z.object({
  payment: guestPaymentSchema,
  /** The gateway's hosted checkout page; the browser goes there next. */
  checkoutUrl: z.url(),
});

export type GuestCheckoutResponse = z.infer<typeof guestCheckoutResponseSchema>;

export const orderPaymentsResponseSchema = z.object({ payments: z.array(paymentSchema) });

export type OrderPaymentsResponse = z.infer<typeof orderPaymentsResponseSchema>;

export const paymentTotalsSchema = z.object({
  method: z.enum(PAYMENT_METHODS),
  count: z.number().int(),
  amount: z.number().int(),
});

export const paymentListResponseSchema = z.object({
  payments: z.array(paymentSchema),
  /** Succeeded payments in the requested period, per method. */
  totals: z.array(paymentTotalsSchema),
});

export type PaymentListResponse = z.infer<typeof paymentListResponseSchema>;

export const RECONCILIATION_ISSUES = [
  /** A cancelled order has money on it — refund it. */
  'PAID_BUT_CANCELLED',
  /** More was paid than the order total. */
  'OVERPAID',
  /** The order was completed without its full amount being recorded. */
  'COMPLETED_UNPAID',
  /** An online checkout has been pending for a while — check its status. */
  'PENDING_TOO_LONG',
  /** A refund was asked for and the gateway has not confirmed it yet. */
  'REFUND_PENDING',
] as const;
export type ReconciliationIssueKind = (typeof RECONCILIATION_ISSUES)[number];

export const reconciliationIssueSchema = z.object({
  kind: z.enum(RECONCILIATION_ISSUES),
  order: z.object({
    id: z.string(),
    number: z.number().int(),
    status: z.enum(ORDER_STATUSES),
    total: z.number().int(),
    amountPaid: z.number().int(),
    currency: z.string(),
    table: z.object({ id: z.string(), label: z.string() }),
  }),
  /** Set for issues about one payment (pending, refund). */
  paymentId: z.string().nullable(),
  since: isoDate,
});

export type ReconciliationIssue = z.infer<typeof reconciliationIssueSchema>;

export const reconciliationResponseSchema = z.object({
  issues: z.array(reconciliationIssueSchema),
});

export type ReconciliationResponse = z.infer<typeof reconciliationResponseSchema>;

// ─── Inputs ───────────────────────────────────────────────────────────────

const reasonSchema = z.string().trim().min(1).max(300);

/** The guest's orders page (`/<locale>/t/<qrToken>/orders`) — the only allowed return path. */
export const GUEST_RETURN_PATH = /^\/(?:en|rw|fr)\/t\/[A-Za-z0-9_-]{8,64}\/orders$/;

export const startCheckoutInputSchema = z.object({
  orderId: z.string().trim().min(1).max(64),
  /** Where the gateway sends the guest back to; must match `GUEST_RETURN_PATH`. */
  returnPath: z.string().regex(GUEST_RETURN_PATH),
});

export type StartCheckoutInput = z.infer<typeof startCheckoutInputSchema>;

export const recordPaymentInputSchema = z.object({
  method: z.enum(MANUAL_PAYMENT_METHODS),
  amount: z.number().int().positive(),
  note: z
    .string()
    .trim()
    .max(200)
    .transform((value) => (value.length > 0 ? value : undefined))
    .optional(),
});

export type RecordPaymentInput = z.infer<typeof recordPaymentInputSchema>;

export const paymentReasonInputSchema = z.object({ reason: reasonSchema });

export type PaymentReasonInput = z.infer<typeof paymentReasonInputSchema>;

export const listPaymentsQuerySchema = z.object({
  status: z.enum(PAYMENT_STATUSES).optional(),
  method: z.enum(PAYMENT_METHODS).optional(),
  orderId: z.string().trim().min(1).max(64).optional(),
  /** ISO timestamps; default: the last 24 hours. */
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>;

/** Amount still owed on an order (never negative). */
export function orderBalance(order: { total: number; amountPaid: number }): number {
  return Math.max(0, order.total - order.amountPaid);
}

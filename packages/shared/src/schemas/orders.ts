import { z } from 'zod';

import { ORDER_STATUSES } from '../enums/order-status';
import type { OrderStatus } from '../enums/order-status';
import { localizedTextSchema } from './localized-text';

export const ORDER_SOURCES = ['MANUAL', 'AI'] as const;
export type OrderSource = (typeof ORDER_SOURCES)[number];

export const ORDER_ITEM_STATUSES = [
  'PENDING',
  'PREPARING',
  'READY',
  'SERVED',
  'CANCELLED',
] as const;
export type OrderItemStatus = (typeof ORDER_ITEM_STATUSES)[number];

/** Statuses after which an order can no longer change. */
export const FINAL_ORDER_STATUSES = ['COMPLETED', 'CANCELLED'] as const;

/** Orders still in progress; a table session cannot close while it has any. */
export const UNFINISHED_ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'READY',
  'SERVED',
] as const satisfies readonly OrderStatus[];

export const MAX_ORDER_LINES = 50;
export const MAX_LINE_QUANTITY = 50;

const idSchema = z.string().trim().min(1).max(64);
const noteSchema = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value.length > 0 ? value : undefined))
    .optional();

// ─── Responses ────────────────────────────────────────────────────────────

/** Option chosen for a line, frozen at order time. */
export const orderModifierSnapshotSchema = z.object({
  modifierId: z.string(),
  groupName: localizedTextSchema,
  name: localizedTextSchema,
  priceDelta: z.number().int(),
});

export type OrderModifierSnapshot = z.infer<typeof orderModifierSnapshotSchema>;

export const orderItemSchema = z.object({
  id: z.string(),
  /** Null once the menu item is deleted; the snapshot fields keep the order readable. */
  menuItemId: z.string().nullable(),
  name: localizedTextSchema,
  /** Item price plus chosen option deltas, per unit. */
  unitPrice: z.number().int(),
  quantity: z.number().int(),
  modifiers: z.array(orderModifierSnapshotSchema),
  lineTotal: z.number().int(),
  prepStation: z.string().nullable(),
  notes: z.string().nullable(),
  status: z.enum(ORDER_ITEM_STATUSES),
});

export type OrderItem = z.infer<typeof orderItemSchema>;

const isoDate = z.string();

export const orderSchema = z.object({
  id: z.string(),
  /** Short number shown on kitchen tickets. */
  number: z.number().int(),
  table: z.object({ id: z.string(), label: z.string() }),
  tableSessionId: z.string().nullable(),
  status: z.enum(ORDER_STATUSES),
  source: z.enum(ORDER_SOURCES),
  currency: z.string(),
  subtotal: z.number().int(),
  taxAmount: z.number().int(),
  serviceChargeAmount: z.number().int(),
  total: z.number().int(),
  /** Sum of succeeded payments; the order is settled once this reaches `total`. */
  amountPaid: z.number().int(),
  notes: z.string().nullable(),
  items: z.array(orderItemSchema),
  createdAt: isoDate,
  placedAt: isoDate.nullable(),
  acceptedAt: isoDate.nullable(),
  preparingAt: isoDate.nullable(),
  readyAt: isoDate.nullable(),
  servedAt: isoDate.nullable(),
  completedAt: isoDate.nullable(),
  cancelledAt: isoDate.nullable(),
  cancelReason: z.string().nullable(),
});

export type Order = z.infer<typeof orderSchema>;

export const orderListResponseSchema = z.object({
  orders: z.array(orderSchema),
});

export type OrderListResponse = z.infer<typeof orderListResponseSchema>;

// ─── Inputs ───────────────────────────────────────────────────────────────

export const orderLineInputSchema = z.object({
  menuItemId: idSchema,
  quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
  modifierIds: z
    .array(idSchema)
    .max(30)
    .refine((ids) => new Set(ids).size === ids.length, 'Options must be unique')
    .default([]),
  notes: noteSchema(200),
});

export type OrderLineInput = z.infer<typeof orderLineInputSchema>;

export const placeOrderInputSchema = z.object({
  items: z.array(orderLineInputSchema).min(1).max(MAX_ORDER_LINES),
  notes: noteSchema(500),
  /**
   * Generated once per checkout attempt by the client (UUID). Re-sending the same id returns
   * the order already placed instead of creating a duplicate.
   */
  clientRequestId: z.uuid().optional(),
});

export type PlaceOrderInput = z.infer<typeof placeOrderInputSchema>;

export const changeOrderStatusInputSchema = z.object({
  status: z.enum(ORDER_STATUSES),
  /** Required when cancelling as staff. */
  reason: z.string().trim().min(1).max(300).optional(),
});

export type ChangeOrderStatusInput = z.infer<typeof changeOrderStatusInputSchema>;

export const guestCancelOrderInputSchema = z.object({
  reason: z.string().trim().min(1).max(300).optional(),
});

export type GuestCancelOrderInput = z.infer<typeof guestCancelOrderInputSchema>;

const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true');

export const listOrdersQuerySchema = z.object({
  /** Comma-separated statuses, e.g. `PLACED,ACCEPTED`. Defaults to every unfinished status. */
  status: z
    .string()
    .transform((value) => value.split(',').filter(Boolean))
    .pipe(z.array(z.enum(ORDER_STATUSES)).min(1))
    .optional(),
  tableId: idSchema.optional(),
  tableSessionId: idSchema.optional(),
  /** Include COMPLETED and CANCELLED orders when no status filter is given. */
  includeFinished: booleanQuery.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>;

/** `GET /orders/history` — every order, newest first, for the admin order history. */
export const orderHistoryQuerySchema = z.object({
  /** Comma-separated statuses; all statuses when left out. */
  status: z
    .string()
    .transform((value) => value.split(',').filter(Boolean))
    .pipe(z.array(z.enum(ORDER_STATUSES)).min(1))
    .optional(),
  tableId: idSchema.optional(),
  /** Order number shown on tickets. */
  number: z.coerce.number().int().min(1).optional(),
  /** Created at or after (ISO date-time). */
  from: z.iso.datetime({ offset: true }).optional(),
  /** Created before (ISO date-time). */
  to: z.iso.datetime({ offset: true }).optional(),
  /** Cursor: the id of the last order of the previous page. */
  before: idSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type OrderHistoryQuery = z.infer<typeof orderHistoryQuerySchema>;

export const orderHistoryResponseSchema = z.object({
  orders: z.array(orderSchema),
  /** Pass as `before` for the next page; null on the last page. */
  nextCursor: z.string().nullable(),
});

export type OrderHistoryResponse = z.infer<typeof orderHistoryResponseSchema>;

// ─── Realtime payloads ────────────────────────────────────────────────────

/** `order.created`: the full order, so the kitchen can render the ticket without a fetch. */
export const orderCreatedPayloadSchema = orderSchema;

export const orderStatusChangedPayloadSchema = z.object({
  orderId: z.string(),
  number: z.number().int(),
  tableId: z.string(),
  tableSessionId: z.string().nullable(),
  previousStatus: z.enum(ORDER_STATUSES),
  status: z.enum(ORDER_STATUSES),
  at: isoDate,
});

export type OrderStatusChangedPayload = z.infer<typeof orderStatusChangedPayloadSchema>;

export const orderReadyPayloadSchema = z.object({
  orderId: z.string(),
  number: z.number().int(),
  table: z.object({ id: z.string(), label: z.string() }),
  at: isoDate,
});

export type OrderReadyPayload = z.infer<typeof orderReadyPayloadSchema>;

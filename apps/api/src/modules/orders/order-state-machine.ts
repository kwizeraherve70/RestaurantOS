import type { OrderItemStatus, OrderStatus, Role } from '@resto/shared';

/** Who is asking for a transition. `system` = payments and other background work. */
export type OrderActorKind = Role | 'guest' | 'system';

const KITCHEN: readonly OrderActorKind[] = ['kitchen', 'manager', 'owner'];
const FLOOR: readonly OrderActorKind[] = ['waiter', 'manager', 'owner'];
const MANAGERS: readonly OrderActorKind[] = ['manager', 'owner'];

/**
 * Every allowed transition and who may make it. Anything not listed is refused.
 * The happy path is PENDING_PAYMENT → PLACED → ACCEPTED → PREPARING → READY → SERVED → COMPLETED.
 * Cancelling gets stricter as food is made: guests only before the kitchen accepts, the
 * kitchen until it starts cooking, managers until the order is completed.
 */
export const ORDER_TRANSITIONS: Readonly<
  Record<OrderStatus, Partial<Record<OrderStatus, readonly OrderActorKind[]>>>
> = {
  PENDING_PAYMENT: {
    PLACED: ['system'],
    CANCELLED: ['guest', 'system', ...MANAGERS],
  },
  PLACED: { ACCEPTED: KITCHEN, CANCELLED: ['guest', ...KITCHEN] },
  ACCEPTED: { PREPARING: KITCHEN, CANCELLED: KITCHEN },
  PREPARING: { READY: KITCHEN, CANCELLED: MANAGERS },
  READY: { SERVED: FLOOR, CANCELLED: MANAGERS },
  SERVED: { COMPLETED: FLOOR, CANCELLED: MANAGERS },
  COMPLETED: {},
  CANCELLED: {},
};

export type TransitionCheck = 'allowed' | 'invalid' | 'forbidden';

/** `invalid`: no such transition for anyone. `forbidden`: exists, but not for this actor. */
export function checkTransition(
  from: OrderStatus,
  to: OrderStatus,
  actor: OrderActorKind,
): TransitionCheck {
  const allowedActors = ORDER_TRANSITIONS[from][to];
  if (!allowedActors) return 'invalid';
  return allowedActors.includes(actor) ? 'allowed' : 'forbidden';
}

/** The timestamp column set when an order enters a status. */
export const STATUS_TIMESTAMP = {
  PENDING_PAYMENT: null,
  PLACED: 'placedAt',
  ACCEPTED: 'acceptedAt',
  PREPARING: 'preparingAt',
  READY: 'readyAt',
  SERVED: 'servedAt',
  COMPLETED: 'completedAt',
  CANCELLED: 'cancelledAt',
} as const satisfies Record<OrderStatus, string | null>;

export type StatusTimestampField = NonNullable<(typeof STATUS_TIMESTAMP)[OrderStatus]>;

/**
 * Line status that follows the order status. Per-line kitchen control (stations) comes with
 * the kitchen module; until then lines move with their order. `null` = leave lines as they are.
 */
export const ITEM_STATUS_FOR_ORDER: Readonly<Record<OrderStatus, OrderItemStatus | null>> = {
  PENDING_PAYMENT: null,
  PLACED: null,
  ACCEPTED: null,
  PREPARING: 'PREPARING',
  READY: 'READY',
  SERVED: 'SERVED',
  COMPLETED: null,
  CANCELLED: 'CANCELLED',
};

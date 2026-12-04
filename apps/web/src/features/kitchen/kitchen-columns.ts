import type { Order, OrderStatus } from '@resto/shared';

export type KitchenColumn = 'new' | 'preparing' | 'ready';

export const KITCHEN_STATUSES = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'READY',
] as const satisfies readonly OrderStatus[];

/** A ticket counts as late after this many minutes since it was placed. */
export const LATE_AFTER_MINUTES = 15;

const COLUMN_OF: Partial<Record<OrderStatus, KitchenColumn>> = {
  PLACED: 'new',
  ACCEPTED: 'preparing',
  PREPARING: 'preparing',
  READY: 'ready',
};

export type KitchenStep = 'ACCEPTED' | 'PREPARING' | 'READY';

/** The kitchen's next step for an order; none when it waits on someone else. */
export const NEXT_KITCHEN_STATUS: Partial<Record<OrderStatus, KitchenStep>> = {
  PLACED: 'ACCEPTED',
  ACCEPTED: 'PREPARING',
  PREPARING: 'READY',
};

/** Groups orders into board columns, oldest first (by time placed). */
export function groupKitchenOrders(orders: readonly Order[]): Record<KitchenColumn, Order[]> {
  const columns: Record<KitchenColumn, Order[]> = { new: [], preparing: [], ready: [] };
  const sorted = [...orders].sort((a, b) =>
    (a.placedAt ?? a.createdAt).localeCompare(b.placedAt ?? b.createdAt),
  );
  for (const order of sorted) {
    const column = COLUMN_OF[order.status];
    if (column) columns[column].push(order);
  }
  return columns;
}

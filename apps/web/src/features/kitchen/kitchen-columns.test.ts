import { describe, expect, it } from 'vitest';

import type { Order } from '@resto/shared';

import { groupKitchenOrders } from './kitchen-columns';

const order = (id: string, status: Order['status'], placedAt: string): Order =>
  ({ id, status, placedAt, createdAt: placedAt }) as Order;

describe('groupKitchenOrders', () => {
  it('puts orders in columns, oldest first, and drops other statuses', () => {
    const columns = groupKitchenOrders([
      order('b', 'PLACED', '2026-12-03T12:05:00Z'),
      order('a', 'PLACED', '2026-12-03T12:00:00Z'),
      order('c', 'ACCEPTED', '2026-12-03T12:01:00Z'),
      order('d', 'PREPARING', '2026-12-03T11:59:00Z'),
      order('e', 'READY', '2026-12-03T11:50:00Z'),
      order('f', 'SERVED', '2026-12-03T11:40:00Z'),
    ]);
    expect(columns.new.map((o) => o.id)).toEqual(['a', 'b']);
    expect(columns.preparing.map((o) => o.id)).toEqual(['d', 'c']);
    expect(columns.ready.map((o) => o.id)).toEqual(['e']);
  });
});

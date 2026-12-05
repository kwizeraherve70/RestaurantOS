import { UNFINISHED_ORDER_STATUSES } from '@resto/shared';
import type { Order } from '@resto/shared';

import type {
  OrderAuditEntry,
  OrdersRepository,
  StoredOrder,
} from '@/modules/orders/orders.repository';

export interface FakeOrdersState {
  orders: Map<string, Order & { clientRequestId: string | null }>;
  audit: (OrderAuditEntry & { entityId: string })[];
}

/** In-memory `OrdersRepository`; table data comes from the fake tables state. */
export function createFakeOrdersRepository(
  tableInfo: (tableId: string) => { label: string; assignedWaiterId: string | null },
) {
  const state: FakeOrdersState = { orders: new Map(), audit: [] };
  let counter = 0;
  let itemCounter = 0;

  const toStored = (stored: Order & { clientRequestId: string | null }): StoredOrder => {
    const { clientRequestId: _clientRequestId, ...order } = stored;
    return {
      order: structuredClone(order),
      assignedWaiterId: tableInfo(order.table.id).assignedWaiterId,
    };
  };
  const byClientRequestId = (clientRequestId: string) =>
    [...state.orders.values()].find((order) => order.clientRequestId === clientRequestId);

  const repository: OrdersRepository = {
    async create({ items, ...data }) {
      if (data.clientRequestId) {
        const existing = byClientRequestId(data.clientRequestId);
        if (existing) return { stored: toStored(existing), created: false };
      }
      counter += 1;
      const order: Order & { clientRequestId: string | null } = {
        id: `order_${counter}`,
        number: counter,
        table: { id: data.tableId, label: tableInfo(data.tableId).label },
        tableSessionId: data.tableSessionId,
        status: data.status,
        source: data.source,
        currency: data.currency,
        subtotal: data.subtotal,
        taxAmount: data.taxAmount,
        serviceChargeAmount: data.serviceChargeAmount,
        total: data.total,
        amountPaid: 0,
        notes: data.notes,
        clientRequestId: data.clientRequestId,
        items: items.map((item) => ({
          id: `line_${++itemCounter}`,
          menuItemId: item.menuItemId,
          name: item.nameSnapshot,
          unitPrice: item.unitPrice,
          quantity: item.quantity,
          modifiers: item.modifiersSnapshot,
          lineTotal: item.lineTotal,
          prepStation: item.prepStation,
          notes: item.notes,
          status: 'PENDING',
        })),
        createdAt: new Date(Date.UTC(2026, 11, 3, 12, 0, counter)).toISOString(),
        placedAt: data.placedAt?.toISOString() ?? null,
        acceptedAt: null,
        preparingAt: null,
        readyAt: null,
        servedAt: null,
        completedAt: null,
        cancelledAt: null,
        cancelReason: null,
      };
      state.orders.set(order.id, order);
      return { stored: toStored(order), created: true };
    },

    findById: async (id) => {
      const order = state.orders.get(id);
      return order ? toStored(order) : null;
    },
    findByClientRequestId: async (clientRequestId) => {
      const order = byClientRequestId(clientRequestId);
      return order ? toStored(order) : null;
    },

    async list({ statuses, tableId, tableSessionId, limit }) {
      return [...state.orders.values()]
        .filter(
          (order) =>
            statuses.includes(order.status) &&
            (tableId === undefined || order.table.id === tableId) &&
            (tableSessionId === undefined || order.tableSessionId === tableSessionId),
        )
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .slice(0, limit)
        .map(toStored);
    },

    async history({ statuses, tableId, number, from, to, before, limit }) {
      const sorted = [...state.orders.values()].sort(
        (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
      );
      const cursor = before ? state.orders.get(before) : undefined;
      return sorted
        .filter(
          (order) =>
            (statuses === undefined || statuses.includes(order.status)) &&
            (tableId === undefined || order.table.id === tableId) &&
            (number === undefined || order.number === number) &&
            (from === undefined || Date.parse(order.createdAt) >= from.getTime()) &&
            (to === undefined || Date.parse(order.createdAt) < to.getTime()) &&
            (cursor === undefined ||
              order.createdAt < cursor.createdAt ||
              (order.createdAt === cursor.createdAt && order.id < cursor.id)),
        )
        .slice(0, limit + 1)
        .map(toStored);
    },

    async transition(id, change, audit) {
      const order = state.orders.get(id);
      if (order?.status !== change.from) return null;
      order.status = change.to;
      if (change.timestampField) order[change.timestampField] = change.at.toISOString();
      if (change.cancelReason !== undefined) order.cancelReason = change.cancelReason;
      if (change.itemStatus) {
        for (const item of order.items) {
          if (item.status !== 'CANCELLED') item.status = change.itemStatus;
        }
      }
      if (audit) state.audit.push({ ...audit, entityId: id });
      return toStored(order);
    },

    countUnfinishedForSession: async (tableSessionId) =>
      [...state.orders.values()].filter(
        (order) =>
          order.tableSessionId === tableSessionId &&
          (UNFINISHED_ORDER_STATUSES as readonly string[]).includes(order.status),
      ).length,
  };

  return { repository, state };
}

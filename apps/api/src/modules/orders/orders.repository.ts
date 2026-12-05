import { Prisma } from '@resto/db';
import type { PrismaClient } from '@resto/db';
import {
  localizedTextSchema,
  orderModifierSnapshotSchema,
  UNFINISHED_ORDER_STATUSES,
} from '@resto/shared';
import type {
  LocalizedText,
  Order,
  OrderItemStatus,
  OrderModifierSnapshot,
  OrderSource,
  OrderStatus,
} from '@resto/shared';

import type { StatusTimestampField } from './order-state-machine';

/** An order plus routing data the service needs but clients never see. */
export interface StoredOrder {
  order: Order;
  assignedWaiterId: string | null;
}

export interface NewOrderLine {
  menuItemId: string;
  nameSnapshot: LocalizedText;
  unitPrice: number;
  quantity: number;
  modifiersSnapshot: OrderModifierSnapshot[];
  lineTotal: number;
  prepStation: string | null;
  notes: string | null;
}

export interface NewOrder {
  tableId: string;
  tableSessionId: string;
  status: OrderStatus;
  source: OrderSource;
  currency: string;
  subtotal: number;
  taxAmount: number;
  serviceChargeAmount: number;
  total: number;
  notes: string | null;
  clientRequestId: string | null;
  placedAt: Date | null;
  items: NewOrderLine[];
}

export interface OrderFilter {
  statuses: readonly OrderStatus[];
  tableId?: string;
  tableSessionId?: string;
  limit: number;
}

export interface OrderHistoryFilter {
  statuses?: readonly OrderStatus[];
  tableId?: string;
  number?: number;
  from?: Date;
  to?: Date;
  /** Id of the last order of the previous page. */
  before?: string;
  limit: number;
}

export interface StatusChange {
  from: OrderStatus;
  to: OrderStatus;
  at: Date;
  timestampField: StatusTimestampField | null;
  itemStatus: OrderItemStatus | null;
  cancelReason?: string | null;
}

export interface OrderAuditEntry {
  /** Null when a guest or the system acted. */
  actorId: string | null;
  action: string;
  before: Prisma.InputJsonValue;
  after: Prisma.InputJsonValue;
}

export interface OrdersRepository {
  /**
   * Inserts the order and its lines in one transaction. With a `clientRequestId` that already
   * exists, returns the existing order instead (`created: false`), even under a race.
   */
  create(data: NewOrder): Promise<{ stored: StoredOrder; created: boolean }>;
  findById(id: string): Promise<StoredOrder | null>;
  findByClientRequestId(clientRequestId: string): Promise<StoredOrder | null>;
  list(filter: OrderFilter): Promise<StoredOrder[]>;
  /** Newest first (createdAt, then id), up to `limit + 1` rows so callers can tell if more exist. */
  history(filter: OrderHistoryFilter): Promise<StoredOrder[]>;
  /**
   * Compare-and-set: applies the change only if the order is still in `change.from`.
   * Returns null when another request changed it first.
   */
  transition(
    id: string,
    change: StatusChange,
    audit: OrderAuditEntry | null,
  ): Promise<StoredOrder | null>;
  countUnfinishedForSession(tableSessionId: string): Promise<number>;
}

// ─── Mapping ──────────────────────────────────────────────────────────────

const orderInclude = {
  table: { select: { id: true, label: true, assignedWaiterId: true } },
  items: { orderBy: { createdAt: 'asc' } },
} as const satisfies Prisma.OrderInclude;

type OrderRow = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

const iso = (date: Date | null) => (date ? date.toISOString() : null);
const modifierSnapshotsSchema = orderModifierSnapshotSchema.array();

function toStored(row: OrderRow): StoredOrder {
  return {
    assignedWaiterId: row.table.assignedWaiterId,
    order: {
      id: row.id,
      number: row.number,
      table: { id: row.table.id, label: row.table.label },
      tableSessionId: row.tableSessionId,
      status: row.status,
      source: row.source,
      currency: row.currency,
      subtotal: row.subtotal,
      taxAmount: row.taxAmount,
      serviceChargeAmount: row.serviceChargeAmount,
      total: row.total,
      amountPaid: row.amountPaid,
      notes: row.notes,
      items: row.items.map((item) => ({
        id: item.id,
        menuItemId: item.menuItemId,
        name: localizedTextSchema.parse(item.nameSnapshot),
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        modifiers: modifierSnapshotsSchema.parse(item.modifiersSnapshot),
        lineTotal: item.lineTotal,
        prepStation: item.prepStation,
        notes: item.notes,
        status: item.status,
      })),
      createdAt: row.createdAt.toISOString(),
      placedAt: iso(row.placedAt),
      acceptedAt: iso(row.acceptedAt),
      preparingAt: iso(row.preparingAt),
      readyAt: iso(row.readyAt),
      servedAt: iso(row.servedAt),
      completedAt: iso(row.completedAt),
      cancelledAt: iso(row.cancelledAt),
      cancelReason: row.cancelReason,
    },
  };
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

// ─── Repository ───────────────────────────────────────────────────────────

export function createOrdersRepository(prisma: PrismaClient): OrdersRepository {
  const findById = async (id: string) => {
    const row = await prisma.order.findUnique({ where: { id }, include: orderInclude });
    return row ? toStored(row) : null;
  };
  const findByClientRequestId = async (clientRequestId: string) => {
    const row = await prisma.order.findUnique({
      where: { clientRequestId },
      include: orderInclude,
    });
    return row ? toStored(row) : null;
  };

  return {
    async create({ items, ...order }) {
      try {
        const row = await prisma.order.create({
          data: {
            ...order,
            items: {
              create: items.map((item) => ({
                ...item,
                modifiersSnapshot: item.modifiersSnapshot,
              })),
            },
          },
          include: orderInclude,
        });
        return { stored: toStored(row), created: true };
      } catch (error) {
        // Two submits with the same clientRequestId raced; the loser returns the winner's order.
        if (order.clientRequestId && isUniqueViolation(error)) {
          const existing = await findByClientRequestId(order.clientRequestId);
          if (existing) return { stored: existing, created: false };
        }
        throw error;
      }
    },

    findById,
    findByClientRequestId,

    async list({ statuses, tableId, tableSessionId, limit }) {
      const rows = await prisma.order.findMany({
        where: { status: { in: [...statuses] }, tableId, tableSessionId },
        include: orderInclude,
        orderBy: { createdAt: 'asc' },
        take: limit,
      });
      return rows.map(toStored);
    },

    async history({ statuses, tableId, number, from, to, before, limit }) {
      const cursor = before
        ? await prisma.order.findUnique({
            where: { id: before },
            select: { id: true, createdAt: true },
          })
        : null;
      const rows = await prisma.order.findMany({
        where: {
          ...(statuses ? { status: { in: [...statuses] } } : {}),
          tableId,
          number,
          createdAt: { gte: from, lt: to },
          ...(cursor
            ? {
                OR: [
                  { createdAt: { lt: cursor.createdAt } },
                  { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                ],
              }
            : {}),
        },
        include: orderInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      });
      return rows.map(toStored);
    },

    async transition(id, change, audit) {
      return prisma.$transaction(async (tx) => {
        const { count } = await tx.order.updateMany({
          where: { id, status: change.from },
          data: {
            status: change.to,
            ...(change.timestampField ? { [change.timestampField]: change.at } : {}),
            ...(change.cancelReason !== undefined ? { cancelReason: change.cancelReason } : {}),
          },
        });
        if (count === 0) return null;
        if (change.itemStatus) {
          await tx.orderItem.updateMany({
            where: { orderId: id, status: { not: 'CANCELLED' } },
            data: { status: change.itemStatus },
          });
        }
        if (audit) {
          await tx.auditLog.create({ data: { ...audit, entityType: 'Order', entityId: id } });
        }
        const row = await tx.order.findUniqueOrThrow({ where: { id }, include: orderInclude });
        return toStored(row);
      });
    },

    countUnfinishedForSession: (tableSessionId) =>
      prisma.order.count({
        where: { tableSessionId, status: { in: [...UNFINISHED_ORDER_STATUSES] } },
      }),
  };
}

import {
  API_ERROR_CODES,
  calculateOrderTotals,
  REALTIME_EVENTS,
  REALTIME_ROOMS,
  UNFINISHED_ORDER_STATUSES,
} from '@resto/shared';
import type {
  ChangeOrderStatusInput,
  GuestSessionResponse,
  ListOrdersQuery,
  OrderHistoryQuery,
  OrderHistoryResponse,
  MenuItem,
  MenuResponse,
  Modifier,
  ModifierGroup,
  Order,
  OrderLineInput,
  OrderReadyPayload,
  OrderStatus,
  OrderStatusChangedPayload,
  PaymentMode,
  PlaceOrderInput,
  PricingSettings,
  StaffUser,
} from '@resto/shared';

import { AppError } from '@/lib/app-error';
import type { RealtimePublisher } from '@/realtime/publisher';

import { checkTransition, ITEM_STATUS_FOR_ORDER, STATUS_TIMESTAMP } from './order-state-machine';
import type { OrderActorKind } from './order-state-machine';
import type {
  NewOrderLine,
  OrderAuditEntry,
  OrdersRepository,
  StoredOrder,
} from './orders.repository';

/** The slices of other modules' services this module uses. */
export interface MenuReader {
  getMenu(view: 'customer'): Promise<MenuResponse>;
}
export interface PricingReader {
  getPricingSettings(): Promise<PricingSettings>;
}

export interface OrdersServiceOptions {
  repository: OrdersRepository;
  menu: MenuReader;
  pricing: PricingReader;
  publisher: RealtimePublisher;
  currency: string;
  paymentMode: PaymentMode;
  /** Pay-first needs an online payment provider; without one every order is paid at the table. */
  onlinePayments: boolean;
  now?: () => Date;
}

export type OrderActor =
  | { kind: 'staff'; user: StaffUser }
  | { kind: 'guest'; tableSessionId: string }
  | { kind: 'system' };

export interface OrdersService {
  /** Places an order for the guest's table session. Idempotent by `clientRequestId`. */
  placeOrder(
    guest: GuestSessionResponse,
    input: PlaceOrderInput,
  ): Promise<{ order: Order; created: boolean }>;
  listForSession(tableSessionId: string): Promise<Order[]>;
  getForSession(tableSessionId: string, orderId: string): Promise<Order>;
  list(query: ListOrdersQuery): Promise<Order[]>;
  /** Every order, newest first, a page at a time (admin order history). */
  history(query: OrderHistoryQuery): Promise<OrderHistoryResponse>;
  get(orderId: string): Promise<Order>;
  changeStatus(orderId: string, input: ChangeOrderStatusInput, actor: OrderActor): Promise<Order>;
  countUnfinishedForSession(tableSessionId: string): Promise<number>;
}

// ─── Building an order from the menu ──────────────────────────────────────

function unavailable(message: string, details: { menuItemId?: string; modifierId?: string }) {
  return new AppError(API_ERROR_CODES.itemUnavailable, 409, message, details);
}

function invalid(message: string, details?: unknown) {
  return new AppError(API_ERROR_CODES.validation, 400, message, details);
}

interface MenuIndex {
  items: Map<string, MenuItem>;
  groups: Map<string, ModifierGroup>;
  modifiers: Map<string, { modifier: Modifier; group: ModifierGroup }>;
}

function indexMenu(menu: MenuResponse): MenuIndex {
  const items = new Map(
    menu.categories.flatMap((category) => category.items).map((item) => [item.id, item]),
  );
  const groups = new Map(menu.modifierGroups.map((group) => [group.id, group]));
  const modifiers = new Map(
    menu.modifierGroups.flatMap((group) =>
      group.modifiers.map((modifier) => [modifier.id, { modifier, group }] as const),
    ),
  );
  return { items, groups, modifiers };
}

/** Validates one cart line against the live customer menu and freezes its price. */
function buildLine(line: OrderLineInput, menu: MenuIndex): NewOrderLine {
  const item = menu.items.get(line.menuItemId);
  if (!item)
    throw unavailable('This item is no longer on the menu', { menuItemId: line.menuItemId });
  if (!item.available) throw unavailable(`${item.name.en} is sold out`, { menuItemId: item.id });

  const chosen = line.modifierIds.map((modifierId) => {
    const entry = menu.modifiers.get(modifierId);
    if (!entry || !item.modifierGroupIds.includes(entry.group.id)) {
      throw invalid(`Option ${modifierId} does not apply to ${item.name.en}`, {
        menuItemId: item.id,
        modifierId,
      });
    }
    if (!entry.modifier.available) {
      throw unavailable(`${entry.modifier.name.en} is sold out`, {
        menuItemId: item.id,
        modifierId,
      });
    }
    return entry;
  });

  for (const groupId of item.modifierGroupIds) {
    const group = menu.groups.get(groupId);
    if (!group) continue;
    const count = chosen.filter((entry) => entry.group.id === groupId).length;
    if (count < group.minSelect || count > group.maxSelect) {
      throw invalid(
        `Choose ${group.minSelect === group.maxSelect ? group.minSelect : `${group.minSelect}–${group.maxSelect}`} for ${group.name.en}`,
        { menuItemId: item.id, modifierGroupId: groupId },
      );
    }
  }

  const unitPrice = item.price + chosen.reduce((sum, entry) => sum + entry.modifier.priceDelta, 0);
  if (unitPrice < 0)
    throw invalid(`${item.name.en} cannot cost less than zero`, { menuItemId: item.id });

  return {
    menuItemId: item.id,
    nameSnapshot: item.name,
    unitPrice,
    quantity: line.quantity,
    modifiersSnapshot: chosen.map(({ modifier, group }) => ({
      modifierId: modifier.id,
      groupName: group.name,
      name: modifier.name,
      priceDelta: modifier.priceDelta,
    })),
    lineTotal: unitPrice * line.quantity,
    prepStation: item.prepStation,
    notes: line.notes ?? null,
  };
}

// ─── Service ──────────────────────────────────────────────────────────────

function actorKind(actor: OrderActor): OrderActorKind {
  return actor.kind === 'staff' ? actor.user.role : actor.kind;
}

function waiterRoom(stored: StoredOrder): string {
  return stored.assignedWaiterId
    ? REALTIME_ROOMS.waiter(stored.assignedWaiterId)
    : REALTIME_ROOMS.waiters;
}

function tableRooms(order: Order): string[] {
  return order.tableSessionId ? [REALTIME_ROOMS.table(order.tableSessionId)] : [];
}

export function createOrdersService(options: OrdersServiceOptions): OrdersService {
  const { repository, menu, pricing, publisher, currency } = options;
  const now = options.now ?? (() => new Date());
  const initialStatus: OrderStatus =
    options.paymentMode === 'PAY_FIRST' && options.onlinePayments ? 'PENDING_PAYMENT' : 'PLACED';

  const notFound = () => AppError.notFound('Order not found');

  async function requireOrder(orderId: string): Promise<StoredOrder> {
    const stored = await repository.findById(orderId);
    if (!stored) throw notFound();
    return stored;
  }

  /** New to the kitchen and waiters only once it is PLACED (after payment in pay-first). */
  function publishNewForKitchen(stored: StoredOrder): void {
    publisher.publish(REALTIME_EVENTS.orderCreated, stored.order, [
      REALTIME_ROOMS.kitchen,
      waiterRoom(stored),
    ]);
  }

  function publishCreated(stored: StoredOrder): void {
    publisher.publish(REALTIME_EVENTS.orderCreated, stored.order, [
      REALTIME_ROOMS.admin,
      ...tableRooms(stored.order),
    ]);
    if (stored.order.status === 'PLACED') publishNewForKitchen(stored);
  }

  function publishStatusChange(stored: StoredOrder, previousStatus: OrderStatus, at: Date): void {
    const { order } = stored;
    const payload: OrderStatusChangedPayload = {
      orderId: order.id,
      number: order.number,
      tableId: order.table.id,
      tableSessionId: order.tableSessionId,
      previousStatus,
      status: order.status,
      at: at.toISOString(),
    };
    publisher.publish(REALTIME_EVENTS.orderStatusChanged, payload, [
      REALTIME_ROOMS.kitchen,
      REALTIME_ROOMS.admin,
      waiterRoom(stored),
      ...tableRooms(order),
    ]);
    if (order.status === 'PLACED') publishNewForKitchen(stored);
    if (order.status === 'READY') {
      const ready: OrderReadyPayload = {
        orderId: order.id,
        number: order.number,
        table: order.table,
        at: at.toISOString(),
      };
      publisher.publish(REALTIME_EVENTS.orderReady, ready, [waiterRoom(stored)]);
    }
  }

  return {
    async placeOrder(guest, input) {
      const tableSessionId = guest.session.id;

      if (input.clientRequestId) {
        const existing = await repository.findByClientRequestId(input.clientRequestId);
        if (existing) {
          if (existing.order.tableSessionId !== tableSessionId) {
            throw new AppError(API_ERROR_CODES.conflict, 409, 'This request id was already used');
          }
          return { order: existing.order, created: false };
        }
      }

      const [menuSnapshot, settings] = await Promise.all([
        menu.getMenu('customer'),
        pricing.getPricingSettings(),
      ]);
      const index = indexMenu(menuSnapshot);
      const lines = input.items.map((line) => buildLine(line, index));
      const totals = calculateOrderTotals(
        lines.map((line) => line.lineTotal),
        settings,
      );

      const { stored, created } = await repository.create({
        tableId: guest.table.id,
        tableSessionId,
        status: initialStatus,
        source: 'MANUAL',
        currency,
        ...totals,
        notes: input.notes ?? null,
        clientRequestId: input.clientRequestId ?? null,
        placedAt: initialStatus === 'PLACED' ? now() : null,
        items: lines,
      });
      if (created) publishCreated(stored);
      return { order: stored.order, created };
    },

    async listForSession(tableSessionId) {
      const orders = await repository.list({
        statuses: [...UNFINISHED_ORDER_STATUSES, 'COMPLETED', 'CANCELLED'],
        tableSessionId,
        limit: 200,
      });
      return orders.map((stored) => stored.order);
    },

    async getForSession(tableSessionId, orderId) {
      const stored = await repository.findById(orderId);
      // Another table's order looks exactly like a missing one.
      if (stored?.order.tableSessionId !== tableSessionId) throw notFound();
      return stored.order;
    },

    async list(query) {
      const statuses =
        query.status ??
        (query.includeFinished
          ? [...UNFINISHED_ORDER_STATUSES, 'COMPLETED' as const, 'CANCELLED' as const]
          : UNFINISHED_ORDER_STATUSES);
      const orders = await repository.list({
        statuses,
        tableId: query.tableId,
        tableSessionId: query.tableSessionId,
        limit: query.limit,
      });
      return orders.map((stored) => stored.order);
    },

    async history(query) {
      const rows = await repository.history({
        statuses: query.status,
        tableId: query.tableId,
        number: query.number,
        from: query.from ? new Date(query.from) : undefined,
        to: query.to ? new Date(query.to) : undefined,
        before: query.before,
        limit: query.limit,
      });
      const page = rows.slice(0, query.limit).map((stored) => stored.order);
      const hasMore = rows.length > query.limit;
      return { orders: page, nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null };
    },

    async get(orderId) {
      return (await requireOrder(orderId)).order;
    },

    async changeStatus(orderId, input, actor) {
      const current = await requireOrder(orderId);
      if (actor.kind === 'guest' && current.order.tableSessionId !== actor.tableSessionId)
        throw notFound();

      const from = current.order.status;
      const to = input.status;
      const check = checkTransition(from, to, actorKind(actor));
      if (check === 'invalid') {
        throw new AppError(
          API_ERROR_CODES.conflict,
          409,
          `Order cannot move from ${from} to ${to}`,
          { from, to },
        );
      }
      if (check === 'forbidden') throw AppError.forbidden(`You cannot move this order to ${to}`);

      const cancelling = to === 'CANCELLED';
      if (cancelling && actor.kind === 'guest' && current.order.amountPaid > 0) {
        // Money is on it: staff cancel and refund, so it never goes unnoticed.
        throw new AppError(
          API_ERROR_CODES.conflict,
          409,
          'This order is already paid — ask your waiter to cancel it',
        );
      }
      if (cancelling && actor.kind === 'staff' && !input.reason) {
        throw invalid('Give a reason for cancelling');
      }

      const at = now();
      const audit: OrderAuditEntry | null = cancelling
        ? {
            actorId: actor.kind === 'staff' ? actor.user.id : null,
            action: 'order.cancelled',
            before: { status: from, total: current.order.total },
            after: { status: to, by: actor.kind, reason: input.reason ?? null },
          }
        : null;

      const updated = await repository.transition(
        orderId,
        {
          from,
          to,
          at,
          timestampField: STATUS_TIMESTAMP[to],
          itemStatus: ITEM_STATUS_FOR_ORDER[to],
          ...(cancelling ? { cancelReason: input.reason ?? null } : {}),
        },
        audit,
      );
      if (!updated) {
        throw new AppError(
          API_ERROR_CODES.conflict,
          409,
          'The order changed meanwhile; refresh and try again',
        );
      }
      publishStatusChange(updated, from, at);
      return updated.order;
    },

    countUnfinishedForSession: (tableSessionId) =>
      repository.countUnfinishedForSession(tableSessionId),
  };
}

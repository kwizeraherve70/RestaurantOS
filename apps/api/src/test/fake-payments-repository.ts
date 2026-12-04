import { STALE_PAYMENT_MINUTES } from '@resto/shared';
import type { Order, Payment, ReconciliationIssue } from '@resto/shared';

import type {
  NewPayment,
  PaymentAuditEntry,
  PaymentsRepository,
  StoredPayment,
} from '@/modules/payments/payments.repository';

interface Row extends NewPayment {
  id: string;
  providerRef: string | null;
  providerSessionId: string | null;
  checkoutUrl: string | null;
  chargeAmount: number | null;
  chargeCurrency: string | null;
  failureReason: string | null;
  cancelledAt: Date | null;
  refundRef: string | null;
  refundRequestedAt: Date | null;
  refundedAt: Date | null;
  createdAt: Date;
}

export interface FakePaymentsState {
  rows: Map<string, Row>;
  audit: (PaymentAuditEntry & { entityId: string })[];
  webhookEvents: Map<string, { type: string; processed: boolean; error: string | null }>;
}

/** In-memory `PaymentsRepository` over the fake orders state. */
export function createFakePaymentsRepository(deps: {
  orders: Map<string, Order>;
  waiterOfTable: (tableId: string) => string | null;
  staffName: (id: string) => string;
  now: () => Date;
}) {
  const state: FakePaymentsState = { rows: new Map(), audit: [], webhookEvents: new Map() };
  let counter = 0;

  const orderOf = (row: Row) => {
    const order = deps.orders.get(row.orderId);
    if (!order) throw new Error(`Unknown order ${row.orderId}`);
    return order;
  };
  const iso = (date: Date | null) => date?.toISOString() ?? null;

  function toStored(row: Row): StoredPayment {
    const order = orderOf(row);
    const payment: Payment = {
      id: row.id,
      order: {
        id: order.id,
        number: order.number,
        status: order.status,
        total: order.total,
        amountPaid: order.amountPaid,
      },
      table: order.table,
      provider: row.provider,
      method: row.method,
      status: row.status,
      amount: row.amount,
      currency: row.currency,
      chargeAmount: row.chargeAmount,
      chargeCurrency: row.chargeCurrency,
      providerRef: row.providerRef,
      note: row.note,
      failureReason: row.failureReason,
      recordedBy: row.recordedById
        ? { id: row.recordedById, name: deps.staffName(row.recordedById) }
        : null,
      refundRequestedAt: iso(row.refundRequestedAt),
      paidAt: iso(row.paidAt),
      cancelledAt: iso(row.cancelledAt),
      refundedAt: iso(row.refundedAt),
      createdAt: row.createdAt.toISOString(),
    };
    return {
      payment: structuredClone(payment),
      tableSessionId: order.tableSessionId,
      assignedWaiterId: deps.waiterOfTable(order.table.id),
      providerSessionId: row.providerSessionId,
      checkoutUrl: row.checkoutUrl,
    };
  }

  function syncAmountPaid(orderId: string) {
    const order = deps.orders.get(orderId);
    if (!order) return;
    order.amountPaid = [...state.rows.values()]
      .filter((row) => row.orderId === orderId && row.status === 'SUCCEEDED')
      .reduce((sum, row) => sum + row.amount, 0);
  }

  const find = (predicate: (row: Row) => boolean) => {
    const row = [...state.rows.values()].find(predicate);
    return Promise.resolve(row ? toStored(row) : null);
  };

  const repository: PaymentsRepository = {
    async create(data, audit) {
      counter += 1;
      const row: Row = {
        ...data,
        id: `pay_${counter}`,
        providerRef: null,
        providerSessionId: null,
        checkoutUrl: null,
        chargeAmount: null,
        chargeCurrency: null,
        failureReason: null,
        cancelledAt: null,
        refundRef: null,
        refundRequestedAt: null,
        refundedAt: null,
        // Strictly increasing (so "newest" is well defined) and never after `now`.
        createdAt: new Date(deps.now().getTime() - 1000 + counter),
      };
      state.rows.set(row.id, row);
      if (row.status === 'SUCCEEDED') syncAmountPaid(row.orderId);
      if (audit) state.audit.push({ ...audit, entityId: row.id });
      return toStored(row);
    },
    findById: (id) => find((row) => row.id === id),
    findByProviderSessionId: (id) => find((row) => row.providerSessionId === id),
    findByProviderRef: (ref) => find((row) => row.providerRef === ref),
    findByRefundRef: (ref) => find((row) => row.refundRef === ref),
    async findOpenCheckout(orderId, since) {
      const row = [...state.rows.values()]
        .filter(
          (entry) =>
            entry.orderId === orderId &&
            entry.status === 'PENDING' &&
            entry.method === 'ONLINE' &&
            entry.checkoutUrl !== null &&
            entry.createdAt >= since,
        )
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
      return row ? toStored(row) : null;
    },
    async update(id, from, patch, audit, guard) {
      const row = state.rows.get(id);
      if (!row || !from.includes(row.status)) return null;
      if (guard && (row.refundRequestedAt !== null) !== guard.refundRequested) return null;
      for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined) (row as unknown as Record<string, unknown>)[key] = value;
      }
      syncAmountPaid(row.orderId);
      if (audit) state.audit.push({ ...audit, entityId: id });
      return toStored(row);
    },
    async list({ status, method, orderId, from, to, limit }) {
      return [...state.rows.values()]
        .filter(
          (row) =>
            (!status || row.status === status) &&
            (!method || row.method === method) &&
            (!orderId || row.orderId === orderId) &&
            row.createdAt >= from &&
            row.createdAt < to,
        )
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, limit)
        .map((row) => toStored(row).payment);
    },
    async totals({ method, orderId, from, to }) {
      const totals = new Map<Row['method'], { count: number; amount: number }>();
      for (const row of state.rows.values()) {
        if (row.status !== 'SUCCEEDED' || !row.paidAt) continue;
        if ((method && row.method !== method) || (orderId && row.orderId !== orderId)) continue;
        if (row.paidAt < from || row.paidAt >= to) continue;
        const entry = totals.get(row.method) ?? { count: 0, amount: 0 };
        totals.set(row.method, { count: entry.count + 1, amount: entry.amount + row.amount });
      }
      return [...totals].map(([key, value]) => ({ method: key, ...value }));
    },
    async reconciliation(now) {
      const issues: ReconciliationIssue[] = [];
      const brief = (order: Order) => ({
        id: order.id,
        number: order.number,
        status: order.status,
        total: order.total,
        amountPaid: order.amountPaid,
        currency: order.currency,
        table: order.table,
      });
      for (const order of deps.orders.values()) {
        const since = order.createdAt;
        if (order.status === 'CANCELLED' && order.amountPaid > 0)
          issues.push({ kind: 'PAID_BUT_CANCELLED', order: brief(order), paymentId: null, since });
        if (order.amountPaid > order.total)
          issues.push({ kind: 'OVERPAID', order: brief(order), paymentId: null, since });
        if (order.status === 'COMPLETED' && order.amountPaid < order.total)
          issues.push({ kind: 'COMPLETED_UNPAID', order: brief(order), paymentId: null, since });
      }
      const staleBefore = now.getTime() - STALE_PAYMENT_MINUTES * 60 * 1000;
      for (const row of state.rows.values()) {
        const order = brief(orderOf(row));
        if (
          row.status === 'PENDING' &&
          row.method === 'ONLINE' &&
          row.createdAt.getTime() < staleBefore
        )
          issues.push({
            kind: 'PENDING_TOO_LONG',
            order,
            paymentId: row.id,
            since: row.createdAt.toISOString(),
          });
        if (row.status === 'SUCCEEDED' && row.refundRequestedAt)
          issues.push({
            kind: 'REFUND_PENDING',
            order,
            paymentId: row.id,
            since: row.refundRequestedAt.toISOString(),
          });
      }
      return issues;
    },
    async recordWebhookEvent({ id, type }) {
      const existing = state.webhookEvents.get(id);
      if (existing) return { alreadyProcessed: existing.processed };
      state.webhookEvents.set(id, { type, processed: false, error: null });
      return { alreadyProcessed: false };
    },
    async markWebhookEvent(id, error) {
      const event = state.webhookEvents.get(id);
      if (event) {
        event.processed = error === null;
        event.error = error;
      }
    },
  };

  return { repository, state };
}

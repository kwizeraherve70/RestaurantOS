import { Prisma } from '@resto/db';
import type { PrismaClient } from '@resto/db';
import { STALE_PAYMENT_MINUTES } from '@resto/shared';
import type { Payment, PaymentMethod, PaymentStatus, ReconciliationIssue } from '@resto/shared';

/** A payment plus routing data the service needs but clients never see. */
export interface StoredPayment {
  payment: Payment;
  tableSessionId: string | null;
  assignedWaiterId: string | null;
  providerSessionId: string | null;
  checkoutUrl: string | null;
}

export interface NewPayment {
  orderId: string;
  provider: string;
  method: PaymentMethod;
  status: PaymentStatus;
  amount: number;
  currency: string;
  note: string | null;
  recordedById: string | null;
  paidAt: Date | null;
}

/** Fields a status change may set. Undefined = leave as is. */
export interface PaymentPatch {
  status?: PaymentStatus;
  providerRef?: string | null;
  providerSessionId?: string | null;
  checkoutUrl?: string | null;
  chargeAmount?: number | null;
  chargeCurrency?: string | null;
  failureReason?: string | null;
  paidAt?: Date | null;
  cancelledAt?: Date | null;
  refundRef?: string | null;
  refundRequestedAt?: Date | null;
  refundedAt?: Date | null;
}

export interface PaymentAuditEntry {
  actorId: string | null;
  action: string;
  before: Prisma.InputJsonValue;
  after: Prisma.InputJsonValue;
}

export interface PaymentFilter {
  status?: PaymentStatus;
  method?: PaymentMethod;
  orderId?: string;
  from: Date;
  to: Date;
  limit: number;
}

export interface PaymentsRepository {
  /** Inserts the payment; a SUCCEEDED one updates the order's `amountPaid` in the same transaction. */
  create(data: NewPayment, audit: PaymentAuditEntry | null): Promise<StoredPayment>;
  findById(id: string): Promise<StoredPayment | null>;
  findByProviderSessionId(sessionId: string): Promise<StoredPayment | null>;
  findByProviderRef(providerRef: string): Promise<StoredPayment | null>;
  findByRefundRef(refundRef: string): Promise<StoredPayment | null>;
  /** The newest PENDING gateway checkout for the order created after `since`, if any. */
  findOpenCheckout(orderId: string, since: Date): Promise<StoredPayment | null>;
  /**
   * Compare-and-set: applies the patch only while the status is one of `from` (and, with
   * `refundRequested`, the refund flag matches), then recomputes the order's `amountPaid`.
   * Null when the payment had moved on.
   */
  update(
    id: string,
    from: readonly PaymentStatus[],
    patch: PaymentPatch,
    audit: PaymentAuditEntry | null,
    guard?: { refundRequested: boolean },
  ): Promise<StoredPayment | null>;
  list(filter: PaymentFilter): Promise<Payment[]>;
  totals(
    filter: Omit<PaymentFilter, 'limit' | 'status'>,
  ): Promise<{ method: PaymentMethod; count: number; amount: number }[]>;
  reconciliation(now: Date): Promise<ReconciliationIssue[]>;
  /** Stores a webhook delivery; `alreadyProcessed` when this id was handled before. */
  recordWebhookEvent(event: {
    id: string;
    provider: string;
    type: string;
    payload: unknown;
  }): Promise<{ alreadyProcessed: boolean }>;
  markWebhookEvent(id: string, error: string | null): Promise<void>;
}

// ─── Mapping ──────────────────────────────────────────────────────────────

const paymentInclude = {
  order: {
    select: {
      id: true,
      number: true,
      status: true,
      total: true,
      amountPaid: true,
      tableSessionId: true,
      table: { select: { id: true, label: true, assignedWaiterId: true } },
    },
  },
  recordedBy: { select: { id: true, name: true } },
} as const satisfies Prisma.PaymentInclude;

type PaymentRow = Prisma.PaymentGetPayload<{ include: typeof paymentInclude }>;

const iso = (date: Date | null) => (date ? date.toISOString() : null);

function toStored(row: PaymentRow): StoredPayment {
  const { order } = row;
  return {
    tableSessionId: order.tableSessionId,
    assignedWaiterId: order.table.assignedWaiterId,
    providerSessionId: row.providerSessionId,
    checkoutUrl: row.checkoutUrl,
    payment: {
      id: row.id,
      order: {
        id: order.id,
        number: order.number,
        status: order.status,
        total: order.total,
        amountPaid: order.amountPaid,
      },
      table: { id: order.table.id, label: order.table.label },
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
      recordedBy: row.recordedBy,
      refundRequestedAt: iso(row.refundRequestedAt),
      paidAt: iso(row.paidAt),
      cancelledAt: iso(row.cancelledAt),
      refundedAt: iso(row.refundedAt),
      createdAt: row.createdAt.toISOString(),
    },
  };
}

type Tx = Prisma.TransactionClient;

/** Re-derives the order's paid amount from its succeeded payments. */
async function syncAmountPaid(tx: Tx, orderId: string): Promise<void> {
  const { _sum } = await tx.payment.aggregate({
    where: { orderId, status: 'SUCCEEDED' },
    _sum: { amount: true },
  });
  await tx.order.update({ where: { id: orderId }, data: { amountPaid: _sum.amount ?? 0 } });
}

async function writeAudit(tx: Tx, paymentId: string, audit: PaymentAuditEntry | null) {
  if (audit) {
    await tx.auditLog.create({ data: { ...audit, entityType: 'Payment', entityId: paymentId } });
  }
}

// ─── Repository ───────────────────────────────────────────────────────────

export function createPaymentsRepository(prisma: PrismaClient): PaymentsRepository {
  const findOne = async (where: Prisma.PaymentWhereUniqueInput) => {
    const row = await prisma.payment.findUnique({ where, include: paymentInclude });
    return row ? toStored(row) : null;
  };

  return {
    create(data, audit) {
      return prisma.$transaction(async (tx) => {
        const row = await tx.payment.create({ data, select: { id: true } });
        if (data.status === 'SUCCEEDED') await syncAmountPaid(tx, data.orderId);
        await writeAudit(tx, row.id, audit);
        return toStored(
          await tx.payment.findUniqueOrThrow({ where: { id: row.id }, include: paymentInclude }),
        );
      });
    },

    findById: (id) => findOne({ id }),
    findByProviderSessionId: (providerSessionId) => findOne({ providerSessionId }),
    findByProviderRef: (providerRef) => findOne({ providerRef }),
    findByRefundRef: (refundRef) => findOne({ refundRef }),

    async findOpenCheckout(orderId, since) {
      const row = await prisma.payment.findFirst({
        where: {
          orderId,
          status: 'PENDING',
          method: 'ONLINE',
          checkoutUrl: { not: null },
          createdAt: { gte: since },
        },
        orderBy: { createdAt: 'desc' },
        include: paymentInclude,
      });
      return row ? toStored(row) : null;
    },

    update(id, from, patch, audit, guard) {
      return prisma.$transaction(async (tx) => {
        const { count } = await tx.payment.updateMany({
          where: {
            id,
            status: { in: [...from] },
            ...(guard ? { refundRequestedAt: guard.refundRequested ? { not: null } : null } : {}),
          },
          data: patch,
        });
        if (count === 0) return null;
        const { orderId } = await tx.payment.findUniqueOrThrow({
          where: { id },
          select: { orderId: true },
        });
        await syncAmountPaid(tx, orderId);
        await writeAudit(tx, id, audit);
        return toStored(
          await tx.payment.findUniqueOrThrow({ where: { id }, include: paymentInclude }),
        );
      });
    },

    async list({ status, method, orderId, from, to, limit }) {
      const rows = await prisma.payment.findMany({
        where: { status, method, orderId, createdAt: { gte: from, lt: to } },
        include: paymentInclude,
        orderBy: { createdAt: 'desc' },
        take: limit,
      });
      return rows.map((row) => toStored(row).payment);
    },

    async totals({ method, orderId, from, to }) {
      const groups = await prisma.payment.groupBy({
        by: ['method'],
        where: {
          method,
          orderId,
          status: 'SUCCEEDED',
          paidAt: { gte: from, lt: to },
        },
        _count: { _all: true },
        _sum: { amount: true },
      });
      return groups.map((group) => ({
        method: group.method,
        count: group._count._all,
        amount: group._sum.amount ?? 0,
      }));
    },

    async reconciliation(now) {
      const orderSelect = {
        id: true,
        number: true,
        status: true,
        total: true,
        amountPaid: true,
        currency: true,
        updatedAt: true,
        table: { select: { id: true, label: true } },
      } as const satisfies Prisma.OrderSelect;
      type OrderRow = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;
      const order = ({ updatedAt: _updatedAt, ...rest }: OrderRow) => rest;
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

      const [paidCancelled, overpaid, completedUnpaid, stale, refunds] = await Promise.all([
        prisma.order.findMany({
          where: { status: 'CANCELLED', amountPaid: { gt: 0 } },
          select: orderSelect,
          orderBy: { updatedAt: 'desc' },
          take: 100,
        }),
        prisma.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "orders" WHERE "amountPaid" > "total" ORDER BY "updatedAt" DESC LIMIT 100`,
        prisma.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "orders"
          WHERE "status" = 'COMPLETED' AND "amountPaid" < "total" AND "completedAt" >= ${weekAgo}
          ORDER BY "completedAt" DESC LIMIT 100`,
        prisma.payment.findMany({
          where: {
            status: 'PENDING',
            method: 'ONLINE',
            createdAt: { lt: new Date(now.getTime() - STALE_PAYMENT_MINUTES * 60 * 1000) },
          },
          select: { id: true, createdAt: true, order: { select: orderSelect } },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
        prisma.payment.findMany({
          where: { status: 'SUCCEEDED', refundRequestedAt: { not: null } },
          select: { id: true, refundRequestedAt: true, order: { select: orderSelect } },
          orderBy: { refundRequestedAt: 'desc' },
          take: 100,
        }),
      ]);

      const byIds = async (ids: string[]) =>
        ids.length === 0
          ? []
          : prisma.order.findMany({ where: { id: { in: ids } }, select: orderSelect });
      const [overpaidOrders, unpaidOrders] = await Promise.all([
        byIds(overpaid.map((row) => row.id)),
        byIds(completedUnpaid.map((row) => row.id)),
      ]);

      const orderIssue = (kind: ReconciliationIssue['kind']) => (row: OrderRow) => ({
        kind,
        order: order(row),
        paymentId: null,
        since: row.updatedAt.toISOString(),
      });
      return [
        ...paidCancelled.map(orderIssue('PAID_BUT_CANCELLED')),
        ...overpaidOrders.map(orderIssue('OVERPAID')),
        ...unpaidOrders.map(orderIssue('COMPLETED_UNPAID')),
        ...stale.map((row) => ({
          kind: 'PENDING_TOO_LONG' as const,
          order: order(row.order),
          paymentId: row.id,
          since: row.createdAt.toISOString(),
        })),
        ...refunds.map((row) => ({
          kind: 'REFUND_PENDING' as const,
          order: order(row.order),
          paymentId: row.id,
          since: (row.refundRequestedAt ?? now).toISOString(),
        })),
      ];
    },

    async recordWebhookEvent({ id, provider, type, payload }) {
      const existing = await prisma.paymentWebhookEvent.findUnique({
        where: { id },
        select: { processedAt: true },
      });
      if (existing) return { alreadyProcessed: existing.processedAt !== null };
      try {
        await prisma.paymentWebhookEvent.create({
          data: { id, provider, type, payload: payload as Prisma.InputJsonValue },
        });
      } catch (error) {
        // A concurrent delivery of the same event inserted it first; let that one finish.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          return { alreadyProcessed: true };
        }
        throw error;
      }
      return { alreadyProcessed: false };
    },

    async markWebhookEvent(id, error) {
      await prisma.paymentWebhookEvent.update({
        where: { id },
        data: error ? { error } : { processedAt: new Date(), error: null },
      });
    },
  };
}

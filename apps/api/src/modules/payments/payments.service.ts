import { API_ERROR_CODES, orderBalance, REALTIME_EVENTS, REALTIME_ROOMS } from '@resto/shared';
import type {
  GuestCheckoutResponse,
  GuestPayment,
  GuestSessionResponse,
  ListPaymentsQuery,
  Order,
  Payment,
  PaymentListResponse,
  PaymentReasonInput,
  PaymentStatus,
  RecordPaymentInput,
  ReconciliationResponse,
  StaffUser,
  StartCheckoutInput,
} from '@resto/shared';

import { AppError } from '@/lib/app-error';
import type { Logger } from '@/lib/logger';
import type { RealtimePublisher } from '@/realtime/publisher';

import type { StoredPayment, PaymentsRepository } from './payments.repository';
import { PaymentGatewayError, WebhookSignatureError } from './providers/types';
import type { GatewayPaymentUpdate, GatewayRefundUpdate, PaymentGateway } from './providers/types';

/** The slices of the orders service this module uses. */
export interface OrdersAccess {
  get(orderId: string): Promise<Order>;
  getForSession(tableSessionId: string, orderId: string): Promise<Order>;
  changeStatus(
    orderId: string,
    input: { status: 'PLACED' },
    actor: { kind: 'system' },
  ): Promise<Order>;
}

export interface PaymentsServiceOptions {
  repository: PaymentsRepository;
  orders: OrdersAccess;
  publisher: RealtimePublisher;
  /** Null when no gateway is configured. */
  gateway: PaymentGateway | null;
  /** `features.onlinePayments` from the restaurant config. */
  onlinePaymentsFeature: boolean;
  /** Origin guests use, for the gateway's return link (e.g. https://bistro.example). */
  publicWebUrl: string;
  logger: Logger;
  now?: () => Date;
}

export interface PaymentsService {
  readonly onlinePayments: boolean;
  startGuestCheckout(
    guest: GuestSessionResponse,
    input: StartCheckoutInput,
  ): Promise<GuestCheckoutResponse>;
  /** Re-reads a guest's pending online payment from the gateway (after the redirect back). */
  refreshGuestPayment(guest: GuestSessionResponse, paymentId: string): Promise<GuestPayment>;
  handleWebhook(rawBody: string, headers: Record<string, string>): Promise<void>;
  recordPayment(staff: StaffUser, orderId: string, input: RecordPaymentInput): Promise<Payment>;
  listForOrder(orderId: string): Promise<Payment[]>;
  list(query: ListPaymentsQuery): Promise<PaymentListResponse>;
  reconciliation(): Promise<ReconciliationResponse>;
  /** Asks the gateway for the latest state of a pending online payment. */
  sync(paymentId: string): Promise<Payment>;
  voidPayment(staff: StaffUser, paymentId: string, input: PaymentReasonInput): Promise<Payment>;
  refund(staff: StaffUser, paymentId: string, input: PaymentReasonInput): Promise<Payment>;
}

/** A gateway checkout link is reused for this long instead of opening another session. */
const CHECKOUT_REUSE_MS = 20 * 60 * 1000;
/** Statuses a gateway success may move a payment out of: success always wins. */
const SUCCESS_FROM: readonly PaymentStatus[] = ['PENDING', 'FAILED', 'CANCELLED'];

function toGuestPayment(payment: Payment): GuestPayment {
  return {
    id: payment.id,
    orderId: payment.order.id,
    status: payment.status,
    amount: payment.amount,
    currency: payment.currency,
  };
}

function unavailable(message: string) {
  return new AppError(API_ERROR_CODES.paymentUnavailable, 503, message);
}

export function createPaymentsService(options: PaymentsServiceOptions): PaymentsService {
  const { repository, orders, publisher, gateway, logger } = options;
  const now = options.now ?? (() => new Date());
  const onlinePayments = options.onlinePaymentsFeature && gateway !== null;
  const notFound = () => AppError.notFound('Payment not found');

  function publish(stored: StoredPayment): void {
    publisher.publish(REALTIME_EVENTS.paymentUpdated, stored.payment, [
      REALTIME_ROOMS.admin,
      stored.assignedWaiterId
        ? REALTIME_ROOMS.waiter(stored.assignedWaiterId)
        : REALTIME_ROOMS.waiters,
      ...(stored.tableSessionId ? [REALTIME_ROOMS.table(stored.tableSessionId)] : []),
    ]);
  }

  /** Pay-first orders go to the kitchen once fully paid. */
  async function releaseIfPaid(stored: StoredPayment): Promise<void> {
    const { order } = stored.payment;
    if (order.status !== 'PENDING_PAYMENT' || order.amountPaid < order.total) return;
    try {
      await orders.changeStatus(order.id, { status: 'PLACED' }, { kind: 'system' });
    } catch (error) {
      // Another request placed or cancelled it meanwhile; reconciliation shows any leftover.
      logger.warn({ err: error, orderId: order.id }, 'Paid order could not be placed');
    }
  }

  async function requirePayment(id: string): Promise<StoredPayment> {
    const stored = await repository.findById(id);
    if (!stored) throw notFound();
    return stored;
  }

  async function applyPaymentUpdate(update: GatewayPaymentUpdate): Promise<StoredPayment | null> {
    const stored =
      (update.paymentId ? await repository.findById(update.paymentId) : null) ??
      (update.sessionId ? await repository.findByProviderSessionId(update.sessionId) : null) ??
      (await repository.findByProviderRef(update.providerRef));
    if (!stored) {
      logger.warn({ providerRef: update.providerRef }, 'Gateway payment matches no payment');
      return null;
    }
    const at = now();
    let updated: StoredPayment | null = null;
    switch (update.status) {
      case 'SUCCEEDED':
        updated = await repository.update(
          stored.payment.id,
          SUCCESS_FROM,
          { status: 'SUCCEEDED', providerRef: update.providerRef, paidAt: at, failureReason: null },
          null,
        );
        break;
      case 'FAILED':
      case 'CANCELLED':
        // Only a pending payment fails; a retry inside the same checkout may still succeed.
        updated = await repository.update(
          stored.payment.id,
          ['PENDING'],
          {
            status: update.status,
            providerRef: update.providerRef,
            failureReason: update.failureReason ?? update.status.toLowerCase(),
            ...(update.status === 'CANCELLED' ? { cancelledAt: at } : {}),
          },
          null,
        );
        break;
      case 'PENDING':
        return stored;
    }
    if (!updated) return requirePayment(stored.payment.id);
    publish(updated);
    if (updated.payment.status === 'SUCCEEDED') await releaseIfPaid(updated);
    return updated;
  }

  async function applyRefundUpdate(update: GatewayRefundUpdate): Promise<void> {
    const stored =
      (await repository.findByRefundRef(update.refundRef)) ??
      (await repository.findByProviderRef(update.providerRef));
    if (!stored) {
      logger.warn({ refundRef: update.refundRef }, 'Gateway refund matches no payment');
      return;
    }
    if (update.status === 'PENDING') return;
    const updated =
      update.status === 'SUCCEEDED'
        ? await repository.update(
            stored.payment.id,
            ['SUCCEEDED'],
            { status: 'REFUNDED', refundRef: update.refundRef, refundedAt: now() },
            null,
          )
        : await repository.update(
            stored.payment.id,
            ['SUCCEEDED'],
            { refundRequestedAt: null, failureReason: 'refund_failed' },
            null,
          );
    if (updated) publish(updated);
  }

  function requireGateway(): PaymentGateway {
    if (!onlinePayments || !gateway) throw unavailable('Online payment is not available');
    return gateway;
  }

  return {
    onlinePayments,

    async startGuestCheckout(guest, input) {
      const activeGateway = requireGateway();
      const order = await orders.getForSession(guest.session.id, input.orderId);
      if (order.status === 'CANCELLED') {
        throw new AppError(API_ERROR_CODES.conflict, 409, 'This order was cancelled');
      }
      const due = orderBalance(order);
      if (due === 0) {
        throw new AppError(API_ERROR_CODES.nothingToPay, 409, 'This order is already paid');
      }

      const open = await repository.findOpenCheckout(
        order.id,
        new Date(now().getTime() - CHECKOUT_REUSE_MS),
      );
      if (open?.checkoutUrl && open.payment.amount === due) {
        return { payment: toGuestPayment(open.payment), checkoutUrl: open.checkoutUrl };
      }

      const created = await repository.create(
        {
          orderId: order.id,
          provider: activeGateway.id,
          method: 'ONLINE',
          status: 'PENDING',
          amount: due,
          currency: order.currency,
          note: null,
          recordedById: null,
          paidAt: null,
        },
        null,
      );
      const returnUrl = new URL(
        `${input.returnPath}?payment=${created.payment.id}`,
        options.publicWebUrl,
      ).toString();

      try {
        const session = await activeGateway.createCheckout({
          paymentId: created.payment.id,
          orderId: order.id,
          orderNumber: order.number,
          amount: due,
          currency: order.currency,
          returnUrl,
        });
        const updated = await repository.update(
          created.payment.id,
          ['PENDING'],
          {
            providerSessionId: session.sessionId,
            checkoutUrl: session.checkoutUrl,
            chargeAmount: session.chargeAmount,
            chargeCurrency: session.chargeCurrency,
          },
          null,
        );
        return {
          payment: toGuestPayment((updated ?? created).payment),
          checkoutUrl: session.checkoutUrl,
        };
      } catch (error) {
        logger.error({ err: error, orderId: order.id }, 'Could not start online checkout');
        await repository.update(
          created.payment.id,
          ['PENDING'],
          { status: 'FAILED', failureReason: 'checkout_failed' },
          null,
        );
        throw unavailable('Online payment could not be started');
      }
    },

    async refreshGuestPayment(guest, paymentId) {
      const stored = await repository.findById(paymentId);
      // Another table's payment looks exactly like a missing one.
      if (!stored || stored.tableSessionId !== guest.session.id) throw notFound();
      if (stored.payment.status !== 'PENDING' || !stored.providerSessionId || !gateway) {
        return toGuestPayment(stored.payment);
      }
      try {
        const update = await gateway.getCheckoutStatus(stored.providerSessionId);
        if (update) {
          const applied = await applyPaymentUpdate({ ...update, paymentId: stored.payment.id });
          if (applied) return toGuestPayment(applied.payment);
        }
      } catch (error) {
        // The webhook still arrives later; show the guest what we know now.
        logger.warn({ err: error, paymentId }, 'Payment status check failed');
      }
      return toGuestPayment(stored.payment);
    },

    async handleWebhook(rawBody, headers) {
      if (!gateway) throw unavailable('No payment gateway is configured');
      let event;
      try {
        event = gateway.parseWebhook(rawBody, headers);
      } catch (error) {
        if (error instanceof WebhookSignatureError) {
          logger.warn({ err: error }, 'Rejected payment webhook');
          throw new AppError(API_ERROR_CODES.unauthenticated, 401, 'Invalid signature');
        }
        throw error;
      }

      const { alreadyProcessed } = await repository.recordWebhookEvent({
        id: event.eventId,
        provider: gateway.id,
        type: event.type,
        payload: event.payload,
      });
      if (alreadyProcessed) return;

      try {
        if (event.update?.kind === 'payment') await applyPaymentUpdate(event.update);
        if (event.update?.kind === 'refund') await applyRefundUpdate(event.update);
        await repository.markWebhookEvent(event.eventId, null);
      } catch (error) {
        // Leave it unprocessed so the gateway's retry applies it again.
        await repository
          .markWebhookEvent(event.eventId, error instanceof Error ? error.message : 'error')
          .catch(() => undefined);
        throw error;
      }
    },

    async recordPayment(staff, orderId, input) {
      const order = await orders.get(orderId);
      if (order.status === 'CANCELLED') {
        throw new AppError(API_ERROR_CODES.conflict, 409, 'This order was cancelled');
      }
      const due = orderBalance(order);
      if (due === 0) {
        throw new AppError(API_ERROR_CODES.nothingToPay, 409, 'This order is already paid');
      }
      if (input.amount > due) {
        throw new AppError(API_ERROR_CODES.validation, 400, 'More than the amount due', { due });
      }
      const stored = await repository.create(
        {
          orderId,
          provider: 'manual',
          method: input.method,
          status: 'SUCCEEDED',
          amount: input.amount,
          currency: order.currency,
          note: input.note ?? null,
          recordedById: staff.id,
          paidAt: now(),
        },
        {
          actorId: staff.id,
          action: 'payment.recorded',
          before: { amountPaid: order.amountPaid },
          after: { method: input.method, amount: input.amount },
        },
      );
      publish(stored);
      await releaseIfPaid(stored);
      return (await requirePayment(stored.payment.id)).payment;
    },

    async listForOrder(orderId) {
      await orders.get(orderId);
      return repository.list({
        orderId,
        from: new Date(0),
        to: new Date(now().getTime() + 60_000),
        limit: 100,
      });
    },

    async list(query) {
      // Default window: the last 24 hours, up to and including now.
      const to = query.to ? new Date(query.to) : new Date(now().getTime() + 1);
      const from = query.from ? new Date(query.from) : new Date(to.getTime() - 24 * 3600 * 1000);
      if (from >= to) {
        throw new AppError(API_ERROR_CODES.validation, 400, '`from` must be before `to`');
      }
      const filter = { method: query.method, orderId: query.orderId, from, to };
      const [payments, totals] = await Promise.all([
        repository.list({ ...filter, status: query.status, limit: query.limit }),
        repository.totals(filter),
      ]);
      return { payments, totals };
    },

    async reconciliation() {
      return { issues: await repository.reconciliation(now()) };
    },

    async sync(paymentId) {
      const stored = await requirePayment(paymentId);
      if (stored.payment.status !== 'PENDING' || !stored.providerSessionId) return stored.payment;
      if (!gateway) throw unavailable('No payment gateway is configured');
      let update: GatewayPaymentUpdate | null;
      try {
        update = await gateway.getCheckoutStatus(stored.providerSessionId);
      } catch (error) {
        logger.warn({ err: error, paymentId }, 'Payment status check failed');
        throw unavailable('The payment gateway did not answer');
      }
      if (!update) return stored.payment;
      return ((await applyPaymentUpdate({ ...update, paymentId })) ?? stored).payment;
    },

    async voidPayment(staff, paymentId, input) {
      const stored = await requirePayment(paymentId);
      if (stored.payment.provider !== 'manual') {
        throw new AppError(
          API_ERROR_CODES.conflict,
          409,
          'Online payments are refunded, not voided',
        );
      }
      const updated = await repository.update(
        paymentId,
        ['SUCCEEDED'],
        { status: 'CANCELLED', cancelledAt: now(), failureReason: null },
        {
          actorId: staff.id,
          action: 'payment.voided',
          before: { status: stored.payment.status, amount: stored.payment.amount },
          after: { status: 'CANCELLED', reason: input.reason },
        },
      );
      if (!updated) {
        throw new AppError(API_ERROR_CODES.conflict, 409, 'Only a recorded payment can be voided');
      }
      publish(updated);
      return updated.payment;
    },

    async refund(staff, paymentId, input) {
      const stored = await requirePayment(paymentId);
      const { payment } = stored;
      if (payment.provider === 'manual' || !payment.providerRef) {
        throw new AppError(
          API_ERROR_CODES.conflict,
          409,
          'Only online payments are refunded here; void a recorded payment instead',
        );
      }
      if (!gateway || gateway.id !== payment.provider) {
        throw unavailable('The payment gateway is not configured');
      }
      // Claim the refund first, so a double click cannot ask the gateway twice.
      const marked = await repository.update(
        paymentId,
        ['SUCCEEDED'],
        { refundRequestedAt: now(), failureReason: null },
        {
          actorId: staff.id,
          action: 'payment.refund_requested',
          before: { status: payment.status, amount: payment.amount },
          after: { reason: input.reason },
        },
        { refundRequested: false },
      );
      if (!marked) {
        throw new AppError(API_ERROR_CODES.conflict, 409, 'This payment cannot be refunded now');
      }
      let result: GatewayRefundUpdate;
      try {
        result = await gateway.refund(payment.providerRef, input.reason);
      } catch (error) {
        logger.error({ err: error, paymentId }, 'Refund request failed');
        await repository.update(
          paymentId,
          ['SUCCEEDED'],
          { refundRequestedAt: null, failureReason: 'refund_failed' },
          null,
        );
        throw unavailable(
          error instanceof PaymentGatewayError ? 'The gateway refused the refund' : 'Refund failed',
        );
      }
      await repository.update(paymentId, ['SUCCEEDED'], { refundRef: result.refundRef }, null);
      await applyRefundUpdate(result);
      const latest = await requirePayment(paymentId);
      publish(latest);
      return latest.payment;
    },
  };
}

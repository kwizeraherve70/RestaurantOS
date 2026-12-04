import DodoPayments, { APIError } from 'dodopayments';
import type { IntentStatus, Payment as DodoPayment } from 'dodopayments/resources/payments';

import { convertForCharge } from './currency';
import type { ChargeConversion } from './currency';
import { PaymentGatewayError, WebhookSignatureError } from './types';
import type {
  GatewayPaymentStatus,
  GatewayPaymentUpdate,
  GatewayRefundUpdate,
  GatewayWebhookEvent,
  PaymentGateway,
} from './types';

export interface DodoGatewayOptions {
  apiKey: string;
  webhookKey: string;
  environment: 'test_mode' | 'live_mode';
  /** A one-time product with "Pay What You Want" on; each checkout sets its price. */
  productId: string;
  /** The product's currency and the fixed rate from the restaurant's currency. */
  conversion: ChargeConversion;
  timeoutMs?: number;
  /** For tests. */
  client?: DodoPayments;
}

/** Statuses after which a Dodo payment can no longer change on its own. */
function toStatus(status: IntentStatus | null | undefined): GatewayPaymentStatus {
  switch (status) {
    case 'succeeded':
      return 'SUCCEEDED';
    case 'failed':
      return 'FAILED';
    case 'cancelled':
      return 'CANCELLED';
    default:
      return 'PENDING';
  }
}

function metadataString(metadata: DodoPayment['metadata'] | undefined, key: string) {
  const value = metadata?.[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function paymentUpdate(
  payment: DodoPayment,
  status: GatewayPaymentStatus = toStatus(payment.status),
): GatewayPaymentUpdate {
  return {
    kind: 'payment',
    paymentId: metadataString(payment.metadata, 'payment_id'),
    sessionId: payment.checkout_session_id ?? null,
    providerRef: payment.payment_id,
    status,
    amount: payment.total_amount,
    currency: payment.currency,
    failureReason:
      status === 'FAILED' ? (payment.error_code ?? payment.error_message ?? 'failed') : null,
  };
}

function wrap(error: unknown, action: string): never {
  if (error instanceof APIError) {
    throw new PaymentGatewayError('dodo', `Dodo ${action} failed: ${error.message}`, error.status, {
      cause: error,
    });
  }
  throw new PaymentGatewayError('dodo', `Dodo ${action} failed`, undefined, { cause: error });
}

/** Dodo Payments (merchant of record) via hosted checkout sessions and Standard Webhooks. */
export function createDodoGateway(options: DodoGatewayOptions): PaymentGateway {
  const client =
    options.client ??
    new DodoPayments({
      bearerToken: options.apiKey,
      webhookKey: options.webhookKey,
      environment: options.environment,
      timeout: options.timeoutMs ?? 20_000,
      // Checkout creation has no idempotency key; a blind retry could open a second session.
      maxRetries: 0,
    });

  return {
    id: 'dodo',

    async createCheckout(request) {
      const chargeAmount = convertForCharge(request.amount, request.currency, options.conversion);
      try {
        const session = await client.checkoutSessions.create({
          product_cart: [{ product_id: options.productId, quantity: 1, amount: chargeAmount }],
          return_url: request.returnUrl,
          cancel_url: request.returnUrl,
          metadata: {
            payment_id: request.paymentId,
            order_id: request.orderId,
            order_number: request.orderNumber,
            order_amount: request.amount,
            order_currency: request.currency,
          },
        });
        if (!session.checkout_url) {
          throw new PaymentGatewayError('dodo', 'Dodo returned no checkout URL');
        }
        return {
          sessionId: session.session_id,
          checkoutUrl: session.checkout_url,
          chargeAmount,
          chargeCurrency: options.conversion.chargeCurrency,
        };
      } catch (error) {
        if (error instanceof PaymentGatewayError) throw error;
        wrap(error, 'checkout');
      }
    },

    async getCheckoutStatus(sessionId) {
      try {
        const session = await client.checkoutSessions.retrieve(sessionId);
        if (!session.payment_id) return null;
        const payment = await client.payments.retrieve(session.payment_id);
        return paymentUpdate(payment);
      } catch (error) {
        wrap(error, 'status check');
      }
    },

    parseWebhook(rawBody, headers) {
      let event: ReturnType<typeof client.webhooks.unwrap>;
      try {
        // Always pass headers: the SDK skips verification when they are undefined.
        event = client.webhooks.unwrap(rawBody, { headers, key: options.webhookKey });
      } catch (error) {
        throw new WebhookSignatureError(undefined, { cause: error });
      }
      const eventId = headers['webhook-id'];
      if (!eventId) throw new WebhookSignatureError('Missing webhook-id');

      let update: GatewayWebhookEvent['update'] = null;
      switch (event.type) {
        case 'payment.succeeded':
          update = paymentUpdate(event.data, 'SUCCEEDED');
          break;
        case 'payment.failed':
          update = paymentUpdate(event.data, 'FAILED');
          break;
        case 'payment.cancelled':
          update = paymentUpdate(event.data, 'CANCELLED');
          break;
        case 'payment.processing':
          update = paymentUpdate(event.data, 'PENDING');
          break;
        case 'refund.succeeded':
        case 'refund.failed':
          update = {
            kind: 'refund',
            refundRef: event.data.refund_id,
            providerRef: event.data.payment_id,
            status: event.type === 'refund.succeeded' ? 'SUCCEEDED' : 'FAILED',
          };
          break;
        default:
          break;
      }
      return { eventId, type: event.type, payload: event, update };
    },

    async refund(providerRef, reason): Promise<GatewayRefundUpdate> {
      try {
        const refund = await client.refunds.create({ payment_id: providerRef, reason });
        return {
          kind: 'refund',
          refundRef: refund.refund_id,
          providerRef: refund.payment_id,
          status:
            refund.status === 'succeeded'
              ? 'SUCCEEDED'
              : refund.status === 'failed'
                ? 'FAILED'
                : 'PENDING',
        };
      } catch (error) {
        wrap(error, 'refund');
      }
    },
  };
}

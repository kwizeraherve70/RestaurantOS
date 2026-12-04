/**
 * Online payment gateways sit behind this interface; only files in this folder import a
 * gateway SDK. Amounts are integers in the smallest unit of their currency.
 */

export type GatewayPaymentStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';

export interface CheckoutRequest {
  /** Our Payment id; sent as metadata so webhooks can find the row. */
  paymentId: string;
  orderId: string;
  orderNumber: number;
  /** Amount owed in the order's currency. */
  amount: number;
  currency: string;
  /** Where the gateway sends the guest after paying (or giving up). */
  returnUrl: string;
}

export interface CheckoutSession {
  sessionId: string;
  checkoutUrl: string;
  /** What the gateway will actually charge (may be another currency). */
  chargeAmount: number;
  chargeCurrency: string;
}

export interface GatewayPaymentUpdate {
  kind: 'payment';
  /** Our Payment id from metadata, when the gateway echoed it. */
  paymentId: string | null;
  sessionId: string | null;
  providerRef: string;
  status: GatewayPaymentStatus;
  amount: number;
  currency: string;
  failureReason: string | null;
}

export interface GatewayRefundUpdate {
  kind: 'refund';
  refundRef: string;
  providerRef: string;
  status: 'SUCCEEDED' | 'FAILED' | 'PENDING';
}

export interface GatewayWebhookEvent {
  /** Unique per delivery (retries reuse it). */
  eventId: string;
  type: string;
  payload: unknown;
  /** Null for events this system does not act on. */
  update: GatewayPaymentUpdate | GatewayRefundUpdate | null;
}

export interface PaymentGateway {
  /** Stored on Payment.provider, e.g. "dodo". */
  readonly id: string;
  createCheckout(request: CheckoutRequest): Promise<CheckoutSession>;
  /** Current state of a checkout session; null while the guest has not paid yet. */
  getCheckoutStatus(sessionId: string): Promise<GatewayPaymentUpdate | null>;
  /**
   * Verifies the signature and parses a webhook delivery.
   * Throws `WebhookSignatureError` when it was not signed by the gateway.
   */
  parseWebhook(rawBody: string, headers: Record<string, string>): GatewayWebhookEvent;
  /** Full refund of a succeeded payment. */
  refund(providerRef: string, reason: string): Promise<GatewayRefundUpdate>;
}

export class WebhookSignatureError extends Error {
  constructor(message = 'Invalid webhook signature', options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'WebhookSignatureError';
  }
}

/** The gateway refused or could not be reached. */
export class PaymentGatewayError extends Error {
  constructor(
    readonly gateway: string,
    message: string,
    readonly status?: number,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'PaymentGatewayError';
  }
}

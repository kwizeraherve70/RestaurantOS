import { WebhookSignatureError } from '@/modules/payments/providers/types';
import type {
  CheckoutRequest,
  GatewayPaymentUpdate,
  GatewayRefundUpdate,
  GatewayWebhookEvent,
  PaymentGateway,
} from '@/modules/payments/providers/types';

export const FAKE_WEBHOOK_SECRET = 'fake-signature';

/**
 * Scriptable gateway. Webhooks are JSON `{ id, update }` with header
 * `webhook-signature: fake-signature`; anything else is rejected like a bad signature.
 */
export function createFakePaymentGateway() {
  const state = {
    checkouts: [] as CheckoutRequest[],
    /** Session id → what `getCheckoutStatus` returns. */
    sessionStatus: new Map<string, GatewayPaymentUpdate | null>(),
    refunds: [] as { providerRef: string; reason: string }[],
    failCheckout: false,
    failRefund: false,
    refundStatus: 'PENDING' as GatewayRefundUpdate['status'],
  };

  const gateway: PaymentGateway = {
    id: 'dodo',
    async createCheckout(request) {
      if (state.failCheckout) throw new Error('gateway down');
      state.checkouts.push(request);
      const n = state.checkouts.length;
      return {
        sessionId: `cks_${n}`,
        checkoutUrl: `https://checkout.test/session/cks_${n}`,
        chargeAmount: Math.round((request.amount * 100) / 1450),
        chargeCurrency: 'USD',
      };
    },
    async getCheckoutStatus(sessionId) {
      return state.sessionStatus.get(sessionId) ?? null;
    },
    parseWebhook(rawBody, headers): GatewayWebhookEvent {
      if (headers['webhook-signature'] !== FAKE_WEBHOOK_SECRET) throw new WebhookSignatureError();
      const parsed = JSON.parse(rawBody) as {
        id: string;
        type?: string;
        update: GatewayWebhookEvent['update'];
      };
      return {
        eventId: parsed.id,
        type: parsed.type ?? parsed.update?.kind ?? 'other',
        payload: parsed,
        update: parsed.update,
      };
    },
    async refund(providerRef, reason) {
      if (state.failRefund) throw new Error('refund refused');
      state.refunds.push({ providerRef, reason });
      return {
        kind: 'refund',
        refundRef: `rfn_${state.refunds.length}`,
        providerRef,
        status: state.refundStatus,
      };
    },
  };
  return { gateway, state };
}

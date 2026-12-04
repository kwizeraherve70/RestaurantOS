import DodoPayments from 'dodopayments';
import { Webhook } from 'standardwebhooks';
import { describe, expect, it } from 'vitest';

import { createDodoGateway } from './dodo';
import { PaymentGatewayError, WebhookSignatureError } from './types';

const WEBHOOK_KEY = `whsec_${Buffer.from('a-test-webhook-secret-32-bytes!!').toString('base64')}`;

interface Call {
  method: string;
  url: string;
  body: unknown;
}

/** A Dodo client whose HTTP calls are answered from `routes` and recorded in `calls`. */
function fakeClient(routes: Record<string, { status?: number; body: unknown }>) {
  const calls: Call[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = init?.method ?? 'GET';
    calls.push({
      method,
      url,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    const path = new URL(url).pathname;
    const route = routes[`${method} ${path}`];
    if (!route) return new Response(JSON.stringify({ message: 'not found' }), { status: 404 });
    return new Response(JSON.stringify(route.body), {
      status: route.status ?? 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const client = new DodoPayments({
    bearerToken: 'dodo_test_key',
    webhookKey: WEBHOOK_KEY,
    environment: 'test_mode',
    maxRetries: 0,
    fetch: fetch as typeof globalThis.fetch,
  });
  return { client, calls };
}

function gateway(client: DodoPayments) {
  return createDodoGateway({
    apiKey: 'dodo_test_key',
    webhookKey: WEBHOOK_KEY,
    environment: 'test_mode',
    productId: 'pdt_bill',
    conversion: { rate: 1450, chargeCurrency: 'USD' },
    client,
  });
}

function signed(body: object, id = 'msg_1') {
  const payload = JSON.stringify(body);
  const timestamp = new Date();
  const signature = new Webhook(WEBHOOK_KEY).sign(id, timestamp, payload);
  return {
    payload,
    headers: {
      'webhook-id': id,
      'webhook-timestamp': String(Math.floor(timestamp.getTime() / 1000)),
      'webhook-signature': signature,
    },
  };
}

const dodoPayment = (overrides: object = {}) => ({
  payment_id: 'pay_123',
  checkout_session_id: 'cks_1',
  status: 'succeeded',
  total_amount: 1448,
  currency: 'USD',
  metadata: { payment_id: 'our_pay_1', order_id: 'order_1' },
  ...overrides,
});

describe('Dodo gateway', () => {
  it('opens a Pay-What-You-Want checkout for the converted amount', async () => {
    const { client, calls } = fakeClient({
      'POST /checkouts': {
        body: { session_id: 'cks_1', checkout_url: 'https://test.checkout.dodopayments.com/x' },
      },
    });
    const session = await gateway(client).createCheckout({
      paymentId: 'our_pay_1',
      orderId: 'order_1',
      orderNumber: 42,
      amount: 21_000,
      currency: 'RWF',
      returnUrl: 'https://bistro.test/en/t/qr/orders?payment=our_pay_1',
    });
    expect(session).toEqual({
      sessionId: 'cks_1',
      checkoutUrl: 'https://test.checkout.dodopayments.com/x',
      chargeAmount: 1448,
      chargeCurrency: 'USD',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://test.dodopayments.com/checkouts');
    expect(calls[0]?.body).toEqual({
      product_cart: [{ product_id: 'pdt_bill', quantity: 1, amount: 1448 }],
      return_url: 'https://bistro.test/en/t/qr/orders?payment=our_pay_1',
      cancel_url: 'https://bistro.test/en/t/qr/orders?payment=our_pay_1',
      metadata: {
        payment_id: 'our_pay_1',
        order_id: 'order_1',
        order_number: 42,
        order_amount: 21_000,
        order_currency: 'RWF',
      },
    });
  });

  it('turns API errors into PaymentGatewayError without retrying', async () => {
    const { client, calls } = fakeClient({
      'POST /checkouts': { status: 422, body: { message: 'amount below minimum' } },
    });
    const error = await gateway(client)
      .createCheckout({
        paymentId: 'p',
        orderId: 'o',
        orderNumber: 1,
        amount: 100,
        currency: 'RWF',
        returnUrl: 'https://bistro.test/x',
      })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(PaymentGatewayError);
    expect((error as PaymentGatewayError).status).toBe(422);
    expect(calls).toHaveLength(1);
  });

  it('reads a checkout’s payment status', async () => {
    const waiting = fakeClient({
      'GET /checkouts/cks_1': { body: { id: 'cks_1', created_at: '' } },
    });
    expect(await gateway(waiting.client).getCheckoutStatus('cks_1')).toBeNull();

    const { client } = fakeClient({
      'GET /checkouts/cks_1': {
        body: { id: 'cks_1', created_at: '', payment_id: 'pay_123', payment_status: 'failed' },
      },
      'GET /payments/pay_123': {
        body: dodoPayment({ status: 'failed', error_code: 'INSUFFICIENT_FUNDS' }),
      },
    });
    expect(await gateway(client).getCheckoutStatus('cks_1')).toEqual({
      kind: 'payment',
      paymentId: 'our_pay_1',
      sessionId: 'cks_1',
      providerRef: 'pay_123',
      status: 'FAILED',
      amount: 1448,
      currency: 'USD',
      failureReason: 'INSUFFICIENT_FUNDS',
    });
  });

  it('verifies and maps signed payment and refund webhooks', () => {
    const { client } = fakeClient({});
    const dodo = gateway(client);

    const succeeded = signed({
      business_id: 'bus_1',
      type: 'payment.succeeded',
      timestamp: new Date().toISOString(),
      data: dodoPayment(),
    });
    expect(dodo.parseWebhook(succeeded.payload, succeeded.headers)).toMatchObject({
      eventId: 'msg_1',
      type: 'payment.succeeded',
      update: {
        kind: 'payment',
        paymentId: 'our_pay_1',
        providerRef: 'pay_123',
        status: 'SUCCEEDED',
      },
    });

    const refunded = signed(
      {
        business_id: 'bus_1',
        type: 'refund.succeeded',
        timestamp: new Date().toISOString(),
        data: { refund_id: 'rfn_1', payment_id: 'pay_123', status: 'succeeded' },
      },
      'msg_2',
    );
    expect(dodo.parseWebhook(refunded.payload, refunded.headers).update).toEqual({
      kind: 'refund',
      refundRef: 'rfn_1',
      providerRef: 'pay_123',
      status: 'SUCCEEDED',
    });

    const other = signed(
      { business_id: 'b', type: 'subscription.active', timestamp: '', data: {} },
      'msg_3',
    );
    expect(dodo.parseWebhook(other.payload, other.headers).update).toBeNull();
  });

  it('rejects tampered, unsigned or foreign-key webhooks', () => {
    const { client } = fakeClient({});
    const dodo = gateway(client);
    const event = signed({ type: 'payment.succeeded', data: dodoPayment() });

    const tampered = event.payload.replace('1448', '1');
    expect(() => dodo.parseWebhook(tampered, event.headers)).toThrow(WebhookSignatureError);
    expect(() => dodo.parseWebhook(event.payload, {})).toThrow(WebhookSignatureError);

    const otherKey = `whsec_${Buffer.from('another-secret-another-secret-32').toString('base64')}`;
    const foreign = new Webhook(otherKey).sign('msg_1', new Date(), event.payload);
    expect(() =>
      dodo.parseWebhook(event.payload, { ...event.headers, 'webhook-signature': foreign }),
    ).toThrow(WebhookSignatureError);
  });

  it('requests a full refund', async () => {
    const { client, calls } = fakeClient({
      'POST /refunds': {
        body: { refund_id: 'rfn_9', payment_id: 'pay_123', status: 'pending' },
      },
    });
    expect(await gateway(client).refund('pay_123', 'Wrong dish')).toEqual({
      kind: 'refund',
      refundRef: 'rfn_9',
      providerRef: 'pay_123',
      status: 'PENDING',
    });
    expect(calls[0]?.body).toEqual({ payment_id: 'pay_123', reason: 'Wrong dish' });
  });
});

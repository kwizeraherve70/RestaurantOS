import request from 'supertest';
import { describe, expect, it } from 'vitest';

import {
  guestCheckoutResponseSchema,
  paymentListResponseSchema,
  paymentSchema,
  REALTIME_EVENTS,
  reconciliationResponseSchema,
} from '@resto/shared';
import type { Order } from '@resto/shared';

import type { GatewayPaymentUpdate } from '@/modules/payments/providers/types';
import { FAKE_WEBHOOK_SECRET } from '@/test/fake-payment-gateway';
import { FAKE_QR } from '@/test/fake-tables-repository';
import { bearer, seatGuest } from '@/test/helpers';
import { createTestApp } from '@/test/test-app';

type TestApp = ReturnType<typeof createTestApp>;

const BASE = '/api/v1/payments';
const RETURN_PATH = `/en/t/${FAKE_QR.t1}/orders`;

/** Large brochette ×2 (6 000 each) + tilapia ×1 (9 000) = 21 000 RWF. */
const SAMPLE_ORDER = {
  items: [
    { menuItemId: 'item_brochette', quantity: 2, modifierIds: ['mod_large'] },
    { menuItemId: 'item_fish', quantity: 1 },
  ],
};

function payFirstApp(overrides: Parameters<typeof createTestApp>[0] = {}) {
  return createTestApp({
    paymentMode: 'PAY_FIRST',
    onlinePayments: true,
    paymentGateway: true,
    ...overrides,
  });
}

async function placeOrder(testApp: TestApp, qrToken: string = FAKE_QR.t1) {
  const cookie = await seatGuest(testApp, qrToken);
  const response = await request(testApp.app)
    .post('/api/v1/orders/guest')
    .set('Cookie', cookie)
    .send(SAMPLE_ORDER);
  return { cookie, order: response.body as Order };
}

function checkout(testApp: TestApp, cookie: string, orderId: string, returnPath = RETURN_PATH) {
  return request(testApp.app)
    .post(`${BASE}/guest/checkout`)
    .set('Cookie', cookie)
    .send({ orderId, returnPath });
}

let webhookCounter = 0;
function webhook(
  testApp: TestApp,
  update: GatewayPaymentUpdate | { kind: 'refund'; [key: string]: unknown },
  options: { id?: string; signature?: string } = {},
) {
  return request(testApp.app)
    .post(`${BASE}/webhooks/dodo`)
    .set('Content-Type', 'application/json')
    .set('webhook-id', options.id ?? `evt_${++webhookCounter}`)
    .set('webhook-signature', options.signature ?? FAKE_WEBHOOK_SECRET)
    .send(JSON.stringify({ id: options.id ?? `evt_${webhookCounter}`, update }));
}

function paid(paymentId: string, overrides: Partial<GatewayPaymentUpdate> = {}) {
  return {
    kind: 'payment',
    paymentId,
    sessionId: null,
    providerRef: `pay_dodo_${paymentId}`,
    status: 'SUCCEEDED',
    amount: 1448,
    currency: 'USD',
    failureReason: null,
    ...overrides,
  } satisfies GatewayPaymentUpdate;
}

async function recordCash(testApp: TestApp, orderId: string, amount: number, role = 'waiter') {
  return request(testApp.app)
    .post(`${BASE}/orders/${orderId}`)
    .set('Authorization', await bearer(testApp, role as 'waiter'))
    .send({ method: 'CASH', amount });
}

const orderOf = (testApp: TestApp, id: string) => testApp.ordersState.orders.get(id);

describe('guest online checkout', () => {
  it('opens a gateway checkout for the amount due and reuses it on a second tap', async () => {
    const testApp = payFirstApp();
    const { cookie, order } = await placeOrder(testApp);
    expect(order.status).toBe('PENDING_PAYMENT');

    const first = await checkout(testApp, cookie, order.id);
    expect(first.status).toBe(201);
    const body = guestCheckoutResponseSchema.parse(first.body);
    expect(body.payment).toMatchObject({ status: 'PENDING', amount: 21_000, currency: 'RWF' });
    expect(body.checkoutUrl).toBe('https://checkout.test/session/cks_1');
    expect(testApp.gatewayState?.checkouts).toEqual([
      {
        paymentId: body.payment.id,
        orderId: order.id,
        orderNumber: order.number,
        amount: 21_000,
        currency: 'RWF',
        returnUrl: `https://bistro.test${RETURN_PATH}?payment=${body.payment.id}`,
      },
    ]);
    expect(testApp.paymentsState.rows.get(body.payment.id)).toMatchObject({
      providerSessionId: 'cks_1',
      chargeAmount: 1448,
      chargeCurrency: 'USD',
    });

    const second = await checkout(testApp, cookie, order.id);
    expect(second.body.checkoutUrl).toBe(body.checkoutUrl);
    expect(testApp.gatewayState?.checkouts).toHaveLength(1);
  });

  it('is unavailable without a gateway or with the feature off', async () => {
    for (const testApp of [
      createTestApp({ onlinePayments: true }),
      createTestApp({ onlinePayments: false, paymentGateway: true }),
    ]) {
      const { cookie, order } = await placeOrder(testApp);
      const response = await checkout(testApp, cookie, order.id);
      expect(response.status).toBe(503);
      expect(response.body.error.code).toBe('PAYMENT_UNAVAILABLE');
    }
  });

  it('only works for the guest’s own, unpaid, uncancelled orders and safe return paths', async () => {
    const testApp = payFirstApp();
    const { order } = await placeOrder(testApp);
    const other = await seatGuest(testApp, FAKE_QR.t2);
    expect((await checkout(testApp, other, order.id)).status).toBe(404);

    const { cookie, order: mine } = await placeOrder(testApp);
    expect((await checkout(testApp, cookie, mine.id, 'https://evil.test/x')).status).toBe(400);
    expect((await checkout(testApp, cookie, mine.id, '//evil.test/en/t/x/orders')).status).toBe(
      400,
    );

    const cancelled = await request(testApp.app)
      .post(`/api/v1/orders/guest/${mine.id}/cancel`)
      .set('Cookie', cookie)
      .send({});
    expect(cancelled.status).toBe(200);
    expect((await checkout(testApp, cookie, mine.id)).status).toBe(409);
  });

  it('marks the payment failed and answers 503 when the gateway is down', async () => {
    const testApp = payFirstApp();
    const { cookie, order } = await placeOrder(testApp);
    if (testApp.gatewayState) testApp.gatewayState.failCheckout = true;
    const response = await checkout(testApp, cookie, order.id);
    expect(response.status).toBe(503);
    expect([...testApp.paymentsState.rows.values()][0]).toMatchObject({
      status: 'FAILED',
      failureReason: 'checkout_failed',
    });
  });

  it('checks the gateway when the guest comes back, and hides other tables’ payments', async () => {
    const testApp = payFirstApp();
    const { cookie, order } = await placeOrder(testApp);
    const { body } = await checkout(testApp, cookie, order.id);
    const paymentId = body.payment.id as string;

    const pending = await request(testApp.app)
      .get(`${BASE}/guest/${paymentId}`)
      .set('Cookie', cookie);
    expect(pending.body).toMatchObject({ id: paymentId, status: 'PENDING' });

    testApp.gatewayState?.sessionStatus.set('cks_1', {
      ...paid(paymentId),
      paymentId: null,
      sessionId: 'cks_1',
    });
    const done = await request(testApp.app).get(`${BASE}/guest/${paymentId}`).set('Cookie', cookie);
    expect(done.body).toMatchObject({ status: 'SUCCEEDED', amount: 21_000 });
    expect(orderOf(testApp, order.id)).toMatchObject({ status: 'PLACED', amountPaid: 21_000 });

    const other = await seatGuest(testApp, FAKE_QR.t2);
    expect(
      (await request(testApp.app).get(`${BASE}/guest/${paymentId}`).set('Cookie', other)).status,
    ).toBe(404);
  });
});

describe('payment webhooks', () => {
  async function pendingCheckout() {
    const testApp = payFirstApp();
    const { cookie, order } = await placeOrder(testApp);
    const { body } = await checkout(testApp, cookie, order.id);
    return { testApp, order, paymentId: body.payment.id as string };
  }

  it('rejects deliveries without a valid signature', async () => {
    const { testApp, paymentId } = await pendingCheckout();
    const response = await webhook(testApp, paid(paymentId), { signature: 'forged' });
    expect(response.status).toBe(401);
    expect(testApp.paymentsState.rows.get(paymentId)?.status).toBe('PENDING');
  });

  it('settles the order and sends a pay-first order to the kitchen', async () => {
    const { testApp, order, paymentId } = await pendingCheckout();
    testApp.publisher.events.length = 0;

    const response = await webhook(testApp, paid(paymentId));
    expect(response.status).toBe(200);
    expect(testApp.paymentsState.rows.get(paymentId)).toMatchObject({
      status: 'SUCCEEDED',
      providerRef: `pay_dodo_${paymentId}`,
    });
    expect(orderOf(testApp, order.id)).toMatchObject({ status: 'PLACED', amountPaid: 21_000 });

    const events = testApp.publisher.events.map((event) => [event.event, event.rooms]);
    expect(events).toContainEqual([
      REALTIME_EVENTS.paymentUpdated,
      ['admin', 'waiter:user_waiter', `table:${order.tableSessionId}`],
    ]);
    expect(events).toContainEqual([
      REALTIME_EVENTS.orderCreated,
      ['kitchen', 'waiter:user_waiter'],
    ]);
  });

  it('applies a retried delivery once', async () => {
    const { testApp, order, paymentId } = await pendingCheckout();
    await webhook(testApp, paid(paymentId), { id: 'evt_same' });
    const count = testApp.publisher.events.length;
    const again = await webhook(testApp, paid(paymentId), { id: 'evt_same' });
    expect(again.status).toBe(200);
    expect(testApp.publisher.events).toHaveLength(count);
    expect(orderOf(testApp, order.id)?.amountPaid).toBe(21_000);
  });

  it('lets a later success win over a declined attempt in the same checkout', async () => {
    const { testApp, order, paymentId } = await pendingCheckout();
    await webhook(
      testApp,
      paid(paymentId, { status: 'FAILED', providerRef: 'try_1', failureReason: 'DECLINED' }),
    );
    expect(testApp.paymentsState.rows.get(paymentId)).toMatchObject({
      status: 'FAILED',
      failureReason: 'DECLINED',
    });
    expect(orderOf(testApp, order.id)?.status).toBe('PENDING_PAYMENT');

    await webhook(testApp, paid(paymentId, { providerRef: 'try_2' }));
    expect(testApp.paymentsState.rows.get(paymentId)).toMatchObject({
      status: 'SUCCEEDED',
      providerRef: 'try_2',
      failureReason: null,
    });
    // A late failure for the first attempt does not undo it.
    await webhook(testApp, paid(paymentId, { status: 'FAILED', providerRef: 'try_1' }));
    expect(testApp.paymentsState.rows.get(paymentId)?.status).toBe('SUCCEEDED');
  });

  it('finds the payment by session id when metadata is missing, and ignores strangers', async () => {
    const { testApp, paymentId } = await pendingCheckout();
    await webhook(testApp, paid(paymentId, { paymentId: null, sessionId: 'cks_1' }));
    expect(testApp.paymentsState.rows.get(paymentId)?.status).toBe('SUCCEEDED');

    const stranger = await webhook(testApp, paid('nope', { providerRef: 'pay_unknown' }));
    expect(stranger.status).toBe(200);
  });

  it('flags money taken for an order cancelled meanwhile', async () => {
    const testApp = payFirstApp();
    const { cookie, order } = await placeOrder(testApp);
    const { body } = await checkout(testApp, cookie, order.id);
    await request(testApp.app)
      .post(`/api/v1/orders/guest/${order.id}/cancel`)
      .set('Cookie', cookie)
      .send({});

    await webhook(testApp, paid(body.payment.id as string));
    expect(orderOf(testApp, order.id)).toMatchObject({ status: 'CANCELLED', amountPaid: 21_000 });

    const recon = await request(testApp.app)
      .get(`${BASE}/reconciliation`)
      .set('Authorization', await bearer(testApp, 'manager'));
    const { issues } = reconciliationResponseSchema.parse(recon.body);
    expect(issues.map((issue) => issue.kind)).toEqual(['PAID_BUT_CANCELLED']);
  });
});

describe('payments recorded by staff', () => {
  it('records cash in parts until the order is settled', async () => {
    const testApp = createTestApp();
    const { order } = await placeOrder(testApp);

    const part = await recordCash(testApp, order.id, 10_000);
    expect(part.status).toBe(201);
    expect(paymentSchema.parse(part.body)).toMatchObject({
      method: 'CASH',
      provider: 'manual',
      status: 'SUCCEEDED',
      amount: 10_000,
      recordedBy: { id: 'user_waiter', name: 'Test waiter' },
      order: { amountPaid: 10_000, total: 21_000 },
    });

    const tooMuch = await recordCash(testApp, order.id, 12_000);
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.body.error.details).toEqual({ due: 11_000 });

    expect((await recordCash(testApp, order.id, 11_000)).status).toBe(201);
    const settled = await recordCash(testApp, order.id, 1);
    expect(settled.status).toBe(409);
    expect(settled.body.error.code).toBe('NOTHING_TO_PAY');
    expect(testApp.paymentsState.audit.map((entry) => entry.action)).toEqual([
      'payment.recorded',
      'payment.recorded',
    ]);
  });

  it('stops guests cancelling an order that has money on it', async () => {
    const testApp = createTestApp();
    const { cookie, order } = await placeOrder(testApp);
    await recordCash(testApp, order.id, 1000);
    const cancel = await request(testApp.app)
      .post(`/api/v1/orders/guest/${order.id}/cancel`)
      .set('Cookie', cookie)
      .send({});
    expect(cancel.status).toBe(409);
    expect(orderOf(testApp, order.id)?.status).toBe('PLACED');
  });

  it('sends a pay-first order to the kitchen when paid in cash', async () => {
    const testApp = payFirstApp();
    const { order } = await placeOrder(testApp);
    await recordCash(testApp, order.id, 21_000);
    expect(orderOf(testApp, order.id)?.status).toBe('PLACED');
  });

  it('is for floor staff only', async () => {
    const testApp = createTestApp();
    const { cookie, order } = await placeOrder(testApp);
    expect((await recordCash(testApp, order.id, 100, 'kitchen')).status).toBe(403);
    const asGuest = await request(testApp.app)
      .post(`${BASE}/orders/${order.id}`)
      .set('Cookie', cookie)
      .send({ method: 'CASH', amount: 100 });
    expect(asGuest.status).toBe(401);
    const list = await request(testApp.app)
      .get(`${BASE}/orders/${order.id}`)
      .set('Authorization', await bearer(testApp, 'waiter'));
    expect(list.status).toBe(200);
    expect(list.body.payments).toEqual([]);
  });

  it('lets managers void a recorded payment, with a reason', async () => {
    const testApp = createTestApp();
    const { order } = await placeOrder(testApp);
    const { body } = await recordCash(testApp, order.id, 21_000);

    const asWaiter = await request(testApp.app)
      .post(`${BASE}/${body.id}/void`)
      .set('Authorization', await bearer(testApp, 'waiter'))
      .send({ reason: 'typo' });
    expect(asWaiter.status).toBe(403);

    const manager = await bearer(testApp, 'manager');
    const noReason = await request(testApp.app)
      .post(`${BASE}/${body.id}/void`)
      .set('Authorization', manager)
      .send({});
    expect(noReason.status).toBe(400);

    const voided = await request(testApp.app)
      .post(`${BASE}/${body.id}/void`)
      .set('Authorization', manager)
      .send({ reason: 'Recorded on the wrong table' });
    expect(voided.body).toMatchObject({ status: 'CANCELLED', order: { amountPaid: 0 } });
    const twice = await request(testApp.app)
      .post(`${BASE}/${body.id}/void`)
      .set('Authorization', manager)
      .send({ reason: 'again' });
    expect(twice.status).toBe(409);
  });
});

describe('refunds', () => {
  async function paidOnline() {
    const testApp = payFirstApp();
    const { cookie, order } = await placeOrder(testApp);
    const { body } = await checkout(testApp, cookie, order.id);
    const paymentId = body.payment.id as string;
    await webhook(testApp, paid(paymentId));
    return { testApp, order, paymentId, manager: await bearer(testApp, 'manager') };
  }

  it('asks the gateway once and settles on its confirmation', async () => {
    const { testApp, order, paymentId, manager } = await paidOnline();
    const refund = () =>
      request(testApp.app)
        .post(`${BASE}/${paymentId}/refund`)
        .set('Authorization', manager)
        .send({ reason: 'Dish never arrived' });

    const first = await refund();
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      status: 'SUCCEEDED',
      refundRequestedAt: expect.any(String),
    });
    expect(testApp.gatewayState?.refunds).toEqual([
      { providerRef: `pay_dodo_${paymentId}`, reason: 'Dish never arrived' },
    ]);
    expect((await refund()).status).toBe(409);

    await webhook(testApp, {
      kind: 'refund',
      refundRef: 'rfn_1',
      providerRef: `pay_dodo_${paymentId}`,
      status: 'SUCCEEDED',
    });
    expect(testApp.paymentsState.rows.get(paymentId)?.status).toBe('REFUNDED');
    expect(orderOf(testApp, order.id)?.amountPaid).toBe(0);
  });

  it('clears the request when the gateway refuses, so it can be tried again', async () => {
    const { testApp, paymentId, manager } = await paidOnline();
    if (testApp.gatewayState) testApp.gatewayState.failRefund = true;
    const response = await request(testApp.app)
      .post(`${BASE}/${paymentId}/refund`)
      .set('Authorization', manager)
      .send({ reason: 'x' });
    expect(response.status).toBe(503);
    expect(testApp.paymentsState.rows.get(paymentId)).toMatchObject({
      status: 'SUCCEEDED',
      refundRequestedAt: null,
      failureReason: 'refund_failed',
    });
  });

  it('refuses to refund recorded payments (void those) or to void online ones', async () => {
    const { testApp, paymentId, manager } = await paidOnline();
    const voidOnline = await request(testApp.app)
      .post(`${BASE}/${paymentId}/void`)
      .set('Authorization', manager)
      .send({ reason: 'x' });
    expect(voidOnline.status).toBe(409);

    const other = createTestApp();
    const { order } = await placeOrder(other);
    const { body } = await recordCash(other, order.id, 1000);
    const refundCash = await request(other.app)
      .post(`${BASE}/${body.id}/refund`)
      .set('Authorization', await bearer(other, 'owner'))
      .send({ reason: 'x' });
    expect(refundCash.status).toBe(409);
  });
});

describe('payments overview (managers)', () => {
  it('lists payments with per-method totals', async () => {
    const testApp = createTestApp();
    const { order } = await placeOrder(testApp);
    await recordCash(testApp, order.id, 5000);
    await request(testApp.app)
      .post(`${BASE}/orders/${order.id}`)
      .set('Authorization', await bearer(testApp, 'waiter'))
      .send({ method: 'MOBILE_MONEY', amount: 16_000, note: 'MoMo ref 123' });

    const manager = await bearer(testApp, 'manager');
    const response = await request(testApp.app).get(BASE).set('Authorization', manager);
    const body = paymentListResponseSchema.parse(response.body);
    expect(body.payments.map((payment) => payment.method)).toEqual(['MOBILE_MONEY', 'CASH']);
    expect(body.totals).toEqual(
      expect.arrayContaining([
        { method: 'CASH', count: 1, amount: 5000 },
        { method: 'MOBILE_MONEY', count: 1, amount: 16_000 },
      ]),
    );
    const cashOnly = await request(testApp.app)
      .get(`${BASE}?method=CASH`)
      .set('Authorization', manager);
    expect(cashOnly.body.payments).toHaveLength(1);

    const asWaiter = await request(testApp.app)
      .get(BASE)
      .set('Authorization', await bearer(testApp, 'waiter'));
    expect(asWaiter.status).toBe(403);
  });

  it('lists checkouts left pending and lets a manager re-check them', async () => {
    let now = new Date('2026-12-03T12:45:00Z');
    const testApp = payFirstApp({ now: () => now });
    const { cookie, order } = await placeOrder(testApp);
    const { body } = await checkout(testApp, cookie, order.id);
    const paymentId = body.payment.id as string;
    const manager = await bearer(testApp, 'manager');

    now = new Date('2026-12-03T13:30:00Z');
    const recon = await request(testApp.app)
      .get(`${BASE}/reconciliation`)
      .set('Authorization', manager);
    expect(recon.body.issues).toMatchObject([{ kind: 'PENDING_TOO_LONG', paymentId }]);

    testApp.gatewayState?.sessionStatus.set('cks_1', {
      ...paid(paymentId),
      status: 'CANCELLED',
      failureReason: null,
    });
    const synced = await request(testApp.app)
      .post(`${BASE}/${paymentId}/sync`)
      .set('Authorization', manager);
    expect(synced.body).toMatchObject({ status: 'CANCELLED', cancelledAt: expect.any(String) });
  });

  it('flags completed orders that were never paid', async () => {
    const testApp = createTestApp();
    const { order } = await placeOrder(testApp);
    const stored = orderOf(testApp, order.id);
    if (stored) stored.status = 'COMPLETED';
    const response = await request(testApp.app)
      .get(`${BASE}/reconciliation`)
      .set('Authorization', await bearer(testApp, 'owner'));
    expect(response.body.issues).toMatchObject([
      { kind: 'COMPLETED_UNPAID', order: { id: order.id, amountPaid: 0, total: 21_000 } },
    ]);
  });
});

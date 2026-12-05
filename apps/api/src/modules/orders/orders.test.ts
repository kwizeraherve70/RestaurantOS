import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { orderHistoryResponseSchema, orderSchema, REALTIME_EVENTS, ROLES } from '@resto/shared';
import type { Order, OrderStatus, Role } from '@resto/shared';

import { FAKE_QR } from '@/test/fake-tables-repository';
import { createTestApp, TEST_PASSWORD } from '@/test/test-app';

type TestApp = ReturnType<typeof createTestApp>;

const BASE = '/api/v1/orders';

/** Large brochette ×2 (6 000 each) + tilapia ×1 (9 000) = 21 000. */
const SAMPLE_ORDER = {
  items: [
    { menuItemId: 'item_brochette', quantity: 2, modifierIds: ['mod_large'], notes: 'No onions' },
    { menuItemId: 'item_fish', quantity: 1 },
  ],
  notes: 'Birthday',
};

async function seatGuest(testApp: TestApp, qrToken: string = FAKE_QR.t1): Promise<string> {
  const response = await request(testApp.app).post(`/api/v1/tables/by-token/${qrToken}/session`);
  const cookie = (response.headers['set-cookie'] as unknown as string[])
    .find((value) => value.startsWith('resto_guest='))
    ?.split(';')[0];
  if (!cookie) throw new Error('Guest not seated');
  return cookie;
}

async function placeOrder(testApp: TestApp, cookie: string, body: object = SAMPLE_ORDER) {
  return request(testApp.app).post(`${BASE}/guest`).set('Cookie', cookie).send(body);
}

async function bearer(testApp: TestApp, role: Role): Promise<string> {
  const { token } = await testApp.authService.login({
    email: `${role}@test-bistro.test`,
    password: TEST_PASSWORD,
  });
  return `Bearer ${token}`;
}

async function setStatus(
  testApp: TestApp,
  role: Role,
  orderId: string,
  status: OrderStatus,
  reason?: string,
) {
  return request(testApp.app)
    .post(`${BASE}/${orderId}/status`)
    .set('Authorization', await bearer(testApp, role))
    .send(reason ? { status, reason } : { status });
}

async function placedOrder(testApp: TestApp): Promise<{ order: Order; cookie: string }> {
  const cookie = await seatGuest(testApp);
  const response = await placeOrder(testApp, cookie);
  return { order: orderSchema.parse(response.body), cookie };
}

describe('placing an order (guest)', () => {
  let testApp: TestApp;
  beforeEach(() => {
    testApp = createTestApp();
  });

  it('requires a seated guest', async () => {
    const response = await request(testApp.app).post(`${BASE}/guest`).send(SAMPLE_ORDER);
    expect(response.status).toBe(401);
  });

  it('prices lines from the menu and snapshots names and options', async () => {
    const cookie = await seatGuest(testApp);
    const response = await placeOrder(testApp, cookie);
    expect(response.status).toBe(201);

    const order = orderSchema.parse(response.body);
    expect(order).toMatchObject({
      status: 'PLACED',
      source: 'MANUAL',
      currency: 'RWF',
      table: { id: 'table_1', label: 'T1' },
      subtotal: 21_000,
      taxAmount: 0,
      serviceChargeAmount: 0,
      total: 21_000,
      notes: 'Birthday',
      placedAt: '2026-12-03T12:30:00.000Z',
    });
    expect(order.items[0]).toMatchObject({
      menuItemId: 'item_brochette',
      name: { en: 'Goat brochette' },
      unitPrice: 6000,
      quantity: 2,
      lineTotal: 12_000,
      prepStation: 'grill',
      notes: 'No onions',
      status: 'PENDING',
      modifiers: [
        {
          modifierId: 'mod_large',
          groupName: { en: 'Size' },
          name: { en: 'Large' },
          priceDelta: 1000,
        },
      ],
    });
  });

  it('ignores any price sent by the client', async () => {
    const cookie = await seatGuest(testApp);
    const response = await placeOrder(testApp, cookie, {
      items: [{ menuItemId: 'item_fish', quantity: 1, unitPrice: 1 }],
      total: 1,
    });
    expect(response.body.total).toBe(9000);
  });

  it('adds exclusive tax and service charge from restaurant settings', async () => {
    const taxed = createTestApp({
      pricing: { taxRateBps: 1800, serviceChargeBps: 1000, pricesIncludeTax: false },
    });
    const response = await placeOrder(taxed, await seatGuest(taxed));
    expect(response.body).toMatchObject({
      subtotal: 21_000,
      taxAmount: 3780,
      serviceChargeAmount: 2100,
      total: 26_880,
    });
  });

  it('keeps the frozen price when the menu changes later', async () => {
    const { order } = await placedOrder(testApp);
    const fish = testApp.menuState.items.get('item_fish');
    if (fish) fish.price = 99_000;
    const response = await request(testApp.app)
      .get(`${BASE}/${order.id}`)
      .set('Authorization', await bearer(testApp, 'manager'));
    expect(response.body.total).toBe(21_000);
  });

  it('enforces option group rules', async () => {
    const cookie = await seatGuest(testApp);
    const cases = [
      { menuItemId: 'item_brochette', quantity: 1 }, // size is required
      { menuItemId: 'item_brochette', quantity: 1, modifierIds: ['mod_regular', 'mod_large'] }, // max 1
      { menuItemId: 'item_fish', quantity: 1, modifierIds: ['mod_large'] }, // not on this item
      { menuItemId: 'item_fish', quantity: 1, modifierIds: ['mod_unknown'] },
    ];
    for (const line of cases) {
      const response = await placeOrder(testApp, cookie, { items: [line] });
      expect(response.status, JSON.stringify(line)).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(testApp.ordersState.orders.size).toBe(0);
  });

  it('rejects quantities, empty carts and oversized notes', async () => {
    const cookie = await seatGuest(testApp);
    for (const body of [
      { items: [] },
      { items: [{ menuItemId: 'item_fish', quantity: 0 }] },
      { items: [{ menuItemId: 'item_fish', quantity: 1.5 }] },
      { items: [{ menuItemId: 'item_fish', quantity: 51 }] },
      { items: [{ menuItemId: 'item_fish', quantity: 1 }], notes: 'x'.repeat(501) },
    ]) {
      expect((await placeOrder(testApp, cookie, body)).status).toBe(400);
    }
  });

  it('names the sold-out or missing item so the guest app can explain it', async () => {
    const cookie = await seatGuest(testApp);
    const fish = testApp.menuState.items.get('item_fish');
    if (fish) fish.available = false;
    const soldOut = await placeOrder(testApp, cookie);
    expect(soldOut.status).toBe(409);
    expect(soldOut.body.error).toMatchObject({
      code: 'ITEM_UNAVAILABLE',
      details: { menuItemId: 'item_fish' },
    });

    const large = testApp.menuState.modifiers.get('mod_large');
    if (large) large.available = false;
    const optionSoldOut = await placeOrder(testApp, cookie, {
      items: [{ menuItemId: 'item_brochette', quantity: 1, modifierIds: ['mod_large'] }],
    });
    expect(optionSoldOut.body.error).toMatchObject({
      code: 'ITEM_UNAVAILABLE',
      details: { modifierId: 'mod_large' },
    });

    for (const menuItemId of ['item_hidden', 'item_staff', 'item_unknown']) {
      const response = await placeOrder(testApp, cookie, { items: [{ menuItemId, quantity: 1 }] });
      expect(response.body.error).toMatchObject({
        code: 'ITEM_UNAVAILABLE',
        details: { menuItemId },
      });
    }
  });

  it('is idempotent by clientRequestId', async () => {
    const cookie = await seatGuest(testApp);
    const body = { ...SAMPLE_ORDER, clientRequestId: randomUUID() };
    const first = await placeOrder(testApp, cookie, body);
    const retry = await placeOrder(testApp, cookie, body);
    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    expect(retry.body.id).toBe(first.body.id);
    expect(testApp.ordersState.orders.size).toBe(1);
    const created = testApp.publisher.events.filter(
      (event) => event.event === REALTIME_EVENTS.orderCreated,
    );
    expect(created).toHaveLength(2); // admin/table + kitchen/waiter, once

    const otherTable = await seatGuest(testApp, FAKE_QR.t2);
    const reused = await placeOrder(testApp, otherTable, body);
    expect(reused.status).toBe(409);
  });

  it('announces the order to the kitchen, the assigned waiter, admin and the table', async () => {
    const { order } = await placedOrder(testApp);
    expect(testApp.publisher.events).toEqual([
      { event: 'order.created', payload: order, rooms: ['admin', `table:${order.tableSessionId}`] },
      { event: 'order.created', payload: order, rooms: ['kitchen', 'waiter:user_waiter'] },
    ]);
  });

  it('falls back to all waiters when the table has none assigned', async () => {
    await placeOrder(testApp, await seatGuest(testApp, FAKE_QR.t2));
    expect(testApp.publisher.events[1]?.rooms).toEqual(['kitchen', 'waiters']);
  });

  it('waits for payment in pay-first mode, hidden from the kitchen', async () => {
    const payFirst = createTestApp({
      paymentMode: 'PAY_FIRST',
      onlinePayments: true,
      paymentGateway: true,
    });
    const response = await placeOrder(payFirst, await seatGuest(payFirst));
    expect(response.body).toMatchObject({ status: 'PENDING_PAYMENT', placedAt: null });
    expect(payFirst.publisher.events.map((event) => event.rooms)).toEqual([
      ['admin', `table:${response.body.tableSessionId}`],
    ]);

    // Staff cannot mark it paid by hand; only the payments module (system) can.
    const forced = await setStatus(payFirst, 'owner', response.body.id, 'PLACED');
    expect(forced.status).toBe(403);
  });

  it('treats pay-first without online payments as pay at the table', async () => {
    const noGateway = createTestApp({ paymentMode: 'PAY_FIRST', onlinePayments: false });
    const response = await placeOrder(noGateway, await seatGuest(noGateway));
    expect(response.body.status).toBe('PLACED');
  });

  it('rate-limits placing orders', async () => {
    const limited = createTestApp({ placeOrderRateLimit: { windowMs: 60_000, limit: 1 } });
    const cookie = await seatGuest(limited);
    expect((await placeOrder(limited, cookie)).status).toBe(201);
    expect((await placeOrder(limited, cookie)).status).toBe(429);
  });
});

describe('guest order tracking and cancelling', () => {
  let testApp: TestApp;
  beforeEach(() => {
    testApp = createTestApp();
  });

  it('shows a guest only its own session’s orders', async () => {
    const { order, cookie } = await placedOrder(testApp);
    const otherCookie = await seatGuest(testApp, FAKE_QR.t2);
    await placeOrder(testApp, otherCookie);

    const mine = await request(testApp.app).get(`${BASE}/guest`).set('Cookie', cookie);
    expect(mine.body.orders.map((entry: Order) => entry.id)).toEqual([order.id]);

    const own = await request(testApp.app).get(`${BASE}/guest/${order.id}`).set('Cookie', cookie);
    expect(own.status).toBe(200);
    const foreign = await request(testApp.app)
      .get(`${BASE}/guest/${order.id}`)
      .set('Cookie', otherCookie);
    expect(foreign.status).toBe(404);
  });

  it('lets the guest cancel until the kitchen accepts', async () => {
    const { order, cookie } = await placedOrder(testApp);
    const cancel = await request(testApp.app)
      .post(`${BASE}/guest/${order.id}/cancel`)
      .set('Cookie', cookie)
      .send({ reason: 'Changed my mind' });
    expect(cancel.status).toBe(200);
    expect(cancel.body).toMatchObject({
      status: 'CANCELLED',
      cancelReason: 'Changed my mind',
      cancelledAt: '2026-12-03T12:30:00.000Z',
    });
    expect(cancel.body.items.every((item: { status: string }) => item.status === 'CANCELLED')).toBe(
      true,
    );
    expect(testApp.ordersState.audit[0]).toMatchObject({
      actorId: null,
      action: 'order.cancelled',
      entityId: order.id,
      after: { status: 'CANCELLED', by: 'guest' },
    });

    const second = await placedOrder(testApp);
    await setStatus(testApp, 'kitchen', second.order.id, 'ACCEPTED');
    const late = await request(testApp.app)
      .post(`${BASE}/guest/${second.order.id}/cancel`)
      .set('Cookie', second.cookie)
      .send({});
    expect(late.status).toBe(403);
  });

  it('cannot cancel another table’s order', async () => {
    const { order } = await placedOrder(testApp);
    const otherCookie = await seatGuest(testApp, FAKE_QR.t2);
    const response = await request(testApp.app)
      .post(`${BASE}/guest/${order.id}/cancel`)
      .set('Cookie', otherCookie)
      .send({});
    expect(response.status).toBe(404);
  });
});

describe('staff status changes', () => {
  let testApp: TestApp;
  beforeEach(() => {
    testApp = createTestApp();
  });

  it('runs the full lifecycle with the right roles and events', async () => {
    const { order } = await placedOrder(testApp);
    testApp.publisher.events.length = 0;

    const steps: [Role, OrderStatus, keyof Order][] = [
      ['kitchen', 'ACCEPTED', 'acceptedAt'],
      ['kitchen', 'PREPARING', 'preparingAt'],
      ['kitchen', 'READY', 'readyAt'],
      ['waiter', 'SERVED', 'servedAt'],
      ['waiter', 'COMPLETED', 'completedAt'],
    ];
    for (const [role, status, timestamp] of steps) {
      const response = await setStatus(testApp, role, order.id, status);
      expect(response.status, `${role} → ${status}`).toBe(200);
      expect(response.body.status).toBe(status);
      expect(response.body[timestamp]).toBe('2026-12-03T12:30:00.000Z');
    }

    const final = testApp.ordersState.orders.get(order.id);
    expect(final?.items.every((item) => item.status === 'SERVED')).toBe(true);

    const changes = testApp.publisher.events.filter(
      (event) => event.event === REALTIME_EVENTS.orderStatusChanged,
    );
    expect(changes).toHaveLength(5);
    expect(changes[0]).toEqual({
      event: 'order.status_changed',
      payload: {
        orderId: order.id,
        number: order.number,
        tableId: 'table_1',
        tableSessionId: order.tableSessionId,
        previousStatus: 'PLACED',
        status: 'ACCEPTED',
        at: '2026-12-03T12:30:00.000Z',
      },
      rooms: ['kitchen', 'admin', 'waiter:user_waiter', `table:${order.tableSessionId}`],
    });
    const ready = testApp.publisher.events.filter(
      (event) => event.event === REALTIME_EVENTS.orderReady,
    );
    expect(ready).toEqual([
      {
        event: 'order.ready',
        payload: {
          orderId: order.id,
          number: order.number,
          table: { id: 'table_1', label: 'T1' },
          at: '2026-12-03T12:30:00.000Z',
        },
        rooms: ['waiter:user_waiter'],
      },
    ]);
  });

  it('refuses steps the role does not own', async () => {
    const { order } = await placedOrder(testApp);
    expect((await setStatus(testApp, 'waiter', order.id, 'ACCEPTED')).status).toBe(403);
    await setStatus(testApp, 'kitchen', order.id, 'ACCEPTED');
    await setStatus(testApp, 'kitchen', order.id, 'PREPARING');
    await setStatus(testApp, 'kitchen', order.id, 'READY');
    expect((await setStatus(testApp, 'kitchen', order.id, 'SERVED')).status).toBe(403);
  });

  it('refuses skipped steps and changes to finished orders', async () => {
    const { order } = await placedOrder(testApp);
    const skip = await setStatus(testApp, 'owner', order.id, 'READY');
    expect(skip.status).toBe(409);
    expect(skip.body.error).toMatchObject({
      code: 'CONFLICT',
      details: { from: 'PLACED', to: 'READY' },
    });

    await setStatus(testApp, 'manager', order.id, 'CANCELLED', 'Duplicate');
    expect((await setStatus(testApp, 'owner', order.id, 'PLACED')).status).toBe(409);
    expect((await setStatus(testApp, 'owner', order.id, 'CANCELLED', 'Again')).status).toBe(409);
  });

  it('requires and audits a reason when staff cancel', async () => {
    const { order } = await placedOrder(testApp);
    expect((await setStatus(testApp, 'kitchen', order.id, 'CANCELLED')).status).toBe(400);

    const response = await setStatus(testApp, 'kitchen', order.id, 'CANCELLED', 'Out of tilapia');
    expect(response.body.cancelReason).toBe('Out of tilapia');
    expect(testApp.ordersState.audit).toEqual([
      {
        actorId: 'user_kitchen',
        action: 'order.cancelled',
        entityId: order.id,
        before: { status: 'PLACED', total: 21_000 },
        after: { status: 'CANCELLED', by: 'staff', reason: 'Out of tilapia' },
      },
    ]);
  });

  it('lets only one of two simultaneous identical updates win', async () => {
    const { order } = await placedOrder(testApp);
    const responses = await Promise.all([
      setStatus(testApp, 'kitchen', order.id, 'ACCEPTED'),
      setStatus(testApp, 'manager', order.id, 'ACCEPTED'),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
  });

  it('returns 404 for an unknown order', async () => {
    expect((await setStatus(testApp, 'owner', 'order_missing', 'ACCEPTED')).status).toBe(404);
  });
});

describe('staff order lists', () => {
  it('is open to every staff role and closed to anonymous users and guests', async () => {
    const testApp = createTestApp();
    const cookie = await seatGuest(testApp);
    expect((await request(testApp.app).get(BASE)).status).toBe(401);
    expect((await request(testApp.app).get(BASE).set('Cookie', cookie)).status).toBe(401);
    for (const role of ROLES) {
      const response = await request(testApp.app)
        .get(BASE)
        .set('Authorization', await bearer(testApp, role));
      expect(response.status, role).toBe(200);
    }
  });

  it('defaults to unfinished orders and filters by status and table', async () => {
    const testApp = createTestApp();
    const first = await placedOrder(testApp);
    const second = await placedOrder(testApp);
    await placeOrder(testApp, await seatGuest(testApp, FAKE_QR.t2));
    await setStatus(testApp, 'manager', first.order.id, 'CANCELLED', 'Test');
    await setStatus(testApp, 'kitchen', second.order.id, 'ACCEPTED');
    const auth = await bearer(testApp, 'kitchen');
    const ids = async (query: string) =>
      (
        await request(testApp.app).get(`${BASE}${query}`).set('Authorization', auth)
      ).body.orders.map((order: Order) => order.number);

    expect(await ids('')).toEqual([2, 3]);
    expect(await ids('?includeFinished=true')).toEqual([1, 2, 3]);
    expect(await ids('?status=ACCEPTED')).toEqual([2]);
    expect(await ids('?status=PLACED,CANCELLED')).toEqual([1, 3]);
    expect(await ids('?tableId=table_2')).toEqual([3]);
    expect(await ids('?limit=1')).toEqual([2]);

    const bad = await request(testApp.app).get(`${BASE}?status=BOGUS`).set('Authorization', auth);
    expect(bad.status).toBe(400);
  });
});

describe('closing a table session', () => {
  it('waits until every order is completed or cancelled', async () => {
    const testApp = createTestApp();
    const { order } = await placedOrder(testApp);
    const close = async () =>
      request(testApp.app)
        .post('/api/v1/tables/table_1/close-session')
        .set('Authorization', await bearer(testApp, 'waiter'));

    const blocked = await close();
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.details).toEqual({ unfinishedOrders: 1 });

    for (const [role, status] of [
      ['kitchen', 'ACCEPTED'],
      ['kitchen', 'PREPARING'],
      ['kitchen', 'READY'],
      ['waiter', 'SERVED'],
      ['waiter', 'COMPLETED'],
    ] as const) {
      await setStatus(testApp, role, order.id, status);
    }
    expect((await close()).status).toBe(204);
  });
});

describe('GET /orders/history', () => {
  async function seedOrders(testApp: TestApp) {
    const t1 = await seatGuest(testApp);
    const t2 = await seatGuest(testApp, FAKE_QR.t2);
    // Fake orders are created one second apart, in this order: #1 T1, #2 T2, #3 T1, #4 T2.
    for (const cookie of [t1, t2, t1, t2]) await placeOrder(testApp, cookie);
    await setStatus(testApp, 'manager', 'order_2', 'CANCELLED', 'Guest left');
  }

  it.each(ROLES)('%s access', async (role) => {
    const testApp = createTestApp();
    const response = await request(testApp.app)
      .get(`${BASE}/history`)
      .set('Authorization', await bearer(testApp, role));
    expect(response.status).toBe(role === 'manager' || role === 'owner' ? 200 : 403);
  });

  it('lists every order newest first, finished ones included', async () => {
    const testApp = createTestApp();
    await seedOrders(testApp);
    const response = await request(testApp.app)
      .get(`${BASE}/history`)
      .set('Authorization', await bearer(testApp, 'owner'));
    expect(orderHistoryResponseSchema.parse(response.body)).toMatchObject({
      orders: [{ number: 4 }, { number: 3 }, { number: 2, status: 'CANCELLED' }, { number: 1 }],
      nextCursor: null,
    });
  });

  it('pages with a cursor', async () => {
    const testApp = createTestApp();
    await seedOrders(testApp);
    const auth = await bearer(testApp, 'manager');
    const first = await request(testApp.app)
      .get(`${BASE}/history?limit=3`)
      .set('Authorization', auth);
    expect(first.body.orders.map((order: Order) => order.number)).toEqual([4, 3, 2]);
    expect(first.body.nextCursor).toBe('order_2');
    const second = await request(testApp.app)
      .get(`${BASE}/history?limit=3&before=${first.body.nextCursor}`)
      .set('Authorization', auth);
    expect(second.body).toMatchObject({ orders: [{ number: 1 }], nextCursor: null });
  });

  it('filters by status, table, number and time range', async () => {
    const testApp = createTestApp();
    await seedOrders(testApp);
    const auth = await bearer(testApp, 'manager');
    const numbers = async (query: string) =>
      (
        await request(testApp.app).get(`${BASE}/history?${query}`).set('Authorization', auth)
      ).body.orders.map((order: Order) => order.number);

    expect(await numbers('status=CANCELLED')).toEqual([2]);
    expect(await numbers('status=PLACED,CANCELLED&tableId=table_2')).toEqual([4, 2]);
    expect(await numbers('number=3')).toEqual([3]);
    expect(
      await numbers(
        `from=${encodeURIComponent('2026-12-03T12:00:02Z')}&to=${encodeURIComponent('2026-12-03T12:00:04Z')}`,
      ),
    ).toEqual([3, 2]);
  });

  it('rejects bad filters', async () => {
    const testApp = createTestApp();
    const auth = await bearer(testApp, 'manager');
    for (const query of ['status=NOPE', 'limit=0', 'limit=101', 'from=yesterday', 'number=-1']) {
      const response = await request(testApp.app)
        .get(`${BASE}/history?${query}`)
        .set('Authorization', auth);
      expect(response.status, query).toBe(400);
    }
  });
});

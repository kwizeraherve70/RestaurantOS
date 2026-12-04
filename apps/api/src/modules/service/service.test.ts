import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { assistanceRequestSchema, REALTIME_EVENTS, ROLES } from '@resto/shared';
import type { AssistanceRequest } from '@resto/shared';

import { FAKE_QR } from '@/test/fake-tables-repository';
import { bearer, seatGuest } from '@/test/helpers';
import { createTestApp } from '@/test/test-app';

type TestApp = ReturnType<typeof createTestApp>;

const BASE = '/api/v1/service';

async function callWaiter(
  testApp: TestApp,
  cookie: string,
  body: object = { type: 'CALL_WAITER' },
) {
  return request(testApp.app).post(`${BASE}/guest/requests`).set('Cookie', cookie).send(body);
}

async function openRequest(testApp: TestApp, qrToken: string = FAKE_QR.t1) {
  const cookie = await seatGuest(testApp, qrToken);
  const response = await callWaiter(testApp, cookie);
  return { cookie, request: assistanceRequestSchema.parse(response.body) };
}

describe('guest assistance requests', () => {
  let testApp: TestApp;
  beforeEach(() => {
    testApp = createTestApp();
  });

  it('requires a seated guest', async () => {
    const response = await request(testApp.app)
      .post(`${BASE}/guest/requests`)
      .send({ type: 'CALL_WAITER' });
    expect(response.status).toBe(401);
  });

  it('creates a request for the guest table and notifies the assigned waiter', async () => {
    const cookie = await seatGuest(testApp);
    const response = await callWaiter(testApp, cookie, { type: 'BILL', note: '  Cash please ' });
    expect(response.status).toBe(201);
    const created = assistanceRequestSchema.parse(response.body);
    expect(created).toMatchObject({
      type: 'BILL',
      status: 'OPEN',
      note: 'Cash please',
      table: { id: 'table_1', label: 'T1' },
      assignedWaiterId: 'user_waiter',
      handledBy: null,
    });
    expect(testApp.publisher.events).toContainEqual({
      event: REALTIME_EVENTS.assistanceRequested,
      payload: created,
      rooms: ['waiter:user_waiter', 'admin', `table:${created.tableSessionId}`],
    });
  });

  it('routes requests from unassigned tables to all waiters', async () => {
    const { request: created } = await openRequest(testApp, FAKE_QR.t2);
    expect(testApp.publisher.events.at(-1)?.rooms).toEqual([
      'waiters',
      'admin',
      `table:${created.tableSessionId}`,
    ]);
  });

  it('returns the active request instead of creating a duplicate', async () => {
    const cookie = await seatGuest(testApp);
    const first = await callWaiter(testApp, cookie);
    const second = await callWaiter(testApp, cookie);
    expect(second.status).toBe(200);
    expect((second.body as AssistanceRequest).id).toBe((first.body as AssistanceRequest).id);
    expect(testApp.serviceState.requests.size).toBe(1);
    expect(testApp.publisher.events).toHaveLength(1);
  });

  it('allows a new request of the same type once the previous one is resolved', async () => {
    const { cookie, request: first } = await openRequest(testApp);
    await request(testApp.app)
      .post(`${BASE}/requests/${first.id}/resolve`)
      .set('Authorization', await bearer(testApp, 'waiter'));
    const again = await callWaiter(testApp, cookie);
    expect(again.status).toBe(201);
  });

  it.each([{ type: 'AI_HANDOFF' }, { type: 'NOPE' }, {}, { type: 'HELP', note: 'x'.repeat(301) }])(
    'rejects invalid input %#',
    async (body) => {
      const cookie = await seatGuest(testApp);
      expect((await callWaiter(testApp, cookie, body)).status).toBe(400);
    },
  );

  it('lists only the guest’s own session requests', async () => {
    const mine = await openRequest(testApp, FAKE_QR.t1);
    await openRequest(testApp, FAKE_QR.t2);
    const response = await request(testApp.app)
      .get(`${BASE}/guest/requests`)
      .set('Cookie', mine.cookie);
    expect(response.status).toBe(200);
    expect((response.body as { requests: AssistanceRequest[] }).requests.map((r) => r.id)).toEqual([
      mine.request.id,
    ]);
  });

  it('rate-limits request creation per IP', async () => {
    testApp = createTestApp({ assistanceRateLimit: { windowMs: 60_000, limit: 1 } });
    const cookie = await seatGuest(testApp);
    expect((await callWaiter(testApp, cookie)).status).toBe(201);
    expect((await callWaiter(testApp, cookie)).status).toBe(429);
  });
});

describe('staff handling of assistance requests', () => {
  let testApp: TestApp;
  beforeEach(() => {
    testApp = createTestApp();
  });

  it.each(ROLES)('%s access to the request list', async (role) => {
    const response = await request(testApp.app)
      .get(`${BASE}/requests`)
      .set('Authorization', await bearer(testApp, role));
    expect(response.status).toBe(role === 'kitchen' ? 403 : 200);
  });

  it('requires sign-in', async () => {
    expect((await request(testApp.app).get(`${BASE}/requests`)).status).toBe(401);
  });

  it('acknowledges then resolves, recording who handled it', async () => {
    const { request: created } = await openRequest(testApp);
    const auth = await bearer(testApp, 'waiter');

    const ack = await request(testApp.app)
      .post(`${BASE}/requests/${created.id}/acknowledge`)
      .set('Authorization', auth);
    expect(ack.status).toBe(200);
    expect(ack.body).toMatchObject({
      status: 'ACKNOWLEDGED',
      handledBy: { id: 'user_waiter', name: 'Test waiter' },
      acknowledgedAt: '2026-12-03T12:40:00.000Z',
    });
    expect(testApp.publisher.events.at(-1)?.event).toBe(REALTIME_EVENTS.assistanceAcknowledged);

    const resolved = await request(testApp.app)
      .post(`${BASE}/requests/${created.id}/resolve`)
      .set('Authorization', auth);
    expect(resolved.status).toBe(200);
    expect(resolved.body).toMatchObject({ status: 'RESOLVED' });
    expect(testApp.publisher.events.at(-1)).toMatchObject({
      event: REALTIME_EVENTS.assistanceResolved,
      rooms: ['waiter:user_waiter', 'admin', `table:${created.tableSessionId}`],
    });

    const list = await request(testApp.app).get(`${BASE}/requests`).set('Authorization', auth);
    expect((list.body as { requests: unknown[] }).requests).toEqual([]);
  });

  it('can resolve straight from open', async () => {
    const { request: created } = await openRequest(testApp);
    const response = await request(testApp.app)
      .post(`${BASE}/requests/${created.id}/resolve`)
      .set('Authorization', await bearer(testApp, 'manager'));
    expect(response.status).toBe(200);
  });

  it('refuses to acknowledge or resolve twice', async () => {
    const { request: created } = await openRequest(testApp);
    const auth = await bearer(testApp, 'waiter');
    await request(testApp.app)
      .post(`${BASE}/requests/${created.id}/acknowledge`)
      .set('Authorization', auth);
    const again = await request(testApp.app)
      .post(`${BASE}/requests/${created.id}/acknowledge`)
      .set('Authorization', auth);
    expect(again.status).toBe(409);

    await request(testApp.app)
      .post(`${BASE}/requests/${created.id}/resolve`)
      .set('Authorization', auth);
    const resolveAgain = await request(testApp.app)
      .post(`${BASE}/requests/${created.id}/resolve`)
      .set('Authorization', auth);
    expect(resolveAgain.status).toBe(409);
    expect(resolveAgain.body).toMatchObject({ error: { details: { status: 'RESOLVED' } } });
  });

  it('returns 404 for unknown requests and 403 for the kitchen', async () => {
    const missing = await request(testApp.app)
      .post(`${BASE}/requests/nope/acknowledge`)
      .set('Authorization', await bearer(testApp, 'waiter'));
    expect(missing.status).toBe(404);

    const { request: created } = await openRequest(testApp);
    const kitchen = await request(testApp.app)
      .post(`${BASE}/requests/${created.id}/resolve`)
      .set('Authorization', await bearer(testApp, 'kitchen'));
    expect(kitchen.status).toBe(403);
  });

  it('hides requests of tables whose session has closed', async () => {
    const { request: created } = await openRequest(testApp);
    const auth = await bearer(testApp, 'waiter');
    expect(
      (
        (await request(testApp.app).get(`${BASE}/requests`).set('Authorization', auth)).body as {
          requests: AssistanceRequest[];
        }
      ).requests,
    ).toHaveLength(1);

    await request(testApp.app)
      .post(`/api/v1/tables/${created.table.id}/close-session`)
      .set('Authorization', auth);
    const after = await request(testApp.app).get(`${BASE}/requests`).set('Authorization', auth);
    expect((after.body as { requests: AssistanceRequest[] }).requests).toEqual([]);
  });
});

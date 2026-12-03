import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  guestSessionResponseSchema,
  managedTableListResponseSchema,
  ROLES,
  staffTableListResponseSchema,
} from '@resto/shared';
import type { Role } from '@resto/shared';

import { FAKE_QR } from '@/test/fake-tables-repository';
import { createTestApp, TEST_PASSWORD } from '@/test/test-app';

type TestApp = ReturnType<typeof createTestApp>;
type Method = 'get' | 'post' | 'patch' | 'delete';

const BASE = '/api/v1/tables';

async function bearer(testApp: TestApp, role: Role): Promise<string> {
  const { token } = await testApp.authService.login({
    email: `${role}@test-bistro.test`,
    password: TEST_PASSWORD,
  });
  return `Bearer ${token}`;
}

async function asRole(testApp: TestApp, role: Role, method: Method, path: string, body?: object) {
  const req = request(testApp.app)
    [method](path)
    .set('Authorization', await bearer(testApp, role));
  return body ? req.send(body) : req;
}

function guestCookie(response: request.Response): string {
  const header = response.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = header?.find((value) => value.startsWith('resto_guest='));
  if (!cookie) throw new Error('No guest cookie set');
  return cookie.split(';')[0] ?? '';
}

async function joinTable(testApp: TestApp, qrToken: string = FAKE_QR.t1) {
  return request(testApp.app).post(`${BASE}/by-token/${qrToken}/session`);
}

describe('tables RBAC', () => {
  const floor: Role[] = ['waiter', 'manager', 'owner'];
  const managers: Role[] = ['manager', 'owner'];
  const routes: {
    method: Method;
    path: string;
    body?: object;
    allowed: Role[];
    setup?: (app: TestApp) => Promise<unknown>;
  }[] = [
    { method: 'get', path: BASE, allowed: floor },
    {
      method: 'post',
      path: `${BASE}/table_1/close-session`,
      allowed: floor,
      setup: (app) => joinTable(app),
    },
    { method: 'get', path: `${BASE}/manage`, allowed: managers },
    { method: 'post', path: BASE, body: { label: 'T7' }, allowed: managers },
    { method: 'patch', path: `${BASE}/table_1`, body: { seats: 6 }, allowed: managers },
    { method: 'post', path: `${BASE}/table_1/rotate-qr`, allowed: managers },
    { method: 'delete', path: `${BASE}/table_1`, allowed: managers },
  ];

  for (const route of routes) {
    const name = `${route.method.toUpperCase()} ${route.path.replace(BASE, '') || '/'}`;
    it(`${name} → anonymous 401`, async () => {
      const response = await request(createTestApp().app)
        [route.method](route.path)
        .send(route.body ?? {});
      expect(response.status).toBe(401);
    });

    for (const role of ROLES) {
      const allowed = route.allowed.includes(role);
      it(`${name} → ${role} ${allowed ? 'allowed' : '403'}`, async () => {
        const testApp = createTestApp();
        await route.setup?.(testApp);
        const response = await asRole(testApp, role, route.method, route.path, route.body);
        if (allowed) expect(response.status).toBeLessThan(300);
        else expect(response.status).toBe(403);
      });
    }
  }
});

describe('staff table lists', () => {
  it('never shows QR tokens to waiters', async () => {
    const testApp = createTestApp();
    const response = await asRole(testApp, 'waiter', 'get', BASE);
    const { tables } = staffTableListResponseSchema.parse(response.body);
    expect(tables.map((table) => table.label)).toEqual(['T1', 'T2', 'T9']);
    expect(JSON.stringify(response.body)).not.toContain(FAKE_QR.t1);
    expect(tables[0]?.assignedWaiter).toEqual({ id: 'user_waiter', name: 'Test waiter' });
  });

  it('shows QR tokens and open sessions to managers', async () => {
    const testApp = createTestApp();
    await joinTable(testApp);
    const response = await asRole(testApp, 'manager', 'get', `${BASE}/manage`);
    const { tables } = managedTableListResponseSchema.parse(response.body);
    expect(tables[0]).toMatchObject({
      qrToken: FAKE_QR.t1,
      openSession: { id: expect.any(String) },
    });
    expect(tables[1]?.openSession).toBeNull();
  });
});

describe('managing tables', () => {
  let testApp: TestApp;
  beforeEach(() => {
    testApp = createTestApp();
  });

  it('creates a table with a fresh QR token', async () => {
    const response = await asRole(testApp, 'manager', 'post', BASE, {
      label: ' T7 ',
      zone: 'Garden',
      seats: 4,
      assignedWaiterId: 'user_waiter',
    });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      label: 'T7',
      zone: 'Garden',
      active: true,
      qrToken: 'rotated-qr-token-00000001',
      assignedWaiter: { id: 'user_waiter' },
      openSession: null,
    });
  });

  it('rejects a duplicate label but allows keeping the same label', async () => {
    const duplicate = await asRole(testApp, 'manager', 'post', BASE, { label: 'T1' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('CONFLICT');

    const rename = await asRole(testApp, 'manager', 'patch', `${BASE}/table_2`, { label: 'T1' });
    expect(rename.status).toBe(409);

    const same = await asRole(testApp, 'manager', 'patch', `${BASE}/table_1`, { label: 'T1' });
    expect(same.status).toBe(200);
  });

  it('only assigns active waiters', async () => {
    for (const assignedWaiterId of ['user_kitchen', 'user_missing']) {
      const response = await asRole(testApp, 'manager', 'patch', `${BASE}/table_2`, {
        assignedWaiterId,
      });
      expect(response.status).toBe(400);
    }
    const waiter = testApp.users.get('user_waiter');
    if (waiter) waiter.active = false;
    const inactive = await asRole(testApp, 'manager', 'patch', `${BASE}/table_2`, {
      assignedWaiterId: 'user_waiter',
    });
    expect(inactive.status).toBe(400);

    const unassign = await asRole(testApp, 'manager', 'patch', `${BASE}/table_1`, {
      assignedWaiterId: null,
    });
    expect(unassign.status).toBe(200);
    expect(unassign.body.assignedWaiter).toBeNull();
  });

  it('rotating the QR token invalidates the old code and is audited', async () => {
    const response = await asRole(testApp, 'owner', 'post', `${BASE}/table_1/rotate-qr`);
    expect(response.body.qrToken).toBe('rotated-qr-token-00000001');
    expect(testApp.tablesState.audit).toEqual([
      {
        actorId: 'user_owner',
        action: 'table.qr_rotated',
        entityType: 'Table',
        entityId: 'table_1',
      },
    ]);
    expect((await request(testApp.app).get(`${BASE}/by-token/${FAKE_QR.t1}`)).status).toBe(404);
    expect(
      (await request(testApp.app).get(`${BASE}/by-token/rotated-qr-token-00000001`)).status,
    ).toBe(200);
  });

  it('refuses to delete a table with history', async () => {
    const withOrders = await asRole(testApp, 'manager', 'delete', `${BASE}/table_2`);
    expect(withOrders.status).toBe(409);

    await joinTable(testApp);
    const withSession = await asRole(testApp, 'manager', 'delete', `${BASE}/table_1`);
    expect(withSession.status).toBe(409);

    const unused = await asRole(testApp, 'manager', 'delete', `${BASE}/table_off`);
    expect(unused.status).toBe(204);
    expect(testApp.tablesState.tables.has('table_off')).toBe(false);
  });

  it('returns 404 for unknown tables', async () => {
    const response = await asRole(testApp, 'manager', 'patch', `${BASE}/nope`, { seats: 2 });
    expect(response.status).toBe(404);
  });
});

describe('guest QR flow', () => {
  let testApp: TestApp;
  beforeEach(() => {
    testApp = createTestApp();
  });

  it('looks up a table by QR token without opening a session', async () => {
    const response = await request(testApp.app).get(`${BASE}/by-token/${FAKE_QR.t1}`);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id: 'table_1', label: 'T1', zone: 'Inside' });
    expect(testApp.tablesState.sessions.size).toBe(0);
  });

  it('treats unknown and inactive tables alike, and rejects malformed tokens early', async () => {
    const unknown = await request(testApp.app).get(`${BASE}/by-token/unknown-token-000000000`);
    const inactive = await request(testApp.app).get(`${BASE}/by-token/${FAKE_QR.inactive}`);
    expect(unknown.status).toBe(404);
    expect(inactive.status).toBe(404);
    expect(inactive.body).toEqual(unknown.body);

    const malformed = await request(testApp.app).get(`${BASE}/by-token/short`);
    expect(malformed.status).toBe(400);
  });

  it('opens a session, sets a guest cookie and lets the party share it', async () => {
    const first = await joinTable(testApp);
    expect(first.status).toBe(200);
    const body = guestSessionResponseSchema.parse(first.body);
    expect(body.table.id).toBe('table_1');
    const rawCookie = (first.headers['set-cookie'] as unknown as string[])[0] ?? '';
    expect(rawCookie).toMatch(/HttpOnly/);

    const second = await joinTable(testApp);
    expect(second.body.session.id).toBe(body.session.id);
    expect(testApp.tablesState.sessions.size).toBe(1);

    const other = await joinTable(testApp, FAKE_QR.t2);
    expect(other.body.session.id).not.toBe(body.session.id);
  });

  it('resolves the guest session from the cookie', async () => {
    const join = await joinTable(testApp);
    const response = await request(testApp.app)
      .get(`${BASE}/guest/session`)
      .set('Cookie', guestCookie(join));
    expect(response.status).toBe(200);
    expect(response.body).toEqual(join.body);
  });

  it('cuts the guest off when staff close the session, and the next scan starts a new one', async () => {
    const join = await joinTable(testApp);
    const close = await asRole(testApp, 'waiter', 'post', `${BASE}/table_1/close-session`);
    expect(close.status).toBe(204);

    const stale = await request(testApp.app)
      .get(`${BASE}/guest/session`)
      .set('Cookie', guestCookie(join));
    expect(stale.status).toBe(401);

    const again = await asRole(testApp, 'waiter', 'post', `${BASE}/table_1/close-session`);
    expect(again.status).toBe(409);

    const rejoin = await joinTable(testApp);
    expect(rejoin.body.session.id).not.toBe(join.body.session.id);
  });

  it('cuts the guest off when the table is deactivated', async () => {
    const join = await joinTable(testApp);
    await asRole(testApp, 'manager', 'patch', `${BASE}/table_1`, { active: false });
    const response = await request(testApp.app)
      .get(`${BASE}/guest/session`)
      .set('Cookie', guestCookie(join));
    expect(response.status).toBe(401);
  });

  it('keeps guest and staff tokens apart', async () => {
    const join = await joinTable(testApp);
    const guestToken = guestCookie(join).replace('resto_guest=', '');
    const asStaff = await request(testApp.app)
      .get(BASE)
      .set('Authorization', `Bearer ${guestToken}`);
    expect(asStaff.status).toBe(401);

    const { token: staffToken } = await testApp.authService.login({
      email: 'owner@test-bistro.test',
      password: TEST_PASSWORD,
    });
    const asGuest = await request(testApp.app)
      .get(`${BASE}/guest/session`)
      .set('Cookie', `resto_guest=${staffToken}`);
    expect(asGuest.status).toBe(401);
  });

  it('requires the cookie', async () => {
    const response = await request(testApp.app).get(`${BASE}/guest/session`);
    expect(response.status).toBe(401);
  });

  it('rate-limits the public QR endpoints', async () => {
    const limited = createTestApp({ guestRateLimit: { windowMs: 60_000, limit: 2 } });
    const statuses: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      statuses.push((await request(limited.app).get(`${BASE}/by-token/${FAKE_QR.t1}`)).status);
    }
    expect(statuses).toEqual([200, 200, 429]);
  });
});

import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { managedStaffListResponseSchema, managedStaffSchema, ROLES } from '@resto/shared';
import type { Role } from '@resto/shared';

import { bearer, staffToken } from '@/test/helpers';
import { createTestApp } from '@/test/test-app';

const BASE = '/api/v1/staff';
const NEW_PASSWORD = 'a-new-password-1234';

const newStaff = (overrides: object = {}) => ({
  name: 'Aline',
  email: 'Aline@Example.test ',
  phone: '+250 788 000 000',
  role: 'waiter',
  password: 'first-password-1',
  ...overrides,
});

describe('staff management RBAC', () => {
  const routes = [
    { method: 'get', path: `${BASE}/manage` },
    { method: 'post', path: BASE, body: newStaff() },
    { method: 'patch', path: `${BASE}/user_waiter`, body: { name: 'Renamed' } },
    { method: 'post', path: `${BASE}/user_waiter/password`, body: { password: NEW_PASSWORD } },
  ] as const;

  it.each(routes.flatMap((route) => ROLES.map((role) => [route, role] as const)))(
    '%o as %s',
    async (route, role: Role) => {
      const testApp = createTestApp();
      const call = request(testApp.app)
        [route.method](route.path)
        .set('Authorization', await bearer(testApp, role));
      const response = 'body' in route ? await call.send(route.body) : await call;
      expect(response.status < 400, `${response.status}`).toBe(
        role === 'manager' || role === 'owner',
      );
    },
  );

  it('rejects anonymous requests', async () => {
    const testApp = createTestApp();
    expect((await request(testApp.app).get(`${BASE}/manage`)).status).toBe(401);
  });
});

describe('GET /staff/manage', () => {
  it('lists every account, inactive included, without password hashes', async () => {
    const testApp = createTestApp();
    const waiter = testApp.users.get('user_waiter');
    if (!waiter) throw new Error('missing waiter');
    testApp.users.set('user_old', {
      ...waiter,
      id: 'user_old',
      email: 'old@x.test',
      active: false,
    });

    const response = await request(testApp.app)
      .get(`${BASE}/manage`)
      .set('Authorization', await bearer(testApp, 'manager'));
    expect(response.status).toBe(200);
    const { staff } = managedStaffListResponseSchema.strict().parse(response.body);
    expect(staff).toHaveLength(5);
    expect(staff.at(-1)).toMatchObject({ id: 'user_old', active: false });
    expect(staff.find((member) => member.id === 'user_waiter')?.assignedTables).toBe(1);
    expect(JSON.stringify(response.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
  });
});

describe('POST /staff', () => {
  it('creates an account that can sign in, and audits it', async () => {
    const testApp = createTestApp();
    const response = await request(testApp.app)
      .post(BASE)
      .set('Authorization', await bearer(testApp, 'manager'))
      .send(newStaff());
    expect(response.status).toBe(201);
    const created = managedStaffSchema.parse(response.body);
    expect(created).toMatchObject({
      name: 'Aline',
      email: 'aline@example.test',
      phone: '+250 788 000 000',
      role: 'waiter',
      active: true,
    });

    const login = await testApp.authService.login({
      email: 'aline@example.test',
      password: 'first-password-1',
    });
    expect(login.user.id).toBe(created.id);
    expect(testApp.staffState.audit).toEqual([
      expect.objectContaining({
        actorId: 'user_manager',
        action: 'staff.created',
        entityId: created.id,
      }),
    ]);
    expect(JSON.stringify(testApp.staffState.audit)).not.toContain('first-password-1');
  });

  it('refuses a duplicate email with 409', async () => {
    const testApp = createTestApp();
    const response = await request(testApp.app)
      .post(BASE)
      .set('Authorization', await bearer(testApp, 'owner'))
      .send(newStaff({ email: 'KITCHEN@test-bistro.test' }));
    expect(response.status).toBe(409);
  });

  it('refuses short passwords and bad emails', async () => {
    const testApp = createTestApp();
    const auth = await bearer(testApp, 'owner');
    for (const body of [newStaff({ password: 'short' }), newStaff({ email: 'not-an-email' })]) {
      const response = await request(testApp.app).post(BASE).set('Authorization', auth).send(body);
      expect(response.status).toBe(400);
    }
  });

  it.each(['owner', 'manager'] as const)('lets only an owner create a %s', async (role) => {
    const testApp = createTestApp();
    const asManager = await request(testApp.app)
      .post(BASE)
      .set('Authorization', await bearer(testApp, 'manager'))
      .send(newStaff({ role }));
    expect(asManager.status).toBe(403);
    const asOwner = await request(testApp.app)
      .post(BASE)
      .set('Authorization', await bearer(testApp, 'owner'))
      .send(newStaff({ role }));
    expect(asOwner.status).toBe(201);
  });
});

describe('PATCH /staff/:id', () => {
  it('updates details and audits only what changed', async () => {
    const testApp = createTestApp();
    const response = await request(testApp.app)
      .patch(`${BASE}/user_kitchen`)
      .set('Authorization', await bearer(testApp, 'manager'))
      .send({ name: 'Chef Eric', email: 'kitchen@test-bistro.test', phone: '0788' });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ name: 'Chef Eric', phone: '0788' });
    expect(testApp.staffState.audit).toEqual([
      expect.objectContaining({
        action: 'staff.updated',
        before: { name: 'Test kitchen', phone: null },
        after: { name: 'Chef Eric', phone: '0788' },
      }),
    ]);
  });

  it('cuts off a deactivated account at once and unassigns their tables', async () => {
    const testApp = createTestApp();
    const waiterToken = await staffToken(testApp, 'waiter');
    expect(testApp.tablesState.tables.get('table_1')?.assignedWaiterId).toBe('user_waiter');

    const response = await request(testApp.app)
      .patch(`${BASE}/user_waiter`)
      .set('Authorization', await bearer(testApp, 'manager'))
      .send({ active: false });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ active: false, assignedTables: 0 });
    expect(testApp.tablesState.tables.get('table_1')?.assignedWaiterId).toBeNull();

    const me = await request(testApp.app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(me.status).toBe(401);
  });

  it('unassigns tables when a waiter gets another role', async () => {
    const testApp = createTestApp();
    await request(testApp.app)
      .patch(`${BASE}/user_waiter`)
      .set('Authorization', await bearer(testApp, 'manager'))
      .send({ role: 'kitchen' });
    expect(testApp.tablesState.tables.get('table_1')?.assignedWaiterId).toBeNull();
  });

  it('keeps tables when nothing about the floor changes', async () => {
    const testApp = createTestApp();
    await request(testApp.app)
      .patch(`${BASE}/user_waiter`)
      .set('Authorization', await bearer(testApp, 'manager'))
      .send({ name: 'Still a waiter', role: 'waiter' });
    expect(testApp.tablesState.tables.get('table_1')?.assignedWaiterId).toBe('user_waiter');
  });

  it('stops managers from touching owners and managers or promoting anyone', async () => {
    const testApp = createTestApp();
    const auth = await bearer(testApp, 'manager');
    for (const [id, body] of [
      ['user_owner', { active: false }],
      ['user_owner', { name: 'Hijacked' }],
      ['user_kitchen', { role: 'manager' }],
      ['user_kitchen', { role: 'owner' }],
    ] as const) {
      const response = await request(testApp.app)
        .patch(`${BASE}/${id}`)
        .set('Authorization', auth)
        .send(body);
      expect(response.status, `${id} ${JSON.stringify(body)}`).toBe(403);
    }
    expect(testApp.users.get('user_owner')).toMatchObject({ active: true, name: 'Test owner' });
  });

  it('lets an owner change a manager, but nobody their own role or active flag', async () => {
    const testApp = createTestApp();
    const ownerAuth = await bearer(testApp, 'owner');
    const demote = await request(testApp.app)
      .patch(`${BASE}/user_manager`)
      .set('Authorization', ownerAuth)
      .send({ role: 'waiter' });
    expect(demote.status).toBe(200);

    for (const body of [{ role: 'manager' }, { active: false }]) {
      const response = await request(testApp.app)
        .patch(`${BASE}/user_owner`)
        .set('Authorization', ownerAuth)
        .send(body);
      expect(response.status).toBe(403);
    }
    const rename = await request(testApp.app)
      .patch(`${BASE}/user_owner`)
      .set('Authorization', ownerAuth)
      .send({ name: 'Owner renamed', role: 'owner', active: true });
    expect(rename.status).toBe(200);
  });

  it('refuses an email that belongs to someone else', async () => {
    const testApp = createTestApp();
    const response = await request(testApp.app)
      .patch(`${BASE}/user_kitchen`)
      .set('Authorization', await bearer(testApp, 'manager'))
      .send({ email: 'waiter@test-bistro.test' });
    expect(response.status).toBe(409);
  });

  it('returns 404 for an unknown account and 400 for an empty body', async () => {
    const testApp = createTestApp();
    const auth = await bearer(testApp, 'owner');
    expect(
      (
        await request(testApp.app)
          .patch(`${BASE}/nope`)
          .set('Authorization', auth)
          .send({ name: 'x' })
      ).status,
    ).toBe(404);
    expect(
      (await request(testApp.app).patch(`${BASE}/user_waiter`).set('Authorization', auth).send({}))
        .status,
    ).toBe(400);
  });
});

describe('POST /staff/:id/password', () => {
  it('sets a new password and signs the person out of old sessions', async () => {
    const testApp = createTestApp({ staffNow: () => new Date(Date.now() + 5000) });
    const oldToken = await staffToken(testApp, 'kitchen');

    const response = await request(testApp.app)
      .post(`${BASE}/user_kitchen/password`)
      .set('Authorization', await bearer(testApp, 'manager'))
      .send({ password: NEW_PASSWORD });
    expect(response.status).toBe(204);

    const me = await request(testApp.app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldToken}`);
    expect(me.status).toBe(401);
    await expect(
      testApp.authService.login({ email: 'kitchen@test-bistro.test', password: NEW_PASSWORD }),
    ).resolves.toBeDefined();
    expect(testApp.staffState.audit).toEqual([
      expect.objectContaining({ action: 'staff.password_reset', entityId: 'user_kitchen' }),
    ]);
    expect(JSON.stringify(testApp.staffState.audit)).not.toContain(NEW_PASSWORD);
  });

  it('stops a manager from resetting an owner password', async () => {
    const testApp = createTestApp();
    const response = await request(testApp.app)
      .post(`${BASE}/user_owner/password`)
      .set('Authorization', await bearer(testApp, 'manager'))
      .send({ password: NEW_PASSWORD });
    expect(response.status).toBe(403);
  });
});

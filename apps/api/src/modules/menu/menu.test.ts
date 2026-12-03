import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { menuResponseSchema, REALTIME_EVENTS, ROLES } from '@resto/shared';
import type { MenuResponse, Role } from '@resto/shared';

import { createTestApp, TEST_PASSWORD } from '@/test/test-app';

type TestApp = ReturnType<typeof createTestApp>;

async function tokenFor(testApp: TestApp, role: Role): Promise<string> {
  const { token } = await testApp.authService.login({
    email: `${role}@test-bistro.test`,
    password: TEST_PASSWORD,
  });
  return token;
}

function asRole(testApp: TestApp, role: Role) {
  const agent = request(testApp.app);
  const auth = async () => `Bearer ${await tokenFor(testApp, role)}`;
  return {
    get: async (path: string) => agent.get(path).set('Authorization', await auth()),
    post: async (path: string, body: object) =>
      agent
        .post(path)
        .set('Authorization', await auth())
        .send(body),
    patch: async (path: string, body: object) =>
      agent
        .patch(path)
        .set('Authorization', await auth())
        .send(body),
    put: async (path: string, body: object) =>
      agent
        .put(path)
        .set('Authorization', await auth())
        .send(body),
    delete: async (path: string) => agent.delete(path).set('Authorization', await auth()),
  };
}

const BASE = '/api/v1/menu';

describe('GET /api/v1/menu (customer view)', () => {
  it('is public and returns only visible categories and items', async () => {
    const { app } = createTestApp();
    const response = await request(app).get(BASE);
    expect(response.status).toBe(200);

    const menu: MenuResponse = menuResponseSchema.parse(response.body);
    expect(menu.currency).toBe('RWF');
    expect(menu.categories.map((category) => category.id)).toEqual(['cat_mains', 'cat_empty']);
    expect(menu.categories[0]?.items.map((item) => item.id)).toEqual([
      'item_brochette',
      'item_fish',
    ]);
  });

  it('keeps sold-out items listed so guests see them as unavailable', async () => {
    const { app, menuState } = createTestApp();
    const fish = menuState.items.get('item_fish');
    if (fish) fish.available = false;
    const response = await request(app).get(BASE);
    const fishInMenu = response.body.categories[0].items.find(
      (item: { id: string }) => item.id === 'item_fish',
    );
    expect(fishInMenu).toMatchObject({ available: false });
  });

  it('sends only the modifier groups used by visible items', async () => {
    const { app } = createTestApp();
    const response = await request(app).get(BASE);
    expect(response.body.modifierGroups.map((group: { id: string }) => group.id)).toEqual([
      'grp_size',
    ]);
    expect(response.body.modifierGroups[0].modifiers).toHaveLength(2);
  });
});

describe('GET /api/v1/menu/manage', () => {
  it('returns hidden categories, items and unused groups', async () => {
    const testApp = createTestApp();
    const response = await asRole(testApp, 'manager').get(`${BASE}/manage`);
    expect(response.status).toBe(200);
    const menu = menuResponseSchema.parse(response.body);
    expect(menu.categories).toHaveLength(3);
    expect(menu.categories[0]?.items).toHaveLength(3);
    expect(menu.modifierGroups).toHaveLength(2);
  });
});

describe('menu RBAC', () => {
  const routes: {
    method: 'get' | 'post' | 'patch' | 'put' | 'delete';
    path: string;
    body?: object;
    allowed: Role[];
  }[] = [
    { method: 'get', path: `${BASE}/manage`, allowed: ['kitchen', 'manager', 'owner'] },
    {
      method: 'put',
      path: `${BASE}/items/item_fish/availability`,
      body: { available: false },
      allowed: ['kitchen', 'manager', 'owner'],
    },
    {
      method: 'put',
      path: `${BASE}/modifiers/mod_large/availability`,
      body: { available: false },
      allowed: ['kitchen', 'manager', 'owner'],
    },
    {
      method: 'post',
      path: `${BASE}/categories`,
      body: { name: { en: 'Drinks' } },
      allowed: ['manager', 'owner'],
    },
    {
      method: 'patch',
      path: `${BASE}/categories/cat_mains`,
      body: { visible: false },
      allowed: ['manager', 'owner'],
    },
    { method: 'delete', path: `${BASE}/categories/cat_empty`, allowed: ['manager', 'owner'] },
    {
      method: 'post',
      path: `${BASE}/items`,
      body: { categoryId: 'cat_mains', name: { en: 'Chips' }, price: 1500 },
      allowed: ['manager', 'owner'],
    },
    {
      method: 'patch',
      path: `${BASE}/items/item_fish`,
      body: { price: 9500 },
      allowed: ['manager', 'owner'],
    },
    { method: 'delete', path: `${BASE}/items/item_fish`, allowed: ['manager', 'owner'] },
    {
      method: 'post',
      path: `${BASE}/modifier-groups`,
      body: { name: { en: 'Sides' }, minSelect: 0, maxSelect: 2 },
      allowed: ['manager', 'owner'],
    },
    {
      method: 'patch',
      path: `${BASE}/modifier-groups/grp_size`,
      body: { maxSelect: 2 },
      allowed: ['manager', 'owner'],
    },
    { method: 'delete', path: `${BASE}/modifier-groups/grp_unused`, allowed: ['manager', 'owner'] },
    {
      method: 'post',
      path: `${BASE}/modifier-groups/grp_size/modifiers`,
      body: { name: { en: 'Small' } },
      allowed: ['manager', 'owner'],
    },
    {
      method: 'patch',
      path: `${BASE}/modifiers/mod_large`,
      body: { priceDelta: 1500 },
      allowed: ['manager', 'owner'],
    },
    { method: 'delete', path: `${BASE}/modifiers/mod_large`, allowed: ['manager', 'owner'] },
  ];

  for (const route of routes) {
    it(`${route.method.toUpperCase()} ${route.path.replace(BASE, '')} → anonymous 401`, async () => {
      const { app } = createTestApp();
      const response = await request(app)
        [route.method](route.path)
        .send(route.body ?? {});
      expect(response.status).toBe(401);
    });

    for (const role of ROLES) {
      const allowed = route.allowed.includes(role);
      it(`${route.method.toUpperCase()} ${route.path.replace(BASE, '')} → ${role} ${allowed ? 'allowed' : '403'}`, async () => {
        // Fresh app per case so a delete in one case does not affect the next.
        const testApp = createTestApp();
        const client = asRole(testApp, role);
        const response =
          route.method === 'get' || route.method === 'delete'
            ? await client[route.method](route.path)
            : await client[route.method](route.path, route.body ?? {});
        if (allowed) expect(response.status).toBeLessThan(300);
        else expect(response.status).toBe(403);
      });
    }
  }
});

describe('categories', () => {
  let testApp: TestApp;
  beforeEach(() => {
    testApp = createTestApp();
  });

  it('creates a category with defaults', async () => {
    const response = await asRole(testApp, 'manager').post(`${BASE}/categories`, {
      name: { en: 'Drinks', rw: 'Ibinyobwa' },
    });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ name: { en: 'Drinks', rw: 'Ibinyobwa' }, visible: true });
  });

  it('refuses to delete a category that still has items', async () => {
    const response = await asRole(testApp, 'owner').delete(`${BASE}/categories/cat_mains`);
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('CONFLICT');
    expect(testApp.menuState.categories.has('cat_mains')).toBe(true);
  });

  it('returns 404 for an unknown category', async () => {
    const response = await asRole(testApp, 'owner').patch(`${BASE}/categories/nope`, {
      visible: false,
    });
    expect(response.status).toBe(404);
  });
});

describe('items', () => {
  let testApp: TestApp;
  beforeEach(() => {
    testApp = createTestApp();
  });

  it('creates an item with modifier groups', async () => {
    const response = await asRole(testApp, 'manager').post(`${BASE}/items`, {
      categoryId: 'cat_mains',
      name: { en: 'Chips', fr: 'Frites' },
      price: 1500,
      tags: ['Vegan'],
      modifierGroupIds: ['grp_size'],
    });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      price: 1500,
      tags: ['vegan'],
      modifierGroupIds: ['grp_size'],
      available: true,
    });
  });

  it('rejects unknown categories and modifier groups as validation errors', async () => {
    const client = asRole(testApp, 'manager');
    const badCategory = await client.post(`${BASE}/items`, {
      categoryId: 'missing',
      name: { en: 'Chips' },
      price: 1500,
    });
    expect(badCategory.status).toBe(400);
    expect(badCategory.body.error.code).toBe('VALIDATION_ERROR');

    const badGroup = await client.patch(`${BASE}/items/item_fish`, {
      modifierGroupIds: ['missing'],
    });
    expect(badGroup.status).toBe(400);
  });

  it('rejects a float price', async () => {
    const response = await asRole(testApp, 'manager').patch(`${BASE}/items/item_fish`, {
      price: 99.5,
    });
    expect(response.status).toBe(400);
  });

  it('writes an audit entry only when the price changes', async () => {
    const client = asRole(testApp, 'manager');
    await client.patch(`${BASE}/items/item_fish`, { price: 9000, visible: true });
    expect(testApp.menuState.audit).toHaveLength(0);

    const response = await client.patch(`${BASE}/items/item_fish`, { price: 9500 });
    expect(response.status).toBe(200);
    expect(response.body.price).toBe(9500);
    expect(testApp.menuState.audit).toEqual([
      {
        actorId: 'user_manager',
        action: 'menu_item.price_changed',
        entityType: 'MenuItem',
        entityId: 'item_fish',
        before: { price: 9000 },
        after: { price: 9500 },
      },
    ]);
  });

  it('can clear the description with null', async () => {
    const client = asRole(testApp, 'manager');
    await client.patch(`${BASE}/items/item_fish`, { description: { en: 'Whole fish.' } });
    const response = await client.patch(`${BASE}/items/item_fish`, { description: null });
    expect(response.body.description).toBeNull();
  });

  it('deletes an item', async () => {
    const response = await asRole(testApp, 'owner').delete(`${BASE}/items/item_fish`);
    expect(response.status).toBe(204);
    expect(testApp.menuState.items.has('item_fish')).toBe(false);
  });
});

describe('availability', () => {
  it('lets the kitchen mark an item sold out and broadcasts the change once', async () => {
    const testApp = createTestApp();
    const client = asRole(testApp, 'kitchen');

    const response = await client.put(`${BASE}/items/item_fish/availability`, { available: false });
    expect(response.status).toBe(200);
    expect(response.body.available).toBe(false);

    // Setting the same value again is a no-op and does not re-broadcast.
    await client.put(`${BASE}/items/item_fish/availability`, { available: false });

    expect(testApp.publisher.events).toEqual([
      {
        event: REALTIME_EVENTS.menuAvailabilityChanged,
        payload: { kind: 'item', id: 'item_fish', available: false },
        rooms: undefined,
      },
    ]);
  });

  it('broadcasts when a manager changes availability through a regular update', async () => {
    const testApp = createTestApp();
    await asRole(testApp, 'manager').patch(`${BASE}/modifiers/mod_large`, { available: false });
    expect(testApp.publisher.events).toHaveLength(1);
    expect(testApp.publisher.events[0]?.payload).toEqual({
      kind: 'modifier',
      id: 'mod_large',
      available: false,
    });
  });

  it('requires a boolean', async () => {
    const testApp = createTestApp();
    const response = await asRole(testApp, 'kitchen').put(`${BASE}/items/item_fish/availability`, {
      available: 'no',
    });
    expect(response.status).toBe(400);
  });
});

describe('modifier groups and modifiers', () => {
  let testApp: TestApp;
  beforeEach(() => {
    testApp = createTestApp();
  });

  it('checks min/max against the stored group on partial updates', async () => {
    // grp_size is min 1 / max 1, so raising min alone must fail.
    const response = await asRole(testApp, 'manager').patch(`${BASE}/modifier-groups/grp_size`, {
      minSelect: 2,
    });
    expect(response.status).toBe(400);
  });

  it('adds a modifier to a group', async () => {
    const response = await asRole(testApp, 'manager').post(
      `${BASE}/modifier-groups/grp_size/modifiers`,
      {
        name: { en: 'Small' },
        priceDelta: -500,
      },
    );
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ groupId: 'grp_size', priceDelta: -500, available: true });
  });

  it('returns 404 when adding to an unknown group', async () => {
    const response = await asRole(testApp, 'manager').post(
      `${BASE}/modifier-groups/nope/modifiers`,
      {
        name: { en: 'Small' },
      },
    );
    expect(response.status).toBe(404);
  });

  it('audits modifier price changes', async () => {
    await asRole(testApp, 'owner').patch(`${BASE}/modifiers/mod_large`, { priceDelta: 1500 });
    expect(testApp.menuState.audit[0]).toMatchObject({
      actorId: 'user_owner',
      action: 'modifier.price_changed',
      before: { priceDelta: 1000 },
      after: { priceDelta: 1500 },
    });
  });

  it('deleting a group detaches it from items', async () => {
    const response = await asRole(testApp, 'manager').delete(`${BASE}/modifier-groups/grp_size`);
    expect(response.status).toBe(204);
    expect(testApp.menuState.items.get('item_brochette')?.modifierGroupIds).toEqual([]);
    expect(testApp.menuState.modifiers.has('mod_large')).toBe(false);
  });
});

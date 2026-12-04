import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { publicRestaurantSchema, ROLES, staffListResponseSchema } from '@resto/shared';

import { bearer } from '@/test/helpers';
import { createTestApp } from '@/test/test-app';

describe('GET /restaurant', () => {
  it('is public and returns name, locales and pricing', async () => {
    const { app } = createTestApp({
      pricing: { taxRateBps: 1800, serviceChargeBps: 1000, pricesIncludeTax: false },
    });
    const response = await request(app).get('/api/v1/restaurant');
    expect(response.status).toBe(200);
    expect(publicRestaurantSchema.parse(response.body)).toEqual({
      name: 'Test Bistro',
      currency: 'RWF',
      timezone: 'Africa/Kigali',
      locales: { default: 'en', enabled: ['en', 'rw', 'fr'] },
      paymentMode: 'PAY_AFTER',
      onlinePayments: false,
      pricing: { taxRateBps: 1800, serviceChargeBps: 1000, pricesIncludeTax: false },
    });
  });

  it('reports pay-first only when online payments are on and a gateway is set up', async () => {
    const off = createTestApp({ paymentMode: 'PAY_FIRST', onlinePayments: false });
    expect((await request(off.app).get('/api/v1/restaurant')).body).toMatchObject({
      paymentMode: 'PAY_AFTER',
      onlinePayments: false,
    });
    const noGateway = createTestApp({ paymentMode: 'PAY_FIRST', onlinePayments: true });
    expect((await request(noGateway.app).get('/api/v1/restaurant')).body).toMatchObject({
      paymentMode: 'PAY_AFTER',
      onlinePayments: false,
    });
    const on = createTestApp({
      paymentMode: 'PAY_FIRST',
      onlinePayments: true,
      paymentGateway: true,
    });
    expect((await request(on.app).get('/api/v1/restaurant')).body).toMatchObject({
      paymentMode: 'PAY_FIRST',
      onlinePayments: true,
    });
  });
});

describe('GET /staff', () => {
  it.each(ROLES)('%s access', async (role) => {
    const testApp = createTestApp();
    const response = await request(testApp.app)
      .get('/api/v1/staff')
      .set('Authorization', await bearer(testApp, role));
    expect(response.status).toBe(role === 'manager' || role === 'owner' ? 200 : 403);
  });

  it('filters by role and leaves out inactive staff and private fields', async () => {
    const testApp = createTestApp();
    const auth = await bearer(testApp, 'manager');
    const waiter = testApp.users.get('user_waiter');
    if (!waiter) throw new Error('missing waiter');
    testApp.users.set('user_waiter_2', {
      ...waiter,
      id: 'user_waiter_2',
      name: 'Off duty',
      email: 'w2@x.test',
      active: false,
    });

    const response = await request(testApp.app)
      .get('/api/v1/staff?role=waiter')
      .set('Authorization', auth);
    expect(response.status).toBe(200);
    expect(staffListResponseSchema.strict().parse(response.body)).toEqual({
      staff: [{ id: 'user_waiter', name: 'Test waiter', role: 'waiter' }],
    });
    expect(JSON.stringify(response.body)).not.toContain('passwordHash');
  });

  it('rejects an unknown role', async () => {
    const testApp = createTestApp();
    const response = await request(testApp.app)
      .get('/api/v1/staff?role=chef')
      .set('Authorization', await bearer(testApp, 'owner'));
    expect(response.status).toBe(400);
  });
});

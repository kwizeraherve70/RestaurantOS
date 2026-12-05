import request from 'supertest';
import { describe, expect, it } from 'vitest';

import {
  publicRestaurantSchema,
  restaurantSettingsSchema,
  ROLES,
  staffListResponseSchema,
} from '@resto/shared';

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

describe('restaurant settings', () => {
  const HOURS = {
    mon: [{ open: '08:00', close: '22:00' }],
    tue: [{ open: '08:00', close: '22:00' }],
    wed: [],
    thu: [
      { open: '11:00', close: '15:00' },
      { open: '18:00', close: '01:00' },
    ],
    fri: [{ open: '08:00', close: '23:30' }],
    sat: [{ open: '08:00', close: '23:30' }],
    sun: [],
  };

  it.each(ROLES)('%s access', async (role) => {
    const testApp = createTestApp();
    const auth = await bearer(testApp, role);
    const allowed = role === 'manager' || role === 'owner';
    const read = await request(testApp.app)
      .get('/api/v1/restaurant/settings')
      .set('Authorization', auth);
    expect(read.status).toBe(allowed ? 200 : 403);
    const write = await request(testApp.app)
      .put('/api/v1/restaurant/settings')
      .set('Authorization', auth)
      .send({ taxRateBps: 1800 });
    expect(write.status).toBe(allowed ? 200 : 403);
  });

  it('shows editable settings and the read-only config', async () => {
    const testApp = createTestApp({
      pricing: { taxRateBps: 1800, serviceChargeBps: 0, pricesIncludeTax: true },
    });
    const response = await request(testApp.app)
      .get('/api/v1/restaurant/settings')
      .set('Authorization', await bearer(testApp, 'owner'));
    expect(restaurantSettingsSchema.strict().parse(response.body)).toEqual({
      pricing: { taxRateBps: 1800, serviceChargeBps: 0, pricesIncludeTax: true },
      openingHours: null,
      config: {
        name: 'Test Bistro',
        slug: 'test-bistro',
        currency: 'RWF',
        timezone: 'Africa/Kigali',
        locales: { default: 'en', enabled: ['en', 'rw', 'fr'] },
        paymentMode: 'PAY_AFTER',
        effectivePaymentMode: 'PAY_AFTER',
        features: { aiAssistant: false, onlinePayments: false },
        onlinePaymentsReady: false,
        brandColor: '#B4462B',
      },
    });
  });

  it('updates pricing and hours, audits the change, and new orders use it', async () => {
    const testApp = createTestApp();
    const response = await request(testApp.app)
      .put('/api/v1/restaurant/settings')
      .set('Authorization', await bearer(testApp, 'manager'))
      .send({
        taxRateBps: 1800,
        serviceChargeBps: 1000,
        pricesIncludeTax: false,
        openingHours: HOURS,
      });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      pricing: { taxRateBps: 1800, serviceChargeBps: 1000, pricesIncludeTax: false },
      openingHours: HOURS,
    });
    expect(testApp.settingsState.audit).toEqual([
      {
        actorId: 'user_manager',
        before: { taxRateBps: 0, serviceChargeBps: 0, pricesIncludeTax: true, openingHours: null },
        after: {
          taxRateBps: 1800,
          serviceChargeBps: 1000,
          pricesIncludeTax: false,
          openingHours: HOURS,
        },
      },
    ]);
    const publicInfo = await request(testApp.app).get('/api/v1/restaurant');
    expect(publicInfo.body.pricing).toEqual({
      taxRateBps: 1800,
      serviceChargeBps: 1000,
      pricesIncludeTax: false,
    });
  });

  it('writes no audit row when nothing changes', async () => {
    const testApp = createTestApp();
    const response = await request(testApp.app)
      .put('/api/v1/restaurant/settings')
      .set('Authorization', await bearer(testApp, 'owner'))
      .send({ taxRateBps: 0, openingHours: null });
    expect(response.status).toBe(200);
    expect(testApp.settingsState.audit).toEqual([]);
  });

  it.each([
    { taxRateBps: -1 },
    { taxRateBps: 5001 },
    { serviceChargeBps: 1.5 },
    {},
    { openingHours: { ...HOURS, mon: [{ open: '8:00', close: '22:00' }] } },
    { openingHours: { ...HOURS, mon: [{ open: '10:00', close: '10:00' }] } },
    { openingHours: { mon: [] } },
  ])('rejects %o', async (body) => {
    const testApp = createTestApp();
    const response = await request(testApp.app)
      .put('/api/v1/restaurant/settings')
      .set('Authorization', await bearer(testApp, 'owner'))
      .send(body);
    expect(response.status).toBe(400);
  });
});

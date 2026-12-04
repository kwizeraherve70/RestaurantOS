import { describe, expect, it } from 'vitest';

import { loadEnv } from './env';
import { paymentGatewayFromEnv } from './payments';

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_SECRET: 'x'.repeat(32),
  RESTAURANT_CONFIG_PATH: './config.json',
};
const dodo = {
  DODO_PAYMENTS_API_KEY: 'dodo_test_key',
  DODO_PAYMENTS_WEBHOOK_KEY: 'whsec_dGVzdA==',
  DODO_PRODUCT_ID: 'pdt_bill',
};

describe('paymentGatewayFromEnv', () => {
  it('is off, quietly, when nothing is configured', () => {
    expect(paymentGatewayFromEnv(loadEnv({ ...base, DODO_PAYMENTS_API_KEY: '' }), 'RWF')).toEqual({
      gateway: null,
      problem: null,
    });
  });

  it('builds the Dodo gateway with a rate for RWF menus, in test mode by default', () => {
    const env = loadEnv({ ...base, ...dodo, DODO_EXCHANGE_RATE: '1450' });
    expect(env.DODO_PAYMENTS_ENVIRONMENT).toBe('test_mode');
    expect(env.DODO_CHARGE_CURRENCY).toBe('USD');
    const setup = paymentGatewayFromEnv(env, 'RWF');
    expect(setup.problem).toBeNull();
    expect(setup.gateway?.id).toBe('dodo');
  });

  it('names what is missing from a half-finished setup', () => {
    expect(paymentGatewayFromEnv(loadEnv({ ...base, ...dodo }), 'RWF')).toEqual({
      gateway: null,
      problem: 'Online payments off; missing DODO_EXCHANGE_RATE',
    });
    expect(
      paymentGatewayFromEnv(loadEnv({ ...base, DODO_PAYMENTS_API_KEY: 'k' }), 'USD').problem,
    ).toBe('Online payments off; missing DODO_PAYMENTS_WEBHOOK_KEY, DODO_PRODUCT_ID');
  });

  it('needs no rate when the menu is priced in the charge currency', () => {
    expect(paymentGatewayFromEnv(loadEnv({ ...base, ...dodo }), 'USD').gateway?.id).toBe('dodo');
  });
});

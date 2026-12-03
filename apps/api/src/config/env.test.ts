import { describe, expect, it } from 'vitest';

import { loadEnv } from './env';

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_SECRET: 'x'.repeat(32),
  RESTAURANT_CONFIG_PATH: './config.json',
};

describe('loadEnv', () => {
  it('applies secure defaults', () => {
    const env = loadEnv(base);
    expect(env.COOKIE_SECURE).toBe(true);
    expect(env.API_PORT).toBe(4000);
    expect(env.SESSION_TTL_HOURS).toBe(12);
  });

  it('parses COOKIE_SECURE=false for local http development', () => {
    expect(loadEnv({ ...base, COOKIE_SECURE: 'false' }).COOKIE_SECURE).toBe(false);
  });

  it('rejects a short JWT secret', () => {
    expect(() => loadEnv({ ...base, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
  });
});

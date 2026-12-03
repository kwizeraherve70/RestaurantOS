import { describe, expect, it } from 'vitest';

import { restaurantConfigSchema } from './restaurant-config';

const valid = {
  slug: 'demo-bistro',
  name: 'Demo Bistro',
  currency: 'RWF',
  timezone: 'Africa/Kigali',
  locales: { default: 'en', enabled: ['en', 'rw', 'fr'] },
  branding: {
    logo: null,
    colors: {
      brand: '#B4462B',
      brandStrong: '#93361F',
      brandContrast: '#FFFFFF',
      accent: '#E9A23B',
    },
    fonts: { display: 'Fraunces' },
  },
  ordering: { paymentMode: 'PAY_AFTER' },
  features: { aiAssistant: false, onlinePayments: false },
};

describe('restaurantConfigSchema', () => {
  it('accepts a valid config', () => {
    expect(restaurantConfigSchema.safeParse(valid).success).toBe(true);
  });

  it('rejects a brand colour pair below 4.5:1', () => {
    const result = restaurantConfigSchema.safeParse({
      ...valid,
      branding: {
        ...valid.branding,
        colors: { ...valid.branding.colors, brand: '#E9A23B', brandContrast: '#FFFFFF' },
      },
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['branding', 'colors', 'brandContrast']);
  });

  it('requires the default locale to be enabled', () => {
    const result = restaurantConfigSchema.safeParse({
      ...valid,
      locales: { default: 'fr', enabled: ['en'] },
    });
    expect(result.success).toBe(false);
  });

  it('rejects an unknown time zone and a non-kebab slug', () => {
    expect(restaurantConfigSchema.safeParse({ ...valid, timezone: 'Mars/Base' }).success).toBe(
      false,
    );
    expect(restaurantConfigSchema.safeParse({ ...valid, slug: 'Demo Bistro' }).success).toBe(false);
  });
});

import { z } from 'zod';

import { DEFAULT_LOCALE, LOCALES } from '../enums/locale';
import { PAYMENT_MODES } from '../enums/payment-mode';
import { contrastRatio, isHexColor, MIN_TEXT_CONTRAST } from '../utils/contrast';

const hexColor = z.string().refine(isHexColor, { message: 'Must be a #rrggbb colour' });

const brandingSchema = z
  .object({
    logo: z.string().min(1).nullable(),
    colors: z.object({
      brand: hexColor,
      brandStrong: hexColor,
      brandContrast: hexColor,
      accent: hexColor,
    }),
    fonts: z.object({
      display: z.string().min(1),
    }),
  })
  .superRefine((branding, ctx) => {
    const { brand, brandContrast } = branding.colors;
    if (!isHexColor(brand) || !isHexColor(brandContrast)) return;
    const ratio = contrastRatio(brand, brandContrast);
    if (ratio < MIN_TEXT_CONTRAST) {
      ctx.addIssue({
        code: 'custom',
        path: ['colors', 'brandContrast'],
        message: `brand vs brandContrast contrast is ${ratio.toFixed(2)}:1; needs at least ${MIN_TEXT_CONTRAST}:1`,
      });
    }
  });

/**
 * Per-instance configuration from `restaurants/<slug>/config.json`.
 * Validated at API boot and at provisioning. Secrets never go here — they live in `.env`.
 */
export const restaurantConfigSchema = z
  .object({
    slug: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'Must be kebab-case (a-z, 0-9, -)' }),
    name: z.string().trim().min(1),
    currency: z.string().regex(/^[A-Z]{3}$/, { message: 'Must be an ISO 4217 code' }),
    timezone: z.string().min(1),
    locales: z.object({
      default: z.enum(LOCALES).default(DEFAULT_LOCALE),
      enabled: z.array(z.enum(LOCALES)).min(1),
    }),
    branding: brandingSchema,
    ordering: z.object({
      paymentMode: z.enum(PAYMENT_MODES),
    }),
    features: z.object({
      aiAssistant: z.boolean(),
      onlinePayments: z.boolean(),
    }),
  })
  .superRefine((config, ctx) => {
    if (!config.locales.enabled.includes(config.locales.default)) {
      ctx.addIssue({
        code: 'custom',
        path: ['locales', 'enabled'],
        message: 'Must include the default locale',
      });
    }
    if (!isValidTimeZone(config.timezone)) {
      ctx.addIssue({ code: 'custom', path: ['timezone'], message: 'Unknown IANA time zone' });
    }
  });

function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export type RestaurantConfig = z.infer<typeof restaurantConfigSchema>;

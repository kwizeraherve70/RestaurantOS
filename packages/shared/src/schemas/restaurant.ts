import { z } from 'zod';

import { LOCALES } from '../enums/locale';
import { PAYMENT_MODES } from '../enums/payment-mode';

/** Pricing settings guests need to show the same totals the API will charge. */
export const pricingSettingsSchema = z.object({
  taxRateBps: z.number().int().min(0),
  serviceChargeBps: z.number().int().min(0),
  pricesIncludeTax: z.boolean(),
});

/** What any visitor may know about the restaurant (`GET /restaurant`). */
export const publicRestaurantSchema = z.object({
  name: z.string(),
  currency: z.string(),
  timezone: z.string(),
  locales: z.object({ default: z.enum(LOCALES), enabled: z.array(z.enum(LOCALES)) }),
  /** Effective mode: pay-first only applies when online payments are switched on. */
  paymentMode: z.enum(PAYMENT_MODES),
  /** Guests can pay online (feature on and a gateway configured). */
  onlinePayments: z.boolean(),
  pricing: pricingSettingsSchema,
});

export type PublicRestaurant = z.infer<typeof publicRestaurantSchema>;

// ─── Settings (admin) ─────────────────────────────────────────────────────

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** Highest tax or service charge accepted, in basis points (50%). */
export const MAX_RATE_BPS = 5000;
export const MAX_OPENING_INTERVALS = 3;

const timeOfDaySchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');

/** One opening interval in the restaurant's time zone; `close` before `open` runs past midnight. */
export const openingIntervalSchema = z
  .object({ open: timeOfDaySchema, close: timeOfDaySchema })
  .refine((interval) => interval.open !== interval.close, 'Open and close must differ');

export type OpeningInterval = z.infer<typeof openingIntervalSchema>;

/** Opening hours per weekday; an empty list means closed that day. */
export const openingHoursSchema = z.object(
  Object.fromEntries(
    WEEKDAYS.map((day) => [day, z.array(openingIntervalSchema).max(MAX_OPENING_INTERVALS)]),
  ) as Record<Weekday, z.ZodArray<typeof openingIntervalSchema>>,
);

export type OpeningHours = z.infer<typeof openingHoursSchema>;

/**
 * `GET /restaurant/settings`. `pricing` and `openingHours` are edited in the admin screen; the
 * rest comes from the instance's config file and is changed by the provider.
 */
export const restaurantSettingsSchema = z.object({
  pricing: pricingSettingsSchema,
  /** Null until a manager sets them. */
  openingHours: openingHoursSchema.nullable(),
  config: z.object({
    name: z.string(),
    slug: z.string(),
    currency: z.string(),
    timezone: z.string(),
    locales: z.object({ default: z.enum(LOCALES), enabled: z.array(z.enum(LOCALES)) }),
    /** As configured; `effectivePaymentMode` is what guests actually get. */
    paymentMode: z.enum(PAYMENT_MODES),
    effectivePaymentMode: z.enum(PAYMENT_MODES),
    features: z.object({ aiAssistant: z.boolean(), onlinePayments: z.boolean() }),
    /** Online payments configured as well as switched on. */
    onlinePaymentsReady: z.boolean(),
    brandColor: z.string(),
  }),
});

export type RestaurantSettings = z.infer<typeof restaurantSettingsSchema>;

export const updateRestaurantSettingsInputSchema = z
  .object({
    taxRateBps: z.number().int().min(0).max(MAX_RATE_BPS),
    serviceChargeBps: z.number().int().min(0).max(MAX_RATE_BPS),
    pricesIncludeTax: z.boolean(),
    openingHours: openingHoursSchema.nullable(),
  })
  .partial()
  .refine((input) => Object.keys(input).length > 0, 'Nothing to update');

export type UpdateRestaurantSettingsInput = z.infer<typeof updateRestaurantSettingsInputSchema>;

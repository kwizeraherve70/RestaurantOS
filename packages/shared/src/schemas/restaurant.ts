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

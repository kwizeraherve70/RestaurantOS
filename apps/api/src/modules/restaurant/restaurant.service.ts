import type { PricingSettings, PublicRestaurant, RestaurantConfig } from '@resto/shared';

import type { RestaurantRepository } from './restaurant.repository';

/**
 * Restaurant settings. Read-only for now; the admin settings screen (branding, hours,
 * tax/service charge) adds updates.
 */
export interface RestaurantService {
  getPricingSettings(): Promise<PricingSettings>;
  /** Name, currency, locales, payment mode and pricing — safe for any visitor. */
  getPublicInfo(): Promise<PublicRestaurant>;
}

export interface RestaurantServiceOptions {
  /** Effective online payments: the feature is on and a gateway is configured. */
  onlinePayments?: boolean;
}

export function createRestaurantService(
  repository: RestaurantRepository,
  config: RestaurantConfig,
  options: RestaurantServiceOptions = {},
): RestaurantService {
  const onlinePayments = options.onlinePayments ?? config.features.onlinePayments;

  async function getPricingSettings(): Promise<PricingSettings> {
    const settings = await repository.findPricingSettings();
    // A missing row means provisioning did not run; fail loudly instead of pricing at 0% tax.
    if (!settings) throw new Error('Restaurant row missing — run provisioning or the seed');
    return settings;
  }

  return {
    getPricingSettings,
    async getPublicInfo() {
      return {
        name: config.name,
        currency: config.currency,
        timezone: config.timezone,
        locales: { default: config.locales.default, enabled: config.locales.enabled },
        paymentMode:
          config.ordering.paymentMode === 'PAY_FIRST' && onlinePayments ? 'PAY_FIRST' : 'PAY_AFTER',
        onlinePayments,
        pricing: await getPricingSettings(),
      };
    },
  };
}

import type { PricingSettings } from '@resto/shared';

import type { RestaurantRepository } from './restaurant.repository';

/**
 * Restaurant settings. Read-only for now; the admin settings screen (branding, hours,
 * tax/service charge) adds updates and a router.
 */
export interface RestaurantService {
  getPricingSettings(): Promise<PricingSettings>;
}

export function createRestaurantService(repository: RestaurantRepository): RestaurantService {
  return {
    async getPricingSettings() {
      const settings = await repository.findPricingSettings();
      // A missing row means provisioning did not run; fail loudly instead of pricing at 0% tax.
      if (!settings) throw new Error('Restaurant row missing — run provisioning or the seed');
      return settings;
    },
  };
}

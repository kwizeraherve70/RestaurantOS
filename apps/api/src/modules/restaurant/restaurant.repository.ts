import type { PrismaClient } from '@resto/db';
import type { PricingSettings } from '@resto/shared';

export interface RestaurantRepository {
  /** Settings of the instance's single restaurant row, or null before provisioning. */
  findPricingSettings(): Promise<PricingSettings | null>;
}

export function createRestaurantRepository(prisma: PrismaClient): RestaurantRepository {
  return {
    findPricingSettings: () =>
      prisma.restaurant.findFirst({
        select: { taxRateBps: true, serviceChargeBps: true, pricesIncludeTax: true },
      }),
  };
}

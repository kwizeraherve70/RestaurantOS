import type {
  PricingSettings,
  PublicRestaurant,
  RestaurantConfig,
  RestaurantSettings,
  StaffUser,
  UpdateRestaurantSettingsInput,
} from '@resto/shared';

import type { RestaurantRepository, StoredSettings } from './restaurant.repository';

/**
 * Restaurant settings. Tax, service charge and opening hours live on the `Restaurant` row and
 * are edited by managers; identity, branding, payment mode and feature flags come from the
 * instance's config file (invariant: restaurant differences come from config) and are read-only.
 */
export interface RestaurantService {
  getPricingSettings(): Promise<PricingSettings>;
  /** Name, currency, locales, payment mode and pricing — safe for any visitor. */
  getPublicInfo(): Promise<PublicRestaurant>;
  getSettings(): Promise<RestaurantSettings>;
  /** Audited. Orders already placed keep the totals they were placed with. */
  updateSettings(
    actor: StaffUser,
    input: UpdateRestaurantSettingsInput,
  ): Promise<RestaurantSettings>;
}

export interface RestaurantServiceOptions {
  /** Effective online payments: the feature is on and a gateway is configured. */
  onlinePayments?: boolean;
}

// A missing row means provisioning did not run; fail loudly instead of pricing at 0% tax.
const missingRow = () => new Error('Restaurant row missing — run provisioning or the seed');

export function createRestaurantService(
  repository: RestaurantRepository,
  config: RestaurantConfig,
  options: RestaurantServiceOptions = {},
): RestaurantService {
  const onlinePayments = options.onlinePayments ?? config.features.onlinePayments;
  const effectivePaymentMode =
    config.ordering.paymentMode === 'PAY_FIRST' && onlinePayments ? 'PAY_FIRST' : 'PAY_AFTER';

  async function getPricingSettings(): Promise<PricingSettings> {
    const settings = await repository.findPricingSettings();
    if (!settings) throw missingRow();
    return settings;
  }

  function toSettings(stored: StoredSettings): RestaurantSettings {
    return {
      pricing: stored.pricing,
      openingHours: stored.openingHours,
      config: {
        name: config.name,
        slug: config.slug,
        currency: config.currency,
        timezone: config.timezone,
        locales: { default: config.locales.default, enabled: config.locales.enabled },
        paymentMode: config.ordering.paymentMode,
        effectivePaymentMode,
        features: {
          aiAssistant: config.features.aiAssistant,
          onlinePayments: config.features.onlinePayments,
        },
        onlinePaymentsReady: onlinePayments,
        brandColor: config.branding.colors.brand,
      },
    };
  }

  return {
    getPricingSettings,

    async getPublicInfo() {
      return {
        name: config.name,
        currency: config.currency,
        timezone: config.timezone,
        locales: { default: config.locales.default, enabled: config.locales.enabled },
        paymentMode: effectivePaymentMode,
        onlinePayments,
        pricing: await getPricingSettings(),
      };
    },

    async getSettings() {
      const stored = await repository.findSettings();
      if (!stored) throw missingRow();
      return toSettings(stored);
    },

    async updateSettings(actor, input) {
      const current = await repository.findSettings();
      if (!current) throw missingRow();
      const flat = { ...current.pricing, openingHours: current.openingHours };
      // Audit only what changes.
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      for (const key of Object.keys(input) as (keyof UpdateRestaurantSettingsInput)[]) {
        if (JSON.stringify(input[key]) !== JSON.stringify(flat[key])) {
          before[key] = flat[key];
          after[key] = input[key];
        }
      }
      if (Object.keys(after).length === 0) return toSettings(current);
      const stored = await repository.updateSettings(input, {
        actorId: actor.id,
        before,
        after,
      });
      return toSettings(stored);
    },
  };
}

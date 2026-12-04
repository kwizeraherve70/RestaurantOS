import type { Env } from '@/config/env';
import { createDodoGateway } from '@/modules/payments/providers/dodo';
import type { PaymentGateway } from '@/modules/payments/providers/types';

export type PaymentGatewaySetup =
  { gateway: PaymentGateway; problem: null } | { gateway: null; problem: string | null };

/**
 * Builds the online payment gateway from env. `problem` explains a half-finished setup
 * (logged at boot); a fully empty setup simply means "no online payments".
 */
export function paymentGatewayFromEnv(env: Env, restaurantCurrency: string): PaymentGatewaySetup {
  const { DODO_PAYMENTS_API_KEY: apiKey, DODO_PAYMENTS_WEBHOOK_KEY: webhookKey } = env;
  const productId = env.DODO_PRODUCT_ID;
  if (!apiKey && !webhookKey && !productId) return { gateway: null, problem: null };

  const missing = [
    !apiKey && 'DODO_PAYMENTS_API_KEY',
    !webhookKey && 'DODO_PAYMENTS_WEBHOOK_KEY',
    !productId && 'DODO_PRODUCT_ID',
  ].filter(Boolean);
  const needsRate = env.DODO_CHARGE_CURRENCY !== restaurantCurrency;
  if (needsRate && !env.DODO_EXCHANGE_RATE) missing.push('DODO_EXCHANGE_RATE');
  if (missing.length > 0 || !apiKey || !webhookKey || !productId) {
    return { gateway: null, problem: `Online payments off; missing ${missing.join(', ')}` };
  }

  return {
    problem: null,
    gateway: createDodoGateway({
      apiKey,
      webhookKey,
      environment: env.DODO_PAYMENTS_ENVIRONMENT,
      productId,
      conversion: {
        chargeCurrency: env.DODO_CHARGE_CURRENCY,
        rate: needsRate ? (env.DODO_EXCHANGE_RATE ?? 1) : 1,
      },
    }),
  };
}

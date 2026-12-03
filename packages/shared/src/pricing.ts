import { assertMoneyAmount } from './money';

/** Restaurant-level settings that turn a subtotal into a total. Rates in basis points. */
export interface PricingSettings {
  /** 1800 = 18%. */
  taxRateBps: number;
  serviceChargeBps: number;
  /** When true, menu prices already include tax: tax is reported but not added. */
  pricesIncludeTax: boolean;
}

export interface OrderTotals {
  subtotal: number;
  taxAmount: number;
  serviceChargeAmount: number;
  total: number;
}

const BPS = 10_000;

/** Integer division rounded half up; inputs are non-negative integers. */
function divideRounded(numerator: number, denominator: number): number {
  return Math.floor((numerator * 2 + denominator) / (denominator * 2));
}

/**
 * The single pricing rule, shared by the API (authoritative) and the web cart (preview).
 * - Service charge is a percentage of the subtotal.
 * - Tax is computed on the subtotal only (service charge is not taxed) — see the open question
 *   in `context/progress-tracker.md`.
 * - Every amount is an integer in the smallest currency unit, rounded half up.
 */
export function calculateOrderTotals(
  lineTotals: readonly number[],
  settings: PricingSettings,
): OrderTotals {
  for (const amount of lineTotals) assertMoneyAmount(amount);
  const subtotal = lineTotals.reduce((sum, amount) => sum + amount, 0);
  if (subtotal < 0) throw new Error('Subtotal cannot be negative');

  const serviceChargeAmount = divideRounded(subtotal * settings.serviceChargeBps, BPS);
  const taxAmount = settings.pricesIncludeTax
    ? // Portion of a tax-inclusive price that is tax: price × rate / (1 + rate).
      divideRounded(subtotal * settings.taxRateBps, BPS + settings.taxRateBps)
    : divideRounded(subtotal * settings.taxRateBps, BPS);
  const total = subtotal + serviceChargeAmount + (settings.pricesIncludeTax ? 0 : taxAmount);

  return { subtotal, taxAmount, serviceChargeAmount, total };
}

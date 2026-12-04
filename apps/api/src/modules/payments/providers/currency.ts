/** Digits after the decimal point for a currency (RWF 0, USD 2), from the platform's ISO data. */
export function minorUnitDigits(currency: string): number {
  return (
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  );
}

export interface ChargeConversion {
  /** Order-currency units per one charge-currency unit (e.g. 1450 RWF per USD). */
  rate: number;
  chargeCurrency: string;
}

/**
 * Converts an amount owed (smallest unit of `currency`) into the smallest unit of the charge
 * currency at a fixed rate, rounding half up. Same currency → unchanged.
 */
export function convertForCharge(
  amount: number,
  currency: string,
  conversion: ChargeConversion,
): number {
  if (currency === conversion.chargeCurrency) return amount;
  if (!(conversion.rate > 0)) throw new Error('Exchange rate must be positive');
  const scale = 10 ** (minorUnitDigits(conversion.chargeCurrency) - minorUnitDigits(currency));
  return Math.max(1, Math.round((amount * scale) / conversion.rate));
}

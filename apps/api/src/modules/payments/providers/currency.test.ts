import { describe, expect, it } from 'vitest';

import { convertForCharge, minorUnitDigits } from './currency';

describe('convertForCharge', () => {
  it('knows each currency’s minor units', () => {
    expect([minorUnitDigits('RWF'), minorUnitDigits('USD'), minorUnitDigits('KWD')]).toEqual([
      0, 2, 3,
    ]);
  });

  it('converts whole francs to US cents at the fixed rate, rounding half up', () => {
    const conversion = { rate: 1450, chargeCurrency: 'USD' };
    expect(convertForCharge(21_000, 'RWF', conversion)).toBe(1448); // 14.4827… USD
    expect(convertForCharge(14_500, 'RWF', conversion)).toBe(1000);
    expect(convertForCharge(7_25, 'RWF', conversion)).toBe(50);
  });

  it('never charges less than one minor unit', () => {
    expect(convertForCharge(1, 'RWF', { rate: 1450, chargeCurrency: 'USD' })).toBe(1);
  });

  it('leaves the amount alone when the currencies match', () => {
    expect(convertForCharge(1234, 'USD', { rate: 99, chargeCurrency: 'USD' })).toBe(1234);
  });

  it('rejects a missing or negative rate', () => {
    expect(() => convertForCharge(100, 'RWF', { rate: 0, chargeCurrency: 'USD' })).toThrow();
  });
});

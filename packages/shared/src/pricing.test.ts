import { describe, expect, it } from 'vitest';

import { calculateOrderTotals } from './pricing';

const noExtras = { taxRateBps: 0, serviceChargeBps: 0, pricesIncludeTax: true };

describe('calculateOrderTotals', () => {
  it('sums line totals when there is no tax or service charge', () => {
    expect(calculateOrderTotals([3000, 4500], noExtras)).toEqual({
      subtotal: 7500,
      taxAmount: 0,
      serviceChargeAmount: 0,
      total: 7500,
    });
  });

  it('reports included tax without adding it', () => {
    // 11 800 incl. 18% VAT → 1 800 tax.
    expect(calculateOrderTotals([11_800], { ...noExtras, taxRateBps: 1800 })).toEqual({
      subtotal: 11_800,
      taxAmount: 1800,
      serviceChargeAmount: 0,
      total: 11_800,
    });
  });

  it('adds exclusive tax and service charge, both on the subtotal', () => {
    expect(
      calculateOrderTotals([10_000], {
        taxRateBps: 1800,
        serviceChargeBps: 1000,
        pricesIncludeTax: false,
      }),
    ).toEqual({ subtotal: 10_000, taxAmount: 1800, serviceChargeAmount: 1000, total: 12_800 });
  });

  it('rounds half up to whole units', () => {
    // 5% of 2 510 = 125.5 → 126; 5% of 2 490 = 124.5 → 125.
    const settings = { ...noExtras, serviceChargeBps: 500 };
    expect(calculateOrderTotals([2510], settings).serviceChargeAmount).toBe(126);
    expect(calculateOrderTotals([2490], settings).serviceChargeAmount).toBe(125);
  });

  it('handles an empty order and rejects fractional amounts', () => {
    expect(calculateOrderTotals([], noExtras).total).toBe(0);
    expect(() => calculateOrderTotals([10.5], noExtras)).toThrow();
  });
});

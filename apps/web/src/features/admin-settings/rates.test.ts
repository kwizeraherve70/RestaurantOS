import { describe, expect, it } from 'vitest';

import { bpsToPercent, percentToBps } from './rates';

describe('rates', () => {
  it('converts basis points to a percentage', () => {
    expect(bpsToPercent(1800)).toBe('18');
    expect(bpsToPercent(1850)).toBe('18.5');
    expect(bpsToPercent(0)).toBe('0');
  });

  it('reads typed percentages', () => {
    expect(percentToBps('18')).toBe(1800);
    expect(percentToBps(' 18,5 ')).toBe(1850);
    expect(percentToBps('0.07')).toBe(7);
    expect(percentToBps('16.67')).toBe(1667);
  });

  it.each(['', 'abc', '-1', '1.234', '1e3'])('rejects %j', (value) => {
    expect(percentToBps(value)).toBeNaN();
  });
});

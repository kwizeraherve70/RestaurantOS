import { describe, expect, it } from 'vitest';

import { contrastRatio, isHexColor } from './contrast';

describe('contrastRatio', () => {
  it('returns 21 for black on white', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
  });

  it('is symmetric', () => {
    expect(contrastRatio('#B4462B', '#FFFFFF')).toBeCloseTo(contrastRatio('#FFFFFF', '#B4462B'));
  });

  it('passes the default brand pair from ui-context.md', () => {
    expect(contrastRatio('#B4462B', '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
  });

  it('rejects malformed colours', () => {
    expect(isHexColor('#fff')).toBe(false);
    expect(() => contrastRatio('red', '#FFFFFF')).toThrow();
  });
});

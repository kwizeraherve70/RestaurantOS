import { describe, expect, it } from 'vitest';

import { formatMoney, formatTime } from './format';

describe('formatMoney', () => {
  it('formats RWF as whole francs', () => {
    const formatted = formatMoney(12000, 'RWF', 'en');
    expect(formatted).toContain('12,000');
    expect(formatted).toContain('RWF');
    expect(formatted).not.toContain('.');
  });

  it('converts minor units for currencies that have them', () => {
    expect(formatMoney(1250, 'USD', 'en')).toBe('$12.50');
  });

  it('formats for every supported locale', () => {
    for (const locale of ['en', 'rw', 'fr'] as const) {
      expect(formatMoney(3500, 'RWF', locale)).toMatch(/3.?500/);
    }
  });
});

describe('formatTime', () => {
  it('uses the restaurant time zone', () => {
    const date = new Date('2026-12-02T10:00:00Z');
    expect(formatTime(date, 'en', 'Africa/Kigali')).toBe('12:00 PM');
  });
});

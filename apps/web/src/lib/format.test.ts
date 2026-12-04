import { describe, expect, it } from 'vitest';

import { formatMoney, formatTime, fromMajorUnits, minutesSince, toMajorUnits } from './format';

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

describe('major/minor units', () => {
  it('converts form values for currencies with and without minor units', () => {
    expect(fromMajorUnits('5000', 'RWF')).toBe(5000);
    expect(fromMajorUnits('12.5', 'USD')).toBe(1250);
    expect(fromMajorUnits('12,50', 'EUR')).toBe(1250);
    expect(fromMajorUnits('-500', 'RWF')).toBe(-500);
    expect(fromMajorUnits('abc', 'RWF')).toBeNaN();
    expect(fromMajorUnits('', 'RWF')).toBeNaN();
    expect(toMajorUnits(1250, 'USD')).toBe('12.5');
    expect(toMajorUnits(5000, 'RWF')).toBe('5000');
  });

  it('counts minutes since a time', () => {
    expect(minutesSince('2026-12-03T12:00:00Z', Date.parse('2026-12-03T12:14:59Z'))).toBe(14);
    expect(minutesSince('2026-12-03T12:00:00Z', Date.parse('2026-12-03T11:00:00Z'))).toBe(0);
  });
});

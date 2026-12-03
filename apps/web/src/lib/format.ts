import type { Locale } from '@resto/shared';

/** Formats an integer amount in the smallest currency unit (RWF has none). */
export function formatMoney(amount: number, currency: string, locale: Locale): string {
  const formatter = new Intl.NumberFormat(locale, { style: 'currency', currency });
  const { maximumFractionDigits = 0 } = formatter.resolvedOptions();
  return formatter.format(amount / 10 ** maximumFractionDigits);
}

export function formatTime(date: Date, locale: Locale, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone }).format(date);
}

export function formatDateTime(date: Date, locale: Locale, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(date);
}

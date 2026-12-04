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

/** Whole minutes from `iso` to `now` (never negative). */
export function minutesSince(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
}

/** Minor-unit digits of a currency (RWF 0, USD 2). */
export function currencyDigits(currency: string): number {
  return (
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 0
  );
}

/** Amount in the smallest unit → value typed in a form ("12.50" for 1250 USD cents). */
export function toMajorUnits(amount: number, currency: string): string {
  return (amount / 10 ** currencyDigits(currency)).toString();
}

/** Form value → amount in the smallest unit; NaN when not a number. */
export function fromMajorUnits(value: string, currency: string): number {
  const trimmed = value.trim().replace(',', '.');
  if (trimmed === '' || !/^-?\d+(\.\d+)?$/.test(trimmed)) return Number.NaN;
  return Math.round(Number(trimmed) * 10 ** currencyDigits(currency));
}

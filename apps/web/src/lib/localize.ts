import type { LocalizedText, Locale } from '@resto/shared';

/** Menu text in the requested locale, falling back to English. */
export function localize(text: LocalizedText, locale: Locale): string {
  return text[locale] ?? text.en;
}

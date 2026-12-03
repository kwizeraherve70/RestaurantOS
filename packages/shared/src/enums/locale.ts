/** Supported UI and content locales. `en` is the default and fallback. */
export const LOCALES = ['en', 'rw', 'fr'] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';

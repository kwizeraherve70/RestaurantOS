import type { Locale } from '@resto/shared';

import en from './en';
import fr from './fr';
import rw from './rw';

export type Messages = typeof en;

/** UI messages per locale. Keys must be identical across locales (enforced by messages.test.ts). */
export const messagesByLocale: Record<Locale, Messages> = { en, rw, fr };

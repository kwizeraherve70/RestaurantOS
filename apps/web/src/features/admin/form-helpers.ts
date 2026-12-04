import type { z } from 'zod';

import type { LocalizedText } from '@resto/shared';

/** `{ en, rw?, fr? }` from inputs named `${prefix}.en` etc.; blank translations are left out. */
export function readLocalized(form: FormData, prefix: string): Partial<LocalizedText> {
  const text: Partial<LocalizedText> = {};
  for (const locale of ['en', 'rw', 'fr'] as const) {
    const value = form.get(`${prefix}.${locale}`);
    if (typeof value === 'string' && value.trim()) text[locale] = value.trim();
  }
  return text;
}

/** Like readLocalized, but null when every language is blank (optional fields). */
export function readOptionalLocalized(
  form: FormData,
  prefix: string,
): Partial<LocalizedText> | null {
  const text = readLocalized(form, prefix);
  return Object.keys(text).length > 0 ? text : null;
}

export function readString(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

export function readOptionalInt(form: FormData, name: string): number | null {
  const value = readString(form, name);
  return value === '' ? null : Number(value);
}

/** Comma-separated labels ("vegan, spicy"). */
export function readList(form: FormData, name: string): string[] {
  return readString(form, name)
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

/** Dotted paths of the fields that failed validation, e.g. `name.en`, `price`. */
export function invalidFields(error: z.ZodError): Set<string> {
  return new Set(error.issues.map((issue) => issue.path.join('.')));
}

/** True when `field` or any nested path under it is invalid. */
export function hasError(errors: ReadonlySet<string>, field: string): boolean {
  for (const path of errors) if (path === field || path.startsWith(`${field}.`)) return true;
  return false;
}

import { describe, expect, it } from 'vitest';

import { LOCALES } from '@resto/shared';

import { messagesByLocale } from './messages';

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const entries = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') entries.set(path, value);
    else for (const [k, v] of flatten(value, path)) entries.set(k, v);
  }
  return entries;
}

/** ICU argument names (`{name}`, `{count, plural, …}`); plural branch text is not one. */
function placeholders(message: string): string[] {
  return [
    ...new Set([...message.matchAll(/\{(\w+)\s*[,}]/g)].map((match) => match[1] ?? '')),
  ].sort();
}

const english = flatten(messagesByLocale.en as unknown as Tree);

describe('UI messages', () => {
  for (const locale of LOCALES) {
    const messages = flatten(messagesByLocale[locale] as unknown as Tree);

    it(`${locale} has exactly the same keys as en`, () => {
      expect([...messages.keys()].sort()).toEqual([...english.keys()].sort());
    });

    it(`${locale} has no empty strings and keeps ICU placeholders`, () => {
      for (const [key, value] of messages) {
        expect(value.trim(), key).not.toBe('');
        expect(placeholders(value), key).toEqual(placeholders(english.get(key) ?? ''));
      }
    });
  }
});

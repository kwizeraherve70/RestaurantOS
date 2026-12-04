import type { LlmMessage } from '../providers/types';

/** Keys under which tools return money amounts. */
const MONEY_KEYS = new Set([
  'price',
  'unitPrice',
  'lineTotal',
  'extraPrice',
  'subtotal',
  'tax',
  'serviceCharge',
  'total',
]);

function walk(value: unknown, into: Set<number>): void {
  if (Array.isArray(value)) {
    for (const entry of value) walk(entry, into);
  } else if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      if (MONEY_KEYS.has(key) && typeof entry === 'number') into.add(entry);
      else walk(entry, into);
    }
  }
}

/** Every money amount any tool returned in this conversation. */
export function collectToolAmounts(messages: readonly LlmMessage[]): Set<number> {
  const amounts = new Set<number>();
  for (const message of messages) {
    if (message.role !== 'tool' || message.isError) continue;
    try {
      walk(JSON.parse(message.content), amounts);
    } catch {
      // Non-JSON tool output carries no amounts.
    }
  }
  return amounts;
}

/** 4500, 4 500, 4,500, 4.500 — with ordinary, non-breaking or narrow spaces. */
const NUMBER = '\\d{1,3}(?:[ ,.\\u00a0\\u202f]\\d{3})+|\\d+';

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Prices quoted in a reply that no tool returned — a sign the model guessed. Amounts are whole
 * units (fine for RWF; a currency with minor units would need the decimal part handled).
 * Returns the unknown amounts; an empty list means every quoted price is grounded.
 */
export function findUngroundedPrices(
  reply: string,
  known: ReadonlySet<number>,
  currency: string,
): number[] {
  const units = [...new Set([currency, 'RWF', 'Frw', 'FRW', 'francs?'])]
    .map((unit) => (unit === 'francs?' ? unit : escapeRegExp(unit)))
    .join('|');
  const pattern = new RegExp(
    String.raw`(?:(${NUMBER})\s?(?:${units})\b)|(?:\b(?:${units})\s?(${NUMBER}))`,
    'gi',
  );
  const unknown: number[] = [];
  for (const match of reply.matchAll(pattern)) {
    const raw = match[1] ?? match[2];
    if (!raw) continue;
    const amount = Number(raw.replace(/[^\d]/g, ''));
    if (Number.isFinite(amount) && !known.has(amount) && !unknown.includes(amount)) {
      unknown.push(amount);
    }
  }
  return unknown;
}

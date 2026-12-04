import { z } from 'zod';

import { MAX_LINE_QUANTITY, MAX_ORDER_LINES, orderLineInputSchema } from '@resto/shared';
import type { OrderLineInput } from '@resto/shared';

export interface CartLine extends OrderLineInput {
  /** Local id for React keys and edits. */
  key: string;
}

export interface CartState {
  lines: CartLine[];
  /**
   * Idempotency key of the checkout in progress. Kept until the order is confirmed, so a
   * retry after a network error can never place the order twice.
   */
  pendingRequestId: string | null;
}

const storedSchema = z.object({
  lines: z.array(orderLineInputSchema.extend({ key: z.string() })),
  pendingRequestId: z.string().nullable(),
});

const EMPTY: CartState = { lines: [], pendingRequestId: null };

function sameChoice(a: OrderLineInput, b: OrderLineInput): boolean {
  return (
    a.menuItemId === b.menuItemId &&
    (a.notes ?? '') === (b.notes ?? '') &&
    a.modifierIds.length === b.modifierIds.length &&
    [...a.modifierIds].sort().join() === [...b.modifierIds].sort().join()
  );
}

/**
 * The guest's cart for one table, kept in sessionStorage so a reload or a trip to the
 * orders page does not lose it. Prices are never stored: they come from the live menu.
 */
export function createCartStore(storageKey: string) {
  let state: CartState = EMPTY;
  let loaded = false;
  const listeners = new Set<() => void>();

  function load(): CartState {
    if (loaded || typeof window === 'undefined') return state;
    loaded = true;
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      const parsed = raw ? storedSchema.safeParse(JSON.parse(raw)) : null;
      if (parsed?.success) state = parsed.data;
    } catch {
      // Storage unavailable (private mode) or corrupt: start empty.
    }
    return state;
  }

  function set(next: CartState): void {
    state = next;
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // Keep working in memory.
    }
    for (const listener of listeners) listener();
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: load,
    getServerSnapshot: () => EMPTY,

    add(line: OrderLineInput): void {
      const current = load();
      const existing = current.lines.find((candidate) => sameChoice(candidate, line));
      if (existing) {
        set({
          ...current,
          lines: current.lines.map((candidate) =>
            candidate === existing
              ? {
                  ...candidate,
                  quantity: Math.min(MAX_LINE_QUANTITY, candidate.quantity + line.quantity),
                }
              : candidate,
          ),
        });
        return;
      }
      if (current.lines.length >= MAX_ORDER_LINES) return;
      set({ ...current, lines: [...current.lines, { ...line, key: crypto.randomUUID() }] });
    },
    setQuantity(key: string, quantity: number): void {
      const current = load();
      set({
        ...current,
        lines:
          quantity <= 0
            ? current.lines.filter((line) => line.key !== key)
            : current.lines.map((line) =>
                line.key === key
                  ? { ...line, quantity: Math.min(MAX_LINE_QUANTITY, quantity) }
                  : line,
              ),
      });
    },
    remove(key: string): void {
      const current = load();
      set({ ...current, lines: current.lines.filter((line) => line.key !== key) });
    },
    /** Returns the idempotency key for this checkout, creating it on the first attempt. */
    beginCheckout(): string {
      const current = load();
      if (current.pendingRequestId) return current.pendingRequestId;
      const id = crypto.randomUUID();
      set({ ...current, pendingRequestId: id });
      return id;
    },
    clear(): void {
      set(EMPTY);
    },
  };
}

export type CartStore = ReturnType<typeof createCartStore>;

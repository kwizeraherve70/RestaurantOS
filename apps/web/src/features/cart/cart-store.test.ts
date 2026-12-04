import { beforeEach, describe, expect, it } from 'vitest';

import { createCartStore } from './cart-store';

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
}

describe('cart store', () => {
  beforeEach(() => {
    Object.assign(globalThis, { window: { sessionStorage: new MemoryStorage() } });
  });

  it('merges identical choices and keeps different ones apart', () => {
    const cart = createCartStore('cart:t1');
    cart.add({ menuItemId: 'a', quantity: 1, modifierIds: ['x', 'y'] });
    cart.add({ menuItemId: 'a', quantity: 2, modifierIds: ['y', 'x'] });
    cart.add({ menuItemId: 'a', quantity: 1, modifierIds: ['x'] });
    cart.add({ menuItemId: 'a', quantity: 1, modifierIds: ['x', 'y'], notes: 'no salt' });
    const { lines } = cart.getSnapshot();
    expect(lines.map((line) => line.quantity)).toEqual([3, 1, 1]);
  });

  it('caps quantities and removes a line set to zero', () => {
    const cart = createCartStore('cart:t1');
    cart.add({ menuItemId: 'a', quantity: 49, modifierIds: [] });
    cart.add({ menuItemId: 'a', quantity: 5, modifierIds: [] });
    const [line] = cart.getSnapshot().lines;
    expect(line?.quantity).toBe(50);
    cart.setQuantity(line?.key ?? '', 0);
    expect(cart.getSnapshot().lines).toEqual([]);
  });

  it('reuses the checkout id until cleared, and survives a reload', () => {
    const cart = createCartStore('cart:t1');
    cart.add({ menuItemId: 'a', quantity: 1, modifierIds: [] });
    const first = cart.beginCheckout();
    expect(cart.beginCheckout()).toBe(first);

    const reloaded = createCartStore('cart:t1');
    expect(reloaded.getSnapshot().pendingRequestId).toBe(first);
    expect(reloaded.getSnapshot().lines).toHaveLength(1);

    reloaded.clear();
    expect(reloaded.getSnapshot()).toEqual({ lines: [], pendingRequestId: null });
    expect(reloaded.beginCheckout()).not.toBe(first);
  });

  it('ignores corrupt storage', () => {
    (
      globalThis as unknown as { window: { sessionStorage: MemoryStorage } }
    ).window.sessionStorage.setItem('cart:t1', '{"lines":"nope"}');
    expect(createCartStore('cart:t1').getSnapshot().lines).toEqual([]);
  });
});

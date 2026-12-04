import { describe, expect, it, vi } from 'vitest';

import { indexMenu } from '@resto/shared';
import type { CartProposal, MenuResponse } from '@resto/shared';

import type { CartLine } from '@/features/cart/cart-store';

import { applyProposal, proposalState } from './proposals';

const menu: MenuResponse = {
  currency: 'RWF',
  categories: [
    {
      id: 'c',
      name: { en: 'Mains' },
      sortOrder: 0,
      visible: true,
      items: [
        {
          id: 'bowl',
          categoryId: 'c',
          name: { en: 'Bowl' },
          description: null,
          price: 6000,
          imageUrl: null,
          tags: [],
          allergens: [],
          available: true,
          visible: true,
          prepStation: null,
          sortOrder: 0,
          modifierGroupIds: ['size'],
        },
        {
          id: 'fish',
          categoryId: 'c',
          name: { en: 'Fish' },
          description: null,
          price: 9000,
          imageUrl: null,
          tags: [],
          allergens: [],
          available: false,
          visible: true,
          prepStation: null,
          sortOrder: 1,
          modifierGroupIds: [],
        },
      ],
    },
  ],
  modifierGroups: [
    {
      id: 'size',
      name: { en: 'Size' },
      minSelect: 1,
      maxSelect: 1,
      sortOrder: 0,
      modifiers: [
        {
          id: 'large',
          groupId: 'size',
          name: { en: 'Large' },
          priceDelta: 1500,
          available: true,
          sortOrder: 0,
        },
      ],
    },
  ],
};
const index = indexMenu(menu);

const add = (menuItemId: string, modifierIds: string[]): CartProposal => ({
  id: 'p1',
  action: 'add',
  line: { menuItemId, quantity: 2, modifierIds },
  itemName: 'x',
  optionNames: [],
  unitPrice: 0,
});
const remove = (lineKey: string, quantity: number): CartProposal => ({
  id: 'p2',
  action: 'remove',
  lineKey,
  itemName: 'x',
  quantity,
});
const lines: CartLine[] = [{ key: 'l1', menuItemId: 'bowl', quantity: 3, modifierIds: ['large'] }];

describe('proposalState', () => {
  it('is ready when the dish and options can still be ordered', () => {
    expect(proposalState(add('bowl', ['large']), index, [])).toBe('ready');
  });

  it('is unavailable when the dish sold out or the options no longer fit', () => {
    expect(proposalState(add('fish', []), index, [])).toBe('unavailable');
    expect(proposalState(add('bowl', []), index, [])).toBe('unavailable');
    expect(proposalState(add('gone', []), index, [])).toBe('unavailable');
  });

  it('knows when the line to remove is no longer in the cart', () => {
    expect(proposalState(remove('l1', 1), index, lines)).toBe('ready');
    expect(proposalState(remove('l9', 1), index, lines)).toBe('lineGone');
  });
});

describe('applyProposal', () => {
  it('adds the suggested line, or lowers / removes the cart line', () => {
    const cart = { add: vi.fn(), setQuantity: vi.fn() };
    applyProposal(cart, add('bowl', ['large']), lines);
    expect(cart.add).toHaveBeenCalledWith({
      menuItemId: 'bowl',
      quantity: 2,
      modifierIds: ['large'],
    });
    applyProposal(cart, remove('l1', 1), lines);
    expect(cart.setQuantity).toHaveBeenLastCalledWith('l1', 2);
    applyProposal(cart, remove('l1', 3), lines);
    expect(cart.setQuantity).toHaveBeenLastCalledWith('l1', 0);
    applyProposal(cart, remove('l9', 1), lines);
    expect(cart.setQuantity).toHaveBeenCalledTimes(2);
  });
});

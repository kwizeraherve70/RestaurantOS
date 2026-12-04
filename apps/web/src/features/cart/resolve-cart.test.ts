import { describe, expect, it } from 'vitest';

import type { MenuItem, MenuResponse } from '@resto/shared';

import { indexMenu, resolveCart } from './resolve-cart';

const item = (overrides: Partial<MenuItem>): MenuItem => ({
  id: 'i',
  categoryId: 'c',
  name: { en: 'Item' },
  description: null,
  price: 1000,
  imageUrl: null,
  tags: [],
  allergens: [],
  available: true,
  visible: true,
  prepStation: null,
  sortOrder: 0,
  modifierGroupIds: [],
  ...overrides,
});

const menu: MenuResponse = {
  currency: 'RWF',
  categories: [
    {
      id: 'c',
      name: { en: 'Mains' },
      sortOrder: 0,
      visible: true,
      items: [
        item({ id: 'brochette', price: 5000, modifierGroupIds: ['size'] }),
        item({ id: 'soldout', available: false }),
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
          id: 'reg',
          groupId: 'size',
          name: { en: 'Regular' },
          priceDelta: 0,
          available: true,
          sortOrder: 0,
        },
        {
          id: 'large',
          groupId: 'size',
          name: { en: 'Large' },
          priceDelta: 1000,
          available: true,
          sortOrder: 1,
        },
        {
          id: 'xl',
          groupId: 'size',
          name: { en: 'XL' },
          priceDelta: 2000,
          available: false,
          sortOrder: 2,
        },
      ],
    },
  ],
};

const line = (menuItemId: string, modifierIds: string[], quantity = 1) => ({
  key: `${menuItemId}-${modifierIds.join()}`,
  menuItemId,
  modifierIds,
  quantity,
});

describe('resolveCart', () => {
  const index = indexMenu(menu);

  it('prices item plus options times quantity', () => {
    const [resolved] = resolveCart([line('brochette', ['large'], 2)], index);
    expect(resolved).toMatchObject({ unitPrice: 6000, lineTotal: 12_000, problem: null });
  });

  it('flags sold-out and removed items', () => {
    const resolved = resolveCart([line('soldout', []), line('gone', [])], index);
    expect(resolved.map((entry) => entry.problem)).toEqual(['unavailable', 'unavailable']);
  });

  it('flags sold-out options and broken selections', () => {
    const resolved = resolveCart(
      [line('brochette', ['xl']), line('brochette', []), line('brochette', ['reg', 'large'])],
      index,
    );
    expect(resolved.map((entry) => entry.problem)).toEqual([
      'optionUnavailable',
      'optionsChanged',
      'optionsChanged',
    ]);
  });
});

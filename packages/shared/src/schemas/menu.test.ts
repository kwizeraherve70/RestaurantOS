import { describe, expect, it } from 'vitest';

import {
  createMenuItemInputSchema,
  createModifierGroupInputSchema,
  MAX_MENU_PRICE,
  updateMenuItemInputSchema,
} from './menu';

const validItem = {
  categoryId: 'cat_1',
  name: { en: 'Brochettes' },
  price: 5000,
};

describe('createMenuItemInputSchema', () => {
  it('accepts a minimal item', () => {
    expect(createMenuItemInputSchema.parse(validItem)).toMatchObject(validItem);
  });

  it('rejects fractional, negative and absurd prices', () => {
    for (const price of [10.5, -1, MAX_MENU_PRICE + 1]) {
      expect(createMenuItemInputSchema.safeParse({ ...validItem, price }).success).toBe(false);
    }
  });

  it('requires an English name', () => {
    const result = createMenuItemInputSchema.safeParse({
      ...validItem,
      name: { fr: 'Brochettes' },
    });
    expect(result.success).toBe(false);
  });

  it('normalises and de-duplicates tags and allergens', () => {
    const parsed = createMenuItemInputSchema.parse({
      ...validItem,
      tags: [' Vegan', 'vegan', 'Spicy'],
      allergens: ['Gluten'],
    });
    expect(parsed.tags).toEqual(['vegan', 'spicy']);
    expect(parsed.allergens).toEqual(['gluten']);
  });

  it('rejects non-http image URLs and duplicate modifier groups', () => {
    expect(
      createMenuItemInputSchema.safeParse({ ...validItem, imageUrl: 'javascript:alert(1)' })
        .success,
    ).toBe(false);
    expect(
      createMenuItemInputSchema.safeParse({ ...validItem, modifierGroupIds: ['a', 'a'] }).success,
    ).toBe(false);
  });

  it('allows an empty partial update', () => {
    expect(updateMenuItemInputSchema.parse({})).toEqual({});
  });
});

describe('createModifierGroupInputSchema', () => {
  it('rejects minSelect above maxSelect', () => {
    const result = createModifierGroupInputSchema.safeParse({
      name: { en: 'Sides' },
      minSelect: 3,
      maxSelect: 2,
    });
    expect(result.success).toBe(false);
  });

  it('requires maxSelect of at least 1', () => {
    const result = createModifierGroupInputSchema.safeParse({
      name: { en: 'Sides' },
      minSelect: 0,
      maxSelect: 0,
    });
    expect(result.success).toBe(false);
  });
});

import type { AssistanceRequest, MenuResponse, PricingSettings } from '@resto/shared';

import type { AssistantContext, HandoffResult } from '../tools/assistant-tools';

/** A tiny fictional menu: one dish with required options, one sold out, one featured drink. */
export const menu: MenuResponse = {
  currency: 'RWF',
  categories: [
    {
      id: 'cat-mains',
      name: { en: 'Mains', fr: 'Plats' },
      sortOrder: 0,
      visible: true,
      items: [
        {
          id: 'brochette',
          categoryId: 'cat-mains',
          name: { en: 'Goat brochette', fr: 'Brochette de chèvre' },
          description: { en: 'Grilled goat skewers with plantain' },
          price: 4500,
          imageUrl: null,
          tags: ['grilled'],
          allergens: [],
          available: true,
          visible: true,
          prepStation: 'grill',
          sortOrder: 0,
          modifierGroupIds: [],
        },
        {
          id: 'bowl',
          categoryId: 'cat-mains',
          name: { en: 'Garden bowl' },
          description: { en: 'Beans, avocado and rice' },
          price: 6000,
          imageUrl: null,
          tags: ['vegan', 'vegetarian'],
          allergens: ['sesame'],
          available: true,
          visible: true,
          prepStation: 'kitchen',
          sortOrder: 1,
          modifierGroupIds: ['size'],
        },
        {
          id: 'tilapia',
          categoryId: 'cat-mains',
          name: { en: 'Whole tilapia' },
          description: null,
          price: 9000,
          imageUrl: null,
          tags: [],
          allergens: ['fish'],
          available: false,
          visible: true,
          prepStation: 'grill',
          sortOrder: 2,
          modifierGroupIds: [],
        },
      ],
    },
    {
      id: 'cat-drinks',
      name: { en: 'Drinks' },
      sortOrder: 1,
      visible: true,
      items: [
        {
          id: 'juice',
          categoryId: 'cat-drinks',
          name: { en: 'Passion juice' },
          description: null,
          price: 2000,
          imageUrl: null,
          tags: ['vegan'],
          allergens: [],
          available: true,
          visible: true,
          prepStation: 'bar',
          sortOrder: 0,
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
          id: 'regular',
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
          priceDelta: 1500,
          available: true,
          sortOrder: 1,
        },
        {
          id: 'xl',
          groupId: 'size',
          name: { en: 'Extra large' },
          priceDelta: 2500,
          available: false,
          sortOrder: 2,
        },
      ],
    },
  ],
};

export const pricing: PricingSettings = {
  taxRateBps: 1800,
  serviceChargeBps: 1000,
  pricesIncludeTax: false,
};

export const handoffRequest: AssistanceRequest = {
  id: 'req-1',
  type: 'AI_HANDOFF',
  status: 'OPEN',
  note: 'Guest asks about nut allergy',
  table: { id: 't1', label: 'T1' },
  tableSessionId: 's1',
  assignedWaiterId: null,
  handledBy: null,
  createdAt: '2026-12-04T10:00:00.000Z',
  acknowledgedAt: null,
  resolvedAt: null,
};

export function context(overrides: Partial<AssistantContext> = {}): AssistantContext {
  let next = 0;
  return {
    locale: 'en',
    menu,
    pricing,
    cart: [],
    featuredItemIds: ['juice'],
    requestWaiter: (): Promise<HandoffResult> =>
      Promise.resolve({ request: handoffRequest, created: true }),
    newId: () => `p${++next}`,
    ...overrides,
  };
}

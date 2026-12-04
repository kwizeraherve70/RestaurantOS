import { describe, expect, it, vi } from 'vitest';

import { context } from '../test/fixtures';
import { createAssistantTools, TOOL_NAMES } from './assistant-tools';

async function run(tools: ReturnType<typeof createAssistantTools>, name: string, input: unknown) {
  const outcome = await tools.execute({ id: 'c1', name, input });
  return { ...outcome, data: JSON.parse(outcome.content) as Record<string, unknown> };
}

describe('assistant tools — grounding', () => {
  it('declares every tool with an object JSON schema', () => {
    const { definitions } = createAssistantTools(context());
    expect(definitions.map((tool) => tool.name)).toEqual(Object.values(TOOL_NAMES));
    for (const tool of definitions) {
      expect(tool.inputSchema.type).toBe('object');
      expect(tool.inputSchema).not.toHaveProperty('$schema');
    }
  });

  it('returns nothing for a dish that is not on the menu', async () => {
    const tools = createAssistantTools(context());
    expect((await run(tools, 'searchMenu', { query: 'pizza' })).data).toEqual({
      currency: 'RWF',
      results: [],
      soldOutToday: [],
    });
    expect((await run(tools, 'getItemDetails', { itemId: 'pizza' })).data).toMatchObject({
      found: false,
    });
    expect((await run(tools, 'addToCart', { itemId: 'pizza', quantity: 1 })).data).toMatchObject({
      proposed: false,
    });
    expect(tools.recorder.proposals).toEqual([]);
  });

  it('separates sold-out matches from orderable ones', async () => {
    const tools = createAssistantTools(context());
    const { data } = await run(tools, 'searchMenu', { query: 'tilapia' });
    expect(data.results).toEqual([]);
    expect(data.soldOutToday).toEqual([{ id: 'tilapia', name: 'Whole tilapia' }]);
  });

  it('searches names in every language, accents ignored, and applies filters', async () => {
    const tools = createAssistantTools(context({ locale: 'fr' }));
    const byFrenchName = await run(tools, 'searchMenu', { query: 'chevre' });
    expect(byFrenchName.data.results).toMatchObject([
      { id: 'brochette', name: 'Brochette de chèvre', category: 'Plats', price: 4500 },
    ]);

    const vegan = await run(tools, 'searchMenu', { tags: ['vegan'], excludeAllergens: ['sesame'] });
    expect((vegan.data.results as { id: string }[]).map((item) => item.id)).toEqual(['juice']);

    const cheap = await run(tools, 'searchMenu', { maxPrice: 5000 });
    expect((cheap.data.results as { id: string }[]).map((item) => item.id)).toEqual([
      'brochette',
      'juice',
    ]);
  });

  it('gives option groups with ids, extra prices and availability', async () => {
    const tools = createAssistantTools(context());
    const { data } = await run(tools, 'getItemDetails', { itemId: 'bowl' });
    expect(data).toMatchObject({
      found: true,
      price: 6000,
      allergens: ['sesame'],
      optionGroups: [
        {
          groupId: 'size',
          chooseAtLeast: 1,
          chooseAtMost: 1,
          options: [
            { id: 'regular', extraPrice: 0, available: true },
            { id: 'large', extraPrice: 1500, available: true },
            { id: 'xl', extraPrice: 2500, available: false },
          ],
        },
      ],
    });
  });

  it('recommends featured dishes first, within budget and allergens', async () => {
    const tools = createAssistantTools(context());
    const { data } = await run(tools, 'getRecommendations', { preferences: 'something grilled' });
    expect((data.recommendations as { id: string }[]).map((item) => item.id)).toEqual([
      'juice',
      'brochette',
    ]);
    const tight = await run(tools, 'getRecommendations', { maxPricePerPerson: 1000 });
    expect(tight.data.recommendations).toEqual([]);
  });
});

describe('assistant tools — cart', () => {
  it('proposes an add with the chosen options and price, without touching the cart', async () => {
    const tools = createAssistantTools(context());
    const { data } = await run(tools, 'addToCart', {
      itemId: 'bowl',
      quantity: 2,
      optionIds: ['large'],
      notes: 'no onions',
    });
    expect(data).toMatchObject({ proposed: true, unitPrice: 7500, lineTotal: 15000 });
    expect(tools.recorder.proposals).toEqual([
      {
        id: 'p1',
        action: 'add',
        line: { menuItemId: 'bowl', quantity: 2, modifierIds: ['large'], notes: 'no onions' },
        itemName: 'Garden bowl',
        optionNames: ['Large'],
        unitPrice: 7500,
      },
    ]);
  });

  it('refuses sold-out dishes, sold-out options and missing required choices', async () => {
    const tools = createAssistantTools(context());
    expect((await run(tools, 'addToCart', { itemId: 'tilapia', quantity: 1 })).data).toMatchObject({
      proposed: false,
      message: 'Whole tilapia is sold out today.',
    });
    expect(
      (await run(tools, 'addToCart', { itemId: 'bowl', quantity: 1, optionIds: ['xl'] })).data,
    ).toMatchObject({ proposed: false });
    expect((await run(tools, 'addToCart', { itemId: 'bowl', quantity: 1 })).data).toMatchObject({
      proposed: false,
    });
    expect(tools.recorder.proposals).toEqual([]);
  });

  it('describes the cart with totals and flags lines that cannot be ordered', async () => {
    const tools = createAssistantTools(
      context({
        cart: [
          { key: 'l1', menuItemId: 'brochette', quantity: 2, modifierIds: [] },
          { key: 'l2', menuItemId: 'tilapia', quantity: 1, modifierIds: [] },
        ],
      }),
    );
    const { data } = await run(tools, 'viewCart', {});
    expect(data).toMatchObject({
      lines: [
        {
          lineKey: 'l1',
          itemName: 'Goat brochette',
          quantity: 2,
          unitPrice: 4500,
          lineTotal: 9000,
        },
        { lineKey: 'l2', problem: 'unavailable' },
      ],
      // 9000 + 10% service (900) + 18% tax on the subtotal (1620).
      totals: { subtotal: 9000, serviceCharge: 900, tax: 1620, total: 11520 },
    });
  });

  it('proposes removals only for lines that exist, capped at the line quantity', async () => {
    const tools = createAssistantTools(
      context({ cart: [{ key: 'l1', menuItemId: 'juice', quantity: 2, modifierIds: [] }] }),
    );
    expect((await run(tools, 'removeFromCart', { lineKey: 'nope' })).data).toMatchObject({
      proposed: false,
    });
    await run(tools, 'removeFromCart', { lineKey: 'l1', quantity: 5 });
    expect(tools.recorder.proposals).toEqual([
      { id: 'p1', action: 'remove', lineKey: 'l1', itemName: 'Passion juice', quantity: 2 },
    ]);
  });
});

describe('assistant tools — handoff and errors', () => {
  it('calls a waiter once per turn', async () => {
    const requestWaiter = vi.fn(context().requestWaiter);
    const tools = createAssistantTools(context({ requestWaiter }));
    await run(tools, 'requestWaiter', { reason: 'Guest asks about nut allergy' });
    const again = await run(tools, 'requestWaiter', { reason: 'again' });
    expect(requestWaiter).toHaveBeenCalledOnce();
    expect(requestWaiter).toHaveBeenCalledWith('Guest asks about nut allergy');
    expect(again.data).toEqual({ requested: true, alreadyCalled: true });
    expect(tools.recorder.handoff?.request.type).toBe('AI_HANDOFF');
  });

  it('returns invalid arguments and unknown tools to the model as errors', async () => {
    const tools = createAssistantTools(context());
    const bad = await run(tools, 'addToCart', { itemId: 'bowl', quantity: 0 });
    expect(bad.isError).toBe(true);
    expect(bad.data.error).toBe('Invalid arguments');
    const unknown = await run(tools, 'deleteMenu', {});
    expect(unknown).toMatchObject({ isError: true });
  });

  it('records every money amount it returns, for the grounding check', async () => {
    const tools = createAssistantTools(context());
    await run(tools, 'getItemDetails', { itemId: 'bowl' });
    expect([...tools.recorder.amounts].sort((a, b) => a - b)).toEqual([0, 1500, 2500, 6000]);
  });
});

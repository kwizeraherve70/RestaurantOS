import { z } from 'zod';

import {
  calculateOrderTotals,
  indexMenu,
  localize,
  MAX_LINE_QUANTITY,
  selectionProblem,
} from '@resto/shared';
import type {
  AiCartLine,
  AssistanceRequest,
  CartProposal,
  Locale,
  MenuIndex,
  MenuItem,
  MenuResponse,
  PricingSettings,
} from '@resto/shared';

import type { LlmToolCall, LlmToolDefinition } from '../providers/types';

/** Everything the tools may read or do for one guest message. Built by the API per turn. */
export interface AssistantContext {
  locale: Locale;
  /** Customer view of the menu: hidden items are already gone, sold-out items are flagged. */
  menu: MenuResponse;
  pricing: PricingSettings;
  /** The guest's cart as sent by the browser with this message. */
  cart: readonly AiCartLine[];
  featuredItemIds: readonly string[];
  /** Raises an AI_HANDOFF assistance request for the table (deduplicated by the service). */
  requestWaiter(reason: string): Promise<HandoffResult>;
  /** Id generator for proposals (injected in tests). */
  newId?: () => string;
}

export interface HandoffResult {
  request: AssistanceRequest;
  /** False when the table already had an open handoff request. */
  created: boolean;
}

/** What the tools did during one turn, beyond the text they returned to the model. */
export interface TurnRecorder {
  proposals: CartProposal[];
  handoff: HandoffResult | null;
  /** Every money amount a tool returned: replies may only quote these. */
  amounts: Set<number>;
}

export interface ToolOutcome {
  content: string;
  isError: boolean;
}

export interface AssistantToolset {
  definitions: LlmToolDefinition[];
  execute(call: LlmToolCall): Promise<ToolOutcome>;
  recorder: TurnRecorder;
}

export const TOOL_NAMES = {
  searchMenu: 'searchMenu',
  getItemDetails: 'getItemDetails',
  getRecommendations: 'getRecommendations',
  viewCart: 'viewCart',
  addToCart: 'addToCart',
  removeFromCart: 'removeFromCart',
  requestWaiter: 'requestWaiter',
} as const;

const MAX_RESULTS = 8;
const MAX_PROPOSALS_PER_TURN = 10;

const idSchema = z.string().trim().min(1).max(64);

const searchMenuInput = z
  .object({
    query: z
      .string()
      .trim()
      .max(100)
      .optional()
      .describe('Words to look for in dish names, descriptions, tags and categories.'),
    tags: z
      .array(z.string().trim().toLowerCase().max(40))
      .max(5)
      .optional()
      .describe('Only dishes with all of these tags, e.g. ["vegan"].'),
    excludeAllergens: z
      .array(z.string().trim().toLowerCase().max(40))
      .max(10)
      .optional()
      .describe('Leave out dishes that list any of these allergens.'),
    maxPrice: z.number().int().min(0).optional().describe('Highest base price per dish.'),
  })
  .strict();

const getItemDetailsInput = z.object({ itemId: idSchema }).strict();

const getRecommendationsInput = z
  .object({
    preferences: z
      .string()
      .trim()
      .max(200)
      .optional()
      .describe('What the guest likes or wants, in their words.'),
    maxPricePerPerson: z.number().int().min(0).optional(),
    excludeAllergens: z.array(z.string().trim().toLowerCase().max(40)).max(10).optional(),
  })
  .strict();

const viewCartInput = z.object({}).strict();

const addToCartInput = z
  .object({
    itemId: idSchema,
    quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
    optionIds: z
      .array(idSchema)
      .max(30)
      .default([])
      .describe('Option ids from getItemDetails; required groups need a choice.'),
    notes: z.string().trim().max(200).optional().describe('Kitchen note, e.g. "no onions".'),
  })
  .strict();

const removeFromCartInput = z
  .object({
    lineKey: idSchema.describe('The lineKey from viewCart.'),
    quantity: z
      .number()
      .int()
      .min(1)
      .max(MAX_LINE_QUANTITY)
      .optional()
      .describe('How many to remove; omit to remove the whole line.'),
  })
  .strict();

const requestWaiterInput = z
  .object({
    reason: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .describe('Short note for the waiter, in English, e.g. "Guest asks about nut allergy".'),
  })
  .strict();

function jsonSchema(schema: z.ZodType): LlmToolDefinition['inputSchema'] {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, { io: 'input' }) as Record<
    string,
    unknown
  >;
  return { ...rest, type: 'object' };
}

const DEFINITIONS: LlmToolDefinition[] = [
  {
    name: TOOL_NAMES.searchMenu,
    description:
      'Search the menu. Returns dishes that can be ordered now (with id, name, price, tags, allergens) and, separately, matching dishes that are sold out today. The only source for which dishes exist and what they cost.',
    inputSchema: jsonSchema(searchMenuInput),
  },
  {
    name: TOOL_NAMES.getItemDetails,
    description:
      'Full details of one dish by id: description, price, allergens, availability and its option groups (with option ids, extra prices and how many to choose). Call before adding a dish that has options.',
    inputSchema: jsonSchema(getItemDetailsInput),
  },
  {
    name: TOOL_NAMES.getRecommendations,
    description:
      "Suggest up to 5 available dishes: the restaurant's featured dishes first, then ones matching the guest's preferences and budget.",
    inputSchema: jsonSchema(getRecommendationsInput),
  },
  {
    name: TOOL_NAMES.viewCart,
    description:
      "The guest's current cart: lines (with lineKey), quantities, prices and totals including tax and service charge.",
    inputSchema: jsonSchema(viewCartInput),
  },
  {
    name: TOOL_NAMES.addToCart,
    description:
      'Propose adding a dish to the cart. The guest sees a card and must tap to confirm; the cart does not change until they do.',
    inputSchema: jsonSchema(addToCartInput),
  },
  {
    name: TOOL_NAMES.removeFromCart,
    description:
      'Propose removing a cart line (or some of its quantity). The guest must confirm it.',
    inputSchema: jsonSchema(removeFromCartInput),
  },
  {
    name: TOOL_NAMES.requestWaiter,
    description:
      'Call a waiter to the table. Use when the guest asks for a person, has a complaint, a payment problem, a serious allergy question, or anything you cannot answer from the tools.',
    inputSchema: jsonSchema(requestWaiterInput),
  },
];

/** Lowercase, accents removed: "Crème Brûlée" → "creme brulee". */
function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'any',
  'do',
  'for',
  'have',
  'i',
  'is',
  'me',
  'of',
  'or',
  'some',
  'something',
  'the',
  'to',
  'want',
  'what',
  'with',
  'you',
  'avez',
  'de',
  'des',
  'du',
  'et',
  'je',
  'la',
  'le',
  'les',
  'un',
  'une',
  'vous',
  'mfite',
  'ndashaka',
  'na',
]);

function tokens(text: string): string[] {
  return normalize(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

function allLocales(text: { en: string; rw?: string; fr?: string } | null): string {
  return text ? [text.en, text.rw ?? '', text.fr ?? ''].join(' ') : '';
}

interface ScoredItem {
  item: MenuItem;
  score: number;
}

export function createAssistantTools(context: AssistantContext): AssistantToolset {
  const { locale, menu, pricing } = context;
  const index: MenuIndex = indexMenu(menu);
  const newId = context.newId ?? (() => crypto.randomUUID());
  const recorder: TurnRecorder = { proposals: [], handoff: null, amounts: new Set() };
  const categoryOf = new Map(
    menu.categories.flatMap((category) => category.items.map((item) => [item.id, category])),
  );
  const allItems = [...index.items.values()];

  const money = (amount: number): number => {
    recorder.amounts.add(amount);
    return amount;
  };

  const summary = (item: MenuItem) => ({
    id: item.id,
    name: localize(item.name, locale),
    category: categoryOf.get(item.id) ? localize(categoryOf.get(item.id)!.name, locale) : null,
    price: money(item.price),
    tags: item.tags,
    allergens: item.allergens,
    hasOptions: item.modifierGroupIds.length > 0,
    featured: context.featuredItemIds.includes(item.id),
    ...(item.description ? { description: localize(item.description, locale).slice(0, 200) } : {}),
  });

  function score(item: MenuItem, words: string[]): number {
    if (words.length === 0) return 1;
    const name = normalize(allLocales(item.name));
    const rest = normalize(
      [
        allLocales(item.description),
        item.tags.join(' '),
        allLocales(categoryOf.get(item.id)?.name ?? null),
      ].join(' '),
    );
    return words.reduce(
      (total, word) => total + (name.includes(word) ? 3 : 0) + (rest.includes(word) ? 1 : 0),
      0,
    );
  }

  function filterItems(options: {
    words: string[];
    tags?: string[];
    excludeAllergens?: string[];
    maxPrice?: number;
  }): ScoredItem[] {
    return allItems
      .filter((item) => (options.tags ?? []).every((tag) => item.tags.includes(tag)))
      .filter((item) => !(options.excludeAllergens ?? []).some((a) => item.allergens.includes(a)))
      .filter((item) => options.maxPrice === undefined || item.price <= options.maxPrice)
      .map((item) => ({ item, score: score(item, options.words) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.item.sortOrder - b.item.sortOrder);
  }

  function describeCart() {
    const lines = context.cart.map((line) => {
      const item = index.items.get(line.menuItemId);
      const options = line.modifierIds.flatMap((id) => {
        const entry = index.modifiers.get(id);
        return entry ? [entry] : [];
      });
      const unitPrice =
        (item?.price ?? 0) + options.reduce((sum, entry) => sum + entry.modifier.priceDelta, 0);
      const problem = !item?.available
        ? 'unavailable'
        : selectionProblem(item, line.modifierIds, index);
      return {
        lineKey: line.key,
        itemName: item ? localize(item.name, locale) : 'Item no longer on the menu',
        options: options.map((entry) => localize(entry.modifier.name, locale)),
        quantity: line.quantity,
        unitPrice: money(unitPrice),
        lineTotal: money(unitPrice * line.quantity),
        ...(line.notes ? { notes: line.notes } : {}),
        ...(problem ? { problem } : {}),
      };
    });
    const orderable = lines.filter((line) => !line.problem).map((line) => line.lineTotal);
    const totals = calculateOrderTotals(orderable, pricing);
    return {
      currency: menu.currency,
      lines,
      totals: {
        subtotal: money(totals.subtotal),
        tax: money(totals.taxAmount),
        serviceCharge: money(totals.serviceChargeAmount),
        total: money(totals.total),
        pricesIncludeTax: pricing.pricesIncludeTax,
      },
      pendingProposals: recorder.proposals.length,
    };
  }

  type Handler = (input: unknown) => Promise<unknown> | unknown;

  const handlers: Record<string, Handler> = {
    [TOOL_NAMES.searchMenu]: (raw) => {
      const input = searchMenuInput.parse(raw);
      const matches = filterItems({ ...input, words: tokens(input.query ?? '') });
      return {
        currency: menu.currency,
        results: matches
          .filter((entry) => entry.item.available)
          .slice(0, MAX_RESULTS)
          .map((entry) => summary(entry.item)),
        soldOutToday: matches
          .filter((entry) => !entry.item.available)
          .slice(0, MAX_RESULTS)
          .map((entry) => ({ id: entry.item.id, name: localize(entry.item.name, locale) })),
      };
    },

    [TOOL_NAMES.getItemDetails]: (raw) => {
      const { itemId } = getItemDetailsInput.parse(raw);
      const item = index.items.get(itemId);
      if (!item) return { found: false, message: 'No dish with this id. Use searchMenu.' };
      return {
        found: true,
        currency: menu.currency,
        ...summary(item),
        available: item.available,
        ...(item.description ? { description: localize(item.description, locale) } : {}),
        optionGroups: item.modifierGroupIds.flatMap((groupId) => {
          const group = index.groups.get(groupId);
          if (!group) return [];
          return [
            {
              groupId: group.id,
              name: localize(group.name, locale),
              chooseAtLeast: group.minSelect,
              chooseAtMost: group.maxSelect,
              options: group.modifiers.map((modifier) => ({
                id: modifier.id,
                name: localize(modifier.name, locale),
                extraPrice: money(modifier.priceDelta),
                available: modifier.available,
              })),
            },
          ];
        }),
      };
    },

    [TOOL_NAMES.getRecommendations]: (raw) => {
      const input = getRecommendationsInput.parse(raw);
      const featured = context.featuredItemIds
        .map((id) => index.items.get(id))
        .filter((item): item is MenuItem => Boolean(item?.available))
        .filter(
          (item) => input.maxPricePerPerson === undefined || item.price <= input.maxPricePerPerson,
        )
        .filter((item) => !(input.excludeAllergens ?? []).some((a) => item.allergens.includes(a)));
      const words = tokens(input.preferences ?? '');
      const matching = filterItems({
        words,
        excludeAllergens: input.excludeAllergens,
        maxPrice: input.maxPricePerPerson,
      })
        .filter((entry) => entry.item.available && !featured.includes(entry.item))
        .map((entry) => entry.item);
      return {
        currency: menu.currency,
        recommendations: [...featured, ...matching].slice(0, 5).map(summary),
      };
    },

    [TOOL_NAMES.viewCart]: (raw) => {
      viewCartInput.parse(raw ?? {});
      return describeCart();
    },

    [TOOL_NAMES.addToCart]: (raw) => {
      const input = addToCartInput.parse(raw);
      const item = index.items.get(input.itemId);
      if (!item) return { proposed: false, message: 'No dish with this id. Use searchMenu.' };
      if (!item.available) {
        return { proposed: false, message: `${localize(item.name, locale)} is sold out today.` };
      }
      const problem = selectionProblem(item, input.optionIds, index);
      if (problem) {
        return {
          proposed: false,
          message:
            problem === 'optionUnavailable'
              ? 'One of the chosen options is sold out. Offer another option.'
              : 'Options do not fit this dish: call getItemDetails, ask the guest to choose within each group, then try again.',
        };
      }
      if (recorder.proposals.length >= MAX_PROPOSALS_PER_TURN) {
        return { proposed: false, message: 'Too many changes at once; confirm these first.' };
      }
      const options = input.optionIds.flatMap((id) => {
        const entry = index.modifiers.get(id);
        return entry ? [entry.modifier] : [];
      });
      const unitPrice = item.price + options.reduce((sum, option) => sum + option.priceDelta, 0);
      const proposal: CartProposal = {
        id: newId(),
        action: 'add',
        line: {
          menuItemId: item.id,
          quantity: input.quantity,
          modifierIds: input.optionIds,
          ...(input.notes ? { notes: input.notes } : {}),
        },
        itemName: localize(item.name, locale),
        optionNames: options.map((option) => localize(option.name, locale)),
        unitPrice: money(unitPrice),
      };
      recorder.proposals.push(proposal);
      return {
        proposed: true,
        message:
          'Shown to the guest as a card to confirm. It is NOT in the cart until they tap Add.',
        itemName: proposal.itemName,
        quantity: input.quantity,
        unitPrice,
        lineTotal: money(unitPrice * input.quantity),
      };
    },

    [TOOL_NAMES.removeFromCart]: (raw) => {
      const input = removeFromCartInput.parse(raw);
      const line = context.cart.find((candidate) => candidate.key === input.lineKey);
      if (!line)
        return { proposed: false, message: 'No cart line with this lineKey. Use viewCart.' };
      const item = index.items.get(line.menuItemId);
      const proposal: CartProposal = {
        id: newId(),
        action: 'remove',
        lineKey: line.key,
        itemName: item ? localize(item.name, locale) : 'Item',
        quantity: Math.min(input.quantity ?? line.quantity, line.quantity),
      };
      recorder.proposals.push(proposal);
      return {
        proposed: true,
        message: 'Shown to the guest to confirm. Nothing is removed until they tap Remove.',
      };
    },

    [TOOL_NAMES.requestWaiter]: async (raw) => {
      const { reason } = requestWaiterInput.parse(raw);
      if (recorder.handoff) return { requested: true, alreadyCalled: true };
      recorder.handoff = await context.requestWaiter(reason);
      return { requested: true, alreadyCalled: !recorder.handoff.created };
    },
  };

  return {
    definitions: DEFINITIONS,
    recorder,
    async execute(call) {
      const handler = handlers[call.name];
      if (!handler) {
        return { content: JSON.stringify({ error: `Unknown tool ${call.name}` }), isError: true };
      }
      try {
        return { content: JSON.stringify(await handler(call.input ?? {})), isError: false };
      } catch (error) {
        if (error instanceof z.ZodError) {
          return {
            content: JSON.stringify({ error: 'Invalid arguments', issues: z.prettifyError(error) }),
            isError: true,
          };
        }
        throw error;
      }
    },
  };
}

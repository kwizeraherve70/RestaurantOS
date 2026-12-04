import { describe, expect, it, vi } from 'vitest';

import { buildAssistantSystemPrompt, FALLBACK_REPLIES } from '../prompts';
import type {
  LlmAssistantMessage,
  LlmChatRequest,
  LlmChatResult,
  LlmMessage,
  LlmProvider,
  LlmStopReason,
} from '../providers/types';
import { context } from '../test/fixtures';
import { createAssistantTools } from '../tools/assistant-tools';
import { findUngroundedPrices } from './grounding';
import { runAssistantTurn } from './run-turn';

type Step = Pick<LlmAssistantMessage, 'content' | 'toolCalls'> & { stopReason?: LlmStopReason };

/** A provider that plays back scripted turns and records what it was sent. */
function scripted(steps: Step[]) {
  const requests: LlmChatRequest[] = [];
  const provider: LlmProvider = {
    label: 'scripted',
    chat: vi.fn((request: LlmChatRequest): Promise<LlmChatResult> => {
      requests.push({ ...request, messages: [...request.messages] });
      const step = steps.shift();
      if (!step) throw new Error('No more scripted steps');
      return Promise.resolve({
        message: { role: 'assistant', content: step.content, toolCalls: step.toolCalls },
        stopReason: step.stopReason ?? (step.toolCalls.length ? 'tool_use' : 'end_turn'),
        provider: 'groq',
        model: 'test-model',
        usage: { inputTokens: 100, outputTokens: 10 },
      });
    }),
  };
  return { provider, requests };
}

const say = (content: string): Step => ({ content, toolCalls: [] });
const use = (name: string, input: unknown, id = `call-${name}`): Step => ({
  content: '',
  toolCalls: [{ id, name, input }],
});

function turn(provider: LlmProvider, extra: Partial<Parameters<typeof runAssistantTurn>[0]> = {}) {
  return runAssistantTurn({
    provider,
    system: 'system prompt',
    history: [],
    userMessage: 'Anything vegan?',
    toolset: createAssistantTools(context()),
    currency: 'RWF',
    replyLocale: 'en',
    ...extra,
  });
}

describe('runAssistantTurn', () => {
  it('loops model → tools → model and returns the grounded reply', async () => {
    const { provider, requests } = scripted([
      use('searchMenu', { tags: ['vegan'] }),
      say('We have the Garden bowl (6 000 RWF) and Passion juice (2000 RWF).'),
    ]);
    const result = await turn(provider);

    expect(result.outcome).toBe('answered');
    expect(result.reply).toContain('Garden bowl');
    expect(result.newMessages.map((entry) => entry.message.role)).toEqual([
      'user',
      'assistant',
      'tool',
      'assistant',
    ]);
    expect(result.newMessages.at(-1)?.flags).toEqual([]);
    expect(result.newMessages[1]?.call).toMatchObject({ provider: 'groq', model: 'test-model' });
    // The second model call saw the tool result.
    expect(requests[1]?.messages.at(-1)).toMatchObject({ role: 'tool', toolName: 'searchMenu' });
    expect(requests[0]?.tools.map((tool) => tool.name)).toContain('addToCart');
  });

  it('flags prices in the reply that no tool returned', async () => {
    const { provider } = scripted([say('The brochette is 3500 RWF.')]);
    const result = await turn(provider);
    expect(result.newMessages.at(-1)?.flags).toEqual(['price_not_from_tools:3500']);
  });

  it('keeps prior history and counts amounts from earlier turns as grounded', async () => {
    const history: LlmMessage[] = [
      { role: 'user', content: 'Price of the brochette?' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'c0', name: 'getItemDetails', input: { itemId: 'brochette' } }],
      },
      { role: 'tool', toolCallId: 'c0', toolName: 'getItemDetails', content: '{"price":4500}' },
      { role: 'assistant', content: 'It is 4 500 RWF.', toolCalls: [] },
    ];
    const { provider, requests } = scripted([say('Yes, still 4 500 RWF.')]);
    const result = await turn(provider, { history, userMessage: 'Same price today?' });
    expect(requests[0]?.messages).toEqual([
      ...history,
      { role: 'user', content: 'Same price today?' },
    ]);
    expect(result.newMessages.at(-1)?.flags).toEqual([]);
  });

  it('returns proposals and the handoff recorded by tools', async () => {
    const { provider } = scripted([
      {
        content: '',
        toolCalls: [
          { id: 'a', name: 'addToCart', input: { itemId: 'juice', quantity: 2 } },
          { id: 'b', name: 'requestWaiter', input: { reason: 'Guest wants to split the bill' } },
        ],
      },
      say('Tap the card to add 2 Passion juice. A waiter is on the way.'),
    ]);
    const result = await turn(provider);
    expect(result.proposals).toMatchObject([{ action: 'add', itemName: 'Passion juice' }]);
    expect(result.handoff?.request.type).toBe('AI_HANDOFF');
  });

  it('stops at the model-call budget, answers pending tool calls, and replies with a fallback', async () => {
    const { provider } = scripted([
      use('searchMenu', { query: 'a' }, 'c1'),
      use('searchMenu', { query: 'b' }, 'c2'),
    ]);
    const result = await turn(provider, { maxModelCalls: 2, replyLocale: 'fr' });
    expect(result.outcome).toBe('incomplete');
    expect(result.reply).toBe(FALLBACK_REPLIES.incomplete.fr);
    const roles = result.newMessages.map((entry) => entry.message.role);
    expect(roles).toEqual(['user', 'assistant', 'tool', 'assistant', 'tool', 'assistant']);
    // Every tool call has a result, so the stored history is valid for the next turn.
    expect(result.newMessages[4]).toMatchObject({
      message: { role: 'tool', toolCallId: 'c2', isError: true },
      flags: ['step_limit'],
    });
    expect(result.newMessages.at(-1)?.flags).toEqual(['fallback_reply:incomplete']);
  });

  it('replies with the refusal fallback when the provider declines', async () => {
    const { provider } = scripted([{ content: '', toolCalls: [], stopReason: 'refusal' }]);
    const result = await turn(provider);
    expect(result.outcome).toBe('refusal');
    expect(result.reply).toBe(FALLBACK_REPLIES.refusal.en);
  });

  it('lets provider failures propagate to the caller', async () => {
    const provider: LlmProvider = { label: 'down', chat: () => Promise.reject(new Error('down')) };
    await expect(turn(provider)).rejects.toThrow('down');
  });
});

describe('findUngroundedPrices', () => {
  const known = new Set([4500, 2000]);
  it.each([
    ['4 500 RWF', []],
    ['4,500 RWF', []],
    ['4\u00a0500 RWF and 2\u202f000 RWF', []],
    ['3\u00a0999 RWF', [3999]],
    ['RWF 4500', []],
    ['4500 Frw and 2000 francs', []],
    ['only 3 999 RWF', [3999]],
    ['for 2 people, 12 000 RWF in total', [12000]],
    ['table 4 is free', []],
  ])('%s', (reply, expected) => {
    expect(findUngroundedPrices(reply, known, 'RWF')).toEqual(expected);
  });
});

describe('buildAssistantSystemPrompt', () => {
  const base = {
    restaurantName: 'Demo Bistro',
    persona: null,
    tone: null,
    languages: ['en', 'rw', 'fr'] as const,
    guestLocale: 'rw' as const,
    currency: 'RWF',
    upsellRules: null,
    forbiddenTopics: [],
  };

  it('answers in the guest language, allowing the other enabled ones', () => {
    const prompt = buildAssistantSystemPrompt(base);
    expect(prompt).toContain('Reply in Kinyarwanda, unless the guest writes in English or French');
    expect(prompt).toContain('only mention dishes and prices that a tool returned');
  });

  it('falls back to the first enabled language and adds restaurant rules', () => {
    const prompt = buildAssistantSystemPrompt({
      ...base,
      languages: ['fr'],
      guestLocale: 'en',
      upsellRules: 'Suggest a juice with every main.',
      forbiddenTopics: ['politics'],
    });
    expect(prompt).toContain('Reply in French.');
    expect(prompt).toContain('Suggest a juice with every main.');
    expect(prompt).toContain('Do not discuss: politics.');
  });
});

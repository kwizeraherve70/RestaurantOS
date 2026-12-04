import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { LlmProviderError } from '@resto/ai';
import type { LlmChatRequest, LlmChatResult, LlmProvider, LlmToolCall } from '@resto/ai';
import {
  aiConfigResponseSchema,
  aiConversationDetailSchema,
  aiConversationListResponseSchema,
  guestChatResponseSchema,
  guestChatStateSchema,
  REALTIME_EVENTS,
  ROLES,
} from '@resto/shared';

import { bearer, seatGuest } from '@/test/helpers';
import { createTestApp } from '@/test/test-app';

const BASE = '/api/v1/ai';

type Step = { content?: string; toolCalls?: LlmToolCall[] } | Error | (() => Promise<never>);

/** Plays back scripted model turns and records every request it receives. */
function scripted(steps: Step[]) {
  const requests: LlmChatRequest[] = [];
  const provider: LlmProvider = {
    label: 'groq:test',
    chat: vi.fn(async (req: LlmChatRequest): Promise<LlmChatResult> => {
      requests.push(structuredClone({ ...req, signal: undefined }));
      const step = steps.shift();
      if (!step) throw new Error('No scripted step left');
      if (step instanceof Error) throw step;
      if (typeof step === 'function') return step();
      const toolCalls = step.toolCalls ?? [];
      return {
        message: { role: 'assistant', content: step.content ?? '', toolCalls },
        stopReason: toolCalls.length > 0 ? 'tool_use' : 'end_turn',
        provider: 'groq',
        model: 'test-model',
        usage: { inputTokens: 120, outputTokens: 12 },
      };
    }),
  };
  return { provider, requests, steps };
}

const call = (name: string, input: unknown, id = `c_${name}`): LlmToolCall => ({ id, name, input });

function chat(app: ReturnType<typeof createTestApp>['app'], cookie: string, body: object) {
  return request(app)
    .post(`${BASE}/guest/chat`)
    .set('Cookie', cookie)
    .send({ locale: 'en', cart: [], ...body });
}

describe('guest chat — availability', () => {
  it('requires a seated guest', async () => {
    const { app } = createTestApp({ llmProvider: scripted([]).provider });
    expect((await request(app).get(`${BASE}/guest/chat`)).status).toBe(401);
    expect((await request(app).post(`${BASE}/guest/chat`).send({ message: 'hi' })).status).toBe(
      401,
    );
  });

  it('is off without an LLM key, with the feature flag off, or when switched off', async () => {
    const noKey = createTestApp();
    const cookie = await seatGuest(noKey);
    const state = guestChatStateSchema.parse(
      (await request(noKey.app).get(`${BASE}/guest/chat`).set('Cookie', cookie)).body,
    );
    expect(state).toMatchObject({ enabled: false, messages: [], remainingMessages: 30 });
    const response = await chat(noKey.app, cookie, { message: 'hi' });
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('AI_UNAVAILABLE');

    const flagOff = createTestApp({ llmProvider: scripted([]).provider, aiFeature: false });
    expect((await chat(flagOff.app, await seatGuest(flagOff), { message: 'hi' })).status).toBe(503);

    const switchedOff = createTestApp({ llmProvider: scripted([]).provider });
    switchedOff.aiState.config.enabled = false;
    expect(
      (await chat(switchedOff.app, await seatGuest(switchedOff), { message: 'hi' })).status,
    ).toBe(503);
  });

  it('validates the message and cart', async () => {
    const testApp = createTestApp({ llmProvider: scripted([]).provider });
    const cookie = await seatGuest(testApp);
    expect((await chat(testApp.app, cookie, { message: '   ' })).status).toBe(400);
    expect((await chat(testApp.app, cookie, { message: 'x'.repeat(501) })).status).toBe(400);
    expect((await chat(testApp.app, cookie, { message: 'hi', locale: 'de' })).status).toBe(400);
    expect(
      (
        await chat(testApp.app, cookie, {
          message: 'hi',
          cart: [{ key: 'k', menuItemId: 'item_fish', quantity: 0 }],
        })
      ).status,
    ).toBe(400);
  });
});

describe('guest chat — conversation', () => {
  it('answers from the menu tools, stores the full turn, and shows the guest only the dialogue', async () => {
    const script = scripted([
      { toolCalls: [call('searchMenu', { query: 'tilapia' })] },
      { content: 'Yes — the Grilled tilapia is 9 000 RWF.' },
    ]);
    const testApp = createTestApp({ llmProvider: script.provider });
    const cookie = await seatGuest(testApp);

    const response = await chat(testApp.app, cookie, { message: 'Do you have fish?' });
    expect(response.status).toBe(200);
    const body = guestChatResponseSchema.parse(response.body);
    expect(body.messages.map((message) => [message.role, message.content])).toEqual([
      ['user', 'Do you have fish?'],
      ['assistant', 'Yes — the Grilled tilapia is 9 000 RWF.'],
    ]);
    expect(body).toMatchObject({ handoff: null, remainingMessages: 29 });

    // The tool answered from the customer menu.
    const toolMessage = script.requests[1]?.messages.at(-1);
    expect(toolMessage).toMatchObject({ role: 'tool', toolName: 'searchMenu' });
    expect(JSON.parse((toolMessage as { content: string }).content)).toMatchObject({
      results: [{ id: 'item_fish', name: 'Grilled tilapia', price: 9000 }],
    });

    const stored = testApp.aiState.messages.get(body.conversationId)!;
    expect(stored.map((message) => message.role)).toEqual([
      'USER',
      'ASSISTANT',
      'TOOL',
      'ASSISTANT',
    ]);
    expect(stored[1]).toMatchObject({ provider: 'groq', model: 'test-model', inputTokens: 120 });
    expect(stored.at(-1)?.flags).toEqual([]);

    const state = guestChatStateSchema.parse(
      (await request(testApp.app).get(`${BASE}/guest/chat`).set('Cookie', cookie)).body,
    );
    expect(state.messages.map((message) => message.role)).toEqual(['user', 'assistant']);
    expect(state).toMatchObject({ enabled: true, conversationId: body.conversationId });
  });

  it('never surfaces hidden dishes or categories', async () => {
    const script = scripted([
      { toolCalls: [call('searchMenu', { query: 'stew staff meal' })] },
      { toolCalls: [call('getItemDetails', { itemId: 'item_hidden' })] },
      { content: "Sorry, we don't have that." },
    ]);
    const testApp = createTestApp({ llmProvider: script.provider });
    await chat(testApp.app, await seatGuest(testApp), { message: 'Off-menu stew?' });
    const search = JSON.parse((script.requests[1]?.messages.at(-1) as { content: string }).content);
    expect(search).toMatchObject({ results: [], soldOutToday: [] });
    const details = JSON.parse(
      (script.requests[2]?.messages.at(-1) as { content: string }).content,
    );
    expect(details).toMatchObject({ found: false });
  });

  it('continues with the full history and the frozen system prompt', async () => {
    const script = scripted([
      { toolCalls: [call('getItemDetails', { itemId: 'item_fish' })] },
      { content: 'It is 9 000 RWF.' },
      { content: 'Still 9 000 RWF.' },
    ]);
    const testApp = createTestApp({ llmProvider: script.provider });
    const cookie = await seatGuest(testApp);
    await chat(testApp.app, cookie, { message: 'Price of the tilapia?' });
    testApp.aiState.config.persona = 'a new persona';
    const second = guestChatResponseSchema.parse(
      (await chat(testApp.app, cookie, { message: 'Really?' })).body,
    );

    const [first, , third] = script.requests;
    expect(third?.system).toBe(first?.system);
    expect(third?.system).not.toContain('a new persona');
    expect(third?.messages.map((message) => message.role)).toEqual([
      'user',
      'assistant',
      'tool',
      'assistant',
      'user',
    ]);
    // 9000 came from a tool in the first turn, so the second reply is not flagged.
    expect(testApp.aiState.messages.get(second.conversationId)!.at(-1)?.flags).toEqual([]);
  });

  it('flags replies that quote prices no tool returned', async () => {
    const testApp = createTestApp({
      llmProvider: scripted([{ content: 'The tilapia is 7 000 RWF today.' }]).provider,
    });
    const body = guestChatResponseSchema.parse(
      (await chat(testApp.app, await seatGuest(testApp), { message: 'Tilapia price?' })).body,
    );
    expect(testApp.aiState.messages.get(body.conversationId)!.at(-1)?.flags).toEqual([
      'price_not_from_tools:7000',
    ]);
  });

  it('returns cart proposals on the reply and keeps them in the stored chat', async () => {
    const testApp = createTestApp({
      llmProvider: scripted([
        {
          toolCalls: [
            call(
              'addToCart',
              { itemId: 'item_brochette', quantity: 2, optionIds: ['mod_large'] },
              'a1',
            ),
            call('removeFromCart', { lineKey: 'line-1' }, 'a2'),
          ],
        },
        { content: 'Tap the cards to confirm.' },
      ]).provider,
    });
    const cookie = await seatGuest(testApp);
    const response = guestChatResponseSchema.parse(
      (
        await chat(testApp.app, cookie, {
          message: 'Two large brochettes instead of the fish',
          cart: [{ key: 'line-1', menuItemId: 'item_fish', quantity: 1, modifierIds: [] }],
        })
      ).body,
    );
    const proposals = response.messages[1]?.proposals;
    expect(proposals).toMatchObject([
      {
        action: 'add',
        line: { menuItemId: 'item_brochette', quantity: 2, modifierIds: ['mod_large'] },
        itemName: 'Goat brochette',
      },
      { action: 'remove', lineKey: 'line-1', itemName: 'Grilled tilapia', quantity: 1 },
    ]);
    const state = guestChatStateSchema.parse(
      (await request(testApp.app).get(`${BASE}/guest/chat`).set('Cookie', cookie)).body,
    );
    expect(state.messages[1]?.proposals).toEqual(proposals);
  });

  it('hands off to the table waiter with an AI_HANDOFF request, once', async () => {
    const testApp = createTestApp({
      llmProvider: scripted([
        { toolCalls: [call('requestWaiter', { reason: 'Guest asks about a nut allergy' })] },
        { content: 'A waiter is on the way.' },
        { toolCalls: [call('requestWaiter', { reason: 'Still waiting' })] },
        { content: 'They are coming.' },
      ]).provider,
    });
    const cookie = await seatGuest(testApp);
    const first = guestChatResponseSchema.parse(
      (await chat(testApp.app, cookie, { message: 'Is the brochette nut-free?' })).body,
    );
    expect(first.handoff).toMatchObject({
      type: 'AI_HANDOFF',
      status: 'OPEN',
      note: 'Guest asks about a nut allergy',
      table: { label: 'T1' },
    });
    expect(testApp.publisher.events).toContainEqual(
      expect.objectContaining({
        event: REALTIME_EVENTS.assistanceRequested,
        rooms: expect.arrayContaining(['waiter:user_waiter']),
      }),
    );
    const second = guestChatResponseSchema.parse(
      (await chat(testApp.app, cookie, { message: 'Hello?' })).body,
    );
    expect(second.handoff?.id).toBe(first.handoff?.id);
    expect(testApp.serviceState.requests.size).toBe(1);
  });
});

describe('guest chat — limits and failures', () => {
  it('stops at the per-session message limit', async () => {
    const testApp = createTestApp({
      llmProvider: scripted([{ content: 'Hello!' }, { content: 'Again!' }]).provider,
    });
    testApp.aiState.config.maxMessagesPerSession = 1;
    const cookie = await seatGuest(testApp);
    const first = guestChatResponseSchema.parse(
      (await chat(testApp.app, cookie, { message: 'hi' })).body,
    );
    expect(first.remainingMessages).toBe(0);
    const second = await chat(testApp.app, cookie, { message: 'hi again' });
    expect(second.status).toBe(429);
    expect(second.body.error.code).toBe('AI_LIMIT_REACHED');
  });

  it('rate-limits chat requests per IP', async () => {
    const testApp = createTestApp({
      llmProvider: scripted([{ content: 'Hello!' }]).provider,
      chatRateLimit: { windowMs: 60_000, limit: 1 },
    });
    const cookie = await seatGuest(testApp);
    expect((await chat(testApp.app, cookie, { message: 'hi' })).status).toBe(200);
    const limited = await chat(testApp.app, cookie, { message: 'hi' });
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
  });

  it('returns 503 and stores nothing when every provider fails', async () => {
    const testApp = createTestApp({
      llmProvider: scripted([new LlmProviderError('anthropic', 'down', { status: 529 })]).provider,
    });
    const cookie = await seatGuest(testApp);
    const response = await chat(testApp.app, cookie, { message: 'hi' });
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('AI_UNAVAILABLE');
    const state = guestChatStateSchema.parse(
      (await request(testApp.app).get(`${BASE}/guest/chat`).set('Cookie', cookie)).body,
    );
    expect(state).toMatchObject({ messages: [], remainingMessages: 30 });
  });

  it('answers one message per table at a time', async () => {
    let release: (value: LlmChatResult) => void = () => undefined;
    const slow = () =>
      new Promise<never>((resolve) => {
        release = resolve as unknown as typeof release;
      });
    const testApp = createTestApp({ llmProvider: scripted([slow]).provider });
    const cookie = await seatGuest(testApp);
    const pending = chat(testApp.app, cookie, { message: 'first' }).then((response) => response);
    await vi.waitFor(() => expect(testApp.aiState.conversations.size).toBe(1));
    const busy = await chat(testApp.app, cookie, { message: 'second' });
    expect(busy.status).toBe(409);
    expect(busy.body.error.code).toBe('AI_BUSY');
    release({
      message: { role: 'assistant', content: 'Done.', toolCalls: [] },
      stopReason: 'end_turn',
      provider: 'groq',
      model: 'test-model',
      usage: { inputTokens: 1, outputTokens: 1 },
    });
    expect((await pending).status).toBe(200);
  });

  it('replies with a fallback when the step budget runs out', async () => {
    const testApp = createTestApp({
      maxModelCalls: 1,
      llmProvider: scripted([{ toolCalls: [call('searchMenu', { query: 'fish' })] }]).provider,
    });
    const body = guestChatResponseSchema.parse(
      (await chat(testApp.app, await seatGuest(testApp), { message: 'fish?', locale: 'fr' })).body,
    );
    expect(body.messages[1]?.content).toContain('Désolé');
    expect(testApp.aiState.messages.get(body.conversationId)!.at(-1)?.flags).toEqual([
      'fallback_reply:incomplete',
    ]);
  });
});

describe('AI admin', () => {
  it.each(ROLES)('config and conversations: %s', async (role) => {
    const testApp = createTestApp();
    const auth = await bearer(testApp, role);
    const allowed = role === 'manager' || role === 'owner';
    for (const path of ['/config', '/conversations', '/conversations/none']) {
      const response = await request(testApp.app).get(`${BASE}${path}`).set('Authorization', auth);
      expect(response.status).toBe(allowed ? (path === '/conversations/none' ? 404 : 200) : 403);
    }
    const put = await request(testApp.app)
      .put(`${BASE}/config`)
      .set('Authorization', auth)
      .send({ enabled: false });
    expect(put.status).toBe(allowed ? 200 : 403);
  });

  it('rejects anonymous and guest access', async () => {
    const testApp = createTestApp();
    const cookie = await seatGuest(testApp);
    expect((await request(testApp.app).get(`${BASE}/config`)).status).toBe(401);
    expect(
      (await request(testApp.app).get(`${BASE}/conversations`).set('Cookie', cookie)).status,
    ).toBe(401);
  });

  it('reads and updates the config, checking featured dishes exist', async () => {
    const testApp = createTestApp({ llmProvider: scripted([]).provider });
    const auth = await bearer(testApp, 'owner');
    const read = aiConfigResponseSchema.parse(
      (await request(testApp.app).get(`${BASE}/config`).set('Authorization', auth)).body,
    );
    expect(read.providers).toEqual(['groq']);

    const updated = await request(testApp.app)
      .put(`${BASE}/config`)
      .set('Authorization', auth)
      .send({
        persona: '  Ama, our host ',
        tone: '',
        languages: ['fr', 'en', 'fr'],
        upsellRules: 'Suggest a drink with mains.',
        featuredItemIds: ['item_fish', 'item_hidden'],
        forbiddenTopics: ['politics'],
        maxMessagesPerSession: 40,
      });
    expect(updated.status).toBe(200);
    expect(aiConfigResponseSchema.parse(updated.body).config).toMatchObject({
      persona: 'Ama, our host',
      tone: null,
      languages: ['fr', 'en'],
      featuredItemIds: ['item_fish', 'item_hidden'],
      maxMessagesPerSession: 40,
    });

    const unknown = await request(testApp.app)
      .put(`${BASE}/config`)
      .set('Authorization', auth)
      .send({ featuredItemIds: ['item_nope'] });
    expect(unknown.status).toBe(400);
    const tooMany = await request(testApp.app)
      .put(`${BASE}/config`)
      .set('Authorization', auth)
      .send({ maxMessagesPerSession: 0 });
    expect(tooMany.status).toBe(400);
  });

  it('lists conversations and shows the full log with tool calls, flags and usage', async () => {
    const testApp = createTestApp({
      llmProvider: scripted([
        { toolCalls: [call('requestWaiter', { reason: 'Complaint' })] },
        { content: 'A waiter is coming. Your refund is 3 000 RWF.' },
      ]).provider,
    });
    await chat(testApp.app, await seatGuest(testApp), { message: 'My food is cold' });
    const auth = await bearer(testApp, 'manager');

    const list = aiConversationListResponseSchema.parse(
      (await request(testApp.app).get(`${BASE}/conversations`).set('Authorization', auth)).body,
    );
    expect(list.conversations).toMatchObject([
      { table: { label: 'T1' }, userMessages: 1, flaggedMessages: 1, handoffs: 1 },
    ]);

    const detail = aiConversationDetailSchema.parse(
      (
        await request(testApp.app)
          .get(`${BASE}/conversations/${list.conversations[0]!.id}`)
          .set('Authorization', auth)
      ).body,
    );
    expect(detail.promptVersion).toBe('assistant.v1');
    expect(detail.messages.map((message) => message.role)).toEqual([
      'user',
      'assistant',
      'tool',
      'assistant',
    ]);
    expect(detail.messages[1]).toMatchObject({
      toolCalls: [{ name: 'requestWaiter', input: { reason: 'Complaint' } }],
      provider: 'groq',
      outputTokens: 12,
    });
    expect(detail.messages[3]?.flags).toEqual(['price_not_from_tools:3000']);
  });
});

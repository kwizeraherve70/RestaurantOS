import Anthropic from '@anthropic-ai/sdk';
import Groq from 'groq-sdk';
import type { ChatCompletion } from 'groq-sdk/resources/chat/completions';
import { describe, expect, it, vi } from 'vitest';

import { createAnthropicProvider, toAnthropicMessages } from './anthropic';
import { createLlmProvider } from './create-provider';
import { createFallbackProvider } from './fallback';
import { createGroqProvider, toGroqMessages } from './groq';
import {
  LlmProviderError,
  type LlmChatRequest,
  type LlmChatResult,
  type LlmMessage,
  type LlmProvider,
} from './types';

const tools = [
  {
    name: 'searchMenu',
    description: 'Search the menu',
    inputSchema: {
      type: 'object' as const,
      properties: { query: { type: 'string' } },
      required: ['query'],
    },
  },
];

const thinkingBlock = { type: 'thinking', thinking: '', signature: 'sig-abc' };

function anthropicMessage(overrides: Partial<Anthropic.Message>): Anthropic.Message {
  return {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-haiku-5-5',
    content: [],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 5 },
    ...overrides,
  } as Anthropic.Message;
}

function fakeAnthropic(response: Anthropic.Message | Error) {
  const create = vi.fn((_params: unknown) =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
  );
  return { create, client: { messages: { create } } as unknown as Pick<Anthropic, 'messages'> };
}

function groqCompletion(
  message: Partial<ChatCompletion.Choice['message']>,
  finish = 'stop',
): ChatCompletion {
  return {
    id: 'c1',
    object: 'chat.completion',
    created: 0,
    model: 'openai/gpt-oss-120b',
    choices: [
      {
        index: 0,
        finish_reason: finish,
        logprobs: null,
        message: { role: 'assistant', content: null, ...message },
      },
    ],
    usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 },
  } as ChatCompletion;
}

function fakeGroq(response: ChatCompletion | Error) {
  const create = vi.fn((_params: unknown) =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
  );
  return { create, client: { chat: { completions: { create } } } as unknown as Pick<Groq, 'chat'> };
}

const request = (messages: LlmMessage[]): LlmChatRequest => ({
  system: 'You are a waiter.',
  messages,
  tools,
});

describe('toAnthropicMessages', () => {
  it('groups the tool results of one turn into a single user message, then the next user text', () => {
    const messages: LlmMessage[] = [
      { role: 'user', content: 'Anything vegan?' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [
          { id: 'call_1', name: 'searchMenu', input: { query: 'vegan' } },
          { id: 'call.2', name: 'searchMenu', input: { query: 'salad' } },
        ],
      },
      { role: 'tool', toolCallId: 'call_1', toolName: 'searchMenu', content: '[]' },
      {
        role: 'tool',
        toolCallId: 'call.2',
        toolName: 'searchMenu',
        content: 'boom',
        isError: true,
      },
    ];
    expect(toAnthropicMessages(messages, 'claude-haiku-5-5')).toEqual([
      { role: 'user', content: [{ type: 'text', text: 'Anything vegan?' }] },
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'call_1', name: 'searchMenu', input: { query: 'vegan' } },
          // Ids from another provider are made safe for Anthropic, consistently on both sides.
          { type: 'tool_use', id: 'call_2', name: 'searchMenu', input: { query: 'salad' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'call_1', content: '[]' },
          { type: 'tool_result', tool_use_id: 'call_2', content: 'boom', is_error: true },
        ],
      },
    ]);
  });

  it("replays Claude's own blocks (thinking included) unchanged for the same model only", () => {
    const raw = [thinkingBlock, { type: 'tool_use', id: 'toolu_1', name: 'searchMenu', input: {} }];
    const assistant: LlmMessage = {
      role: 'assistant',
      content: '',
      toolCalls: [{ id: 'toolu_1', name: 'searchMenu', input: {} }],
      providerState: { provider: 'anthropic', model: 'claude-haiku-5-5', content: raw },
    };
    expect(toAnthropicMessages([assistant], 'claude-haiku-5-5')[0]).toEqual({
      role: 'assistant',
      content: raw,
    });
    expect(toAnthropicMessages([assistant], 'claude-sonnet-5-5')[0]).toEqual({
      role: 'assistant',
      content: [{ type: 'tool_use', id: 'toolu_1', name: 'searchMenu', input: {} }],
    });
  });
});

describe('anthropic provider', () => {
  it('sends effort and caching, no sampling parameters, and keeps raw blocks for replay', async () => {
    const content = [
      thinkingBlock,
      { type: 'text', text: 'Let me look.' },
      { type: 'tool_use', id: 'toolu_9', name: 'searchMenu', input: { query: 'vegan' } },
    ];
    const fake = fakeAnthropic(
      anthropicMessage({
        content: content as Anthropic.ContentBlock[],
        stop_reason: 'tool_use',
        usage: {
          input_tokens: 10,
          output_tokens: 5,
          cache_read_input_tokens: 100,
        } as Anthropic.Usage,
      }),
    );
    const provider = createAnthropicProvider({
      apiKey: 'k',
      model: 'claude-haiku-5-5',
      effort: 'low',
      client: fake.client,
    });

    const result = await provider.chat(request([{ role: 'user', content: 'Anything vegan?' }]));

    const params = fake.create.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(params).toMatchObject({
      model: 'claude-haiku-5-5',
      output_config: { effort: 'low' },
      cache_control: { type: 'ephemeral' },
      system: 'You are a waiter.',
      tools: [
        { name: 'searchMenu', description: 'Search the menu', input_schema: tools[0]?.inputSchema },
      ],
    });
    expect(params).not.toHaveProperty('temperature');
    expect(params).not.toHaveProperty('thinking');

    expect(result).toMatchObject({
      stopReason: 'tool_use',
      provider: 'anthropic',
      usage: { inputTokens: 110, outputTokens: 5 },
      message: {
        content: 'Let me look.',
        toolCalls: [{ id: 'toolu_9', name: 'searchMenu', input: { query: 'vegan' } }],
        providerState: { provider: 'anthropic', model: 'claude-haiku-5-5', content },
      },
    });
  });

  it('reports a safety refusal as stopReason "refusal"', async () => {
    const fake = fakeAnthropic(anthropicMessage({ stop_reason: 'refusal', content: [] }));
    const provider = createAnthropicProvider({
      apiKey: 'k',
      model: 'claude-haiku-5-5',
      client: fake.client,
    });
    const result = await provider.chat(request([{ role: 'user', content: 'hi' }]));
    expect(result.stopReason).toBe('refusal');
    expect(result.message.content).toBe('');
  });

  it('wraps API and connection failures in LlmProviderError, but not aborts', async () => {
    const rateLimited = new Anthropic.RateLimitError(429, {}, 'slow down', new Headers());
    const provider = (error: Error) =>
      createAnthropicProvider({ apiKey: 'k', model: 'm', client: fakeAnthropic(error).client });

    await expect(provider(rateLimited).chat(request([]))).rejects.toMatchObject({
      name: 'LlmProviderError',
      provider: 'anthropic',
      status: 429,
    });
    await expect(
      provider(new Anthropic.APIConnectionError({ message: 'down' })).chat(request([])),
    ).rejects.toBeInstanceOf(LlmProviderError);
    await expect(
      provider(new Anthropic.APIUserAbortError()).chat(request([])),
    ).rejects.toBeInstanceOf(Anthropic.APIUserAbortError);
  });
});

describe('groq provider', () => {
  it('converts history to OpenAI-style messages with the system prompt first', () => {
    expect(
      toGroqMessages('sys', [
        { role: 'user', content: 'hi' },
        {
          role: 'assistant',
          content: '',
          toolCalls: [{ id: 'c1', name: 'searchMenu', input: { query: 'x' } }],
        },
        { role: 'tool', toolCallId: 'c1', toolName: 'searchMenu', content: 'nope', isError: true },
        { role: 'assistant', content: 'Sorry.', toolCalls: [] },
      ]),
    ).toEqual([
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hi' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'c1',
            type: 'function',
            function: { name: 'searchMenu', arguments: '{"query":"x"}' },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'c1', content: 'ERROR: nope' },
      { role: 'assistant', content: 'Sorry.' },
    ]);
  });

  it('sends function tools and parses tool calls', async () => {
    const fake = fakeGroq(
      groqCompletion(
        {
          tool_calls: [
            {
              id: 'c7',
              type: 'function',
              function: { name: 'searchMenu', arguments: '{"query":"tea"}' },
            },
          ],
        },
        'tool_calls',
      ),
    );
    const provider = createGroqProvider({
      apiKey: 'k',
      model: 'openai/gpt-oss-120b',
      client: fake.client,
    });
    const result = await provider.chat(request([{ role: 'user', content: 'tea?' }]));

    expect(fake.create.mock.calls[0]?.[0]).toMatchObject({
      model: 'openai/gpt-oss-120b',
      tool_choice: 'auto',
      tools: [
        { type: 'function', function: { name: 'searchMenu', parameters: tools[0]?.inputSchema } },
      ],
    });
    expect(result).toMatchObject({
      provider: 'groq',
      stopReason: 'tool_use',
      usage: { inputTokens: 12, outputTokens: 3 },
      message: {
        content: '',
        toolCalls: [{ id: 'c7', name: 'searchMenu', input: { query: 'tea' } }],
      },
    });
  });

  it('treats malformed tool arguments and API errors as provider errors', async () => {
    const bad = fakeGroq(
      groqCompletion({
        tool_calls: [
          { id: 'c', type: 'function', function: { name: 'searchMenu', arguments: '{oops' } },
        ],
      }),
    );
    await expect(
      createGroqProvider({ apiKey: 'k', model: 'm', client: bad.client }).chat(request([])),
    ).rejects.toBeInstanceOf(LlmProviderError);

    const down = fakeGroq(new Groq.InternalServerError(503, {}, 'over capacity', new Headers()));
    await expect(
      createGroqProvider({ apiKey: 'k', model: 'm', client: down.client }).chat(request([])),
    ).rejects.toMatchObject({ provider: 'groq', status: 503 });
  });
});

describe('fallback provider', () => {
  const ok = (label: string): LlmProvider => ({
    label,
    chat: vi.fn(() =>
      Promise.resolve({
        message: { role: 'assistant', content: label, toolCalls: [] },
        stopReason: 'end_turn',
        provider: 'anthropic',
        model: label,
        usage: { inputTokens: 0, outputTokens: 0 },
      } satisfies LlmChatResult),
    ),
  });
  const failing = (error: Error): LlmProvider => ({
    label: 'groq',
    chat: vi.fn(() => Promise.reject(error)),
  });

  it('uses the primary when it answers', async () => {
    const backup = ok('backup');
    const result = await createFallbackProvider({ primary: ok('primary'), backup }).chat(
      request([]),
    );
    expect(result.message.content).toBe('primary');
    expect(backup.chat).not.toHaveBeenCalled();
  });

  it('sends the same request to the backup when the primary has a provider error', async () => {
    const backup = ok('backup');
    const onFallback = vi.fn();
    const req = request([{ role: 'user', content: 'hi' }]);
    const result = await createFallbackProvider({
      primary: failing(new LlmProviderError('groq', 'down', { status: 503 })),
      backup,
      onFallback,
    }).chat(req);
    expect(result.message.content).toBe('backup');
    expect(backup.chat).toHaveBeenCalledWith(req);
    expect(onFallback).toHaveBeenCalledOnce();
  });

  it('does not fall back on aborts or programming errors', async () => {
    const backup = ok('backup');
    const controller = new AbortController();
    controller.abort();
    await expect(
      createFallbackProvider({ primary: failing(new LlmProviderError('groq', 'x')), backup }).chat({
        ...request([]),
        signal: controller.signal,
      }),
    ).rejects.toThrow('x');
    await expect(
      createFallbackProvider({ primary: failing(new TypeError('bug')), backup }).chat(request([])),
    ).rejects.toThrow('bug');
    expect(backup.chat).not.toHaveBeenCalled();
  });
});

describe('createLlmProvider', () => {
  const groq = { apiKey: 'g', model: 'openai/gpt-oss-120b' };
  const anthropic = { apiKey: 'a', model: 'claude-haiku-5-5' };

  it('chains primary → backup when both keys are set', () => {
    expect(createLlmProvider({ primary: 'groq', groq, anthropic })?.label).toBe(
      'groq:openai/gpt-oss-120b→anthropic:claude-haiku-5-5',
    );
    expect(createLlmProvider({ primary: 'anthropic', groq, anthropic })?.label).toBe(
      'anthropic:claude-haiku-5-5→groq:openai/gpt-oss-120b',
    );
  });

  it('uses whichever single provider has a key, or none', () => {
    expect(createLlmProvider({ primary: 'groq', anthropic })?.label).toBe(
      'anthropic:claude-haiku-5-5',
    );
    expect(createLlmProvider({ primary: 'groq', groq })?.label).toBe('groq:openai/gpt-oss-120b');
    expect(createLlmProvider({ primary: 'groq' })).toBeNull();
  });
});

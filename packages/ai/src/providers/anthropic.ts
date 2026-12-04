import Anthropic from '@anthropic-ai/sdk';

import {
  DEFAULT_MAX_TOKENS,
  LlmProviderError,
  type LlmAssistantMessage,
  type LlmChatRequest,
  type LlmChatResult,
  type LlmMessage,
  type LlmProvider,
  type LlmStopReason,
  type LlmToolCall,
} from './types';

export type AnthropicEffort = 'low' | 'medium' | 'high';

export interface AnthropicProviderOptions {
  apiKey: string;
  /** e.g. `claude-haiku-5-5`. */
  model: string;
  /** Thinking depth. `low` suits short menu chat; Haiku 5.5 defaults to `medium` if unset. */
  effort?: AnthropicEffort;
  timeoutMs?: number;
  maxRetries?: number;
  /** Injected in tests. */
  client?: Pick<Anthropic, 'messages'>;
}

/**
 * Claude via the official SDK. Thinking stays on (adaptive, the default on current models) and is
 * steered by `effort`; no sampling parameters are sent (current models reject them).
 */
export function createAnthropicProvider(options: AnthropicProviderOptions): LlmProvider {
  const client =
    options.client ??
    new Anthropic({
      apiKey: options.apiKey,
      timeout: options.timeoutMs ?? 20_000,
      maxRetries: options.maxRetries ?? 1,
    });
  const model = options.model;

  return {
    label: `anthropic:${model}`,
    async chat(request: LlmChatRequest): Promise<LlmChatResult> {
      let response: Anthropic.Message;
      try {
        response = await client.messages.create(
          {
            model,
            max_tokens: request.maxTokens ?? DEFAULT_MAX_TOKENS,
            // System prompt and tool list are stable per conversation: cache the prefix.
            cache_control: { type: 'ephemeral' },
            system: request.system,
            messages: toAnthropicMessages(request.messages, model),
            tools: request.tools.map((tool) => ({
              name: tool.name,
              description: tool.description,
              input_schema: tool.inputSchema,
            })),
            ...(options.effort ? { output_config: { effort: options.effort } } : {}),
          },
          { signal: request.signal },
        );
      } catch (error) {
        throw toProviderError(error);
      }
      return fromAnthropicResponse(response, model);
    },
  };
}

/** Anthropic tool ids must match `^[a-zA-Z0-9_-]+$`; ids from another provider may not. */
export function toAnthropicToolId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function toAnthropicMessages(
  messages: LlmMessage[],
  model: string,
): Anthropic.MessageParam[] {
  const result: Anthropic.MessageParam[] = [];

  // Consecutive user/tool messages become one user turn: all tool results of a turn must
  // arrive together, before any new user text.
  const pushUserBlocks = (blocks: Anthropic.ContentBlockParam[]) => {
    const last = result.at(-1);
    if (last?.role === 'user' && Array.isArray(last.content)) {
      last.content.push(...blocks);
    } else {
      result.push({ role: 'user', content: blocks });
    }
  };

  for (const message of messages) {
    if (message.role === 'user') {
      pushUserBlocks([{ type: 'text', text: message.content }]);
    } else if (message.role === 'tool') {
      pushUserBlocks([
        {
          type: 'tool_result',
          tool_use_id: toAnthropicToolId(message.toolCallId),
          content: message.content,
          ...(message.isError ? { is_error: true } : {}),
        },
      ]);
    } else {
      const state = message.providerState;
      if (
        state?.provider === 'anthropic' &&
        state.model === model &&
        Array.isArray(state.content)
      ) {
        // Replay Claude's own blocks unchanged (thinking signatures must survive the round trip).
        // An empty turn (e.g. a refusal) is skipped: the API rejects empty assistant content.
        if (state.content.length > 0) {
          result.push({
            role: 'assistant',
            content: state.content as Anthropic.ContentBlockParam[],
          });
        }
        continue;
      }
      const blocks: Anthropic.ContentBlockParam[] = [];
      if (message.content.trim() !== '') blocks.push({ type: 'text', text: message.content });
      for (const call of message.toolCalls) {
        blocks.push({
          type: 'tool_use',
          id: toAnthropicToolId(call.id),
          name: call.name,
          input: call.input ?? {},
        });
      }
      if (blocks.length > 0) result.push({ role: 'assistant', content: blocks });
    }
  }
  return result;
}

export function fromAnthropicResponse(response: Anthropic.Message, model: string): LlmChatResult {
  const text: string[] = [];
  const toolCalls: LlmToolCall[] = [];
  for (const block of response.content) {
    if (block.type === 'text') text.push(block.text);
    else if (block.type === 'tool_use')
      toolCalls.push({ id: block.id, name: block.name, input: block.input });
  }

  const message: LlmAssistantMessage = {
    role: 'assistant',
    content: text.join(''),
    toolCalls,
    providerState: { provider: 'anthropic', model, content: response.content },
  };

  return {
    message,
    stopReason: toStopReason(response.stop_reason, toolCalls.length > 0),
    provider: 'anthropic',
    model: response.model,
    usage: {
      inputTokens:
        response.usage.input_tokens +
        (response.usage.cache_read_input_tokens ?? 0) +
        (response.usage.cache_creation_input_tokens ?? 0),
      outputTokens: response.usage.output_tokens,
    },
  };
}

function toStopReason(reason: Anthropic.StopReason | null, hasToolCalls: boolean): LlmStopReason {
  switch (reason) {
    case 'refusal':
      return 'refusal';
    case 'max_tokens':
    case 'model_context_window_exceeded':
      return 'max_tokens';
    case 'tool_use':
      return 'tool_use';
    default:
      return hasToolCalls ? 'tool_use' : 'end_turn';
  }
}

function toProviderError(error: unknown): unknown {
  // Our own abort (guest left, request timed out upstream) is not a provider failure.
  if (error instanceof Anthropic.APIUserAbortError) return error;
  if (error instanceof Anthropic.APIConnectionError) {
    return new LlmProviderError('anthropic', `Anthropic connection failed: ${error.message}`, {
      cause: error,
    });
  }
  if (error instanceof Anthropic.APIError) {
    return new LlmProviderError(
      'anthropic',
      `Anthropic API error ${error.status ?? ''}: ${error.message}`,
      {
        status: error.status,
        cause: error,
      },
    );
  }
  return error;
}

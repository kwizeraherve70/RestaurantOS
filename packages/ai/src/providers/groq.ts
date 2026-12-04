import Groq from 'groq-sdk';
import type {
  ChatCompletion,
  ChatCompletionMessageParam,
} from 'groq-sdk/resources/chat/completions';

import {
  DEFAULT_MAX_TOKENS,
  LlmProviderError,
  type LlmChatRequest,
  type LlmChatResult,
  type LlmMessage,
  type LlmProvider,
  type LlmToolCall,
} from './types';

export interface GroqProviderOptions {
  apiKey: string;
  /** A Groq model that supports tool use; see console.groq.com/docs/models. */
  model: string;
  timeoutMs?: number;
  maxRetries?: number;
  /** Injected in tests. */
  client?: Pick<Groq, 'chat'>;
}

/** Groq's OpenAI-style chat completions with function tools. */
export function createGroqProvider(options: GroqProviderOptions): LlmProvider {
  const client =
    options.client ??
    new Groq({
      apiKey: options.apiKey,
      timeout: options.timeoutMs ?? 15_000,
      maxRetries: options.maxRetries ?? 1,
    });
  const model = options.model;

  return {
    label: `groq:${model}`,
    async chat(request: LlmChatRequest): Promise<LlmChatResult> {
      let response: ChatCompletion;
      try {
        response = await client.chat.completions.create(
          {
            model,
            max_completion_tokens: request.maxTokens ?? DEFAULT_MAX_TOKENS,
            messages: toGroqMessages(request.system, request.messages),
            ...(request.tools.length > 0
              ? {
                  tool_choice: 'auto' as const,
                  tools: request.tools.map((tool) => ({
                    type: 'function' as const,
                    function: {
                      name: tool.name,
                      description: tool.description,
                      parameters: tool.inputSchema,
                    },
                  })),
                }
              : {}),
          },
          { signal: request.signal },
        );
      } catch (error) {
        throw toProviderError(error);
      }
      return fromGroqResponse(response, model);
    },
  };
}

export function toGroqMessages(
  system: string,
  messages: LlmMessage[],
): ChatCompletionMessageParam[] {
  const result: ChatCompletionMessageParam[] = [{ role: 'system', content: system }];
  for (const message of messages) {
    if (message.role === 'user') {
      result.push({ role: 'user', content: message.content });
    } else if (message.role === 'tool') {
      result.push({
        role: 'tool',
        tool_call_id: message.toolCallId,
        content: message.isError ? `ERROR: ${message.content}` : message.content,
      });
    } else if (message.content !== '' || message.toolCalls.length > 0) {
      result.push({
        role: 'assistant',
        content: message.content === '' ? null : message.content,
        ...(message.toolCalls.length > 0
          ? {
              tool_calls: message.toolCalls.map((call) => ({
                id: call.id,
                type: 'function' as const,
                function: { name: call.name, arguments: JSON.stringify(call.input ?? {}) },
              })),
            }
          : {}),
      });
    }
  }
  return result;
}

export function fromGroqResponse(response: ChatCompletion, model: string): LlmChatResult {
  const choice = response.choices[0];
  if (!choice) throw new LlmProviderError('groq', 'Groq returned no choices');

  const toolCalls: LlmToolCall[] = (choice.message.tool_calls ?? []).map((call) => {
    let input: unknown;
    try {
      input = JSON.parse(call.function.arguments || '{}');
    } catch (error) {
      // Treated as a provider failure so the backup provider can take the turn.
      throw new LlmProviderError(
        'groq',
        `Groq returned invalid JSON for tool ${call.function.name}`,
        {
          cause: error,
        },
      );
    }
    return { id: call.id, name: call.function.name, input };
  });

  return {
    message: { role: 'assistant', content: choice.message.content ?? '', toolCalls },
    stopReason:
      choice.finish_reason === 'length'
        ? 'max_tokens'
        : toolCalls.length > 0
          ? 'tool_use'
          : 'end_turn',
    provider: 'groq',
    model: response.model || model,
    usage: {
      inputTokens: response.usage?.prompt_tokens ?? 0,
      outputTokens: response.usage?.completion_tokens ?? 0,
    },
  };
}

function toProviderError(error: unknown): unknown {
  if (error instanceof Groq.APIUserAbortError) return error;
  if (error instanceof Groq.APIConnectionError) {
    return new LlmProviderError('groq', `Groq connection failed: ${error.message}`, {
      cause: error,
    });
  }
  if (error instanceof Groq.APIError) {
    // Includes 400 `tool_use_failed`, when the model produced a malformed tool call.
    return new LlmProviderError('groq', `Groq API error ${error.status ?? ''}: ${error.message}`, {
      status: error.status,
      cause: error,
    });
  }
  return error;
}

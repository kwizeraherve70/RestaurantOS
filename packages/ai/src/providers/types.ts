/**
 * Provider-neutral chat types. The agent only speaks these; each adapter in this folder
 * translates them to its SDK. No provider SDK is imported outside `providers/`.
 */

export type LlmProviderName = 'groq' | 'anthropic';

/** A tool the model may call. `inputSchema` is a JSON Schema object (from zod via `z.toJSONSchema`). */
export interface LlmToolDefinition {
  name: string;
  description: string;
  inputSchema: { type: 'object'; [key: string]: unknown };
}

export interface LlmToolCall {
  id: string;
  name: string;
  /** Parsed JSON arguments; validate with the tool's zod schema before use. */
  input: unknown;
}

/**
 * The provider's own copy of an assistant turn. Anthropic needs its content blocks
 * (thinking blocks with signatures included) sent back unchanged with tool results, so the
 * adapter that produced a turn replays this instead of rebuilding it. Other adapters ignore it.
 */
export interface LlmProviderState {
  provider: LlmProviderName;
  model: string;
  content: unknown;
}

export interface LlmUserMessage {
  role: 'user';
  content: string;
}

export interface LlmAssistantMessage {
  role: 'assistant';
  /** Visible reply text; empty when the turn only calls tools. */
  content: string;
  toolCalls: LlmToolCall[];
  providerState?: LlmProviderState;
}

export interface LlmToolResultMessage {
  role: 'tool';
  toolCallId: string;
  toolName: string;
  /** JSON-encoded tool output (or an error description when `isError`). */
  content: string;
  isError?: boolean;
}

export type LlmMessage = LlmUserMessage | LlmAssistantMessage | LlmToolResultMessage;

export interface LlmChatRequest {
  system: string;
  /** Append-only history: never edit earlier turns (Claude invalidates thinking blocks if you do). */
  messages: LlmMessage[];
  tools: LlmToolDefinition[];
  maxTokens?: number;
  signal?: AbortSignal;
}

/** `refusal`: the provider's safety system declined; the agent should hand off to a waiter. */
export type LlmStopReason = 'end_turn' | 'tool_use' | 'max_tokens' | 'refusal';

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface LlmChatResult {
  message: LlmAssistantMessage;
  stopReason: LlmStopReason;
  provider: LlmProviderName;
  model: string;
  usage: LlmUsage;
}

export interface LlmProvider {
  /** For logs, e.g. `groq:openai/gpt-oss-120b` or `groq→anthropic`. */
  readonly label: string;
  chat(request: LlmChatRequest): Promise<LlmChatResult>;
}

/** Any failure to get a usable answer from a provider (network, 4xx/5xx, malformed tool call). */
export class LlmProviderError extends Error {
  readonly provider: LlmProviderName;
  /** HTTP status when the provider answered with one. */
  readonly status: number | undefined;

  constructor(
    provider: LlmProviderName,
    message: string,
    options?: { status?: number; cause?: unknown },
  ) {
    super(message, { cause: options?.cause });
    this.name = 'LlmProviderError';
    this.provider = provider;
    this.status = options?.status;
  }
}

export const DEFAULT_MAX_TOKENS = 4096;

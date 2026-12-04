import { z } from 'zod';

import {
  buildAssistantSystemPrompt,
  createAssistantTools,
  CURRENT_PROMPT_VERSION,
  DEFAULT_MAX_MODEL_CALLS,
  replyLocale,
  runAssistantTurn,
} from '@resto/ai';
import type { LlmMessage, LlmProvider, LlmProviderName, TurnMessage } from '@resto/ai';
import { API_ERROR_CODES, cartProposalSchema, LOCALES } from '@resto/shared';
import type {
  AiChatMessage,
  AiConfig,
  AiConfigResponse,
  AiConversationDetail,
  AiConversationListResponse,
  AiLogMessage,
  GuestChatInput,
  GuestChatResponse,
  GuestChatState,
  GuestSessionResponse,
  UpdateAiConfigInput,
} from '@resto/shared';

import { AppError } from '@/lib/app-error';
import type { Logger } from '@/lib/logger';
import type { MenuService } from '@/modules/menu/menu.service';
import type { RestaurantService } from '@/modules/restaurant/restaurant.service';
import type { ServiceService } from '@/modules/service/service.service';

import type {
  AiConfigRecord,
  AiConversationRecord,
  AiRepository,
  NewAiMessage,
  StoredAiMessage,
} from './ai.repository';

export interface AiServiceOptions {
  repository: AiRepository;
  /** Null when no LLM key is configured: the assistant is then off. */
  provider: LlmProvider | null;
  /** Providers with keys, in the order they are tried (for the admin screen). */
  providerOrder: LlmProviderName[];
  menu: Pick<MenuService, 'getMenu'>;
  pricing: Pick<RestaurantService, 'getPricingSettings'>;
  handoff: Pick<ServiceService, 'raiseAiHandoff'>;
  restaurant: {
    name: string;
    currency: string;
    /** Installation-level feature flag. */ featureEnabled: boolean;
  };
  logger: Logger;
  maxModelCalls?: number;
  /** Whole-turn budget, all model calls and fallbacks included. */
  turnTimeoutMs?: number;
}

export interface AiService {
  getGuestChat(guest: GuestSessionResponse): Promise<GuestChatState>;
  chat(guest: GuestSessionResponse, input: GuestChatInput): Promise<GuestChatResponse>;
  getConfig(): Promise<AiConfigResponse>;
  updateConfig(input: UpdateAiConfigInput): Promise<AiConfigResponse>;
  listConversations(query: { limit: number; before?: Date }): Promise<AiConversationListResponse>;
  getConversation(id: string): Promise<AiConversationDetail>;
}

// What we keep in `AiMessage.toolPayload` to rebuild the history for the next turn.
const assistantPayloadSchema = z.object({
  toolCalls: z
    .array(z.object({ id: z.string(), name: z.string(), input: z.unknown() }))
    .default([]),
  providerState: z
    .object({ provider: z.enum(['groq', 'anthropic']), model: z.string(), content: z.unknown() })
    .optional(),
  proposals: z.array(cartProposalSchema).default([]),
});

const toolPayloadSchema = z.object({ toolCallId: z.string(), isError: z.boolean().optional() });

function assistantPayload(message: StoredAiMessage) {
  const parsed = assistantPayloadSchema.safeParse(message.toolPayload ?? {});
  return parsed.success ? parsed.data : { toolCalls: [], proposals: [] };
}

/** Stored rows → the provider-neutral history the agent continues from. */
function toHistory(messages: StoredAiMessage[]): LlmMessage[] {
  return messages.flatMap((message): LlmMessage[] => {
    if (message.role === 'USER') return [{ role: 'user', content: message.content }];
    if (message.role === 'ASSISTANT') {
      const payload = assistantPayload(message);
      return [
        {
          role: 'assistant',
          content: message.content,
          toolCalls: payload.toolCalls,
          ...(payload.providerState ? { providerState: payload.providerState } : {}),
        },
      ];
    }
    if (message.role === 'TOOL') {
      const payload = toolPayloadSchema.safeParse(message.toolPayload);
      if (!payload.success) return [];
      return [
        {
          role: 'tool',
          toolCallId: payload.data.toolCallId,
          toolName: message.toolName ?? '',
          content: message.content,
          ...(payload.data.isError ? { isError: true } : {}),
        },
      ];
    }
    return [];
  });
}

/** A reply the guest sees: user messages, and assistant messages that end a turn. */
function isGuestVisible(message: StoredAiMessage): boolean {
  if (message.role === 'USER') return true;
  return (
    message.role === 'ASSISTANT' &&
    message.content.trim() !== '' &&
    assistantPayload(message).toolCalls.length === 0
  );
}

function toChatMessage(message: StoredAiMessage): AiChatMessage {
  return {
    id: message.id,
    role: message.role === 'USER' ? 'user' : 'assistant',
    content: message.content,
    proposals: message.role === 'ASSISTANT' ? assistantPayload(message).proposals : [],
    createdAt: message.createdAt.toISOString(),
  };
}

function toLogMessage(message: StoredAiMessage): AiLogMessage {
  const payload = message.role === 'ASSISTANT' ? assistantPayload(message) : null;
  const tool = message.role === 'TOOL' ? toolPayloadSchema.safeParse(message.toolPayload) : null;
  return {
    id: message.id,
    role: message.role === 'USER' ? 'user' : message.role === 'TOOL' ? 'tool' : 'assistant',
    content: message.content,
    toolName: message.toolName,
    toolCalls: payload?.toolCalls.map(({ name, input }) => ({ name, input })) ?? [],
    proposals: payload?.proposals ?? [],
    isError: tool?.success ? Boolean(tool.data.isError) : false,
    flags: message.flags,
    provider: message.provider,
    model: message.model,
    inputTokens: message.inputTokens,
    outputTokens: message.outputTokens,
    createdAt: message.createdAt.toISOString(),
  };
}

/** A turn's messages → rows; the turn's proposals go on its final reply. */
function toRows(
  produced: TurnMessage[],
  proposals: GuestChatResponse['messages'][number]['proposals'],
): NewAiMessage[] {
  const lastIndex = produced.length - 1;
  return produced.map((entry, index): NewAiMessage => {
    const { message, call, flags } = entry;
    const base = {
      toolName: null,
      toolPayload: null,
      provider: call?.provider ?? null,
      model: call?.model ?? null,
      inputTokens: call?.usage.inputTokens ?? null,
      outputTokens: call?.usage.outputTokens ?? null,
      flags,
    };
    if (message.role === 'user') return { ...base, role: 'USER', content: message.content };
    if (message.role === 'tool') {
      return {
        ...base,
        role: 'TOOL',
        content: message.content,
        toolName: message.toolName,
        toolPayload: {
          toolCallId: message.toolCallId,
          ...(message.isError ? { isError: true } : {}),
        },
      };
    }
    return {
      ...base,
      role: 'ASSISTANT',
      content: message.content,
      toolPayload: {
        toolCalls: message.toolCalls,
        ...(message.providerState ? { providerState: message.providerState } : {}),
        ...(index === lastIndex && proposals.length > 0 ? { proposals } : {}),
      },
    };
  });
}

function toConfigDto(record: AiConfigRecord): AiConfig {
  return {
    enabled: record.enabled,
    persona: record.persona,
    tone: record.tone,
    languages: record.languages.length > 0 ? record.languages : ['en'],
    upsellRules: record.upsellRules,
    featuredItemIds: record.featuredItemIds,
    forbiddenTopics: record.forbiddenTopics,
    maxMessagesPerSession: record.maxMessagesPerSession,
    updatedAt: record.updatedAt.toISOString(),
  };
}

function unavailable(message: string): AppError {
  return new AppError(API_ERROR_CODES.aiUnavailable, 503, message);
}

export function createAiService(options: AiServiceOptions): AiService {
  const { repository, provider, menu, pricing, handoff, restaurant, logger } = options;
  const maxModelCalls = options.maxModelCalls ?? DEFAULT_MAX_MODEL_CALLS;
  const turnTimeoutMs = options.turnTimeoutMs ?? 45_000;
  /** Sessions with a turn in progress: one API process per instance, so memory is enough. */
  const busy = new Set<string>();

  const isOn = (config: AiConfigRecord) =>
    restaurant.featureEnabled && config.enabled && provider !== null;

  async function conversationFor(
    guest: GuestSessionResponse,
    config: AiConfigRecord,
    input: GuestChatInput,
  ): Promise<AiConversationRecord> {
    const existing = await repository.findLatestConversation(guest.session.id);
    if (existing) return existing;
    return repository.createConversation({
      tableSessionId: guest.session.id,
      locale: input.locale,
      promptVersion: CURRENT_PROMPT_VERSION,
      // Frozen for the conversation: admin edits apply to new conversations, and the prefix
      // stays identical turn to turn (prompt caching; Claude's thinking-block checks).
      systemPrompt: buildAssistantSystemPrompt({
        restaurantName: restaurant.name,
        persona: config.persona,
        tone: config.tone,
        languages: config.languages.length > 0 ? config.languages : ['en'],
        guestLocale: input.locale,
        currency: restaurant.currency,
        upsellRules: config.upsellRules,
        forbiddenTopics: config.forbiddenTopics,
      }),
    });
  }

  return {
    async getGuestChat(guest) {
      const config = await repository.getConfig();
      const [conversation, used] = await Promise.all([
        repository.findLatestConversation(guest.session.id),
        repository.countUserMessages(guest.session.id),
      ]);
      const messages = conversation ? await repository.listMessages(conversation.id) : [];
      return {
        enabled: isOn(config),
        conversationId: conversation?.id ?? null,
        messages: messages.filter(isGuestVisible).map(toChatMessage),
        remainingMessages: Math.max(0, config.maxMessagesPerSession - used),
      };
    },

    async chat(guest, input) {
      const config = await repository.getConfig();
      if (!isOn(config) || !provider) throw unavailable('The assistant is not available');

      const sessionId = guest.session.id;
      if (busy.has(sessionId)) {
        throw new AppError(API_ERROR_CODES.aiBusy, 409, 'Still answering your previous message');
      }
      busy.add(sessionId);
      try {
        const used = await repository.countUserMessages(sessionId);
        if (used >= config.maxMessagesPerSession) {
          throw new AppError(
            API_ERROR_CODES.aiLimitReached,
            429,
            'This table has used all its assistant messages',
          );
        }

        const conversation = await conversationFor(guest, config, input);
        const [stored, menuView, pricingSettings] = await Promise.all([
          repository.listMessages(conversation.id),
          menu.getMenu('customer'),
          pricing.getPricingSettings(),
        ]);
        const languages = config.languages.length > 0 ? config.languages : (['en'] as const);
        const toolset = createAssistantTools({
          locale: input.locale,
          menu: menuView,
          pricing: pricingSettings,
          cart: input.cart,
          featuredItemIds: config.featuredItemIds,
          requestWaiter: (reason) => handoff.raiseAiHandoff(guest, reason),
        });

        let result;
        try {
          result = await runAssistantTurn({
            provider,
            system: conversation.systemPrompt ?? '',
            history: toHistory(stored),
            userMessage: input.message,
            toolset,
            currency: restaurant.currency,
            replyLocale: replyLocale(input.locale, languages),
            maxModelCalls,
            signal: AbortSignal.timeout(turnTimeoutMs),
          });
        } catch (error) {
          // Nothing is stored: the guest can resend, and the message does not count.
          logger.error({ err: error, conversationId: conversation.id }, 'AI turn failed');
          throw unavailable('The assistant could not answer right now');
        }

        const rows = await repository.appendMessages(
          conversation.id,
          toRows(result.newMessages, result.proposals),
        );
        const flagged = rows.flatMap((row) => row.flags);
        if (flagged.length > 0) {
          logger.warn({ conversationId: conversation.id, flags: flagged }, 'AI reply flagged');
        }

        return {
          conversationId: conversation.id,
          messages: [rows[0]!, rows.at(-1)!].map(toChatMessage),
          handoff: result.handoff?.request ?? null,
          remainingMessages: Math.max(0, config.maxMessagesPerSession - used - 1),
        };
      } finally {
        busy.delete(sessionId);
      }
    },

    async getConfig() {
      return {
        config: toConfigDto(await repository.getConfig()),
        providers: options.providerOrder,
      };
    },

    async updateConfig(input) {
      if (input.languages && input.languages.some((value) => !LOCALES.includes(value))) {
        throw new AppError(API_ERROR_CODES.validation, 400, 'Unknown language');
      }
      if (input.featuredItemIds) {
        const { categories } = await menu.getMenu('manage');
        const known = new Set(
          categories.flatMap((category) => category.items.map((item) => item.id)),
        );
        const missing = input.featuredItemIds.filter((id) => !known.has(id));
        if (missing.length > 0) {
          throw new AppError(API_ERROR_CODES.validation, 400, 'Unknown featured dish', { missing });
        }
      }
      return {
        config: toConfigDto(await repository.updateConfig(input)),
        providers: options.providerOrder,
      };
    },

    async listConversations(query) {
      return { conversations: await repository.listConversations(query) };
    },

    async getConversation(id) {
      const found = await repository.findConversation(id);
      if (!found) throw AppError.notFound('Conversation not found');
      const messages = await repository.listMessages(id);
      return {
        ...found.summary,
        promptVersion: found.conversation.promptVersion,
        messages: messages.map(toLogMessage),
      };
    },
  };
}

import { z } from 'zod';

import { LOCALES } from '../enums/locale';
import { MAX_ORDER_LINES, orderLineInputSchema } from './orders';
import { assistanceRequestSchema } from './service';

export const LLM_PROVIDER_NAMES = ['groq', 'anthropic'] as const;
export type LlmProviderNameValue = (typeof LLM_PROVIDER_NAMES)[number];

export const AI_MESSAGE_MAX_LENGTH = 500;
export const AI_MAX_MESSAGES_PER_SESSION_LIMIT = 200;

// ─── Cart proposals ───────────────────────────────────────────────────────

/** A line of the guest's cart as the chat sees it (`key` is the web cart's local line id). */
export const aiCartLineSchema = orderLineInputSchema.extend({
  key: z.string().trim().min(1).max(64),
});

export type AiCartLine = z.infer<typeof aiCartLineSchema>;

/**
 * A cart change the assistant suggests. Nothing changes until the guest confirms it in the UI;
 * the web cart then applies it like a manual add/remove.
 */
export const cartProposalSchema = z.discriminatedUnion('action', [
  z.object({
    id: z.string(),
    action: z.literal('add'),
    line: orderLineInputSchema,
    itemName: z.string(),
    optionNames: z.array(z.string()),
    /** Item price + chosen option deltas, at proposal time (the cart re-prices from the menu). */
    unitPrice: z.number().int(),
  }),
  z.object({
    id: z.string(),
    action: z.literal('remove'),
    lineKey: z.string(),
    itemName: z.string(),
    /** How many to take off; the whole line when it is >= the line's quantity. */
    quantity: z.number().int().min(1),
  }),
]);

export type CartProposal = z.infer<typeof cartProposalSchema>;

// ─── Guest chat ───────────────────────────────────────────────────────────

export const aiChatMessageSchema = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  proposals: z.array(cartProposalSchema),
  createdAt: z.string(),
});

export type AiChatMessage = z.infer<typeof aiChatMessageSchema>;

export const guestChatStateSchema = z.object({
  /** False when switched off in the admin screen or when no LLM key is configured. */
  enabled: z.boolean(),
  conversationId: z.string().nullable(),
  messages: z.array(aiChatMessageSchema),
  remainingMessages: z.number().int().min(0),
});

export type GuestChatState = z.infer<typeof guestChatStateSchema>;

export const guestChatInputSchema = z.object({
  message: z.string().trim().min(1).max(AI_MESSAGE_MAX_LENGTH),
  locale: z.enum(LOCALES),
  cart: z.array(aiCartLineSchema).max(MAX_ORDER_LINES).default([]),
});

export type GuestChatInput = z.infer<typeof guestChatInputSchema>;

export const guestChatResponseSchema = z.object({
  conversationId: z.string(),
  /** The guest's message and the assistant's reply, as stored. */
  messages: z.array(aiChatMessageSchema),
  /** Set when the assistant called a waiter during this turn. */
  handoff: assistanceRequestSchema.nullable(),
  remainingMessages: z.number().int().min(0),
});

export type GuestChatResponse = z.infer<typeof guestChatResponseSchema>;

// ─── Admin: configuration ─────────────────────────────────────────────────

const shortText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value.length > 0 ? value : null))
    .nullable();

export const aiConfigSchema = z.object({
  enabled: z.boolean(),
  /** Who the assistant is, e.g. "Ama, the host of Demo Bistro". */
  persona: z.string().nullable(),
  /** e.g. "warm and brief". */
  tone: z.string().nullable(),
  /** Languages the assistant may answer in; others fall back to the first. */
  languages: z.array(z.enum(LOCALES)).min(1),
  /** Free-text upsell guidance, e.g. "suggest a drink with mains". */
  upsellRules: z.string().nullable(),
  featuredItemIds: z.array(z.string()),
  forbiddenTopics: z.array(z.string()),
  maxMessagesPerSession: z.number().int().min(1).max(AI_MAX_MESSAGES_PER_SESSION_LIMIT),
  updatedAt: z.string(),
});

export type AiConfig = z.infer<typeof aiConfigSchema>;

export const aiConfigResponseSchema = z.object({
  config: aiConfigSchema,
  /** Which providers have keys on this instance, in the order they are tried. */
  providers: z.array(z.enum(LLM_PROVIDER_NAMES)),
});

export type AiConfigResponse = z.infer<typeof aiConfigResponseSchema>;

export const updateAiConfigInputSchema = z.object({
  enabled: z.boolean().optional(),
  persona: shortText(200).optional(),
  tone: shortText(200).optional(),
  languages: z
    .array(z.enum(LOCALES))
    .min(1)
    .transform((values) => [...new Set(values)])
    .optional(),
  upsellRules: shortText(1000).optional(),
  featuredItemIds: z
    .array(z.string().trim().min(1).max(64))
    .max(20)
    .transform((values) => [...new Set(values)])
    .optional(),
  forbiddenTopics: z
    .array(z.string().trim().min(1).max(100))
    .max(20)
    .transform((values) => [...new Set(values)])
    .optional(),
  maxMessagesPerSession: z.number().int().min(1).max(AI_MAX_MESSAGES_PER_SESSION_LIMIT).optional(),
});

export type UpdateAiConfigInput = z.infer<typeof updateAiConfigInputSchema>;

// ─── Admin: conversation review ───────────────────────────────────────────

export const AI_LOG_ROLES = ['user', 'assistant', 'tool'] as const;

export const aiConversationSummarySchema = z.object({
  id: z.string(),
  table: z.object({ id: z.string(), label: z.string() }).nullable(),
  locale: z.string(),
  userMessages: z.number().int(),
  /** Replies with a warning (e.g. a price no tool returned) — worth a look. */
  flaggedMessages: z.number().int(),
  handoffs: z.number().int(),
  orderId: z.string().nullable(),
  createdAt: z.string(),
  lastMessageAt: z.string(),
});

export type AiConversationSummary = z.infer<typeof aiConversationSummarySchema>;

export const aiConversationListResponseSchema = z.object({
  conversations: z.array(aiConversationSummarySchema),
});

export type AiConversationListResponse = z.infer<typeof aiConversationListResponseSchema>;

export const aiLogMessageSchema = z.object({
  id: z.string(),
  role: z.enum(AI_LOG_ROLES),
  content: z.string(),
  toolName: z.string().nullable(),
  /** Tool calls the assistant made in this message: name + arguments. */
  toolCalls: z.array(z.object({ name: z.string(), input: z.unknown() })),
  proposals: z.array(cartProposalSchema),
  isError: z.boolean(),
  /** Grounding warnings and fallback notes, e.g. `price_not_from_tools:4500`. */
  flags: z.array(z.string()),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  inputTokens: z.number().int().nullable(),
  outputTokens: z.number().int().nullable(),
  createdAt: z.string(),
});

export type AiLogMessage = z.infer<typeof aiLogMessageSchema>;

export const aiConversationDetailSchema = aiConversationSummarySchema.extend({
  promptVersion: z.string().nullable(),
  messages: z.array(aiLogMessageSchema),
});

export type AiConversationDetail = z.infer<typeof aiConversationDetailSchema>;

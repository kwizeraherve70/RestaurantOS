import { Prisma } from '@resto/db';
import type { PrismaClient } from '@resto/db';
import type { AiConversationSummary, Locale } from '@resto/shared';

export type AiMessageRoleValue = 'SYSTEM' | 'USER' | 'ASSISTANT' | 'TOOL';

export interface AiConfigRecord {
  enabled: boolean;
  persona: string | null;
  tone: string | null;
  languages: Locale[];
  upsellRules: string | null;
  featuredItemIds: string[];
  forbiddenTopics: string[];
  maxMessagesPerSession: number;
  updatedAt: Date;
}

export type AiConfigUpdate = Partial<Omit<AiConfigRecord, 'updatedAt'>>;

export interface AiConversationRecord {
  id: string;
  tableSessionId: string | null;
  locale: string;
  promptVersion: string | null;
  systemPrompt: string | null;
}

export interface StoredAiMessage {
  id: string;
  role: AiMessageRoleValue;
  content: string;
  toolName: string | null;
  toolPayload: unknown;
  provider: string | null;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  flags: string[];
  createdAt: Date;
}

export type NewAiMessage = Omit<StoredAiMessage, 'id' | 'createdAt'>;

export interface ConversationListQuery {
  limit: number;
  /** Only conversations last active before this time (paging). */
  before?: Date;
}

export interface AiRepository {
  /** The instance's single config row, created with defaults if provisioning did not. */
  getConfig(): Promise<AiConfigRecord>;
  updateConfig(update: AiConfigUpdate): Promise<AiConfigRecord>;
  findLatestConversation(tableSessionId: string): Promise<AiConversationRecord | null>;
  createConversation(data: Omit<AiConversationRecord, 'id'>): Promise<AiConversationRecord>;
  listMessages(conversationId: string): Promise<StoredAiMessage[]>;
  /** Appends in order (timestamps strictly increase) and marks the conversation active. */
  appendMessages(conversationId: string, messages: NewAiMessage[]): Promise<StoredAiMessage[]>;
  /** Guest messages sent from this table session, across its conversations. */
  countUserMessages(tableSessionId: string): Promise<number>;
  listConversations(query: ConversationListQuery): Promise<AiConversationSummary[]>;
  findConversation(
    id: string,
  ): Promise<{ summary: AiConversationSummary; conversation: AiConversationRecord } | null>;
}

const LOCALE_VALUES: readonly string[] = ['en', 'rw', 'fr'];

function toConfig(row: Prisma.AiConfigGetPayload<object>): AiConfigRecord {
  return {
    enabled: row.enabled,
    persona: row.persona,
    tone: row.tone,
    languages: row.languages.filter((value): value is Locale => LOCALE_VALUES.includes(value)),
    // Stored as a JSON string value; anything else (older shapes) reads as "no rules".
    upsellRules: typeof row.upsellRules === 'string' ? row.upsellRules : null,
    featuredItemIds: row.featuredItemIds,
    forbiddenTopics: row.forbiddenTopics,
    maxMessagesPerSession: row.maxMessagesPerSession,
    updatedAt: row.updatedAt,
  };
}

function toMessage(row: Prisma.AiMessageGetPayload<object>): StoredAiMessage {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    toolName: row.toolName,
    toolPayload: row.toolPayload,
    provider: row.provider,
    model: row.model,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    flags: row.flags,
    createdAt: row.createdAt,
  };
}

const conversationSelect = {
  id: true,
  tableSessionId: true,
  locale: true,
  promptVersion: true,
  systemPrompt: true,
  orderId: true,
  createdAt: true,
  updatedAt: true,
  tableSession: { select: { table: { select: { id: true, label: true } } } },
  _count: {
    select: {
      messages: true,
    },
  },
} as const satisfies Prisma.AiConversationSelect;

export function createAiRepository(prisma: PrismaClient): AiRepository {
  async function ensureConfig() {
    const existing = await prisma.aiConfig.findFirst({ orderBy: { createdAt: 'asc' } });
    return existing ?? prisma.aiConfig.create({ data: {} });
  }

  /** Per-conversation counts for the review list, in one grouped query per kind. */
  async function summaries(
    rows: Prisma.AiConversationGetPayload<{ select: typeof conversationSelect }>[],
  ): Promise<AiConversationSummary[]> {
    const ids = rows.map((row) => row.id);
    if (ids.length === 0) return [];
    const [users, flagged, handoffs] = await Promise.all([
      prisma.aiMessage.groupBy({
        by: ['conversationId'],
        where: { conversationId: { in: ids }, role: 'USER' },
        _count: { _all: true },
      }),
      prisma.aiMessage.groupBy({
        by: ['conversationId'],
        where: { conversationId: { in: ids }, NOT: { flags: { isEmpty: true } } },
        _count: { _all: true },
      }),
      prisma.aiMessage.groupBy({
        by: ['conversationId'],
        where: { conversationId: { in: ids }, role: 'TOOL', toolName: 'requestWaiter' },
        _count: { _all: true },
      }),
    ]);
    const count = (groups: { conversationId: string; _count: { _all: number } }[], id: string) =>
      groups.find((group) => group.conversationId === id)?._count._all ?? 0;

    return rows.map((row) => ({
      id: row.id,
      table: row.tableSession?.table ?? null,
      locale: row.locale,
      userMessages: count(users, row.id),
      flaggedMessages: count(flagged, row.id),
      handoffs: count(handoffs, row.id),
      orderId: row.orderId,
      createdAt: row.createdAt.toISOString(),
      lastMessageAt: row.updatedAt.toISOString(),
    }));
  }

  return {
    async getConfig() {
      return toConfig(await ensureConfig());
    },

    async updateConfig(update) {
      const row = await ensureConfig();
      const { upsellRules, ...rest } = update;
      return toConfig(
        await prisma.aiConfig.update({
          where: { id: row.id },
          data: {
            ...rest,
            ...(upsellRules !== undefined
              ? { upsellRules: upsellRules === null ? Prisma.DbNull : upsellRules }
              : {}),
          },
        }),
      );
    },

    async findLatestConversation(tableSessionId) {
      return prisma.aiConversation.findFirst({
        where: { tableSessionId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          tableSessionId: true,
          locale: true,
          promptVersion: true,
          systemPrompt: true,
        },
      });
    },

    async createConversation(data) {
      return prisma.aiConversation.create({
        data,
        select: {
          id: true,
          tableSessionId: true,
          locale: true,
          promptVersion: true,
          systemPrompt: true,
        },
      });
    },

    async listMessages(conversationId) {
      const rows = await prisma.aiMessage.findMany({
        where: { conversationId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return rows.map(toMessage);
    },

    async appendMessages(conversationId, messages) {
      return prisma.$transaction(async (tx) => {
        const last = await tx.aiMessage.findFirst({
          where: { conversationId },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true },
        });
        // Strictly increasing timestamps keep the order exact even within one millisecond.
        let at = Math.max(Date.now(), (last?.createdAt.getTime() ?? 0) + 1);
        const created: StoredAiMessage[] = [];
        for (const message of messages) {
          const row = await tx.aiMessage.create({
            data: {
              conversationId,
              role: message.role,
              content: message.content,
              toolName: message.toolName,
              toolPayload:
                message.toolPayload === null || message.toolPayload === undefined
                  ? Prisma.DbNull
                  : (message.toolPayload as Prisma.InputJsonValue),
              provider: message.provider,
              model: message.model,
              inputTokens: message.inputTokens,
              outputTokens: message.outputTokens,
              flags: message.flags,
              createdAt: new Date(at),
            },
          });
          at += 1;
          created.push(toMessage(row));
        }
        await tx.aiConversation.update({
          where: { id: conversationId },
          data: { updatedAt: new Date(at) },
        });
        return created;
      });
    },

    countUserMessages(tableSessionId) {
      return prisma.aiMessage.count({
        where: { role: 'USER', conversation: { tableSessionId } },
      });
    },

    async listConversations({ limit, before }) {
      const rows = await prisma.aiConversation.findMany({
        where: before ? { updatedAt: { lt: before } } : {},
        orderBy: { updatedAt: 'desc' },
        take: limit,
        select: conversationSelect,
      });
      return summaries(rows);
    },

    async findConversation(id) {
      const row = await prisma.aiConversation.findUnique({
        where: { id },
        select: conversationSelect,
      });
      if (!row) return null;
      const [summary] = await summaries([row]);
      return {
        summary: summary!,
        conversation: {
          id: row.id,
          tableSessionId: row.tableSessionId,
          locale: row.locale,
          promptVersion: row.promptVersion,
          systemPrompt: row.systemPrompt,
        },
      };
    },
  };
}

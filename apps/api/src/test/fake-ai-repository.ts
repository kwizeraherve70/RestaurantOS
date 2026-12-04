import type { AiConversationSummary } from '@resto/shared';

import type {
  AiConfigRecord,
  AiConversationRecord,
  AiRepository,
  StoredAiMessage,
} from '@/modules/ai/ai.repository';

export interface FakeAiState {
  config: AiConfigRecord;
  conversations: Map<string, AiConversationRecord & { createdAt: Date; updatedAt: Date }>;
  messages: Map<string, StoredAiMessage[]>;
}

/** In-memory `AiRepository`; table labels come from the fake tables state. */
export function createFakeAiRepository(links: {
  tableOfSession(sessionId: string): { id: string; label: string } | null;
}) {
  const state: FakeAiState = {
    config: {
      enabled: true,
      persona: null,
      tone: null,
      languages: ['en', 'rw', 'fr'],
      upsellRules: null,
      featuredItemIds: [],
      forbiddenTopics: [],
      maxMessagesPerSession: 30,
      updatedAt: new Date('2026-12-04T09:00:00Z'),
    },
    conversations: new Map(),
    messages: new Map(),
  };
  let counter = 0;
  let clock = Date.parse('2026-12-04T10:00:00Z');
  const tick = () => new Date((clock += 1000));

  function summary(id: string): AiConversationSummary {
    const conversation = state.conversations.get(id)!;
    const messages = state.messages.get(id) ?? [];
    return {
      id,
      table: conversation.tableSessionId ? links.tableOfSession(conversation.tableSessionId) : null,
      locale: conversation.locale,
      userMessages: messages.filter((message) => message.role === 'USER').length,
      flaggedMessages: messages.filter((message) => message.flags.length > 0).length,
      handoffs: messages.filter(
        (message) => message.role === 'TOOL' && message.toolName === 'requestWaiter',
      ).length,
      orderId: null,
      createdAt: conversation.createdAt.toISOString(),
      lastMessageAt: conversation.updatedAt.toISOString(),
    };
  }

  const repository: AiRepository = {
    getConfig: async () => structuredClone(state.config),
    async updateConfig(update) {
      state.config = { ...state.config, ...update, updatedAt: tick() };
      return structuredClone(state.config);
    },
    async findLatestConversation(tableSessionId) {
      const found = [...state.conversations.values()]
        .filter((conversation) => conversation.tableSessionId === tableSessionId)
        .at(-1);
      if (!found) return null;
      const { createdAt: _c, updatedAt: _u, ...record } = found;
      return record;
    },
    async createConversation(data) {
      const id = `conv_${++counter}`;
      const at = tick();
      state.conversations.set(id, { id, ...data, createdAt: at, updatedAt: at });
      state.messages.set(id, []);
      return { id, ...data };
    },
    listMessages: async (conversationId) =>
      structuredClone(state.messages.get(conversationId) ?? []),
    async appendMessages(conversationId, messages) {
      const list = state.messages.get(conversationId) ?? [];
      const created = messages.map((message) => ({
        ...structuredClone(message),
        id: `msg_${++counter}`,
        createdAt: tick(),
      }));
      list.push(...created);
      state.messages.set(conversationId, list);
      const conversation = state.conversations.get(conversationId);
      if (conversation)
        conversation.updatedAt = created.at(-1)?.createdAt ?? conversation.updatedAt;
      return structuredClone(created);
    },
    async countUserMessages(tableSessionId) {
      return [...state.conversations.values()]
        .filter((conversation) => conversation.tableSessionId === tableSessionId)
        .flatMap((conversation) => state.messages.get(conversation.id) ?? [])
        .filter((message) => message.role === 'USER').length;
    },
    async listConversations({ limit, before }) {
      return [...state.conversations.values()]
        .filter((conversation) => !before || conversation.updatedAt < before)
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
        .slice(0, limit)
        .map((conversation) => summary(conversation.id));
    },
    async findConversation(id) {
      const found = state.conversations.get(id);
      if (!found) return null;
      const { createdAt: _c, updatedAt: _u, ...conversation } = found;
      return { summary: summary(id), conversation };
    },
  };
  return { repository, state };
}

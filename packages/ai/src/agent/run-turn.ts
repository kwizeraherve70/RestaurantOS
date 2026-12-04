import { Annotation, END, START, StateGraph } from '@langchain/langgraph';

import type { CartProposal, Locale } from '@resto/shared';

import { FALLBACK_REPLIES, type FallbackReplyKind } from '../prompts';
import type {
  LlmAssistantMessage,
  LlmMessage,
  LlmProvider,
  LlmProviderName,
  LlmStopReason,
  LlmToolResultMessage,
  LlmUsage,
} from '../providers/types';
import type { AssistantToolset, HandoffResult } from '../tools/assistant-tools';
import { collectToolAmounts, findUngroundedPrices } from './grounding';

export const DEFAULT_MAX_MODEL_CALLS = 5;

export interface ModelCallRecord {
  provider: LlmProviderName;
  model: string;
  usage: LlmUsage;
  stopReason: LlmStopReason;
}

/** A message produced during the turn, with what the log needs to know about it. */
export interface TurnMessage {
  message: LlmMessage;
  /** Set on assistant messages that came from a model call. */
  call?: ModelCallRecord;
  flags: string[];
}

export type TurnOutcome = 'answered' | 'refusal' | 'incomplete';

export interface TurnResult {
  /** Everything to append to the conversation, in order: the user message first, the reply last. */
  newMessages: TurnMessage[];
  reply: string;
  outcome: TurnOutcome;
  proposals: CartProposal[];
  handoff: HandoffResult | null;
}

export interface RunTurnOptions {
  provider: LlmProvider;
  system: string;
  /** The conversation so far, exactly as previously sent (append-only). */
  history: readonly LlmMessage[];
  userMessage: string;
  toolset: AssistantToolset;
  currency: string;
  /** Language of the server's own fallback replies. */
  replyLocale: Locale;
  maxModelCalls?: number;
  signal?: AbortSignal;
}

const TurnState = Annotation.Root({
  messages: Annotation<LlmMessage[]>({
    reducer: (left, right) => left.concat(right),
    default: () => [],
  }),
  produced: Annotation<TurnMessage[]>({
    reducer: (left, right) => left.concat(right),
    default: () => [],
  }),
  modelCalls: Annotation<number>({ reducer: (left, right) => left + right, default: () => 0 }),
  outcome: Annotation<TurnOutcome | null>({
    reducer: (_left, right) => right,
    default: () => null,
  }),
});

type State = typeof TurnState.State;

/**
 * One guest message → one reply, as a LangGraph loop: the model node asks the provider, the
 * tools node runs any tool calls, and they alternate until the model answers in text or the
 * model-call budget runs out.
 */
export async function runAssistantTurn(options: RunTurnOptions): Promise<TurnResult> {
  const { provider, system, toolset, signal } = options;
  const maxModelCalls = options.maxModelCalls ?? DEFAULT_MAX_MODEL_CALLS;

  const callModel = async (state: State): Promise<Partial<State>> => {
    const result = await provider.chat({
      system,
      messages: state.messages,
      tools: toolset.definitions,
      signal,
    });
    const call: ModelCallRecord = {
      provider: result.provider,
      model: result.model,
      usage: result.usage,
      stopReason: result.stopReason,
    };
    const produced: TurnMessage[] = [{ message: result.message, call, flags: [] }];
    const update: Partial<State> = { messages: [result.message], produced, modelCalls: 1 };

    if (result.stopReason === 'refusal') return { ...update, outcome: 'refusal' };

    const pendingCalls = result.message.toolCalls;
    if (pendingCalls.length === 0) {
      return { ...update, outcome: result.message.content.trim() ? 'answered' : 'incomplete' };
    }
    if (state.modelCalls + 1 >= maxModelCalls) {
      // Out of budget with tool calls pending: answer each one so the stored history stays valid
      // for the next turn (every tool call needs a result), then stop.
      const skipped: LlmToolResultMessage[] = pendingCalls.map((pending) => ({
        role: 'tool',
        toolCallId: pending.id,
        toolName: pending.name,
        content: JSON.stringify({ error: 'Not run: step limit reached for this message.' }),
        isError: true,
      }));
      return {
        messages: [result.message, ...skipped],
        produced: [...produced, ...skipped.map((message) => ({ message, flags: ['step_limit'] }))],
        modelCalls: 1,
        outcome: 'incomplete',
      };
    }
    return update;
  };

  const runTools = async (state: State): Promise<Partial<State>> => {
    const last = state.messages.at(-1);
    if (last?.role !== 'assistant') return {};
    const results: LlmToolResultMessage[] = [];
    // Sequential on purpose: tools record proposals and handoffs in call order.
    for (const pending of last.toolCalls) {
      const outcome = await toolset.execute(pending);
      results.push({
        role: 'tool',
        toolCallId: pending.id,
        toolName: pending.name,
        content: outcome.content,
        ...(outcome.isError ? { isError: true } : {}),
      });
    }
    return { messages: results, produced: results.map((message) => ({ message, flags: [] })) };
  };

  const graph = new StateGraph(TurnState)
    .addNode('model', callModel)
    .addNode('tools', runTools)
    .addEdge(START, 'model')
    .addConditionalEdges('model', (state: State) => (state.outcome ? END : 'tools'), ['tools', END])
    .addEdge('tools', 'model')
    .compile();

  const userMessage: LlmMessage = { role: 'user', content: options.userMessage };
  const final: State = await graph.invoke(
    {
      messages: [...options.history, userMessage],
      produced: [{ message: userMessage, flags: [] }],
    },
    { recursionLimit: maxModelCalls * 2 + 2, signal },
  );

  const produced = [...final.produced];
  const outcome: TurnOutcome = final.outcome ?? 'incomplete';
  const lastAssistant = [...produced]
    .reverse()
    .find(
      (entry): entry is TurnMessage & { message: LlmAssistantMessage } =>
        entry.message.role === 'assistant',
    );

  let reply = outcome === 'answered' && lastAssistant ? lastAssistant.message.content.trim() : '';
  if (reply) {
    const known = collectToolAmounts(final.messages);
    for (const amount of toolset.recorder.amounts) known.add(amount);
    const ungrounded = findUngroundedPrices(reply, known, options.currency);
    lastAssistant!.flags.push(...ungrounded.map((amount) => `price_not_from_tools:${amount}`));
  } else {
    // The model gave no usable text: send our own short reply, and log it as such.
    const kind: FallbackReplyKind = outcome === 'refusal' ? 'refusal' : 'incomplete';
    reply = FALLBACK_REPLIES[kind][options.replyLocale];
    produced.push({
      message: { role: 'assistant', content: reply, toolCalls: [] },
      flags: [`fallback_reply:${kind}`],
    });
  }

  return {
    newMessages: produced,
    reply,
    outcome,
    proposals: toolset.recorder.proposals,
    handoff: toolset.recorder.handoff,
  };
}

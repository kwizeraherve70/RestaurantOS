/**
 * Live check of each configured provider on its own (no fallback): one question, one tool.
 * Run from the repo root: `pnpm --filter @resto/ai smoke` (reads keys from the root .env).
 * Costs a fraction of a cent per provider.
 */
import { createAnthropicProvider } from '../src/providers/anthropic';
import { createGroqProvider } from '../src/providers/groq';
import type { LlmChatRequest, LlmProvider } from '../src/providers/types';

const env = process.env;
const providers: LlmProvider[] = [];
if (env.GROQ_API_KEY) {
  providers.push(
    createGroqProvider({
      apiKey: env.GROQ_API_KEY,
      model: env.GROQ_MODEL || 'openai/gpt-oss-120b',
    }),
  );
}
if (env.ANTHROPIC_API_KEY) {
  providers.push(
    createAnthropicProvider({
      apiKey: env.ANTHROPIC_API_KEY,
      model: env.ANTHROPIC_MODEL || 'claude-haiku-5-5',
      effort: 'low',
    }),
  );
}
if (providers.length === 0) {
  console.error('No GROQ_API_KEY or ANTHROPIC_API_KEY in .env — nothing to check.');
  process.exit(1);
}

const request: LlmChatRequest = {
  system: 'You are a restaurant assistant. Use the searchMenu tool for every menu question.',
  messages: [{ role: 'user', content: 'Do you have anything vegetarian?' }],
  tools: [
    {
      name: 'searchMenu',
      description: 'Search the restaurant menu by keyword.',
      inputSchema: {
        type: 'object',
        properties: { query: { type: 'string' } },
        required: ['query'],
        additionalProperties: false,
      },
    },
  ],
};

let failed = false;
for (const provider of providers) {
  const started = Date.now();
  try {
    const result = await provider.chat(request);
    const call = result.message.toolCalls[0];
    console.log(
      `✓ ${provider.label} (${Date.now() - started} ms, ${result.usage.inputTokens}/${result.usage.outputTokens} tokens): ` +
        (call
          ? `called ${call.name}(${JSON.stringify(call.input)})`
          : `replied without a tool: "${result.message.content}"`),
    );
  } catch (error) {
    failed = true;
    console.error(`✗ ${provider.label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
process.exit(failed ? 1 : 0);

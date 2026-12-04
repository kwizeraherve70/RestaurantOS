-- AlterTable
ALTER TABLE "ai_configs" ADD COLUMN     "maxMessagesPerSession" INTEGER NOT NULL DEFAULT 30;

-- AlterTable
ALTER TABLE "ai_conversations" ADD COLUMN     "promptVersion" TEXT,
ADD COLUMN     "systemPrompt" TEXT;

-- AlterTable
ALTER TABLE "ai_messages" ADD COLUMN     "flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "inputTokens" INTEGER,
ADD COLUMN     "model" TEXT,
ADD COLUMN     "outputTokens" INTEGER,
ADD COLUMN     "provider" TEXT;

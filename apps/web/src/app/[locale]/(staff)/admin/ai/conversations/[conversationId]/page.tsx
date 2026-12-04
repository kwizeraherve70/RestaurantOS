import { AiConversationView } from '@/features/admin-ai/AiConversationView';

interface AdminAiConversationPageProps {
  params: Promise<{ conversationId: string }>;
}

export default async function AdminAiConversationPage({ params }: AdminAiConversationPageProps) {
  const { conversationId } = await params;
  return <AiConversationView conversationId={conversationId} />;
}

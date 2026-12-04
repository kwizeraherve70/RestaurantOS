import { Router } from 'express';
import type { Request, RequestHandler } from 'express';
import { z } from 'zod';

import { guestChatInputSchema, updateAiConfigInputSchema } from '@resto/shared';
import type {
  AiConfigResponse,
  AiConversationDetail,
  AiConversationListResponse,
  GuestChatResponse,
  GuestChatState,
  GuestSessionResponse,
} from '@resto/shared';

import { AppError } from '@/lib/app-error';
import { createRateLimit } from '@/middleware/rate-limit';
import { requireAuth } from '@/middleware/require-auth';
import { requireGuestSession } from '@/middleware/require-guest-session';
import { requireRole } from '@/middleware/require-role';
import type { AuthService } from '@/modules/auth/auth.service';
import type { TablesService } from '@/modules/tables/tables.service';

import type { AiService } from './ai.service';

export interface AiRouterOptions {
  aiService: AiService;
  authService: AuthService;
  tablesService: TablesService;
  chatRateLimit?: { windowMs: number; limit: number };
}

const idParamsSchema = z.object({ id: z.string().min(1).max(64) });

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.iso.datetime().optional(),
});

function guestOf(req: Request): GuestSessionResponse {
  if (!req.guest) throw AppError.unauthenticated();
  return req.guest;
}

/**
 * Access:
 * - `/guest/chat` — the guest's own table session (guest cookie).
 * - `/config`, `/conversations` — manager, owner.
 */
export function createAiRouter(options: AiRouterOptions): Router {
  const { aiService, authService, tablesService } = options;
  const router = Router();
  const guest = requireGuestSession(authService, tablesService);
  const managers: RequestHandler[] = [requireAuth(authService), requireRole('manager', 'owner')];
  // Per IP (guests on the restaurant Wi-Fi share one); the per-session message cap is in the service.
  const chatLimiter = createRateLimit(options.chatRateLimit ?? { windowMs: 60_000, limit: 20 });

  router.get('/guest/chat', guest, async (req, res) => {
    const body: GuestChatState = await aiService.getGuestChat(guestOf(req));
    res.json(body);
  });

  router.post('/guest/chat', chatLimiter, guest, async (req, res) => {
    const input = guestChatInputSchema.parse(req.body);
    const body: GuestChatResponse = await aiService.chat(guestOf(req), input);
    res.json(body);
  });

  router.get('/config', ...managers, async (_req, res) => {
    const body: AiConfigResponse = await aiService.getConfig();
    res.json(body);
  });

  router.put('/config', ...managers, async (req, res) => {
    const input = updateAiConfigInputSchema.parse(req.body);
    const body: AiConfigResponse = await aiService.updateConfig(input);
    res.json(body);
  });

  router.get('/conversations', ...managers, async (req, res) => {
    const query = listQuerySchema.parse(req.query);
    const body: AiConversationListResponse = await aiService.listConversations({
      limit: query.limit,
      ...(query.before ? { before: new Date(query.before) } : {}),
    });
    res.json(body);
  });

  router.get('/conversations/:id', ...managers, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const body: AiConversationDetail = await aiService.getConversation(id);
    res.json(body);
  });

  return router;
}

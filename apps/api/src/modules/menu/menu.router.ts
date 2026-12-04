import { Router } from 'express';
import type { Request, RequestHandler } from 'express';
import { z } from 'zod';

import {
  createCategoryInputSchema,
  createMenuItemInputSchema,
  createModifierGroupInputSchema,
  createModifierInputSchema,
  setAvailabilityInputSchema,
  updateCategoryInputSchema,
  updateMenuItemInputSchema,
  updateModifierGroupInputSchema,
  updateModifierInputSchema,
} from '@resto/shared';

import { AppError } from '@/lib/app-error';
import { requireAuth } from '@/middleware/require-auth';
import { requireRole } from '@/middleware/require-role';
import type { AuthService } from '@/modules/auth/auth.service';

import type { MenuService } from './menu.service';

export interface MenuRouterOptions {
  menuService: MenuService;
  authService: AuthService;
}

const idParamsSchema = z.object({ id: z.string().min(1).max(64) });

function actorId(req: Request): string {
  if (!req.user) throw AppError.unauthenticated();
  return req.user.id;
}

/**
 * Access:
 * - `GET /` — public customer menu (visible items only; read by the guest app and the AI).
 * - availability toggles and `GET /manage` — kitchen, manager, owner.
 * - everything else — manager, owner.
 */
export function createMenuRouter(options: MenuRouterOptions): Router {
  const { menuService, authService } = options;
  const router = Router();
  const authenticated = requireAuth(authService);
  const kitchenOrManager: RequestHandler[] = [
    authenticated,
    requireRole('kitchen', 'manager', 'owner'),
  ];
  const manager: RequestHandler[] = [authenticated, requireRole('manager', 'owner')];

  router.get('/', async (_req, res) => {
    res.json(await menuService.getMenu('customer'));
  });

  router.get('/manage', ...kitchenOrManager, async (_req, res) => {
    res.json(await menuService.getMenu('manage'));
  });

  // ─── Categories ─────────────────────────────────────────────────────────

  router.post('/categories', ...manager, async (req, res) => {
    const input = createCategoryInputSchema.parse(req.body);
    res.status(201).json(await menuService.createCategory(input));
  });

  router.patch('/categories/:id', ...manager, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = updateCategoryInputSchema.parse(req.body);
    res.json(await menuService.updateCategory(id, input));
  });

  router.delete('/categories/:id', ...manager, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    await menuService.deleteCategory(id);
    res.status(204).end();
  });

  // ─── Items ──────────────────────────────────────────────────────────────

  router.post('/items', ...manager, async (req, res) => {
    const input = createMenuItemInputSchema.parse(req.body);
    res.status(201).json(await menuService.createItem(input));
  });

  router.patch('/items/:id', ...manager, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = updateMenuItemInputSchema.parse(req.body);
    res.json(await menuService.updateItem(id, input, actorId(req)));
  });

  router.delete('/items/:id', ...manager, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    await menuService.deleteItem(id);
    res.status(204).end();
  });

  router.put('/items/:id/availability', ...kitchenOrManager, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const { available } = setAvailabilityInputSchema.parse(req.body);
    res.json(await menuService.setItemAvailability(id, available));
  });

  // ─── Modifier groups & modifiers ────────────────────────────────────────

  router.post('/modifier-groups', ...manager, async (req, res) => {
    const input = createModifierGroupInputSchema.parse(req.body);
    res.status(201).json(await menuService.createModifierGroup(input));
  });

  router.patch('/modifier-groups/:id', ...manager, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = updateModifierGroupInputSchema.parse(req.body);
    res.json(await menuService.updateModifierGroup(id, input));
  });

  router.delete('/modifier-groups/:id', ...manager, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    await menuService.deleteModifierGroup(id);
    res.status(204).end();
  });

  router.post('/modifier-groups/:id/modifiers', ...manager, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = createModifierInputSchema.parse(req.body);
    res.status(201).json(await menuService.createModifier(id, input));
  });

  router.patch('/modifiers/:id', ...manager, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = updateModifierInputSchema.parse(req.body);
    res.json(await menuService.updateModifier(id, input, actorId(req)));
  });

  router.delete('/modifiers/:id', ...manager, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    await menuService.deleteModifier(id);
    res.status(204).end();
  });

  router.put('/modifiers/:id/availability', ...kitchenOrManager, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const { available } = setAvailabilityInputSchema.parse(req.body);
    res.json(await menuService.setModifierAvailability(id, available));
  });

  return router;
}

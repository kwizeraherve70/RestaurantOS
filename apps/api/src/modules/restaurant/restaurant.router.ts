import { Router } from 'express';

import { updateRestaurantSettingsInputSchema } from '@resto/shared';
import type { PublicRestaurant, RestaurantSettings } from '@resto/shared';

import { AppError } from '@/lib/app-error';
import { requireAuth } from '@/middleware/require-auth';
import { requireRole } from '@/middleware/require-role';
import type { AuthService } from '@/modules/auth/auth.service';

import type { RestaurantService } from './restaurant.service';

/**
 * - `GET /` — public restaurant info for the guest app.
 * - `GET /settings`, `PUT /settings` — manager, owner.
 */
export function createRestaurantRouter(
  restaurantService: RestaurantService,
  authService: AuthService,
): Router {
  const router = Router();
  const managers = [requireAuth(authService), requireRole('manager', 'owner')];

  router.get('/', async (_req, res) => {
    const body: PublicRestaurant = await restaurantService.getPublicInfo();
    res.json(body);
  });

  router.get('/settings', ...managers, async (_req, res) => {
    const body: RestaurantSettings = await restaurantService.getSettings();
    res.json(body);
  });

  router.put('/settings', ...managers, async (req, res) => {
    if (!req.user) throw AppError.unauthenticated();
    const input = updateRestaurantSettingsInputSchema.parse(req.body);
    const body: RestaurantSettings = await restaurantService.updateSettings(req.user, input);
    res.json(body);
  });

  return router;
}

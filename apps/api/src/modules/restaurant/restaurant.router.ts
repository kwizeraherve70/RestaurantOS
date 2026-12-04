import { Router } from 'express';

import type { PublicRestaurant } from '@resto/shared';

import type { RestaurantService } from './restaurant.service';

/** `GET /` — public restaurant info for the guest app. */
export function createRestaurantRouter(restaurantService: RestaurantService): Router {
  const router = Router();
  router.get('/', async (_req, res) => {
    const body: PublicRestaurant = await restaurantService.getPublicInfo();
    res.json(body);
  });
  return router;
}

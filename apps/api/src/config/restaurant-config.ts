import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { z } from 'zod';

import { restaurantConfigSchema } from '@resto/shared';
import type { RestaurantConfig } from '@resto/shared';

/**
 * Loads and validates `restaurants/<slug>/config.json`. The API refuses to boot on an invalid
 * config so a misconfigured instance never serves traffic.
 */
export async function loadRestaurantConfig(path: string): Promise<RestaurantConfig> {
  const absolutePath = resolve(path);
  let raw: string;
  try {
    raw = await readFile(absolutePath, 'utf8');
  } catch (error) {
    throw new Error(`Cannot read restaurant config at ${absolutePath}`, { cause: error });
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Restaurant config at ${absolutePath} is not valid JSON`, { cause: error });
  }

  const result = restaurantConfigSchema.safeParse(json);
  if (!result.success) {
    throw new Error(
      `Invalid restaurant config at ${absolutePath}:\n${z.prettifyError(result.error)}`,
    );
  }
  return result.data;
}

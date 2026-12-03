import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { loadRestaurantConfig } from './restaurant-config';

const demoConfigPath = fileURLToPath(
  new URL('../../../../packages/db/seed/demo-bistro/config.json', import.meta.url),
);

async function writeTemp(contents: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'resto-config-'));
  const path = join(dir, 'config.json');
  await writeFile(path, contents);
  return path;
}

describe('loadRestaurantConfig', () => {
  it('loads the Demo Bistro config', async () => {
    const config = await loadRestaurantConfig(demoConfigPath);
    expect(config.slug).toBe('demo-bistro');
    expect(config.locales.enabled).toEqual(['en', 'rw', 'fr']);
  });

  it('fails clearly when the file is missing', async () => {
    await expect(loadRestaurantConfig('/does/not/exist.json')).rejects.toThrow(
      /Cannot read restaurant config/,
    );
  });

  it('fails clearly on invalid JSON', async () => {
    const path = await writeTemp('{ not json');
    await expect(loadRestaurantConfig(path)).rejects.toThrow(/not valid JSON/);
  });

  it('fails with the offending field on schema errors', async () => {
    const path = await writeTemp(JSON.stringify({ slug: 'x', name: 'X' }));
    await expect(loadRestaurantConfig(path)).rejects.toThrow(/currency/);
  });
});

import { describe, expect, it } from 'vitest';

import { processSystemJob } from './system.processor';

describe('processSystemJob', () => {
  it('answers ping', async () => {
    const at = new Date('2026-12-02T10:00:00Z');
    await expect(processSystemJob({ name: 'ping' }, at)).resolves.toEqual({
      pong: true,
      at: '2026-12-02T10:00:00.000Z',
    });
  });

  it('fails loudly on unknown jobs', async () => {
    await expect(processSystemJob({ name: 'mystery' })).rejects.toThrow(/Unknown system job/);
  });
});

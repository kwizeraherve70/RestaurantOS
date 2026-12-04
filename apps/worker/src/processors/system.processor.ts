import type { Job } from 'bullmq';

export const SYSTEM_JOBS = { ping: 'ping' } as const;

export interface PingResult {
  pong: true;
  at: string;
}

/**
 * Queue `system`: housekeeping jobs. `ping` proves the worker is consuming (used by health checks).
 * Handlers must be idempotent: BullMQ may deliver a job more than once.
 */
export async function processSystemJob(
  job: Pick<Job, 'name'>,
  now = new Date(),
): Promise<PingResult> {
  switch (job.name) {
    case SYSTEM_JOBS.ping:
      return { pong: true, at: now.toISOString() };
    default:
      throw new Error(`Unknown system job: ${job.name}`);
  }
}

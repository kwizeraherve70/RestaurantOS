import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { pino } from 'pino';

import { QUEUES } from '@resto/shared';

import { loadEnv } from '@/env';
import { processSystemJob } from '@/processors/system.processor';

async function main(): Promise<void> {
  const env = loadEnv();
  const logger = pino({
    level: env.LOG_LEVEL,
    base: { service: 'worker', prefix: env.QUEUE_PREFIX },
  });
  // BullMQ workers need blocking connections without a retry cap.
  const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

  const workers = [
    new Worker(QUEUES.system, (job) => processSystemJob(job), {
      connection,
      prefix: env.QUEUE_PREFIX,
    }),
  ];

  for (const worker of workers) {
    worker.on('failed', (job, error) => {
      logger.error(
        { queue: worker.name, job: job?.name, jobId: job?.id, err: error },
        'Job failed',
      );
    });
    worker.on('error', (error) => logger.error({ queue: worker.name, err: error }, 'Worker error'));
  }
  logger.info({ queues: workers.map((worker) => worker.name) }, 'Worker ready');

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    await Promise.all(workers.map((worker) => worker.close()));
    await connection.quit();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});

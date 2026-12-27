import { handleSchedule } from '@vercel/schedules';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { runR2Cleanup } from '../services/storageCleanup.service.js';

export const POST = handleSchedule(async (metadata) => {
  if (env.storage.driver !== 'r2') {
    logger.info(
      { schedule: metadata.name, executionId: metadata.executionId, driver: env.storage.driver },
      'Skipping R2 storage cleanup schedule on non-R2 driver'
    );
    return;
  }

  const summary = await runR2Cleanup({ limit: 50 });
  logger.info(
    { schedule: metadata.name, executionId: metadata.executionId, ...summary },
    'Completed scheduled R2 storage cleanup'
  );
});

import { env } from '../config/env.js';
import { closePool } from '../config/db.js';
import { runR2Cleanup } from '../services/storageCleanup.service.js';

try {
  if (env.storage.driver !== 'r2') throw new Error('STORAGE_DRIVER must be r2');
  const limit = process.argv[2] === undefined ? 25 : Number(process.argv[2]);
  const outcome = await runR2Cleanup({ limit });
  console.log(JSON.stringify(outcome));
  if (outcome.failed) process.exitCode = 1;
} catch (err) {
  console.error('R2 cleanup could not finish:', err?.code || err?.name || 'UNKNOWN_ERROR');
  process.exitCode = 1;
} finally {
  await closePool();
}

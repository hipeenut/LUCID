import pg from '../../backend/node_modules/pg/lib/index.js';
import { getMigrationDbConfig } from '../../backend/src/db/migrate.js';

/**
 * Creates an isolated PostgreSQL Pool for a single Playwright spec file so one
 * spec closing its connections in afterAll never terminates the pool used by
 * other specs sharing the same Playwright worker (LUCID-06).
 */
export function createE2ePool() {
  const cfg = getMigrationDbConfig('test');
  const pool = new pg.Pool({
    ...cfg,
    max: 4,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 5000,
  });
  pool.on('error', (err) => {
    console.error('[LUCID E2E DB] Unexpected idle client error:', err.code || err.message);
  });
  return pool;
}

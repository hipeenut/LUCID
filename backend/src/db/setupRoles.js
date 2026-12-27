import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import { getMigrationDbConfig } from './migrate.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '../..');
const projectRoot = path.resolve(backendRoot, '..');
const envPath = path.join(backendRoot, '.env');

dotenv.config({ path: envPath, quiet: true });

// Two-int advisory lock keys: (8411, 1) taken on the shared `postgres` maintenance
// database to serialize cluster-wide role DDL across databases in the same cluster;
// (8411, 2) taken transaction-scoped on the target database for grants & RLS.
const CLUSTER_LOCK_NS = 8411;
const CLUSTER_LOCK_KEY = 1;
const DB_LOCK_KEY = 2;
const ROLE_NAME_RE = /^[a-z_][a-z0-9_]{0,62}$/;
const MAX_RETRY_ATTEMPTS = 3;

async function ensureLocalEnvSecrets() {
  let content;
  try {
    content = await fs.readFile(envPath, 'utf8');
  } catch {
    content = '';
  }

  const requiredKeys = [
    ['DB_OWNER_PASSWORD', () => crypto.randomBytes(16).toString('hex')],
    ['DB_APP_PASSWORD', () => crypto.randomBytes(16).toString('hex')],
    ['DB_REPORT_PASSWORD', () => crypto.randomBytes(16).toString('hex')],
    ['SEED_DEMO_PASSWORD', () => crypto.randomBytes(24).toString('hex')],
  ];

  const additions = [];
  for (const [key, generator] of requiredKeys) {
    if (!process.env[key]) {
      const regex = new RegExp(`^${key}=(.+)$`, 'm');
      const match = content.match(regex);
      if (match && match[1].trim()) {
        process.env[key] = match[1].trim();
      } else {
        const val = generator();
        process.env[key] = val;
        additions.push(`${key}=${val}`);
      }
    }
  }

  if (additions.length > 0 && content.length > 0) {
    const suffix = content.endsWith('\n') ? '' : '\n';
    await fs.writeFile(envPath, `${content}${suffix}${additions.join('\n')}\n`, 'utf8');
  } else if (
    additions.length > 0 &&
    !process.env.DATABASE_URL &&
    process.env.NODE_ENV !== 'production'
  ) {
    await fs.writeFile(envPath, `${additions.join('\n')}\n`, 'utf8');
  }
}

function escapeLiteral(val) {
  return `'${String(val).replace(/'/g, "''")}'`;
}

function buildClusterLockConfig(cfg) {
  if (cfg.connectionString) {
    try {
      const parsed = new URL(cfg.connectionString);
      const currentDb = parsed.pathname.replace(/^\//, '');
      if (!currentDb || currentDb === 'postgres') return null;
      parsed.pathname = '/postgres';
      return { connectionString: parsed.toString(), ssl: cfg.ssl };
    } catch {
      return null;
    }
  }
  if (!cfg.database || cfg.database === 'postgres') return null;
  return { ...cfg, database: 'postgres' };
}

async function acquireClusterLock(cfg) {
  const lockCfg = buildClusterLockConfig(cfg);
  if (!lockCfg) return null;
  const lockClient = new pg.Client(lockCfg);
  try {
    await lockClient.connect();
    await lockClient.query("SET lock_timeout = '30s'");
    await lockClient.query('SELECT pg_advisory_lock($1, $2)', [CLUSTER_LOCK_NS, CLUSTER_LOCK_KEY]);
    return lockClient;
  } catch {
    // Managed environments may disallow connecting to the separate `postgres` DB;
    // the caller still holds a target-DB advisory lock and retries transient conflicts.
    await lockClient.end().catch(() => {});
    return null;
  }
}

async function releaseClusterLock(lockClient) {
  if (!lockClient) return;
  try {
    await lockClient.query('SELECT pg_advisory_unlock($1, $2)', [
      CLUSTER_LOCK_NS,
      CLUSTER_LOCK_KEY,
    ]);
  } catch {
    // Session close automatically releases any session-scoped advisory lock.
  } finally {
    await lockClient.end().catch(() => {});
  }
}

function isRetryableConcurrencyError(err) {
  if (!err) return false;
  if (['23505', '40001', '40P01', '55P03'].includes(err.code)) return true;
  if (err.code === 'XX000' && /tuple concurrently updated/i.test(err.message || '')) return true;
  return false;
}

function validateRoles(roles) {
  if (!Array.isArray(roles) || roles.length === 0) {
    throw new Error('roles must be a non-empty array');
  }
  for (const r of roles) {
    if (!r || typeof r.name !== 'string' || !ROLE_NAME_RE.test(r.name)) {
      throw new Error(`Invalid PostgreSQL role name: ${String(r?.name)}`);
    }
    if (typeof r.password !== 'string' || r.password.length === 0) {
      throw new Error(`Missing password for PostgreSQL role: ${r.name}`);
    }
  }
}

async function runProvisioningTransaction(cfg, rolesToEnsure, grantsSql, { useClusterLockInTx }) {
  const client = new pg.Client(cfg);
  await client.connect();
  try {
    await client.query('BEGIN');
    try {
      await client.query("SET LOCAL lock_timeout = '30s'");
      if (useClusterLockInTx) {
        await client.query('SELECT pg_advisory_xact_lock($1, $2)', [
          CLUSTER_LOCK_NS,
          CLUSTER_LOCK_KEY,
        ]);
      }
      await client.query('SELECT pg_advisory_xact_lock($1, $2)', [CLUSTER_LOCK_NS, DB_LOCK_KEY]);

      const dbRes = await client.query('SELECT current_database() AS db');
      const databaseName = dbRes.rows[0].db;
      const quotedDb = pg.escapeIdentifier(databaseName);

      // In PostgreSQL, CREATE ROLE, ALTER ROLE, and GRANT CONNECT are fully transactional.
      // Executing them inside the same transaction as grantsSql ensures any failure rolls back
      // every newly created role, password change, CONNECT grant, object privilege, and RLS policy.
      for (const r of rolesToEnsure) {
        const quotedRole = pg.escapeIdentifier(r.name);
        const exists = await client.query(
          'SELECT rolsuper, rolbypassrls, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname = $1',
          [r.name]
        );
        if (exists.rowCount === 0) {
          await client.query(
            `CREATE ROLE ${quotedRole} LOGIN PASSWORD ${escapeLiteral(r.password)} NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`
          );
        } else {
          await client.query(
            `ALTER ROLE ${quotedRole} WITH LOGIN PASSWORD ${escapeLiteral(r.password)} NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`
          );
        }
        await client.query(`GRANT CONNECT ON DATABASE ${quotedDb} TO ${quotedRole}`);
      }

      if (grantsSql.trim().length > 0) {
        await client.query(grantsSql);
      }

      await client.query('COMMIT');
      return databaseName;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }
  } finally {
    await client.end().catch(() => {});
  }
}

export async function setupRolesAndGrants({
  target = 'dev',
  dbConfig = null,
  grantsSqlPath = null,
  roles = null,
} = {}) {
  if (!roles) {
    await ensureLocalEnvSecrets();
  }

  const rolesToEnsure = roles || [
    { name: 'lucid_owner', password: process.env.DB_OWNER_PASSWORD },
    { name: 'lucid_app', password: process.env.DB_APP_PASSWORD },
    { name: 'lucid_report_reader', password: process.env.DB_REPORT_PASSWORD },
  ];
  validateRoles(rolesToEnsure);

  const sqlPath =
    grantsSqlPath ||
    path.join(projectRoot, 'database', 'permissions', '001_db_roles_and_grants.sql');
  const grantsSql = (await fs.readFile(sqlPath, 'utf8')).replace(/\r\n/g, '\n');

  const cfg = dbConfig || getMigrationDbConfig(target);
  if (
    process.env.NODE_ENV === 'test' &&
    (cfg.connectionString ||
      !['localhost', '127.0.0.1', '::1'].includes(cfg.host) ||
      !/^lucid_(test|e2e|fresh|restore)(_|$)/.test(cfg.database))
  ) {
    throw new Error('Test role provisioning requires an explicitly named local test database.');
  }
  const clusterLockClient = await acquireClusterLock(cfg);
  const targetIsPostgres = !buildClusterLockConfig(cfg);

  try {
    let lastErr;
    for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt += 1) {
      try {
        const databaseName = await runProvisioningTransaction(cfg, rolesToEnsure, grantsSql, {
          useClusterLockInTx: !clusterLockClient || targetIsPostgres,
        });
        return {
          target,
          database: databaseName,
          rolesConfigured: rolesToEnsure.map((r) => r.name),
          clusterLocked: Boolean(clusterLockClient || targetIsPostgres),
        };
      } catch (err) {
        lastErr = err;
        if (!isRetryableConcurrencyError(err) || attempt === MAX_RETRY_ATTEMPTS) {
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, 100 * attempt));
      }
    }
    throw lastErr;
  } finally {
    await releaseClusterLock(clusterLockClient);
  }
}

const isCli =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCli) {
  const targetArg = process.argv.find((a) => a.startsWith('--target='));
  const target = targetArg ? targetArg.split('=')[1] : 'dev';
  setupRolesAndGrants({ target })
    .then((res) => {
      console.log(
        `[LUCID Roles] target=${res.target} db=${res.database} roles=${res.rolesConfigured.join(',')} clusterLocked=${res.clusterLocked}`
      );
    })
    .catch((err) => {
      console.error('[LUCID Roles] ERROR:', err.message);
      process.exit(1);
    });
}

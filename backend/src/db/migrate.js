import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '../..');
const projectRoot = path.resolve(backendRoot, '..');

dotenv.config({ path: path.join(backendRoot, '.env'), quiet: true });

export function getMigrationDbConfig(target = 'dev') {
  const isTest = target === 'test';
  const dbSslCa = process.env.DB_SSL_CA
    ? process.env.DB_SSL_CA.replace(/\\n/g, '\n')
    : process.env.DB_SSL_CA_BASE64
      ? Buffer.from(process.env.DB_SSL_CA_BASE64, 'base64').toString('utf8')
      : undefined;
  const ssl =
    process.env.DB_SSL === 'true'
      ? {
          rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false',
          ...(dbSslCa ? { ca: dbSslCa } : {}),
        }
      : false;
  if (!isTest && process.env.DATABASE_URL) {
    let connectionString = process.env.DATABASE_URL;
    if (ssl) {
      try {
        const parsed = new URL(connectionString);
        parsed.searchParams.delete('sslmode');
        parsed.searchParams.delete('sslrootcert');
        parsed.searchParams.delete('sslcert');
        parsed.searchParams.delete('sslkey');
        connectionString = parsed.toString();
      } catch {
        // Keep raw string if unparseable
      }
    }
    return {
      connectionString,
      ssl,
    };
  }
  return {
    host: isTest ? process.env.TEST_DB_HOST || 'localhost' : process.env.DB_HOST || 'localhost',
    port: Number.parseInt((isTest ? process.env.TEST_DB_PORT : process.env.DB_PORT) || '5432', 10),
    database: isTest
      ? process.env.TEST_DB_NAME || 'lucid_test'
      : process.env.DB_NAME || 'lucid_dev',
    user: isTest ? process.env.TEST_DB_USER || 'postgres' : process.env.DB_USER || 'postgres',
    password: isTest ? process.env.TEST_DB_PASSWORD || '' : process.env.DB_PASSWORD || '',
    ssl,
  };
}

export async function runMigrations({ target = 'dev', migrationsDir } = {}) {
  const dir = migrationsDir || path.join(projectRoot, 'database', 'migrations');
  const config = getMigrationDbConfig(target);
  if (
    process.env.NODE_ENV === 'test' &&
    (config.connectionString ||
      !['localhost', '127.0.0.1', '::1'].includes(config.host) ||
      !/^lucid_(test|e2e|fresh|restore)(_|$)/.test(config.database))
  ) {
    throw new Error('Test migrations require an explicitly named local test database.');
  }
  const client = new pg.Client(config);
  await client.connect();

  try {
    // M-11: Serialize concurrent migration runs using a session-scoped advisory lock
    await client.query("SELECT pg_advisory_lock(hashtext('lucid_schema_migrations'))");

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(120) PRIMARY KEY,
        filename VARCHAR(255) NOT NULL UNIQUE,
        checksum VARCHAR(64) NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const entries = await fs.readdir(dir);
    const sqlFiles = entries.filter((f) => /^\d+_.*\.sql$/i.test(f)).sort();

    const appliedRes = await client.query(
      'SELECT version, filename, checksum FROM schema_migrations ORDER BY version ASC'
    );
    const appliedMap = new Map(appliedRes.rows.map((r) => [r.version, r]));

    const appliedNow = [];
    const skipped = [];

    for (const filename of sqlFiles) {
      const version = filename.replace(/\.sql$/i, '');
      const fullPath = path.join(dir, filename);
      const rawSql = await fs.readFile(fullPath, 'utf8');
      const normalizedSql = rawSql.replace(/\r\n/g, '\n');
      const checksum = crypto.createHash('sha256').update(normalizedSql).digest('hex');
      const legacyRawChecksum = crypto.createHash('sha256').update(rawSql).digest('hex');

      if (appliedMap.has(version)) {
        const existing = appliedMap.get(version);
        if (existing.checksum !== checksum && existing.checksum !== legacyRawChecksum) {
          throw new Error(
            `Checksum mismatch for already-applied migration ${filename}. Do not edit applied migrations; create a new migration file.`
          );
        }
        skipped.push(filename);
        continue;
      }

      await client.query('BEGIN');
      try {
        await client.query(normalizedSql);
        await client.query(
          'INSERT INTO schema_migrations (version, filename, checksum) VALUES ($1, $2, $3)',
          [version, filename, checksum]
        );
        await client.query('COMMIT');
        appliedNow.push(filename);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${filename} failed: ${err.message}`, { cause: err });
      }
    }

    return { target, appliedNow, skipped, totalFiles: sqlFiles.length };
  } finally {
    try {
      await client.query("SELECT pg_advisory_unlock(hashtext('lucid_schema_migrations'))");
    } catch {
      // Ignore unlock failure when connection already closed
    }
    await client.end();
  }
}

const isCli =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCli) {
  const targetArg = process.argv.find((a) => a.startsWith('--target='));
  const target = targetArg ? targetArg.split('=')[1] : 'dev';
  if (!['dev', 'test'].includes(target)) {
    console.error('Invalid --target. Use --target=dev or --target=test.');
    process.exit(1);
  }
  runMigrations({ target })
    .then((res) => {
      console.log(
        `[LUCID Migrate] target=${res.target} applied=${res.appliedNow.length} skipped=${res.skipped.length} total=${res.totalFiles}`
      );
      if (res.appliedNow.length > 0) {
        console.log('  Applied:', res.appliedNow.join(', '));
      }
    })
    .catch((err) => {
      console.error('[LUCID Migrate] ERROR:', err.message);
      process.exit(1);
    });
}

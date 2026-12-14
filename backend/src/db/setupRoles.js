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
  } else if (additions.length > 0 && !process.env.DATABASE_URL && process.env.NODE_ENV !== 'production') {
    await fs.writeFile(envPath, `${additions.join('\n')}\n`, 'utf8');
  }
}

function escapeLiteral(val) {
  return `'${String(val).replace(/'/g, "''")}'`;
}

export async function setupRolesAndGrants({ target = 'dev' } = {}) {
  await ensureLocalEnvSecrets();

  const cfg = getMigrationDbConfig(target);
  const client = new pg.Client(cfg);
  await client.connect();

  try {
    await client.query("SELECT pg_advisory_lock(hashtext('lucid_setup_roles_and_grants'))");
    const dbRes = await client.query('SELECT current_database() AS db');
    const databaseName = dbRes.rows[0].db;

    const rolesToEnsure = [
      { name: 'lucid_owner', password: process.env.DB_OWNER_PASSWORD },
      { name: 'lucid_app', password: process.env.DB_APP_PASSWORD },
      { name: 'lucid_report_reader', password: process.env.DB_REPORT_PASSWORD },
    ];

    for (const r of rolesToEnsure) {
      const exists = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [r.name]);
      if (exists.rowCount === 0) {
        await client.query(
          `CREATE ROLE ${r.name} LOGIN PASSWORD ${escapeLiteral(r.password)} NOSUPERUSER NOCREATEDB NOCREATEROLE`
        );
      } else {
        await client.query(`ALTER ROLE ${r.name} WITH PASSWORD ${escapeLiteral(r.password)}`);
      }
      await client.query(`GRANT CONNECT ON DATABASE ${pg.escapeIdentifier(databaseName)} TO ${r.name}`);
    }

    const sqlPath = path.join(projectRoot, 'database', 'permissions', '001_db_roles_and_grants.sql');
    const grantsSql = await fs.readFile(sqlPath, 'utf8');
    await client.query('BEGIN');
    try {
      await client.query(grantsSql);
      await client.query('COMMIT');
    } catch (grantErr) {
      await client.query('ROLLBACK');
      throw grantErr;
    }

    return { target, database: databaseName, rolesConfigured: rolesToEnsure.map((r) => r.name) };
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtext('lucid_setup_roles_and_grants'))").catch(() => {});
    await client.end();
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
        `[LUCID Roles] target=${res.target} db=${res.database} roles=${res.rolesConfigured.join(',')}`
      );
    })
    .catch((err) => {
      console.error('[LUCID Roles] ERROR:', err.message);
      process.exit(1);
    });
}

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('T39.2 Deployment & Runtime Configuration Verification', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('root api/index.mjs imports cleanly and exports an Express request handler function', async () => {
    const mod = await import('../../api/index.mjs');
    expect(typeof mod.default).toBe('function');
  });

  it('backend env.js enables serverless pool sizing and auto-allows Vercel preview/prod origins', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('VERCEL_URL', 'lucid-preview-123.vercel.app');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'lucid-fashion-boutique.vercel.app');
    vi.stubEnv('DB_SSL', 'true');
    vi.stubEnv('DB_POOL_MAX', '');
    vi.stubEnv('CORS_ORIGIN', 'https://lucid-fashion-boutique.vercel.app');
    vi.stubEnv('JWT_ACCESS_SECRET', 'a_very_strong_test_access_secret_at_least_32_chars');
    vi.stubEnv('JWT_REFRESH_SECRET', 'b_very_strong_test_refresh_secret_at_least_32_chars');

    const { env } = await import('../src/config/env.js');
    expect(env.isServerless).toBe(true);
    expect(env.db.max).toBe(5);
    expect(env.corsOrigins).toContain('https://lucid-fashion-boutique.vercel.app');
    expect(env.corsOrigins).toContain('https://lucid-preview-123.vercel.app');
  });

  it('backend env.js rejects production startup when DB_SSL is disabled or JWT secrets match', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DB_SSL', 'false');
    vi.stubEnv('JWT_ACCESS_SECRET', 'a_very_strong_test_access_secret_at_least_32_chars');
    vi.stubEnv('JWT_REFRESH_SECRET', 'b_very_strong_test_refresh_secret_at_least_32_chars');

    await expect(import('../src/config/env.js')).rejects.toThrow('Production requires DB_SSL=true');

    vi.resetModules();
    vi.stubEnv('DB_SSL', 'true');
    vi.stubEnv('JWT_REFRESH_SECRET', 'a_very_strong_test_access_secret_at_least_32_chars');
    await expect(import('../src/config/env.js')).rejects.toThrow(
      'distinct JWT_ACCESS_SECRET and JWT_REFRESH_SECRET'
    );
  });

  it('backend env.js supports optional DB_SSL_CA / DB_SSL_CA_BASE64 and strips conflicting sslmode for verified Supabase TLS', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DB_SSL', 'true');
    vi.stubEnv('DB_SSL_REJECT_UNAUTHORIZED', 'true');
    vi.stubEnv(
      'DATABASE_URL',
      'postgresql://lucid_test_user:change_me_local_dev_only@db.example.invalid:6543/postgres?sslmode=require'
    );
    vi.stubEnv(
      'DB_SSL_CA',
      '-----BEGIN CERTIFICATE-----\\nTEST_CA_BODY\\n-----END CERTIFICATE-----'
    );
    vi.stubEnv('JWT_ACCESS_SECRET', 'a_very_strong_test_access_secret_at_least_32_chars');
    vi.stubEnv('JWT_REFRESH_SECRET', 'b_very_strong_test_refresh_secret_at_least_32_chars');

    const { default: pg } = await import('pg');
    const { env } = await import('../src/config/env.js');
    expect(env.db.connectionString).not.toContain('sslmode=');
    expect(env.db.ssl).toEqual({
      rejectUnauthorized: true,
      ca: '-----BEGIN CERTIFICATE-----\nTEST_CA_BODY\n-----END CERTIFICATE-----',
    });
    const probeClient = new pg.Client({
      connectionString: env.db.connectionString,
      ssl: env.db.ssl,
    });
    expect(probeClient.connectionParameters.ssl?.rejectUnauthorized).toBe(true);
    expect(probeClient.connectionParameters.ssl?.ca).toBe(
      '-----BEGIN CERTIFICATE-----\nTEST_CA_BODY\n-----END CERTIFICATE-----'
    );
  });

  it('secondary Netlify fallback config keeps /api redirect ahead of SPA fallback', () => {
    const netlifyToml = fs.readFileSync(path.join(repoRoot, 'netlify.toml'), 'utf8');
    const apiIdx = netlifyToml.indexOf('from = "/api/*"');
    const spaIdx = netlifyToml.indexOf('from = "/*"');
    expect(apiIdx).toBeGreaterThan(-1);
    expect(spaIdx).toBeGreaterThan(apiIdx);
    expect(netlifyToml).toContain('publish = "frontend/dist"');
  });
});

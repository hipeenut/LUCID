import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const backendRoot = import.meta.url
  ? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  : process.cwd();

if (!process.env.NETLIFY && !process.env.AWS_LAMBDA_FUNCTION_NAME && !process.env.VERCEL) {
  dotenv.config({ path: path.join(backendRoot, '.env'), quiet: true });
}

function parseIntOrDefault(value, fallback) {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

const nodeEnv = process.env.NODE_ENV || 'development';
const isTest = nodeEnv === 'test';
const isProduction = nodeEnv === 'production';
const accessSecret = process.env.JWT_ACCESS_SECRET;
const refreshSecret = process.env.JWT_REFRESH_SECRET;

if (isProduction) {
  const hasMissingSecret = [accessSecret, refreshSecret].some(
    (secret) => !secret || secret.trim().length < 32 || secret.startsWith('replace_with_')
  );
  if (hasMissingSecret || accessSecret === refreshSecret) {
    throw new Error(
      'Production requires distinct JWT_ACCESS_SECRET and JWT_REFRESH_SECRET values.'
    );
  }
  if (process.env.DB_SSL !== 'true') {
    throw new Error('Production requires DB_SSL=true.');
  }
  if (
    process.env.DB_SSL_REJECT_UNAUTHORIZED === 'false' &&
    process.env.DB_SSL_ALLOW_INSECURE !== 'true'
  ) {
    throw new Error(
      'Production requires verified DB_SSL_REJECT_UNAUTHORIZED=true (set DB_SSL_ALLOW_INSECURE=true only for controlled break-glass).'
    );
  }
}

function sanitizeConnectionStringForExplicitSsl(urlString, sslEnabled) {
  if (!urlString || !sslEnabled) return urlString;
  try {
    const parsed = new URL(urlString);
    parsed.searchParams.delete('sslmode');
    parsed.searchParams.delete('sslrootcert');
    parsed.searchParams.delete('sslcert');
    parsed.searchParams.delete('sslkey');
    return parsed.toString();
  } catch {
    return urlString;
  }
}

const isServerless = Boolean(
  process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.VERCEL
);
const dbSslEnabled = process.env.DB_SSL === 'true';
const dbSslRejectUnauthorized = process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false';
const dbSslCa = process.env.DB_SSL_CA
  ? process.env.DB_SSL_CA.replace(/\\n/g, '\n')
  : process.env.DB_SSL_CA_BASE64
    ? Buffer.from(process.env.DB_SSL_CA_BASE64, 'base64').toString('utf8')
    : undefined;
const cookieSameSite = ['lax', 'strict', 'none'].includes(
  (process.env.COOKIE_SAME_SITE || '').toLowerCase()
)
  ? process.env.COOKIE_SAME_SITE.toLowerCase()
  : 'lax';

const defaultCorsOrigin = isProduction ? '' : 'http://localhost:5173';
const configuredCorsOrigins = (process.env.CORS_ORIGIN ?? defaultCorsOrigin)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const vercelAutoOrigins = process.env.VERCEL
  ? [
      process.env.VERCEL_URL,
      process.env.VERCEL_BRANCH_URL,
      process.env.VERCEL_PROJECT_PRODUCTION_URL,
    ]
      .filter(Boolean)
      .map((host) => (host.startsWith('http') ? host : `https://${host}`))
  : [];

export const env = {
  backendRoot,
  nodeEnv,
  isTest,
  isProduction,
  isServerless,
  port: parseIntOrDefault(process.env.PORT, 4000),
  corsOrigins: Array.from(new Set([...configuredCorsOrigins, ...vercelAutoOrigins])),
  cookie: {
    sameSite: cookieSameSite,
  },
  db: {
    connectionString: isTest
      ? null
      : sanitizeConnectionStringForExplicitSsl(process.env.DATABASE_URL || null, dbSslEnabled),
    host: isTest ? process.env.TEST_DB_HOST || 'localhost' : process.env.DB_HOST || 'localhost',
    port: parseIntOrDefault(isTest ? process.env.TEST_DB_PORT : process.env.DB_PORT, 5432),
    database: isTest
      ? process.env.TEST_DB_NAME || 'lucid_test'
      : process.env.DB_NAME || 'lucid_dev',
    user: isTest
      ? process.env.TEST_DB_APP_USER || process.env.TEST_DB_USER || 'postgres'
      : process.env.DB_APP_USER || process.env.DB_USER || 'postgres',
    password: isTest
      ? process.env.TEST_DB_APP_PASSWORD || process.env.TEST_DB_PASSWORD || ''
      : process.env.DB_APP_PASSWORD || process.env.DB_PASSWORD || '',
    ssl: dbSslEnabled
      ? { rejectUnauthorized: dbSslRejectUnauthorized, ...(dbSslCa ? { ca: dbSslCa } : {}) }
      : false,
    max: parseIntOrDefault(process.env.DB_POOL_MAX, isServerless ? 5 : 15),
    idleTimeoutMillis: parseIntOrDefault(process.env.DB_IDLE_TIMEOUT_MS, 20000),
    connectionTimeoutMillis: parseIntOrDefault(process.env.DB_CONNECTION_TIMEOUT_MS, 8000),
  },
  jwt: {
    accessSecret: accessSecret || 'dev_fallback_access_secret_replace_in_env_32chars',
    refreshSecret: refreshSecret || 'dev_fallback_refresh_secret_replace_in_env_32chars',
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '30m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  },
  storage: {
    // Isolate automated tests to local storage unless TEST_STORAGE_DRIVER is explicitly provided (Audit S-06 / M-02)
    driver: isTest
      ? process.env.TEST_STORAGE_DRIVER || 'local'
      : process.env.STORAGE_DRIVER || 'local',
    maxSizeBytes: parseIntOrDefault(process.env.UPLOAD_MAX_SIZE_MB, 5) * 1024 * 1024,
    uploadDir: path.join(backendRoot, 'uploads'),
  },
};

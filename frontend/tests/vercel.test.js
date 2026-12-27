import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('Active Full-Stack Vercel Deployment Config (root vercel.json + api/index.mjs)', () => {
  const vercelJsonPath = path.join(repoRoot, 'vercel.json');
  const apiEntryPath = path.join(repoRoot, 'api/index.mjs');
  const vercelConfig = JSON.parse(fs.readFileSync(vercelJsonPath, 'utf8'));

  it('builds frontend/dist and installs frontend devDependencies even under NODE_ENV=production', () => {
    expect(vercelConfig.outputDirectory).toBe('frontend/dist');
    expect(vercelConfig.buildCommand).toBe('npm --prefix frontend run build');
    expect(vercelConfig.installCommand).toContain('npm --prefix backend install --omit=dev');
    expect(vercelConfig.installCommand).toContain('npm --prefix frontend install --include=dev');
    expect(vercelConfig.functions?.['api/index.mjs']?.maxDuration).toBeGreaterThanOrEqual(10);
  });

  it('routes /api and /uploads to /api/index.mjs before the SPA fallback without swallowing API paths', () => {
    expect(vercelConfig.rewrites).toEqual([
      { source: '/api/(.*)', destination: '/api/index.mjs' },
      { source: '/uploads/(.*)', destination: '/api/index.mjs' },
      { source: '/((?!api/|uploads/).*)', destination: '/index.html' },
    ]);

    const spaFallback = new RegExp(`^${vercelConfig.rewrites[2].source}$`);
    expect(spaFallback.test('/products/ao-thun')).toBe(true);
    expect(spaFallback.test('/admin/orders')).toBe(true);
    expect(spaFallback.test('/api/v1/auth/session')).toBe(false);
    expect(spaFallback.test('/uploads/sample.webp')).toBe(false);
  });

  it('configures security headers and immutable static asset caching', () => {
    const globalHeaders = vercelConfig.headers.find((h) => h.source === '/(.*)')?.headers || [];
    const headerMap = Object.fromEntries(globalHeaders.map((h) => [h.key, h.value]));
    expect(headerMap['X-Content-Type-Options']).toBe('nosniff');
    expect(headerMap['X-Frame-Options']).toBe('DENY');
    expect(headerMap['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(headerMap['Content-Security-Policy']).toContain("default-src 'self'");
    expect(headerMap['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    expect(headerMap['Permissions-Policy']).toContain('camera=()');

    const assetHeaders =
      vercelConfig.headers.find((h) => h.source === '/assets/(.*)')?.headers || [];
    expect(assetHeaders).toContainEqual({
      key: 'Cache-Control',
      value: 'public, max-age=31536000, immutable',
    });
  });

  it('provides root Serverless Function entrypoint api/index.mjs wrapping backend Express app', () => {
    expect(fs.existsSync(apiEntryPath)).toBe(true);
    const source = fs.readFileSync(apiEntryPath, 'utf8');
    expect(source).toContain("from '../backend/src/app.js'");
    expect(source).toContain('export default app');
  });

  it('configures private Vercel Schedule for hourly R2 storage cleanup and SEO static files', () => {
    const cleanupEntry = path.join(repoRoot, 'api/storage-cleanup.mjs');
    expect(fs.existsSync(cleanupEntry)).toBe(true);
    expect(vercelConfig.schedules?.['r2-storage-cleanup']).toEqual({
      function: 'api/storage-cleanup',
      schedule: '0 * * * *',
      timezone: 'Asia/Ho_Chi_Minh',
    });
    expect(fs.existsSync(path.join(repoRoot, 'frontend/public/sitemap.xml'))).toBe(true);
    expect(fs.existsSync(path.join(repoRoot, 'frontend/public/llms.txt'))).toBe(true);
  });
});

describe('Legacy Render-proxy fallback (frontend/vercel.js)', () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllEnvs());

  it('routes /api/v1 to Render before the SPA fallback when split-hosted', async () => {
    vi.stubEnv('LUCID_API_ORIGIN', 'https://test.example/');
    const { config } = await import('../vercel.js');

    expect(config.rewrites).toEqual([
      { source: '/api/v1/:path*', destination: 'https://test.example/api/v1/:path*' },
      { source: '/(.*)', destination: '/index.html' },
    ]);
  });

  it.each([
    undefined,
    'http://test.example',
    'https://test.example/api/v1',
    'https://user:pass@test.example',
  ])('rejects invalid API origin %s', async (origin) => {
    vi.stubEnv('LUCID_API_ORIGIN', origin);

    await expect(import('../vercel.js')).rejects.toThrow(
      'LUCID_API_ORIGIN must be the HTTPS origin'
    );
  });
});

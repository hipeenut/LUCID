import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import sharp from 'sharp';
import { execFileSync } from 'node:child_process';
import { createApp } from '../src/app.js';
import { pool } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { getMigrationDbConfig, runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';

function extractCookie(res, name) {
  const cookies = res.headers['set-cookie'] || [];
  const prefix = `${name}=`;
  const match = cookies.find((c) => c.startsWith(prefix));
  if (!match) return null;
  return match.slice(prefix.length).split(';')[0];
}

describe('LUCID v1.3.0 Audit Remediation & Hardening Suite', () => {
  const app = createApp();
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  let adminToken;
  let landscapePng;

  beforeAll(async () => {
    await runMigrations({ target: 'test' });
    await runSeed({ target: 'test' });
    const adminRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@lucid.local', password: demoPassword });
    expect(adminRes.status).toBe(200);
    adminToken = adminRes.body.accessToken;

    landscapePng = await sharp({
      create: { width: 1200, height: 675, channels: 3, background: { r: 30, g: 30, b: 30 } },
    })
      .png()
      .toBuffer();
  });

  describe('1. Refresh Token Rotation, Reuse Detection & Server-Side Logout', () => {
    it('rotates refresh tokens and revokes entire session family on replay reuse', async () => {
      const email = `rot-${Date.now()}-${Math.floor(Math.random() * 10000)}@lucid.local`;
      const reg = await request(app).post('/api/v1/auth/register').send({
        email,
        password: demoPassword,
        fullName: 'Rotation Test User',
      });
      expect(reg.status).toBe(201);
      // Refresh token is strictly HttpOnly cookie, never leaked in JSON
      expect(reg.body.refreshToken).toBeUndefined();
      const token1 = extractCookie(reg, 'lucid_refresh_token');
      expect(token1).toBeTruthy();

      // Rotate token1 -> token2
      const ref1 = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: token1 });
      expect(ref1.status).toBe(200);
      const token2 = extractCookie(ref1, 'lucid_refresh_token');
      expect(token2).toBeTruthy();
      expect(token2).not.toBe(token1);

      // Replay old token1 -> rejected & revokes entire session family
      const replay = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: token1 });
      expect(replay.status).toBe(401);
      expect(replay.body.code).toBe('TOKEN_REVOKED');

      // Newly issued token2 in the same family must also be revoked now
      const afterReplay = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: token2 });
      expect(afterReplay.status).toBe(401);
    });

    it('revokes single-device refresh session on logout without impacting another device, and supports allDevices', async () => {
      const email = `logout-${Date.now()}-${Math.floor(Math.random() * 10000)}@lucid.local`;
      const reg = await request(app).post('/api/v1/auth/register').send({
        email,
        password: demoPassword,
        fullName: 'Multi Device User',
      });
      expect(reg.status).toBe(201);

      const devA = await request(app)
        .post('/api/v1/auth/login')
        .send({ email, password: demoPassword });
      const devB = await request(app)
        .post('/api/v1/auth/login')
        .send({ email, password: demoPassword });
      expect(devA.status).toBe(200);
      expect(devB.status).toBe(200);

      const refreshA = extractCookie(devA, 'lucid_refresh_token');
      const refreshB = extractCookie(devB, 'lucid_refresh_token');
      expect(refreshA).toBeTruthy();
      expect(refreshB).toBeTruthy();

      // Logout device A only (single-device server-side revocation via HttpOnly refresh cookie)
      const logoutA = await request(app)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${devA.body.accessToken}`)
        .set('Cookie', [`lucid_refresh_token=${refreshA}`])
        .send({});
      expect(logoutA.status).toBe(200);

      // Device A refresh token is now rejected
      const refA = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: refreshA });
      expect(refA.status).toBe(401);

      // Device B refresh token still works
      const refB = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: refreshB });
      expect(refB.status).toBe(200);
      const refreshB2 = extractCookie(refB, 'lucid_refresh_token');

      // Logout allDevices from Device B
      const logoutAll = await request(app)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${refB.body.accessToken}`)
        .send({ allDevices: true });
      expect(logoutAll.status).toBe(200);

      // Device B access & refresh are both invalidated
      const meAfter = await request(app)
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${refB.body.accessToken}`);
      expect(meAfter.status).toBe(401);
      const refBAfter = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: refreshB2 });
      expect(refBAfter.status).toBe(401);
    });
  });

  describe('2. Public Catalog Performance, CDN Caching & Pagination Bounds', () => {
    it('serves /products/featured with CDN cache headers and zero cost fields', async () => {
      const res = await request(app).get('/api/v1/products/featured?limit=12');
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(res.body.data.length).toBeLessThanOrEqual(12);
      expect(res.headers['cache-control']).toContain('max-age=0');
      expect(res.headers['cdn-cache-control']).toContain('s-maxage=30');
      const serialized = JSON.stringify(res.body.data);
      expect(serialized).not.toContain('averageCost');
      expect(serialized).not.toContain('unitCost');
    });

    it('serves /products/variants/search without cost exposure and keeps /banners no-store', async () => {
      const [varRes, bannerRes] = await Promise.all([
        request(app).get('/api/v1/products/variants/search?limit=10'),
        request(app).get('/api/v1/banners'),
      ]);
      expect(varRes.status).toBe(200);
      expect(Array.isArray(varRes.body.data)).toBe(true);
      expect(varRes.body.data.length).toBeGreaterThan(0);
      expect(varRes.body.data.length).toBeLessThanOrEqual(10);
      expect(varRes.body.data[0]).toHaveProperty('variantId');
      expect(varRes.body.data[0]).toHaveProperty('sku');
      expect(varRes.body.data[0]).not.toHaveProperty('averageCost');
      expect(varRes.headers['cdn-cache-control']).toContain('s-maxage=30');

      expect(bannerRes.status).toBe(200);
      expect(bannerRes.headers['cache-control']).toBe('no-store');
    });

    it('rejects extreme public catalog page offsets above 1000', async () => {
      const res = await request(app).get('/api/v1/products?page=1001&limit=12');
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_PAGINATION');
    });
  });

  describe('3. Hero Banner Link Sanitization & Environment Isolation', () => {
    it('rejects unsafe javascript:/external/protocol-relative linkUrl on banner upload & update', async () => {
      for (const badUrl of ['javascript:alert(1)', 'https://evil.example', '//evil.example/path']) {
        const res = await request(app)
          .post('/api/v1/admin/banners')
          .set('Authorization', `Bearer ${adminToken}`)
          .field('title', 'Unsafe Banner Test')
          .field('linkUrl', badUrl)
          .attach('file', landscapePng, { filename: 'banner.png', contentType: 'image/png' });
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
      }

      // Valid internal linkUrl succeeds (if <10 banners; clean up via lifecycle purge)
      const listRes = await request(app)
        .get('/api/v1/admin/banners')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(listRes.status).toBe(200);
      if ((listRes.body.data || []).length < 10) {
        const okRes = await request(app)
          .post('/api/v1/admin/banners')
          .set('Authorization', `Bearer ${adminToken}`)
          .field('title', 'Safe Banner Test')
          .field('linkUrl', '/products?gender=WOMEN')
          .attach('file', landscapePng, { filename: 'banner.png', contentType: 'image/png' });
        expect(okRes.status).toBe(201);
        expect(okRes.body.linkUrl).toBe('/products?gender=WOMEN');

        const badPatch = await request(app)
          .patch(`/api/v1/admin/banners/${okRes.body.bannerId}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ linkUrl: 'javascript:void(0)' });
        expect(badPatch.status).toBe(400);

        const delRes = await request(app)
          .delete(`/api/v1/admin/banners/${okRes.body.bannerId}`)
          .set('Authorization', `Bearer ${adminToken}`);
        expect(delRes.status).toBe(204);
        const purgeRes = await request(app)
          .post('/api/v1/admin/recycle-bin/banners/purge')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            ids: [String(okRes.body.bannerId)],
            reason: 'Clean up test banner',
            confirmPermanent: true,
          });
        expect(purgeRes.status).toBe(200);
      }
    });

    it('forces local storage driver in test env and blocks insecure SSL override in production', () => {
      expect(env.storage.driver).toBe('local');
      expect(() =>
        execFileSync(process.execPath, ['-e', "import('./src/config/env.js')"], {
          cwd: process.cwd(),
          env: {
            ...process.env,
            NODE_ENV: 'production',
            JWT_ACCESS_SECRET: 'a'.repeat(40),
            JWT_REFRESH_SECRET: 'b'.repeat(40),
            CORS_ORIGIN: 'https://lucid-fashion-boutique.vercel.app',
            DB_SSL_REJECT_UNAUTHORIZED: 'false',
            DB_SSL_ALLOW_INSECURE: '',
          },
          stdio: 'pipe',
        })
      ).toThrow();
    });

    it('exports a valid Vercel Schedule handler in api/storage-cleanup.mjs', async () => {
      const mod = await import('../../api/storage-cleanup.mjs');
      expect(typeof mod.POST).toBe('function');
    });
  });

  describe('4. Migration 041 DB Hardening, Search Normalization & Optimized Views', () => {
    it('blocks direct invocation of fn_purge_variant_internal at both RBAC and purge_in_progress guard layers', async () => {
      // Layer 1: Runtime role lucid_app lacks EXECUTE privilege
      await expect(
        pool.query("SELECT public.fn_purge_variant_internal(1, 1, 'direct-bypass-test')")
      ).rejects.toThrow(/permission denied/i);

      // Layer 2: Even privileged owner/superuser cannot invoke directly without lucid.purge_in_progress = true
      const adminClient = new pg.Client(getMigrationDbConfig('test'));
      await adminClient.connect();
      try {
        await expect(
          adminClient.query("SELECT public.fn_purge_variant_internal(1, 1, 'direct-bypass-test')")
        ).rejects.toThrow(/FORBIDDEN::/);
      } finally {
        await adminClient.end();
      }
    });

    it('normalizes Vietnamese accents via fn_vi_search_norm and executes optimized vw_monthly_profit', async () => {
      const normRes = await pool.query(
        "SELECT public.fn_vi_search_norm('Áo Sơ Mi Đen Ước') AS out"
      );
      expect(normRes.rows[0].out).toBe('ao so mi den uoc');

      const profRes = await pool.query('SELECT * FROM public.vw_monthly_profit LIMIT 5');
      expect(Array.isArray(profRes.rows)).toBe(true);
    });
  });
});

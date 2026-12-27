import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { createAuthRouter } from '../src/modules/auth/auth.routes.js';
import { errorMiddleware } from '../src/middlewares/error.middleware.js';
import { pool } from '../src/config/db.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';
import { hashPassword, verifyPassword } from '../src/utils/password.js';
import { signAccessToken, signRefreshToken } from '../src/utils/jwt.js';
import { timingSafeStringEqual } from '../src/middlewares/csrf.middleware.js';

const app = createApp();
const cookieHeader = (res) => res.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ');
beforeAll(async () => {
  await runMigrations({ target: 'test' });
  await runSeed({ target: 'test' });
});

describe('T32 versioned passwords', () => {
  it.each([
    'Password123!',
    'A'.repeat(72),
    'A'.repeat(73),
    'Mật khẩu tiếng Việt ạ',
    '🔐'.repeat(32),
  ])('preserves complete UTF-8 password %#', async (password) => {
    const hash = await hashPassword(password);
    expect(await verifyPassword(password, hash)).toBe(true);
    expect(await verifyPassword(password + 'x', hash)).toBe(false);
  });
  it('rejects password length outside policy', async () => {
    await expect(hashPassword('x'.repeat(129))).rejects.toMatchObject({ statusCode: 400 });
  });
  it('legacy bcrypt remains compatible within 72 UTF-8 bytes; ambiguous inputs fail explicitly', async () => {
    const hash = await bcrypt.hash('ExistingPassword123!', 12);
    expect(await verifyPassword('ExistingPassword123!', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
    await expect(verifyPassword('ạ'.repeat(25), hash)).rejects.toMatchObject({
      code: 'LEGACY_PASSWORD_RECOVERY_REQUIRED',
    });
  });
  it('API never authenticates a different suffix beyond byte 72, including password change', async () => {
    const email = `password-audit-${Date.now()}@lucid.test`;
    const prefix = 'A'.repeat(72);
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ email, password: prefix + 'first', fullName: 'Password audit' });
    expect(reg.status).toBe(201);
    expect(
      (
        await request(app)
          .post('/api/v1/auth/login')
          .send({ email, password: prefix + 'different' })
      ).status
    ).toBe(401);
    const changed = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${reg.body.accessToken}`)
      .send({ currentPassword: prefix + 'first', newPassword: 'ạ'.repeat(30) });
    expect(changed.status).toBe(200);
    expect(
      (
        await request(app)
          .post('/api/v1/auth/login')
          .send({ email, password: 'ạ'.repeat(30) })
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .get('/api/v1/users/me')
          .set('Authorization', `Bearer ${reg.body.accessToken}`)
      ).status
    ).toBe(401);
  });
});

describe('T32 refresh security and role recovery', () => {
  it.each(['admin', 'warehouse', 'orders', 'promo', 'customer1'])(
    'recovers %s from expired/missing access; logout after refresh clears cookies',
    async (name) => {
      const login = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: `${name}@lucid.local`, password: process.env.SEED_DEMO_PASSWORD });
      expect(login.status).toBe(200);
      const user = (
        await pool.query('SELECT user_id, token_version FROM users WHERE user_id=$1', [
          login.body.userId,
        ])
      ).rows[0];
      const payload = { sub: user.user_id, tokenVersion: user.token_version };
      const expired = signAccessToken({ ...payload, iat: Math.floor(Date.now() / 1000) - 7200 });
      const cookies = cookieHeader(login).replace(
        /lucid_access_token=[^;]+/,
        `lucid_access_token=${expired}`
      );
      expect((await request(app).get('/api/v1/users/me').set('Cookie', cookies)).status).toBe(401);
      for (const csrf of [null, 'wrong']) {
        let r = request(app).post('/api/v1/auth/refresh').set('Cookie', cookies);
        if (csrf) r = r.set('X-CSRF-Token', csrf);
        expect((await r).status).toBe(403);
      }
      const refreshed = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', login.body.csrfToken);
      expect(refreshed.status).toBe(200);
      expect(refreshed.body.roles).toEqual(login.body.roles);
      const session = await request(app)
        .get('/api/v1/auth/session')
        .set('Cookie', cookieHeader(refreshed));
      expect(session.body.user.roles).toEqual(login.body.roles);
      const out = await request(app)
        .post('/api/v1/auth/logout')
        .set('Cookie', cookieHeader(refreshed))
        .set('X-CSRF-Token', refreshed.body.csrfToken)
        .send({});
      expect(out.status).toBe(200);
      expect(out.headers['set-cookie'].every((c) => c.includes('Expires=Thu, 01 Jan 1970'))).toBe(
        true
      );
      for (const token of [
        signRefreshToken({ ...payload, iat: Math.floor(Date.now() / 1000) - 8 * 86400 }),
        signRefreshToken({ ...payload, tokenVersion: user.token_version - 1 }),
        'tampered',
      ]) {
        const invalidCookies = `lucid_refresh_token=${token}; lucid_csrf_token=test`;
        expect(
          (
            await request(app)
              .post('/api/v1/auth/refresh')
              .set('Cookie', invalidCookies)
              .set('X-CSRF-Token', 'test')
          ).status
        ).toBe(401);
      }
    }
  );
  it('blocks untrusted origins', async () => {
    expect(
      (await request(app).post('/api/v1/auth/refresh').set('Origin', 'https://untrusted.example'))
        .status
    ).toBe(403);
  });
  it('refresh has an independent rate limiter', async () => {
    const limited = express();
    limited.use(cookieParser());
    limited.use(createAuthRouter({ refreshLimit: 2 }));
    limited.use(errorMiddleware);
    for (let i = 0; i < 2; i++) expect((await request(limited).post('/refresh')).status).toBe(401);
    expect((await request(limited).post('/refresh')).status).toBe(429);
  });

  it('timingSafeStringEqual performs strict constant-time comparison (NEW-L04)', () => {
    expect(timingSafeStringEqual('abc123', 'abc123')).toBe(true);
    expect(timingSafeStringEqual('abc123', 'abc124')).toBe(false);
    expect(timingSafeStringEqual('abc', 'abcd')).toBe(false);
    expect(timingSafeStringEqual('', '')).toBe(false);
    expect(timingSafeStringEqual(null, 'abc')).toBe(false);
    expect(timingSafeStringEqual('abc', undefined)).toBe(false);
  });

  it('rate limits repeated failed logins per IP + normalized email without blocking other accounts or successful logins (T44)', async () => {
    const limited = express();
    limited.use(express.json());
    limited.use(cookieParser());
    limited.use(createAuthRouter({ loginAccountLimit: 3 }));
    limited.use(errorMiddleware);

    // 3 failed logins on admin@lucid.local -> 401
    for (let i = 0; i < 3; i++) {
      const r = await request(limited)
        .post('/login')
        .send({ email: 'admin@lucid.local', password: 'WrongPassword123!' });
      expect(r.status).toBe(401);
    }
    // 4th attempt with uppercase/whitespace variant of same email -> 429
    const blocked = await request(limited)
      .post('/login')
      .send({ email: '  ADMIN@LUCID.LOCAL  ', password: 'WrongPassword123!' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('TOO_MANY_REQUESTS');

    // Different account from same IP is NOT blocked, and successful logins are skipped
    for (let i = 0; i < 4; i++) {
      const ok = await request(limited)
        .post('/login')
        .send({ email: 'customer1@lucid.local', password: process.env.SEED_DEMO_PASSWORD });
      expect(ok.status).toBe(200);
    }
  });
});

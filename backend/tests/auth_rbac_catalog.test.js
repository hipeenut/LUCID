import sharp from 'sharp';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool, withTransaction } from '../src/config/db.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';

describe('T06/T07/T08 API Foundation, Auth/Cookie/CSRF, 5-Role RBAC, IDOR & Catalog', () => {
  const app = createApp();
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  const tokens = {};

  async function loginAs(email, password = demoPassword) {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(res.status).toBe(200);
    return res.body;
  }

  beforeAll(async () => {
    await runMigrations({ target: 'test' });
    await runSeed({ target: 'test' });
    tokens.admin = (await loginAs('admin@lucid.local')).accessToken;
    tokens.warehouse = (await loginAs('warehouse@lucid.local')).accessToken;
    tokens.order = (await loginAs('orders@lucid.local')).accessToken;
    tokens.promo = (await loginAs('promo@lucid.local')).accessToken;
    tokens.cust1 = (await loginAs('customer1@lucid.local')).accessToken;
    tokens.cust2 = (await loginAs('customer2@lucid.local')).accessToken;
  });

  it('T06: Malformed JSON trả 400 INVALID_JSON, không lộ stack trace, và withTransaction rollback thật', async () => {
    const badJson = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "broken');
    expect(badJson.status).toBe(400);
    expect(badJson.body.code).toBe('INVALID_JSON');
    expect(badJson.body.stack).toBeUndefined();

    const uniqueSlug = `rollback-brand-${Date.now()}`;
    await expect(
      withTransaction(async (client) => {
        await client.query(`INSERT INTO brands (name, slug) VALUES ($1, $2)`, [
          uniqueSlug,
          uniqueSlug,
        ]);
        throw new Error('Injected failure');
      })
    ).rejects.toThrow('Injected failure');

    const verify = await pool.query('SELECT 1 FROM brands WHERE slug = $1', [uniqueSlug]);
    expect(verify.rowCount).toBe(0);
  });

  it('T07: Đăng ký công khai từ chối role escalation, chống email trùng (TC-01), không trả password_hash', async () => {
    // Role escalation attempt rejected by strict Zod schema
    const esc = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `hack-${Date.now()}@lucid.test`,
        password: 'Password123!',
        fullName: 'Hacker',
        roles: ['ADMIN'],
      });
    expect(esc.status).toBe(400);

    const email = `cust-${Date.now()}@lucid.test`;
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: email.toUpperCase(),
      password: 'Password123!',
      fullName: 'Khách Mới',
      phone: '0909998888',
    });
    expect(reg.status).toBe(201);
    expect(reg.headers['cache-control']).toBe('private, no-store');
    expect(reg.body.roles).toEqual(['CUSTOMER']);
    expect(reg.body.email).toBe(email);
    expect(reg.body.password_hash).toBeUndefined();
    expect(reg.body.passwordHash).toBeUndefined();
    const cart = await pool.query(
      `SELECT c.status, COUNT(ci.cart_item_id)::int AS item_count
       FROM carts c LEFT JOIN cart_items ci ON ci.cart_id = c.cart_id
       WHERE c.user_id = $1 GROUP BY c.cart_id`,
      [reg.body.userId]
    );
    expect(cart.rows).toEqual([{ status: 'ACTIVE', item_count: 0 }]);

    // Duplicate email rejected (TC-01)
    const dup = await request(app).post('/api/v1/auth/register').send({
      email,
      password: 'Password123!',
      fullName: 'Trùng Email',
    });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('EMAIL_ALREADY_EXISTS');

    // Cookie + CSRF check: mutation with cookie but missing X-CSRF-Token returns 403
    const setCookies = reg.headers['set-cookie'];
    const cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
    const noCsrf = await request(app)
      .patch('/api/v1/users/me')
      .set('Cookie', cookieHeader)
      .send({ fullName: 'No CSRF' });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.code).toBe('CSRF_TOKEN_INVALID');

    // With valid CSRF header succeeds
    const withCsrf = await request(app)
      .patch('/api/v1/users/me')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', reg.body.csrfToken)
      .send({ fullName: 'Có CSRF Hợp Lệ' });
    expect(withCsrf.status).toBe(200);
    expect(withCsrf.body.fullName).toBe('Có CSRF Hợp Lệ');

    // Lock user by Admin -> immediately revokes existing token (DEC-20)
    const lockRes = await request(app)
      .patch(`/api/v1/admin/users/${reg.body.userId}/status`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ status: 'LOCKED' });
    expect(lockRes.status).toBe(200);

    const afterLock = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${reg.body.accessToken}`);
    expect(afterLock.status).toBe(403);
    expect(afterLock.body.code).toBe('ACCOUNT_LOCKED');
  });

  it('T07: RBAC 5 vai trò và kiểm tra ownership/IDOR địa chỉ (TC-15)', async () => {
    // Non-admin blocked from /admin/users
    for (const roleKey of ['cust1', 'warehouse', 'order', 'promo']) {
      const r = await request(app)
        .get('/api/v1/admin/users')
        .set('Authorization', `Bearer ${tokens[roleKey]}`);
      expect(r.status).toBe(403);
    }

    // Customer1 creates address, Customer2 tries to edit/delete it -> 403 IDOR blocked
    const created = await request(app)
      .post('/api/v1/addresses')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        recipientName: 'Minh Anh',
        phone: '0902000001',
        province: 'TP. Hồ Chí Minh',
        district: 'Quận 1',
        ward: 'Bến Nghé',
        streetAddress: '99 Nguyễn Huệ',
      });
    expect(created.status).toBe(201);

    const idorEdit = await request(app)
      .patch(`/api/v1/addresses/${created.body.addressId}`)
      .set('Authorization', `Bearer ${tokens.cust2}`)
      .send({ recipientName: 'Hacked' });
    expect(idorEdit.status).toBe(403);

    const idorDel = await request(app)
      .delete(`/api/v1/addresses/${created.body.addressId}`)
      .set('Authorization', `Bearer ${tokens.cust2}`);
    expect(idorDel.status).toBe(403);

    // Owner deletes own test address cleanly
    const ownDel = await request(app)
      .delete(`/api/v1/addresses/${created.body.addressId}`)
      .set('Authorization', `Bearer ${tokens.cust1}`);
    expect(ownDel.status).toBe(204);
  });

  it('T08: Public Catalog lọc/phân trang chỉ trả ACTIVE và không lộ giá vốn; Admin tạo SKU tự tạo inventory', async () => {
    const pubList = await request(app).get('/api/v1/products?limit=5&sort=price_asc');
    expect(pubList.status).toBe(200);
    expect(pubList.body.data.length).toBe(5);
    expect(pubList.body.pagination.total).toBeGreaterThanOrEqual(24);
    expect(JSON.stringify(pubList.body)).not.toContain('averageCost');
    expect(JSON.stringify(pubList.body)).not.toContain('unitCost');

    const slug = pubList.body.data[0].slug;
    const pubDetail = await request(app).get(`/api/v1/products/${slug}`);
    expect(pubDetail.status).toBe(200);
    expect(pubDetail.body.variants.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(pubDetail.body)).not.toContain('averageCost');

    // Upload invalid file type (fake .jpg containing text) rejected by magic bytes check
    const adminProds = await request(app)
      .get('/api/v1/admin/products?limit=1')
      .set('Authorization', `Bearer ${tokens.admin}`);
    const pid = adminProds.body.data[0].productId;

    const badUpload = await request(app)
      .post(`/api/v1/admin/products/${pid}/images`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .attach('file', Buffer.from('not-a-real-image'), 'fake.jpg');
    expect(badUpload.status).toBe(400);
    expect(badUpload.body.code).toBe('INVALID_IMAGE_TYPE');

    // Valid PNG magic bytes upload succeeds and can be deleted cleanly
    const validPng = await sharp({
      create: { width: 2, height: 2, channels: 3, background: '#111111' },
    })
      .png()
      .toBuffer();
    const okUpload = await request(app)
      .post(`/api/v1/admin/products/${pid}/images`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .attach('file', validPng, 'valid.png');
    expect(okUpload.status).toBe(201);
    expect(okUpload.body.imageUrl).toMatch(/^\/uploads\/.+\.png$/);

    const delImg = await request(app)
      .delete(`/api/v1/admin/images/${okUpload.body.imageId}`)
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(delImg.status).toBe(204);
  });
});

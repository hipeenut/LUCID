import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/config/db.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';

describe('Storefront Enhancements: Saved Vouchers Wallet, Flash Sale Grouping & Search Accuracy', () => {
  const app = createApp();
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  const tokens = {};

  async function loginAs(email) {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: demoPassword });
    expect(res.status).toBe(200);
    return res.body.accessToken;
  }

  beforeAll(async () => {
    await runMigrations({ target: 'test' });
    await runSeed({ target: 'test' });
    tokens.admin = await loginAs('admin@lucid.local');
    tokens.promo = await loginAs('promo@lucid.local');
    tokens.cust1 = await loginAs('customer1@lucid.local');
  });

  it('customer can save vouchers by code/ID, list saved wallet, remove saved voucher, and RBAC blocks non-customers', async () => {
    const now = new Date();
    const startAt = new Date(now.getTime() - 3600_000).toISOString();
    const endAt = new Date(now.getTime() + 7 * 86400_000).toISOString();
    const code = `WALLET${Date.now().toString().slice(-5)}`;

    const promoRes = await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        name: `Test Wallet Promo ${code}`,
        type: 'VOUCHER',
        discountType: 'FIXED_AMOUNT',
        discountValue: '50000.00',
        minOrderValue: '300000.00',
        startAt,
        endAt,
        status: 'ACTIVE',
      });
    expect(promoRes.status).toBe(201);

    const vRes = await request(app)
      .post('/api/v1/admin/vouchers')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        promotionId: promoRes.body.promotionId,
        code,
        usageLimit: 100,
      });
    expect(vRes.status).toBe(201);
    const voucherId = vRes.body.voucherId;

    // Unauthenticated & non-customer blocked
    const unauthRes = await request(app).get('/api/v1/vouchers/saved');
    expect(unauthRes.status).toBe(401);

    const staffRes = await request(app)
      .get('/api/v1/vouchers/saved')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(staffRes.status).toBe(403);

    // Available list includes newly created active voucher
    const availRes = await request(app)
      .get('/api/v1/vouchers/available')
      .set('Authorization', `Bearer ${tokens.cust1}`);
    expect(availRes.status).toBe(200);
    const foundAvail = availRes.body.data.find((x) => x.code === code);
    expect(foundAvail).toBeTruthy();
    expect(foundAvail.isSaved).toBe(false);

    // Save by code (case-insensitive)
    const saveRes = await request(app)
      .post('/api/v1/vouchers/saved')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ code: code.toLowerCase() });
    expect(saveRes.status).toBe(201);
    expect(saveRes.body.code).toBe(code);
    expect(saveRes.body.isSaved).toBe(true);
    expect(saveRes.body.isUsable).toBe(true);

    // Idempotent re-save by voucherId
    const resaveRes = await request(app)
      .post('/api/v1/vouchers/saved')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ voucherId });
    expect(resaveRes.status).toBe(201);

    // Saved list contains voucher exactly once
    const savedList = await request(app)
      .get('/api/v1/vouchers/saved')
      .set('Authorization', `Bearer ${tokens.cust1}`);
    expect(savedList.status).toBe(200);
    const matches = savedList.body.data.filter((x) => x.code === code);
    expect(matches).toHaveLength(1);

    // Remove from saved wallet
    const delRes = await request(app)
      .delete(`/api/v1/vouchers/saved/${voucherId}`)
      .set('Authorization', `Bearer ${tokens.cust1}`);
    expect(delRes.status).toBe(204);

    const afterDel = await request(app)
      .get('/api/v1/vouchers/saved')
      .set('Authorization', `Bearer ${tokens.cust1}`);
    expect(afterDel.body.data.some((x) => x.code === code)).toBe(false);
  });

  it('GET /api/v1/flash-sales groups multi-variant products into one card per (promotionId, productId)', async () => {
    const multiVariantProduct = await pool.query(
      `SELECT p.product_id, array_agg(v.variant_id ORDER BY v.variant_id) AS variant_ids
       FROM products p
       JOIN product_variants v ON v.product_id = p.product_id AND v.status = 'ACTIVE'
       WHERE p.status = 'ACTIVE'
       GROUP BY p.product_id
       HAVING COUNT(v.variant_id) >= 3
       ORDER BY p.product_id ASC
       LIMIT 1`
    );
    expect(multiVariantProduct.rowCount).toBe(1);
    const { product_id: productId, variant_ids: variantIds } = multiVariantProduct.rows[0];

    const now = new Date();
    const fsRes = await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        name: `Test Dedupe Flash Sale ${Date.now()}`,
        type: 'FLASH_SALE',
        discountType: 'PERCENT',
        discountValue: '20.00',
        startAt: new Date(now.getTime() - 3600_000).toISOString(),
        endAt: new Date(now.getTime() + 86400_000).toISOString(),
        status: 'ACTIVE',
        products: variantIds
          .slice(0, 3)
          .map((vid) => ({ variantId: String(vid), quantityLimit: 10 })),
      });
    expect(fsRes.status).toBe(201);
    const promotionId = fsRes.body.promotionId;

    const publicFs = await request(app).get('/api/v1/flash-sales');
    expect(publicFs.status).toBe(200);
    const forPromo = publicFs.body.data.filter(
      (item) => String(item.promotionId) === String(promotionId)
    );
    expect(forPromo).toHaveLength(1);
    expect(String(forPromo[0].productId)).toBe(String(productId));
    expect(Number(forPromo[0].variantCount)).toBe(3);
    expect(Number(forPromo[0].quantityLimit)).toBe(30);
  });

  it('GET /api/v1/products search handles Vietnamese & ASCII "áo thun" / "ao thun" without leaking Cardigan or Áo Len', async () => {
    for (const q of ['áo thun', 'ÁO THUN', 'ao thun']) {
      const res = await request(app).get('/api/v1/products').query({ search: q, limit: 50 });
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      for (const product of res.body.data) {
        const folded = `${product.name} ${product.brandName}`
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase();
        expect(folded).toContain('ao thun');
        expect(product.name.toLowerCase()).not.toContain('cardigan');
        expect(product.name.toLowerCase()).not.toContain('áo len');
      }
    }
  });
});

import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/config/db.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';

const app = createApp();
let token;
let variantId;
let supplierId;
const call = (method, path, body) => {
  const req = request(app);
  return req[method]('/api/v1' + path)
    .set('Authorization', `Bearer ${token}`)
    .send(body);
};
beforeAll(async () => {
  await runMigrations({ target: 'test' });
  await runSeed({ target: 'test' });
  const r = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'admin@lucid.local', password: process.env.SEED_DEMO_PASSWORD });
  expect(r.status).toBe(200);
  token = r.body.accessToken;
  variantId = (
    await pool.query('SELECT variant_id FROM product_variants ORDER BY variant_id LIMIT 1')
  ).rows[0].variant_id;
  supplierId = (await pool.query('SELECT supplier_id FROM suppliers ORDER BY supplier_id LIMIT 1'))
    .rows[0].supplier_id;
});
describe('T35 transactional gallery', () => {
  it('orders/changes primary/concurrent writes/deletes primary without duplicate or missing primary', async () => {
    const refs = (
      await pool.query('SELECT category_id,brand_id FROM products ORDER BY product_id LIMIT 1')
    ).rows[0];
    const slug = `gallery-audit-${Date.now()}`;
    const p = await call('post', '/admin/products', {
      name: 'Gallery Audit',
      slug,
      categoryId: refs.category_id,
      brandId: refs.brand_id,
      gender: 'UNISEX',
    });
    expect(p.status).toBe(201);
    const pid = p.body.productId;
    const ids = [];
    const png = await sharp({ create: { width: 3, height: 3, channels: 3, background: 'white' } })
      .png()
      .toBuffer();
    for (let i = 0; i < 3; i++) {
      const u = await request(app)
        .post(`/api/v1/admin/products/${pid}/images`)
        .set('Authorization', `Bearer ${token}`)
        .attach('file', png, 'test.png');
      expect(u.status).toBe(201);
      ids.push(u.body.imageId);
    }
    const reverse = [...ids].reverse();
    expect(
      (
        await call('patch', `/admin/products/${pid}/images`, {
          imageIds: reverse,
          primaryImageId: ids[1],
        })
      ).status
    ).toBe(200);
    const detail = await call('get', `/admin/products/${pid}`);
    expect(detail.body.images.map((i) => i.imageId)).toEqual(reverse);
    expect(detail.body.images.filter((i) => i.isPrimary).map((i) => i.imageId)).toEqual([ids[1]]);
    const invalid = await call('patch', `/admin/products/${pid}/images`, {
      imageIds: [ids[0], ids[0], ids[2]],
      primaryImageId: ids[0],
    });
    expect(invalid.status).toBe(409);
    const concurrent = await Promise.all(
      ids
        .slice(0, 2)
        .map((id) =>
          call('patch', `/admin/products/${pid}/images`, { imageIds: ids, primaryImageId: id })
        )
    );
    expect(concurrent.map((r) => r.status)).toEqual([200, 200]);
    const primary = (
      await pool.query('SELECT image_id FROM product_images WHERE product_id=$1 AND is_primary', [
        pid,
      ])
    ).rows;
    expect(primary).toHaveLength(1);
    expect((await call('delete', `/admin/images/${primary[0].image_id}`)).status).toBe(204);
    expect(
      (
        await pool.query(
          'SELECT COUNT(*)::int AS n FROM product_images WHERE product_id=$1 AND is_primary',
          [pid]
        )
      ).rows[0].n
    ).toBe(1);
    for (const id of ids.filter((id) => id !== primary[0].image_id))
      expect((await call('delete', `/admin/images/${id}`)).status).toBe(204);
    expect(
      (await pool.query('SELECT COUNT(*)::int AS n FROM product_images WHERE product_id=$1', [pid]))
        .rows[0].n
    ).toBe(0);
  });
});
describe('T35 pagination with more than two pages', () => {
  it.each([
    [
      'stock-receipts',
      'receiptId',
      () => ({ supplierId, items: [{ variantId, quantity: 1, unitCost: '100.0000' }] }),
    ],
    [
      'stock-issues',
      'issueId',
      () => ({ reason: 'Pagination audit', items: [{ variantId, quantity: 1 }] }),
    ],
    [
      'stock-checks',
      'checkId',
      () => ({ reason: 'Pagination audit', items: [{ variantId, countedQty: 0 }] }),
    ],
    [
      'promotions',
      'promotionId',
      () => ({
        name: `Pagination ${Date.now()}-${Math.random()}`,
        type: 'FREE_SHIPPING',
        discountType: 'FREE_SHIP',
        discountValue: '30000',
        startAt: new Date().toISOString(),
        endAt: new Date(Date.now() + 86400000).toISOString(),
        status: 'DRAFT',
      }),
    ],
  ])(
    '%s exposes every record exactly once with state/search/invalid-page handling',
    async (endpoint, key, input) => {
      for (let i = 0; i < 41; i++)
        expect((await call('post', `/admin/${endpoint}`, input())).status).toBe(201);
      const first = await call('get', `/admin/${endpoint}?limit=20`);
      expect(first.status).toBe(200);
      expect(first.body.pagination.total).toBeGreaterThan(40);
      const ids = [...first.body.data.map((r) => r[key])];
      for (let page = 2; page <= first.body.pagination.totalPages; page++) {
        const r = await call('get', `/admin/${endpoint}?limit=20&page=${page}`);
        expect(r.status).toBe(200);
        ids.push(...r.body.data.map((v) => v[key]));
      }
      expect(new Set(ids).size).toBe(first.body.pagination.total);
      expect(ids.length).toBe(first.body.pagination.total);
      const empty = await call('get', `/admin/${endpoint}?page=1000000&limit=20`);
      expect(empty.status).toBe(200);
      expect(empty.body.data).toEqual([]);
      for (const page of ['abc', '0', '-1', '9007199254740992'])
        expect((await call('get', `/admin/${endpoint}?page=${page}`)).status).toBe(400);
      const filtered = await call('get', `/admin/${endpoint}?status=DRAFT&limit=10`);
      expect(filtered.body.data.every((v) => v.status === 'DRAFT')).toBe(true);
      const closedStatus =
        endpoint === 'stock-checks' ? 'APPROVED' : endpoint === 'promotions' ? 'ENDED' : 'POSTED';
      const filteredClosed = await call(
        'get',
        `/admin/${endpoint}?status=${closedStatus}&limit=10`
      );
      expect(filteredClosed.status).toBe(200);
      expect(filteredClosed.body.data.every((v) => v.status === closedStatus)).toBe(true);
      const noMatch = await call(
        'get',
        `/admin/${endpoint}?search=__NO_SUCH_RECORD_99999__&limit=10`
      );
      expect(noMatch.status).toBe(200);
      expect(noMatch.body.pagination.total).toBe(0);
      expect(noMatch.body.data).toEqual([]);
      const searchField = {
        'stock-receipts': 'receiptCode',
        'stock-issues': 'issueCode',
        'stock-checks': 'checkCode',
      }[endpoint];
      const search = endpoint === 'promotions' ? 'Pagination' : first.body.data[0][searchField];
      const found = await call(
        'get',
        `/admin/${endpoint}?search=${encodeURIComponent(search)}&limit=10`
      );
      expect(found.body.pagination.total).toBeGreaterThan(0);
      expect(found.body.data.length).toBeGreaterThan(0);
      if (searchField) {
        expect(found.body.pagination.total).toBe(1);
        expect(found.body.data).toHaveLength(1);
        expect(found.body.data[0][searchField]).toBe(search);
      }
      expect((await call('get', `/admin/${endpoint}?limit=10000`)).body.pagination.limit).toBe(100);
    }
  );

  it('admin vouchers supports pagination, search, status filter and invalid page handling (T45)', async () => {
    const stamp = Date.now();
    const startAt = new Date(Date.now() - 86400000).toISOString();
    const endAt = new Date(Date.now() + 86400000).toISOString();
    const promo = await call('post', '/admin/promotions', {
      name: `Voucher Page Promo ${stamp}`,
      type: 'VOUCHER',
      discountType: 'PERCENT',
      discountValue: '10',
      startAt,
      endAt,
      voucherCode: `VPBASE${stamp}`,
    });
    expect(promo.status).toBe(201);
    const createdCodes = [`VPBASE${stamp}`];
    for (let i = 0; i < 22; i++) {
      const code = `VP${stamp}X${i}`;
      const r = await call('post', '/admin/vouchers', {
        promotionId: promo.body.promotionId,
        code,
        usageLimit: 5,
      });
      expect(r.status).toBe(201);
      createdCodes.push(code);
    }

    const first = await call('get', '/admin/vouchers?limit=10&page=1');
    expect(first.status).toBe(200);
    expect(first.body.pagination.total).toBeGreaterThanOrEqual(23);
    expect(first.body.pagination.totalPages).toBeGreaterThanOrEqual(3);
    const ids = [...first.body.data.map((v) => v.voucherId)];
    for (let page = 2; page <= first.body.pagination.totalPages; page++) {
      const r = await call('get', `/admin/vouchers?limit=10&page=${page}`);
      expect(r.status).toBe(200);
      ids.push(...r.body.data.map((v) => v.voucherId));
    }
    expect(new Set(ids).size).toBe(first.body.pagination.total);
    expect(ids.length).toBe(first.body.pagination.total);

    for (const bad of ['abc', '0', '-1', '9007199254740992']) {
      expect((await call('get', `/admin/vouchers?page=${bad}`)).status).toBe(400);
    }
    expect((await call('get', '/admin/vouchers?limit=10000')).body.pagination.limit).toBe(100);
    const found = await call(
      'get',
      `/admin/vouchers?search=${encodeURIComponent(createdCodes[5])}`
    );
    expect(found.status).toBe(200);
    expect(found.body.pagination.total).toBe(1);
    expect(found.body.data[0].code).toBe(createdCodes[5]);

    const noMatch = await call('get', '/admin/vouchers?search=__NO_SUCH_VOUCHER_99999__');
    expect(noMatch.status).toBe(200);
    expect(noMatch.body.pagination.total).toBe(0);
    expect(noMatch.body.data).toEqual([]);

    const activeList = await call(
      'get',
      `/admin/vouchers?status=ACTIVE&promotionId=${promo.body.promotionId}&limit=50`
    );
    expect(activeList.status).toBe(200);
    expect(activeList.body.data.every((v) => v.status === 'ACTIVE')).toBe(true);
    expect(activeList.body.pagination.total).toBe(23);

    const pausedList = await call(
      'get',
      `/admin/vouchers?status=PAUSED&promotionId=${promo.body.promotionId}`
    );
    expect(pausedList.status).toBe(200);
    expect(pausedList.body.pagination.total).toBe(0);
  });
});

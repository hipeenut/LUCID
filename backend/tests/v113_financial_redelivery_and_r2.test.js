import { fixtureSelection } from './support/cartSelection.js';
import crypto from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import pg from 'pg';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool, withTransaction } from '../src/config/db.js';
import { getMigrationDbConfig, runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';
import { setupRolesAndGrants } from '../src/db/setupRoles.js';
import {
  finishR2Upload,
  lockR2Upload,
  queueR2Cleanup,
  reserveR2Upload,
  runR2Cleanup,
  scheduleImmediateR2Cleanup,
} from '../src/services/storageCleanup.service.js';
import {
  getR2Config,
  ownedR2Key,
  prepareR2BannerObject,
  prepareR2Object,
} from '../src/services/r2.service.js';
import { S3Client } from '@aws-sdk/client-s3';

const app = createApp();
let adminToken;
let orderToken;
let warehouseToken;
let catId;
let brandId;
let supplierId;
let colorIds;
let sizeIds;
let ownerClient;

async function login(email, password = process.env.SEED_DEMO_PASSWORD) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  expect(res.status, `login ${email}`).toBe(200);
  return res.body.accessToken;
}

async function createCustomerAndAddress(tag) {
  const email = `v113-${tag}-${crypto.randomBytes(4).toString('hex')}@lucid.test`;
  const password = process.env.SEED_DEMO_PASSWORD;
  const reg = await request(app)
    .post('/api/v1/auth/register')
    .send({
      fullName: `V113 ${tag}`,
      email,
      phone: '0909111222',
      password,
    });
  expect(reg.status).toBe(201);
  const token = reg.body.accessToken || (await login(email, password));
  const userId =
    reg.body.user?.userId ||
    reg.body.userId ||
    (await pool.query('SELECT user_id FROM users WHERE email = $1', [email])).rows[0].user_id;
  const addr = await request(app)
    .post('/api/v1/addresses')
    .set('Authorization', `Bearer ${token}`)
    .send({
      recipientName: `V113 ${tag}`,
      phone: '0909111222',
      province: 'TP. Hồ Chí Minh',
      district: 'Quận 1',
      ward: 'Bến Nghé',
      streetAddress: '123 Đồng Khởi',
      isDefault: true,
    });
  expect(addr.status).toBe(201);
  return { token, userId, addressId: addr.body.addressId };
}

async function createStockedSku(tag, price, cost, qty = 20) {
  const slug = `v113-${tag}-${crypto.randomBytes(4).toString('hex')}`;
  const skuCode = `V113-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const prod = await request(app)
    .post('/api/v1/admin/products')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ name: `V113 ${tag}`, slug, categoryId: catId, brandId, gender: 'UNISEX' });
  expect(prod.status).toBe(201);
  const variant = await request(app)
    .post(`/api/v1/admin/products/${prod.body.productId}/variants`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ colorId: colorIds[0], sizeId: sizeIds[0], sku: skuCode, sellingPrice: String(price) });
  expect(variant.status).toBe(201);
  const rcpt = await request(app)
    .post('/api/v1/admin/stock-receipts')
    .set('Authorization', `Bearer ${warehouseToken}`)
    .send({
      supplierId,
      items: [{ variantId: variant.body.variantId, quantity: qty, unitCost: String(cost) }],
    });
  expect(rcpt.status).toBe(201);
  const post = await request(app)
    .post(`/api/v1/admin/stock-receipts/${rcpt.body.receiptId}/post`)
    .set('Authorization', `Bearer ${warehouseToken}`)
    .send({});
  expect(post.status).toBe(200);
  return { productId: prod.body.productId, variantId: variant.body.variantId, sku: skuCode };
}

async function placeAndDeliverOrder(custToken, addressId, items, { collectCod = true } = {}) {
  for (const it of items) {
    const add = await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ variantId: it.variantId, quantity: it.quantity });
    expect(add.status).toBe(200);
  }
  const ord = await request(app)
    .post('/api/v1/orders')
    .set('Authorization', `Bearer ${custToken}`)
    .send({ selectedCartItemIds: await fixtureSelection(app, custToken), addressId });
  expect(ord.status).toBe(201);
  const oid = ord.body.order_id;
  await request(app)
    .patch(`/api/v1/admin/orders/${oid}/status`)
    .set('Authorization', `Bearer ${orderToken}`)
    .send({ status: 'CONFIRMED' })
    .expect(200);
  await request(app)
    .patch(`/api/v1/admin/orders/${oid}/status`)
    .set('Authorization', `Bearer ${orderToken}`)
    .send({ status: 'PACKING' })
    .expect(200);
  await request(app)
    .post(`/api/v1/admin/orders/${oid}/issue-stock`)
    .set('Authorization', `Bearer ${warehouseToken}`)
    .send({})
    .expect(200);
  await request(app)
    .patch(`/api/v1/admin/orders/${oid}/status`)
    .set('Authorization', `Bearer ${orderToken}`)
    .send({ status: 'SHIPPING' })
    .expect(200);
  await request(app)
    .patch(`/api/v1/admin/orders/${oid}/status`)
    .set('Authorization', `Bearer ${orderToken}`)
    .send({ status: 'DELIVERED' })
    .expect(200);
  if (collectCod) {
    await request(app)
      .post(`/api/v1/admin/orders/${oid}/confirm-cod`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({})
      .expect(200);
  }
  const detail = await request(app)
    .get(`/api/v1/orders/${oid}`)
    .set('Authorization', `Bearer ${custToken}`)
    .expect(200);
  return detail.body;
}

beforeAll(async () => {
  await runMigrations({ target: 'test' });
  await setupRolesAndGrants({ target: 'test' });
  await runSeed({ target: 'test' });
  adminToken = await login('admin@lucid.local');
  orderToken = await login('orders@lucid.local');
  warehouseToken = await login('warehouse@lucid.local');
  catId = (await pool.query('SELECT category_id FROM categories ORDER BY category_id LIMIT 1'))
    .rows[0].category_id;
  brandId = (await pool.query('SELECT brand_id FROM brands ORDER BY brand_id LIMIT 1')).rows[0]
    .brand_id;
  supplierId = (await pool.query('SELECT supplier_id FROM suppliers ORDER BY supplier_id LIMIT 1'))
    .rows[0].supplier_id;
  colorIds = (await pool.query('SELECT color_id FROM colors ORDER BY color_id LIMIT 2')).rows.map(
    (r) => r.color_id
  );
  sizeIds = (await pool.query('SELECT size_id FROM sizes ORDER BY size_id LIMIT 2')).rows.map(
    (r) => r.size_id
  );
  ownerClient = new pg.Client(getMigrationDbConfig('test'));
  await ownerClient.connect();
});

afterAll(async () => {
  if (ownerClient) await ownerClient.end();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('F18: Redelivery & Max 3 Delivery Attempts', () => {
  it('enforces max 3 delivery attempts, allows redelivery up to attempt 3, and blocks attempt 4 with 409', async () => {
    const cust = await createCustomerAndAddress('f18-max');
    const sku = await createStockedSku('f18-max', 500000, 200000, 10);
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ variantId: sku.variantId, quantity: 1 })
      .expect(200);
    const ord = (
      await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${cust.token}`)
        .send({
          selectedCartItemIds: await fixtureSelection(app, cust.token),
          addressId: cust.addressId,
        })
        .expect(201)
    ).body;
    const oid = ord.order_id;

    await request(app)
      .patch(`/api/v1/admin/orders/${oid}/status`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({ status: 'CONFIRMED' })
      .expect(200);
    await request(app)
      .patch(`/api/v1/admin/orders/${oid}/status`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({ status: 'PACKING' })
      .expect(200);
    await request(app)
      .post(`/api/v1/admin/orders/${oid}/issue-stock`)
      .set('Authorization', `Bearer ${warehouseToken}`)
      .send({})
      .expect(200);

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await request(app)
        .patch(`/api/v1/admin/orders/${oid}/status`)
        .set('Authorization', `Bearer ${orderToken}`)
        .send({ status: 'SHIPPING' })
        .expect(200);
      const mid = (
        await pool.query('SELECT status, delivery_attempt_count FROM orders WHERE order_id = $1', [
          oid,
        ])
      ).rows[0];
      expect(mid).toEqual({ status: 'SHIPPING', delivery_attempt_count: attempt });
      await request(app)
        .patch(`/api/v1/admin/orders/${oid}/status`)
        .set('Authorization', `Bearer ${orderToken}`)
        .send({ status: 'DELIVERY_FAILED', reason: `Khách vắng mặt lần ${attempt}` })
        .expect(200);
    }

    // 4th attempt MUST be blocked
    const fourth = await request(app)
      .patch(`/api/v1/admin/orders/${oid}/status`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({ status: 'SHIPPING' });
    expect(fourth.status).toBe(409);
    expect(fourth.body.code).toBe('MAX_DELIVERY_ATTEMPTS_EXCEEDED');

    // Reconcile return & verify further redelivery is blocked with ALREADY_RECONCILED
    await request(app)
      .post(`/api/v1/admin/orders/${oid}/reconcile-return`)
      .set('Authorization', `Bearer ${warehouseToken}`)
      .send({ note: 'Hoàn nguyên vẹn sau 3 lần giao thất bại' })
      .expect(200);
    const inv = (
      await pool.query(
        'SELECT quantity_on_hand, quantity_reserved FROM inventory WHERE variant_id = $1',
        [sku.variantId]
      )
    ).rows[0];
    expect(inv).toEqual({ quantity_on_hand: 10, quantity_reserved: 0 });
    const afterRec = await request(app)
      .patch(`/api/v1/admin/orders/${oid}/status`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({ status: 'SHIPPING' });
    expect(afterRec.status).toBe(409);
    expect(afterRec.body.code).toBe('ALREADY_RECONCILED');
  });

  it('completes cleanly when redelivery succeeds on attempt 2 without double stock issue', async () => {
    const cust = await createCustomerAndAddress('f18-ok');
    const sku = await createStockedSku('f18-ok', 400000, 150000, 10);
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ variantId: sku.variantId, quantity: 2 })
      .expect(200);
    const oid = (
      await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${cust.token}`)
        .send({
          selectedCartItemIds: await fixtureSelection(app, cust.token),
          addressId: cust.addressId,
        })
        .expect(201)
    ).body.order_id;

    await request(app)
      .patch(`/api/v1/admin/orders/${oid}/status`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({ status: 'CONFIRMED' })
      .expect(200);
    await request(app)
      .patch(`/api/v1/admin/orders/${oid}/status`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({ status: 'PACKING' })
      .expect(200);
    await request(app)
      .post(`/api/v1/admin/orders/${oid}/issue-stock`)
      .set('Authorization', `Bearer ${warehouseToken}`)
      .send({})
      .expect(200);
    await request(app)
      .patch(`/api/v1/admin/orders/${oid}/status`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({ status: 'SHIPPING' })
      .expect(200);
    await request(app)
      .patch(`/api/v1/admin/orders/${oid}/status`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({ status: 'DELIVERY_FAILED', reason: 'Thuê bao không liên lạc được' })
      .expect(200);
    await request(app)
      .patch(`/api/v1/admin/orders/${oid}/status`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({ status: 'SHIPPING' })
      .expect(200);
    await request(app)
      .patch(`/api/v1/admin/orders/${oid}/status`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({ status: 'DELIVERED' })
      .expect(200);
    await request(app)
      .post(`/api/v1/admin/orders/${oid}/confirm-cod`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({})
      .expect(200);

    const row = (
      await pool.query('SELECT status, delivery_attempt_count FROM orders WHERE order_id = $1', [
        oid,
      ])
    ).rows[0];
    expect(row).toEqual({ status: 'COMPLETED', delivery_attempt_count: 2 });
    const inv = (
      await pool.query(
        'SELECT quantity_on_hand, quantity_reserved FROM inventory WHERE variant_id = $1',
        [sku.variantId]
      )
    ).rows[0];
    expect(inv).toEqual({ quantity_on_hand: 8, quantity_reserved: 0 });
  });
});

describe('F41: Exchange Price Differences, Split Partial Refunds & Membership Reconciliation', () => {
  it('handles lower-price exchange (surplus refund), higher-price exchange (extra COD), and store-fault equal exchange', async () => {
    const cust = await createCustomerAndAddress('f41-exc');
    const sku1m = await createStockedSku('f41-1m', 1000000, 400000, 10);
    const sku2m = await createStockedSku('f41-2m', 2000000, 800000, 10);
    const sku25m = await createStockedSku('f41-25m', 2500000, 1000000, 10);

    // 1. Lower-price exchange: 2,000,000 -> 1,000,000 (customer fault -> shipping 30,000 on replacement, 1,000,000 surplus refund!)
    const ordLow = await placeAndDeliverOrder(cust.token, cust.addressId, [
      { variantId: sku2m.variantId, quantity: 1 },
    ]);
    const retLow = (
      await request(app)
        .post('/api/v1/returns')
        .set('Authorization', `Bearer ${cust.token}`)
        .send({
          orderId: ordLow.order_id,
          type: 'EXCHANGE',
          reason: 'Đổi mẫu rẻ hơn',
          items: [
            {
              orderItemId: ordLow.items[0].order_item_id,
              quantity: 1,
              exchangeVariantId: sku1m.variantId,
            },
          ],
        })
        .expect(201)
    ).body;
    await request(app)
      .post(`/api/v1/admin/returns/${retLow.return_id}/approve`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({ isStoreFault: false })
      .expect(200);
    await request(app)
      .post(`/api/v1/admin/returns/${retLow.return_id}/receive`)
      .set('Authorization', `Bearer ${warehouseToken}`)
      .send({})
      .expect(200);
    await request(app)
      .post(`/api/v1/admin/returns/${retLow.return_id}/inspect`)
      .set('Authorization', `Bearer ${warehouseToken}`)
      .send({
        items: [
          {
            returnItemId: retLow.items[0].return_item_id,
            condition: 'GOOD',
            acceptedQty: 1,
            restockQty: 1,
          },
        ],
      })
      .expect(200);
    const resolvedLow = (
      await request(app)
        .post(`/api/v1/admin/returns/${retLow.return_id}/resolve`)
        .set('Authorization', `Bearer ${orderToken}`)
        .send({})
        .expect(200)
    ).body;

    expect(resolvedLow.replacementOrder.subtotal).toBe('1000000.00');
    expect(resolvedLow.replacementOrder.exchange_credit_amount).toBe('1000000.00');
    expect(resolvedLow.replacementOrder.shipping_fee).toBe('30000.00');
    expect(resolvedLow.replacementOrder.total_amount).toBe('30000.00');
    expect(resolvedLow.refund.merchandise_amount).toBe('1000000.00');
    expect(resolvedLow.refund.amount).toBe('1000000.00');

    // Membership net spend after surplus refund = 2,000,000 - 1,000,000 = 1,000,000.00
    const spendAfterLow = (
      await pool.query('SELECT fn_membership_spending($1)::text AS s', [cust.userId])
    ).rows[0].s;
    expect(spendAfterLow).toBe('1000000.00');

    // 2. Higher-price exchange: 1,000,000 -> 2,500,000 (store fault -> shipping 0, extra COD = 1,500,000)
    const ordHigh = await placeAndDeliverOrder(cust.token, cust.addressId, [
      { variantId: sku1m.variantId, quantity: 1 },
    ]);
    const retHigh = (
      await request(app)
        .post('/api/v1/returns')
        .set('Authorization', `Bearer ${cust.token}`)
        .send({
          orderId: ordHigh.order_id,
          type: 'EXCHANGE',
          reason: 'Đổi mẫu cao cấp hơn (lỗi shop)',
          items: [
            {
              orderItemId: ordHigh.items[0].order_item_id,
              quantity: 1,
              exchangeVariantId: sku25m.variantId,
            },
          ],
        })
        .expect(201)
    ).body;
    await request(app)
      .post(`/api/v1/admin/returns/${retHigh.return_id}/approve`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({ isStoreFault: true })
      .expect(200);
    await request(app)
      .post(`/api/v1/admin/returns/${retHigh.return_id}/receive`)
      .set('Authorization', `Bearer ${warehouseToken}`)
      .send({})
      .expect(200);
    await request(app)
      .post(`/api/v1/admin/returns/${retHigh.return_id}/inspect`)
      .set('Authorization', `Bearer ${warehouseToken}`)
      .send({
        items: [
          {
            returnItemId: retHigh.items[0].return_item_id,
            condition: 'DEFECTIVE_STORE',
            acceptedQty: 1,
            restockQty: 0,
          },
        ],
      })
      .expect(200);
    const resolvedHigh = (
      await request(app)
        .post(`/api/v1/admin/returns/${retHigh.return_id}/resolve`)
        .set('Authorization', `Bearer ${orderToken}`)
        .send({})
        .expect(200)
    ).body;

    expect(resolvedHigh.replacementOrder.subtotal).toBe('2500000.00');
    expect(resolvedHigh.replacementOrder.exchange_credit_amount).toBe('1000000.00');
    expect(resolvedHigh.replacementOrder.shipping_fee).toBe('0.00');
    expect(resolvedHigh.replacementOrder.total_amount).toBe('1500000.00');
    expect(resolvedHigh.refund).toBeNull();

    // Complete replacement order & confirm COD -> only 1,500,000 incremental merchandise added (no double count!)
    const replId = resolvedHigh.replacementOrder.order_id;
    await request(app)
      .patch(`/api/v1/admin/orders/${replId}/status`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({ status: 'CONFIRMED' })
      .expect(200);
    await request(app)
      .patch(`/api/v1/admin/orders/${replId}/status`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({ status: 'PACKING' })
      .expect(200);
    await request(app)
      .post(`/api/v1/admin/orders/${replId}/issue-stock`)
      .set('Authorization', `Bearer ${warehouseToken}`)
      .send({})
      .expect(200);
    await request(app)
      .patch(`/api/v1/admin/orders/${replId}/status`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({ status: 'SHIPPING' })
      .expect(200);
    await request(app)
      .patch(`/api/v1/admin/orders/${replId}/status`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({ status: 'DELIVERED' })
      .expect(200);
    await request(app)
      .post(`/api/v1/admin/orders/${replId}/confirm-cod`)
      .set('Authorization', `Bearer ${orderToken}`)
      .send({})
      .expect(200);

    // Expected spend = 1,000,000 (from ordLow net) + 1,000,000 (ordHigh) + 1,500,000 (repl incremental) = 3,500,000.00
    const spendAfterHigh = (
      await pool.query('SELECT fn_membership_spending($1)::text AS s', [cust.userId])
    ).rows[0].s;
    expect(spendAfterHigh).toBe('3500000.00');
  });

  it('handles multi-step split partial refunds and rejects excess return quantity', async () => {
    const cust = await createCustomerAndAddress('f41-split');
    const skuA = await createStockedSku('f41-a', 500000, 200000, 10);
    const skuB = await createStockedSku('f41-b', 800000, 300000, 10);

    const ord = await placeAndDeliverOrder(cust.token, cust.addressId, [
      { variantId: skuA.variantId, quantity: 2 },
      { variantId: skuB.variantId, quantity: 1 },
    ]);
    const itemA = ord.items.find((i) => i.variant_id === skuA.variantId);
    const itemB = ord.items.find((i) => i.variant_id === skuB.variantId);

    const processReturn = async (
      orderItemId,
      qty,
      isStoreFault,
      condition = 'GOOD',
      restockQty = qty
    ) => {
      const r = (
        await request(app)
          .post('/api/v1/returns')
          .set('Authorization', `Bearer ${cust.token}`)
          .send({
            orderId: ord.order_id,
            type: 'RETURN',
            reason: 'Trả từng phần',
            items: [{ orderItemId, quantity: qty }],
          })
          .expect(201)
      ).body;
      await request(app)
        .post(`/api/v1/admin/returns/${r.return_id}/approve`)
        .set('Authorization', `Bearer ${orderToken}`)
        .send({ isStoreFault })
        .expect(200);
      await request(app)
        .post(`/api/v1/admin/returns/${r.return_id}/receive`)
        .set('Authorization', `Bearer ${warehouseToken}`)
        .send({})
        .expect(200);
      await request(app)
        .post(`/api/v1/admin/returns/${r.return_id}/inspect`)
        .set('Authorization', `Bearer ${warehouseToken}`)
        .send({
          items: [
            { returnItemId: r.items[0].return_item_id, condition, acceptedQty: qty, restockQty },
          ],
        })
        .expect(200);
      return (
        await request(app)
          .post(`/api/v1/admin/returns/${r.return_id}/resolve`)
          .set('Authorization', `Bearer ${orderToken}`)
          .send({})
          .expect(200)
      ).body;
    };

    const r1 = await processReturn(itemA.order_item_id, 1, false);
    const r2 = await processReturn(itemA.order_item_id, 1, false);
    const r3 = await processReturn(itemB.order_item_id, 1, true);

    expect(Number(r1.refund.merchandise_amount)).toBe(500000);
    expect(Number(r2.refund.merchandise_amount)).toBe(500000);
    expect(Number(r3.refund.merchandise_amount)).toBe(800000);

    // Total refunds must never exceed payment.amount
    const payCheck = (
      await pool.query(
        `SELECT p.amount::numeric AS paid, COALESCE(SUM(rf.amount), 0)::numeric AS refunded,
              COALESCE(SUM(rf.merchandise_amount), 0)::numeric AS merch_refunded
       FROM payments p LEFT JOIN refunds rf ON rf.payment_id = p.payment_id AND rf.status = 'COMPLETED'
       WHERE p.order_id = $1 GROUP BY p.payment_id`,
        [ord.order_id]
      )
    ).rows[0];
    expect(Number(payCheck.refunded)).toBeLessThanOrEqual(Number(payCheck.paid));
    expect(Number(payCheck.merch_refunded)).toBe(1800000);

    // Excess return rejected
    const excess = await request(app)
      .post('/api/v1/returns')
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        orderId: ord.order_id,
        type: 'RETURN',
        reason: 'Trả vượt',
        items: [{ orderItemId: itemA.order_item_id, quantity: 1 }],
      });
    expect(excess.status).toBe(409);
    expect(excess.body.code).toBe('RETURN_QUANTITY_EXCEEDED');
  });
});

describe('Phase 4: R2 Cleanup Queue, Retry Backoff, Rollback, Referenced Protection & Prefix Isolation', () => {
  const prevEnv = {};
  const setTestR2Env = (prefix = 'staging/v113-test') => {
    const next = {
      R2_ACCOUNT_ID: 'b'.repeat(32),
      R2_ENDPOINT: `https://${'b'.repeat(32)}.r2.cloudflarestorage.com`,
      R2_BUCKET_NAME: 'lucid-staging-sim',
      R2_ACCESS_KEY_ID: 'sim-access-key',
      R2_SECRET_ACCESS_KEY: 'replace_with_sim_secret_key',
      R2_PUBLIC_BASE_URL: 'https://r2-sim.example.test',
      R2_OBJECT_PREFIX: prefix,
    };
    for (const [k, v] of Object.entries(next)) {
      if (!(k in prevEnv)) prevEnv[k] = process.env[k];
      process.env[k] = v;
    }
    return getR2Config(process.env);
  };

  afterEach(async () => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await ownerClient.query(
      "DELETE FROM storage_cleanup_jobs WHERE image_url LIKE 'https://r2-sim.example.test/%'"
    );
  });

  it('deletes unreferenced rollback uploads, skips referenced originals/images, retries on failure with backoff, and enforces prefix isolation', async () => {
    await ownerClient.query(
      "DELETE FROM storage_cleanup_jobs WHERE image_url LIKE 'https://r2-sim.example.test/%'"
    );
    const cfg = setTestR2Env('staging/v113-test');
    const mk = (seed) =>
      prepareR2BannerObject(
        {
          buffer: Buffer.from(`img-${seed}-${crypto.randomUUID()}`),
          detected: { ext: '.webp', mime: 'image/webp' },
        },
        cfg
      );
    const prodCfg = getR2Config({ ...process.env, R2_OBJECT_PREFIX: '' });
    const prodObj = prepareR2Object(
      '999',
      {
        buffer: Buffer.from(`prod-${crypto.randomUUID()}`),
        detected: { ext: '.webp', mime: 'image/webp' },
      },
      prodCfg
    );

    const orphan = mk('orphan');
    const referencedBrand = mk('brand-orig');
    const flaky = mk('flaky');
    const finished = mk('finished');

    // 1. Reserve & finish (normal committed upload) -> must NOT be deleted
    await reserveR2Upload(finished.url);
    await withTransaction(async (client) => {
      await lockR2Upload(client, finished.url);
      await finishR2Upload(client, finished.url);
    });

    // 2. Reserve then simulate DB rollback -> immediate cleanup scheduled
    await reserveR2Upload(orphan.url);
    await expect(
      withTransaction(async (client) => {
        await lockR2Upload(client, orphan.url);
        throw new Error('SIMULATED_TX_FAILURE');
      })
    ).rejects.toThrow('SIMULATED_TX_FAILURE');
    await scheduleImmediateR2Cleanup(orphan.url);

    // 3. Referenced brand original image -> queued but must NOT be deleted
    const br = (
      await ownerClient.query(
        `INSERT INTO brands (name, slug, banner_image_url, banner_original_image_url) VALUES ($1, $2, $3, $4) RETURNING brand_id`,
        [
          `R2 Ref ${crypto.randomBytes(3).toString('hex')}`,
          `r2-ref-${crypto.randomBytes(3).toString('hex')}`,
          referencedBrand.url,
          referencedBrand.url,
        ]
      )
    ).rows[0];
    await queueR2Cleanup(pool, referencedBrand.url, 0);

    // 4. Flaky delete -> fails first with backoff, succeeds once due again
    await queueR2Cleanup(pool, flaky.url, 0);

    // 5. Production-prefix job -> MUST be ignored by staging/v113-test worker
    await queueR2Cleanup(pool, prodObj.url, 0);

    const deletedKeys = [];
    let failFlakyOnce = true;
    const sendSpy = vi.spyOn(S3Client.prototype, 'send').mockImplementation(async (cmd) => {
      const key = cmd?.input?.Key;
      if (key === flaky.key && failFlakyOnce) {
        failFlakyOnce = false;
        const err = new Error('Transient R2 503');
        err.$metadata = { httpStatusCode: 503 };
        throw err;
      }
      deletedKeys.push(key);
      return {};
    });

    try {
      // Run two concurrent cleanup workers -> SKIP LOCKED guarantees strictly 1 delete per orphan
      const [w1, w2] = await Promise.all([
        runR2Cleanup({ limit: 10 }),
        runR2Cleanup({ limit: 10 }),
      ]);
      expect(w1.deleted + w2.deleted).toBe(1);
      expect(w1.referenced + w2.referenced).toBe(1);
      expect(w1.failed + w2.failed).toBe(1);
      expect(deletedKeys).toEqual([orphan.key]);
      expect(deletedKeys).not.toContain(referencedBrand.key);
      expect(deletedKeys).not.toContain(finished.key);
      expect(deletedKeys).not.toContain(prodObj.key);
      expect(ownedR2Key(prodObj.url, cfg)).toBeNull();

      // Verify exponential backoff on flaky job (attempts = 1, next_attempt_at > now())
      const flakyRow = (
        await pool.query(
          `SELECT attempts, completed_at, (next_attempt_at > now() + interval '20 seconds') AS backed_off
         FROM storage_cleanup_jobs WHERE image_url = $1`,
          [flaky.url]
        )
      ).rows[0];
      expect(flakyRow).toEqual({ attempts: 1, completed_at: null, backed_off: true });

      // Attempting lockR2Upload on already-deleted orphan throws 409 IMAGE_UPLOAD_RETRY
      await expect(withTransaction((c) => lockR2Upload(c, orphan.url))).rejects.toMatchObject({
        statusCode: 409,
        code: 'IMAGE_UPLOAD_RETRY',
      });

      // Advance flaky job due time & run again -> succeeds
      await pool.query(
        'UPDATE storage_cleanup_jobs SET next_attempt_at = now() WHERE image_url = $1',
        [flaky.url]
      );
      const retryRes = await runR2Cleanup({ limit: 5 });
      expect(retryRes).toEqual({ deleted: 1, referenced: 0, failed: 0 });
      expect(deletedKeys).toEqual([orphan.key, flaky.key]);

      // Production-prefix job remains untouched (still pending)
      const prodRow = (
        await pool.query(
          'SELECT completed_at, attempts FROM storage_cleanup_jobs WHERE image_url = $1',
          [prodObj.url]
        )
      ).rows[0];
      expect(prodRow).toEqual({ completed_at: null, attempts: 0 });
      expect(sendSpy).toHaveBeenCalled();
    } finally {
      await ownerClient.query('DELETE FROM brands WHERE brand_id = $1', [br.brand_id]);
    }
  });
});

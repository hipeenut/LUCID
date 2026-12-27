import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { closePool } from '../src/config/db.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';
import { testOwnerClient } from './support/testDb.js';

const app = createApp();
const uid = () => crypto.randomUUID();
let db;
let variants;
let savedFixturePrices = [];
let adminId;

function call(customer, method, path, body) {
  const req = request(app);
  return req[method](`/api/v1${path}`).auth(customer.accessToken, { type: 'bearer' }).send(body);
}

async function register() {
  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({
      email: `cart-${uid()}@lucid.test`,
      fullName: 'Khách kiểm thử giới hạn SKU',
      password: process.env.SEED_DEMO_PASSWORD,
    });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return response.body;
}

async function collectCod(userId, amount) {
  const {
    rows: [payment],
  } = await db.query(
    `WITH purchase AS (
       INSERT INTO orders (order_code, user_id, recipient_name, recipient_phone, shipping_address_snapshot,
                           subtotal, total_amount, status, delivered_at)
       VALUES ($1, $2, 'Fixture', '0900000000', 'Fixture street', $3, $3, 'COMPLETED', now())
       RETURNING order_id
     )
     INSERT INTO payments (order_id, amount, status, collected_at)
     SELECT order_id, $3, 'COLLECTED', now() FROM purchase RETURNING order_id, payment_id`,
    [uid(), userId, amount]
  );
  return payment;
}

async function fillCart(customer, count, status = 'ACTIVE') {
  const {
    rows: [cart],
  } = await db.query(
    "UPDATE carts SET status = $2 WHERE user_id = $1 AND status = 'ACTIVE' RETURNING cart_id",
    [customer.userId, status]
  );
  await db.query(
    'INSERT INTO cart_items (cart_id, variant_id, quantity) SELECT $1, unnest($2::bigint[]), 1',
    [cart.cart_id, variants.slice(0, count)]
  );
  return cart.cart_id;
}

beforeAll(async () => {
  await runMigrations({ target: 'test' });
  await runSeed({ target: 'test' });
  db = testOwnerClient();
  await db.connect();
  const {
    rows: [roles],
  } = await db.query(
    `SELECT (SELECT user_id FROM users WHERE email = 'admin@lucid.local') AS admin,
            (SELECT user_id FROM users WHERE email = 'warehouse@lucid.local') AS warehouse,
            (SELECT min(supplier_id) FROM suppliers) AS supplier`
  );
  adminId = roles.admin;
  const {
    rows: [receipt],
  } = await db.query(
    `INSERT INTO stock_receipts (supplier_id, created_by, receipt_code) VALUES ($1, $2, $3) RETURNING receipt_id`,
    [roles.supplier, roles.warehouse, uid()]
  );
  const { rows } = await db.query(
    `INSERT INTO stock_receipt_items (receipt_id, variant_id, quantity, unit_cost)
     SELECT $1, variant_id, 5, 1000 FROM product_variants
     WHERE status = 'ACTIVE' ORDER BY variant_id LIMIT 62 RETURNING variant_id`,
    [receipt.receipt_id]
  );
  variants = rows.map((row) => row.variant_id);
  expect(variants).toHaveLength(62);
  await db.query('CALL sp_receive_stock($1, $2)', [receipt.receipt_id, roles.warehouse]);
  const { rows: origPrices } = await db.query(
    'SELECT variant_id, selling_price FROM product_variants WHERE variant_id = ANY($1::bigint[])',
    [variants]
  );
  savedFixturePrices = origPrices;
  // Isolate quantity/SKU limit tests below the 30M cart value limit (60 × 100,000 = 6M)
  await db.query(
    'UPDATE product_variants SET selling_price = 100000 WHERE variant_id = ANY($1::bigint[])',
    [variants]
  );
});

afterAll(async () => {
  if (db && savedFixturePrices.length > 0) {
    await db.query(
      `UPDATE product_variants pv SET selling_price = saved.price
       FROM unnest($1::bigint[], $2::numeric[]) AS saved(id, price) WHERE pv.variant_id = saved.id`,
      [savedFixturePrices.map((r) => r.variant_id), savedFixturePrices.map((r) => r.selling_price)]
    );
  }
  if (db) await db.end();
  await closePool();
});

it.each([
  ['Member', 0, 30000000],
  ['Silver', 10000000, 40000000],
  ['Gold', 30000000, 50000000],
  ['Diamond', 70000000, 70000000],
])(
  '%s permits cart growth beyond the former quantity, SKU and value limits',
  async (_tier, spend, limit) => {
    const customer = await register();
    if (spend) await collectCod(customer.userId, spend);
    const cartId = await fillCart(customer, 60);
    const results = await Promise.all(
      variants
        .slice(60)
        .map((variantId) => call(customer, 'post', '/cart/items', { variantId, quantity: 2 }))
    );
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    const full = await call(customer, 'get', '/cart');
    expect(full.body).toMatchObject({
      skuCount: 62,
      totalItems: 64,
      orderValueLimit: `${limit}.00`,
    });
    const first = full.body.items[0];
    await db.query('UPDATE product_variants SET selling_price = 71000000 WHERE variant_id = $1', [
      first.variantId,
    ]);
    try {
      const grown = await call(customer, 'patch', '/cart/items/' + first.cartItemId, {
        quantity: 2,
      });
      expect(grown.status).toBe(200);
      expect(Number(grown.body.cartValue)).toBeGreaterThan(70000000);
      const rejected = await call(customer, 'post', '/checkout/preview', {
        selectedCartItemIds: [first.cartItemId],
      });
      expect(rejected.body.code).toBe('ORDER_VALUE_LIMIT_EXCEEDED');
      expect(
        (
          await call(customer, 'post', '/checkout/preview', {
            selectedCartItemIds: [full.body.items[1].cartItemId],
          })
        ).status
      ).toBe(200);
      const direct = await db.query(
        'UPDATE cart_items SET quantity = 3 WHERE cart_id = $1 AND variant_id = $2 RETURNING quantity',
        [cartId, first.variantId]
      );
      expect(direct.rows[0].quantity).toBe(3);
    } finally {
      await db.query('UPDATE product_variants SET selling_price = 100000 WHERE variant_id = $1', [
        first.variantId,
      ]);
    }
    expect((await call(customer, 'delete', '/cart')).status).toBe(204);
  }
);

it('reactivates a historical cart above the old limit', async () => {
  const customer = await register();
  const cartId = await fillCart(customer, 62, 'ABANDONED');
  await db.query("UPDATE carts SET status = 'ACTIVE' WHERE cart_id = $1", [cartId]);
  expect((await call(customer, 'get', '/cart')).body.skuCount).toBe(62);
});

it('validates selected ownership and atomically deletes only selected rows', async () => {
  const customer = await register();
  const other = await register();
  await fillCart(customer, 3);
  await fillCart(other, 1);
  const { items } = (await call(customer, 'get', '/cart')).body;
  const otherItem = (await call(other, 'get', '/cart')).body.items[0];
  for (const ids of [
    [],
    [items[0].cartItemId, items[0].cartItemId],
    [otherItem.cartItemId],
    ['99999999999999999999999'],
  ]) {
    expect(
      (await call(customer, 'post', '/checkout/preview', { selectedCartItemIds: ids })).status
    ).toBeGreaterThanOrEqual(400);
  }
  expect(
    (
      await call(customer, 'post', '/cart/items/remove-selected', {
        selectedCartItemIds: [items[0].cartItemId, otherItem.cartItemId],
      })
    ).status
  ).toBe(409);
  expect((await call(customer, 'get', '/cart')).body.items).toHaveLength(3);
  const removed = await call(customer, 'post', '/cart/items/remove-selected', {
    selectedCartItemIds: [items[0].cartItemId],
  });
  expect(removed.status).toBe(200);
  expect(removed.body.items.map((i) => i.cartItemId)).toEqual(
    items.slice(1).map((i) => i.cartItemId)
  );
});

it('checks out only selected lines with gifts and preserves unselected cart lines, even on a failed retry', async () => {
  const customer = await register();
  await fillCart(customer, 3);
  const {
    rows: [address],
  } = await db.query(
    "INSERT INTO addresses (user_id, recipient_name, phone, province, district, ward, street_address) VALUES ($1, 'Fixture', '0900000000', 'Hà Nội', 'Ba Đình', 'Điện Biên', 'Fixture') RETURNING address_id",
    [customer.userId]
  );
  const { items } = (await call(customer, 'get', '/cart')).body;
  const {
    rows: [promotion],
  } = await db.query(
    "INSERT INTO promotions (name, type, discount_type, status, start_at, end_at, created_by) VALUES ($1, 'BUY_X_GET_Y', 'GIFT', 'ACTIVE', now() - interval '1 hour', now() + interval '1 hour', $2) RETURNING promotion_id",
    [uid(), adminId]
  );
  await db.query(
    'INSERT INTO promotion_gifts (promotion_id, buy_variant_id, gift_variant_id, buy_qty, gift_qty, max_gift_per_order) VALUES ($1, $2, $3, 1, 1, 1)',
    [promotion.promotion_id, items[0].variantId, variants[61]]
  );
  try {
    const selectedCartItemIds = [items[0].cartItemId];
    const preview = await call(customer, 'post', '/checkout/preview', { selectedCartItemIds });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.items).toHaveLength(1);
    expect(preview.body.gifts).toEqual([
      expect.objectContaining({ variantId: variants[61], quantity: 1 }),
    ]);
    const body = {
      addressId: address.address_id,
      selectedCartItemIds,
      expectedPreviewToken: preview.body.previewToken,
      expectedGiftCount: 1,
    };
    await db.query('UPDATE product_variants SET selling_price = 100001 WHERE variant_id = $1', [
      items[0].variantId,
    ]);
    expect((await call(customer, 'post', '/orders', body)).body.code).toBe('PRICE_CHANGED');
    expect((await call(customer, 'get', '/cart')).body.items).toHaveLength(3);
    await db.query('UPDATE product_variants SET selling_price = 100000 WHERE variant_id = $1', [
      items[0].variantId,
    ]);
    const key = uid();
    const created = await call(customer, 'post', '/orders', body).set('Idempotency-Key', key);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.items).toHaveLength(2);
    const replay = await call(customer, 'post', '/orders', body).set('Idempotency-Key', key);
    expect(replay.status).toBe(200);
    expect(replay.body.order_id).toBe(created.body.order_id);
    expect((await call(customer, 'post', '/orders', body)).status).toBe(409);
    expect((await call(customer, 'get', '/cart')).body.items.map((i) => i.cartItemId)).toEqual(
      items.slice(1).map((i) => i.cartItemId)
    );
  } finally {
    await db.query("UPDATE promotions SET status = 'ENDED' WHERE promotion_id = $1", [
      promotion.promotion_id,
    ]);
  }
});

it('serializes two tabs selecting the same cart line and preserves the unselected line', async () => {
  const customer = await register();
  await fillCart(customer, 2);
  const {
    rows: [address],
  } = await db.query(
    "INSERT INTO addresses (user_id,recipient_name,phone,province,district,ward,street_address) VALUES ($1,'Fixture','0900000000','Fixture','Fixture','Fixture','Fixture') RETURNING address_id",
    [customer.userId]
  );
  const { items } = (await call(customer, 'get', '/cart')).body;
  const selectedCartItemIds = [items[0].cartItemId];
  const preview = await call(customer, 'post', '/checkout/preview', { selectedCartItemIds });
  expect(preview.status).toBe(200);
  const body = {
    addressId: address.address_id,
    selectedCartItemIds,
    expectedPreviewToken: preview.body.previewToken,
  };
  const results = await Promise.all(
    [1, 2].map(() => call(customer, 'post', '/orders', body).set('Idempotency-Key', uid()))
  );
  expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
  const { rows } = await db.query('SELECT order_id FROM orders WHERE user_id=$1', [
    customer.userId,
  ]);
  expect(rows).toHaveLength(1);
  expect((await call(customer, 'get', '/cart')).body.items.map((item) => item.cartItemId)).toEqual([
    items[1].cartItemId,
  ]);
});

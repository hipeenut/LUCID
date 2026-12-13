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
  return request(app)[method](`/api/v1${path}`).auth(customer.accessToken, { type: 'bearer' }).send(body);
}

async function register() {
  const response = await request(app).post('/api/v1/auth/register').send({
    email: `cart-${uid()}@lucid.test`,
    fullName: 'Khách kiểm thử giới hạn SKU',
    password: process.env.SEED_DEMO_PASSWORD,
  });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return response.body;
}

async function collectCod(userId, amount) {
  const { rows: [payment] } = await db.query(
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
  const { rows: [cart] } = await db.query(
    "UPDATE carts SET status = $2 WHERE user_id = $1 AND status = 'ACTIVE' RETURNING cart_id", [customer.userId, status]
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
  const { rows: [roles] } = await db.query(
    `SELECT (SELECT user_id FROM users WHERE email = 'admin@lucid.local') AS admin,
            (SELECT user_id FROM users WHERE email = 'warehouse@lucid.local') AS warehouse,
            (SELECT min(supplier_id) FROM suppliers) AS supplier`
  );
  adminId = roles.admin;
  const { rows: [receipt] } = await db.query(
    `INSERT INTO stock_receipts (supplier_id, created_by, receipt_code) VALUES ($1, $2, $3) RETURNING receipt_id`,
    [roles.supplier, roles.warehouse, uid()]
  );
  const { rows } = await db.query(
    `INSERT INTO stock_receipt_items (receipt_id, variant_id, quantity, unit_cost)
     SELECT $1, variant_id, 5, 1000 FROM product_variants
     WHERE status = 'ACTIVE' ORDER BY variant_id LIMIT 62 RETURNING variant_id`, [receipt.receipt_id]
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
  ['Member', 0, 30],
  ['Silver', 10000000, 40],
  ['Gold', 30000000, 50],
  ['Diamond', 70000000, 60],
])('%s blocks total items > limit immediately at %i COD spend (limit %i)', async (_tier, spend, limit) => {
  const customer = await register();
  if (spend) await collectCod(customer.userId, spend);
  const empty = await call(customer, 'get', '/cart');
  expect(empty.body).toMatchObject({ items: [], skuCount: 0, totalItems: 0, skuLimit: limit });

  // Adding more than tier limit in a single request must be blocked immediately
  const bulkOver = await call(customer, 'post', '/cart/items', { variantId: variants[0], quantity: limit + 1 });
  expect(bulkOver.status).toBe(409);
  expect(bulkOver.body.code).toBe('CART_SKU_LIMIT_REACHED');

  await fillCart(customer, limit - 1);
  const before = await call(customer, 'get', '/cart');
  expect(before.body).toMatchObject({ skuCount: limit - 1, totalItems: limit - 1, skuLimit: limit });
  const existing = before.body.items[0];
  const oneLine = `/cart/items/${existing.cartItemId}`;

  // Adding 2 units at limit-1 would reach limit+1 -> blocked immediately
  const addTwo = await call(customer, 'post', '/cart/items', { variantId: variants[limit - 1], quantity: 2 });
  expect(addTwo.status).toBe(409);
  expect(addTwo.body.code).toBe('CART_SKU_LIMIT_REACHED');

  // Increasing existing line to qty 2 reaches exact totalItems = limit -> allowed, then immediately blocks all growth
  const atCapByQty = await call(customer, 'patch', oneLine, { quantity: 2 });
  expect(atCapByQty.status).toBe(200);
  expect(atCapByQty.body).toMatchObject({ skuCount: limit - 1, totalItems: limit, skuLimit: limit });

  const blockedAtQtyCap = [
    await call(customer, 'post', '/cart/items', { variantId: variants[limit - 1], quantity: 1 }),
    await call(customer, 'post', '/cart/items', { variantId: existing.variantId, quantity: 1 }),
    await call(customer, 'patch', oneLine, { quantity: 3 }),
  ];
  for (const response of blockedAtQtyCap) {
    expect(response.status).toBe(409);
    expect(response.body.code).toBe('CART_SKU_LIMIT_REACHED');
  }

  // Decreasing back to 1 frees 1 slot -> adding the last distinct SKU succeeds
  const reduced = await call(customer, 'patch', oneLine, { quantity: 1 });
  expect(reduced.status).toBe(200);
  expect(reduced.body).toMatchObject({ skuCount: limit - 1, totalItems: limit - 1 });
  const full = await call(customer, 'post', '/cart/items', { variantId: variants[limit - 1], quantity: 1 });
  expect(full.status).toBe(200);
  expect(full.body).toMatchObject({ skuCount: limit, totalItems: limit, skuLimit: limit });

  const rejected = [
    await call(customer, 'post', '/cart/items', { variantId: variants[limit], quantity: 1 }),
    await call(customer, 'post', '/cart/items', { variantId: existing.variantId, quantity: 1 }),
    await call(customer, 'patch', oneLine, { quantity: 2 }),
  ];
  for (const response of rejected) {
    expect(response.status).toBe(409);
    expect(response.body.code).toBe('CART_SKU_LIMIT_REACHED');
  }

  expect((await call(customer, 'delete', oneLine)).status).toBe(204);
  expect((await call(customer, 'post', '/cart/items', { variantId: variants[limit], quantity: 1 })).body.totalItems).toBe(limit);
  expect((await call(customer, 'delete', '/cart')).status).toBe(204);
  expect((await call(customer, 'get', '/cart')).body.totalItems).toBe(0);
});

it('serializes requests for the last slot and protects direct single and batch SQL writes', async () => {
  const customer = await register();
  const cartId = await fillCart(customer, 29);
  const direct = testOwnerClient();
  await direct.connect();
  try {
    await direct.query('SET ROLE lucid_app');
    await expect(direct.query(
      'INSERT INTO cart_items (cart_id, variant_id, quantity) SELECT $1, unnest($2::bigint[]), 1',
      [cartId, variants.slice(29, 31)]
    )).rejects.toThrow('CART_SKU_LIMIT_REACHED');
    expect((await call(customer, 'get', '/cart')).body.skuCount).toBe(29);

    const results = await Promise.all(variants.slice(29, 31).map((variantId) =>
      call(customer, 'post', '/cart/items', { variantId, quantity: 1 })
    ));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409).body.code).toBe('CART_SKU_LIMIT_REACHED');
    await expect(direct.query('UPDATE cart_items SET quantity = 2 WHERE cart_id = $1 AND variant_id = $2',
      [cartId, variants[0]])).rejects.toThrow('CART_SKU_LIMIT_REACHED');
    await expect(direct.query('INSERT INTO cart_items (cart_id, variant_id, quantity) VALUES ($1, $2, 1)',
      [cartId, variants[31]])).rejects.toThrow('CART_SKU_LIMIT_REACHED');
    expect((await call(customer, 'get', '/cart')).body.skuCount).toBe(30);
  } finally {
    await direct.end();
  }
});

it('rejects growth from a stale Repeatable Read snapshot', async () => {
  const customer = await register();
  const cartId = await fillCart(customer, 29);
  const stale = testOwnerClient();
  await stale.connect();
  try {
    await stale.query('BEGIN ISOLATION LEVEL REPEATABLE READ; SET LOCAL ROLE lucid_app');
    await stale.query('SELECT count(*) FROM cart_items WHERE cart_id = $1', [cartId]);
    expect((await call(customer, 'post', '/cart/items', { variantId: variants[29], quantity: 1 })).status).toBe(200);
    await expect(stale.query('INSERT INTO cart_items (cart_id, variant_id, quantity) VALUES ($1, $2, 1)',
      [cartId, variants[30]])).rejects.toMatchObject({ code: '40001' });
  } finally {
    await stale.end();
  }
});

it('retains a downgraded cart, requires adjustment before checkout, and keeps automatic gifts at the cap', async () => {
  const customer = await register();
  const paid = await collectCod(customer.userId, 10000000);
  await fillCart(customer, 31);
  const { rows: [address] } = await db.query(
    `INSERT INTO addresses (user_id, recipient_name, phone, province, district, ward, street_address)
     VALUES ($1, 'Fixture', '0900000000', 'Hà Nội', 'Ba Đình', 'Điện Biên', 'Fixture street') RETURNING address_id`,
    [customer.userId]
  );
  const { rows: [returned] } = await db.query(
    `INSERT INTO returns (return_code, order_id, requested_by, type, reason)
     VALUES ($1, $2, $3, 'RETURN', 'Cart limit test') RETURNING return_id`, [uid(), paid.order_id, customer.userId]
  );
  await db.query(`INSERT INTO refunds (return_id, payment_id, merchandise_amount, shipping_amount, status, processed_by)
                  VALUES ($1, $2, 1, 0, 'COMPLETED', $3)`, [returned.return_id, paid.payment_id, adminId]);

  const restored = await call(customer, 'get', '/cart');
  expect(restored.body.skuCount).toBe(31);
  expect(restored.body.skuLimit).toBe(30);
  expect(restored.body.items).toHaveLength(31);
  const preview = await call(customer, 'post', '/checkout/preview', {});
  const order = await call(customer, 'post', '/orders', { addressId: address.address_id });
  for (const blocked of [preview, order]) {
    expect(blocked.status).toBe(409);
    expect(blocked.body).toMatchObject({ code: 'CART_SKU_LIMIT_EXCEEDED', details: { skuCount: 31, skuLimit: 30 } });
  }
  const { rows: [promotion] } = await db.query(
    `INSERT INTO promotions (name, type, discount_type, status, start_at, end_at, created_by)
     VALUES ($1, 'BUY_X_GET_Y', 'GIFT', 'ACTIVE', now() - interval '1 hour', now() + interval '1 hour', $2)
     RETURNING promotion_id`, [`Cart cap gift ${uid()}`, adminId]
  );
  const eligibleVariants = variants.slice(0, 30);
  const { rows: savedPrices } = await db.query(
    'SELECT variant_id, selling_price FROM product_variants WHERE variant_id = ANY($1::bigint[])', [eligibleVariants]
  );
  try {
    // Keep this SKU-limit test below the separate checkout amount cap.
    await db.query('UPDATE product_variants SET selling_price = 100000 WHERE variant_id = ANY($1::bigint[])', [eligibleVariants]);
    await db.query(
      `INSERT INTO promotion_gifts (promotion_id, buy_variant_id, gift_variant_id, buy_qty, gift_qty, max_gift_per_order)
       VALUES ($1, $2, $3, 1, 1, 1)`, [promotion.promotion_id, variants[0], variants[60]]
    );
    expect((await call(customer, 'delete', `/cart/items/${restored.body.items.at(-1).cartItemId}`)).status).toBe(204);
    const valid = await call(customer, 'post', '/checkout/preview', {});
    expect(valid.status, JSON.stringify(valid.body)).toBe(200);
    expect(valid.body.items).toHaveLength(30);
    expect(valid.body.gifts).toEqual([expect.objectContaining({ variantId: variants[60], quantity: 1 })]);
    const created = await call(customer, 'post', '/orders', { addressId: address.address_id, expectedGiftCount: 1 });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.items).toHaveLength(31);
    expect((await call(customer, 'get', '/cart')).body.skuCount).toBe(0);
  } finally {
    await db.query("UPDATE promotions SET status = 'ENDED' WHERE promotion_id = $1", [promotion.promotion_id]);
    await db.query(
      `UPDATE product_variants pv SET selling_price = saved.price
       FROM unnest($1::bigint[], $2::numeric[]) AS saved(id, price) WHERE pv.variant_id = saved.id`,
      [savedPrices.map((row) => row.variant_id), savedPrices.map((row) => row.selling_price)]
    );
  }
});

it('checks historical carts when reactivated and allows restoration at the exact limit', async () => {
  const customer = await register();
  const cartId = await fillCart(customer, 31, 'ABANDONED');
  await expect(db.query("UPDATE carts SET status = 'ACTIVE' WHERE cart_id = $1", [cartId]))
    .rejects.toThrow('CART_SKU_LIMIT_EXCEEDED');
  await db.query('DELETE FROM cart_items WHERE cart_id = $1 AND variant_id = $2', [cartId, variants[30]]);
  await db.query("UPDATE carts SET status = 'ACTIVE' WHERE cart_id = $1", [cartId]);
  expect((await call(customer, 'get', '/cart')).body).toMatchObject({ skuCount: 30, skuLimit: 30 });
});

it.each([
  ['Member', 0, 30000000],
  ['Silver', 10000000, 40000000],
  ['Gold', 30000000, 50000000],
  ['Diamond', 70000000, 70000000],
])('%s blocks adding or increasing cart items immediately when cart value reaches %i VND', async (_tier, spend, valueLimit) => {
  const customer = await register();
  if (spend) await collectCod(customer.userId, spend);
  const priceEach = Math.floor(valueLimit / 2); // 15M / 20M / 25M / 35M
  const targetVariant = variants[0];
  const smallVariant = variants[1];
  await db.query('UPDATE product_variants SET selling_price = $1 WHERE variant_id = $2', [priceEach, targetVariant]);
  await db.query('UPDATE product_variants SET selling_price = 100000 WHERE variant_id = $1', [smallVariant]);
  try {
    // Adding 3 units immediately exceeds valueLimit -> blocked with 409 CART_VALUE_LIMIT_REACHED
    const bulkOverVal = await call(customer, 'post', '/cart/items', { variantId: targetVariant, quantity: 3 });
    expect(bulkOverVal.status, JSON.stringify(bulkOverVal.body)).toBe(409);
    expect(bulkOverVal.body.code).toBe('CART_VALUE_LIMIT_REACHED');

    // Adding 2 units reaches exact valueLimit -> allowed
    const atCap = await call(customer, 'post', '/cart/items', { variantId: targetVariant, quantity: 2 });
    expect(atCap.status, JSON.stringify(atCap.body)).toBe(200);
    expect(atCap.body).toMatchObject({
      cartValue: `${priceEach * 2}.00`,
      orderValueLimit: `${valueLimit}.00`,
      atValueLimit: true,
      overValueLimit: false,
    });

    // At value cap: adding even a small item or increasing quantity is blocked immediately
    const lineId = atCap.body.items[0].cartItemId;
    const addSmall = await call(customer, 'post', '/cart/items', { variantId: smallVariant, quantity: 1 });
    expect(addSmall.status).toBe(409);
    expect(addSmall.body.code).toBe('CART_VALUE_LIMIT_REACHED');

    const incExisting = await call(customer, 'patch', `/cart/items/${lineId}`, { quantity: 3 });
    expect(incExisting.status).toBe(409);
    expect(incExisting.body.code).toBe('CART_VALUE_LIMIT_REACHED');

    // Direct SQL write as lucid_app is also blocked by PostgreSQL trigger
    const direct = testOwnerClient();
    await direct.connect();
    try {
      const { rows: [cRow] } = await direct.query(
        "SELECT cart_id FROM carts WHERE user_id = $1 AND status = 'ACTIVE'",
        [customer.userId]
      );
      await direct.query('SET ROLE lucid_app');
      await expect(
        direct.query('INSERT INTO cart_items (cart_id, variant_id, quantity) VALUES ($1, $2, 1)', [cRow.cart_id, smallVariant])
      ).rejects.toThrow('CART_VALUE_LIMIT_REACHED');
    } finally {
      await direct.end();
    }

    // Decreasing quantity frees value capacity -> adding small item succeeds again
    const reduced = await call(customer, 'patch', `/cart/items/${lineId}`, { quantity: 1 });
    expect(reduced.status).toBe(200);
    expect(reduced.body.atValueLimit).toBe(false);

    // Concurrent race for remaining half of value limit -> only 1 succeeds, other gets 409 CART_VALUE_LIMIT_REACHED
    const vA = variants[2];
    const vB = variants[3];
    await db.query('UPDATE product_variants SET selling_price = $1 WHERE variant_id = ANY($2::bigint[])', [
      priceEach,
      [vA, vB],
    ]);
    const race = await Promise.all([
      call(customer, 'post', '/cart/items', { variantId: vA, quantity: 1 }),
      call(customer, 'post', '/cart/items', { variantId: vB, quantity: 1 }),
    ]);
    expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(race.find((r) => r.status === 409).body.code).toBe('CART_VALUE_LIMIT_REACHED');
  } finally {
    await db.query('UPDATE product_variants SET selling_price = 100000 WHERE variant_id = ANY($1::bigint[])', [
      variants.slice(0, 4),
    ]);
  }
});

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
let admin;
let variant;
let exchangeVariant;

function call(user, method, path, body) {
  const req = request(app);
  return req[method](`/api/v1${path}`).auth(user.accessToken, { type: 'bearer' }).send(body);
}

async function newCustomer() {
  const result = await request(app)
    .post('/api/v1/auth/register')
    .send({
      email: `pending-${uid()}@lucid.test`,
      fullName: 'Khách kiểm thử số đơn chờ',
      password: process.env.SEED_DEMO_PASSWORD,
    });
  expect(result.status, JSON.stringify(result.body)).toBe(201);
  const {
    rows: [address],
  } = await db.query(
    `INSERT INTO addresses (user_id, recipient_name, phone, province, district, ward, street_address)
     VALUES ($1, 'Test', '0900000000', 'Hà Nội', 'Ba Đình', 'Điện Biên', 'Fixture') RETURNING address_id`,
    [result.body.userId]
  );
  return { ...result.body, addressId: address.address_id };
}

async function addItem(customer) {
  const response = await call(customer, 'post', '/cart/items', { variantId: variant, quantity: 1 });
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  customer.selection = response.body.items.map((item) => item.cartItemId);
}

function place(customer, key = uid(), body = {}) {
  return call(customer, 'post', '/orders', {
    selectedCartItemIds: customer.selection,
    addressId: customer.addressId,
    ...body,
  }).set('Idempotency-Key', key);
}

async function fillPending(customer, count) {
  const ids = [];
  for (let i = 0; i < count; i += 1) {
    await addItem(customer);
    const placed = await place(customer);
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    ids.push(placed.body.order_id);
  }
  return ids;
}

async function capacity(customer, count) {
  const response = await call(customer, 'get', '/orders/pending-capacity');
  expect(response.status).toBe(200);
  expect(response.body).toEqual({ pendingOrderCount: count, pendingOrderLimit: 5 });
}

function expectFull(response) {
  expect(response.status, JSON.stringify(response.body)).toBe(409);
  expect(response.body).toMatchObject({
    code: 'PENDING_ORDER_LIMIT_EXCEEDED',
    details: { pendingOrderCount: 5, pendingOrderLimit: 5 },
  });
}

async function orderEffects(userId) {
  const {
    rows: [metrics],
  } = await db.query(
    `WITH owned AS (SELECT order_id FROM orders WHERE user_id = $1)
     SELECT (SELECT count(*)::int FROM owned) AS orders,
            (SELECT count(*)::int FROM payments JOIN owned USING (order_id)) AS payments,
            (SELECT count(*)::int FROM order_status_history JOIN owned USING (order_id)) AS history,
            (SELECT count(*)::int FROM stock_movements JOIN owned USING (order_id) WHERE movement_type = 'ORDER_RESERVE') AS reserves,
            (SELECT quantity_reserved FROM inventory WHERE variant_id = $2) AS purchased_reserved,
            (SELECT quantity_reserved FROM inventory WHERE variant_id = $3) AS exchange_reserved`,
    [userId, variant, exchangeVariant]
  );
  return metrics;
}

async function inspectReturn(customer, type) {
  const {
    rows: [original],
  } = await db.query(
    `WITH booked AS (
       INSERT INTO orders (order_code, user_id, recipient_name, recipient_phone, shipping_address_snapshot,
                           subtotal, shipping_fee, total_amount, status, delivered_at)
       VALUES ($1, $2, 'Fixture', '0900000000', 'Fixture', 800000, 0, 800000, 'COMPLETED', now()) RETURNING order_id
     )
     INSERT INTO payments (order_id, amount, status, collected_at)
     SELECT order_id, 800000, 'COLLECTED', now() FROM booked RETURNING order_id`,
    [uid(), customer.userId]
  );
  const {
    rows: [line],
  } = await db.query(
    `INSERT INTO order_items (order_id, variant_id, product_name_snapshot, sku_snapshot, color_name_snapshot,
                              size_code_snapshot, quantity, unit_price, line_total)
     VALUES ($1, $2, 'Fixture', 'Fixture', 'Fixture', 'S', 1, 800000, 800000) RETURNING order_item_id`,
    [original.order_id, variant]
  );
  const created = await call(customer, 'post', '/returns', {
    orderId: original.order_id,
    type,
    reason: 'Kiểm thử phiếu khi hàng đợi đầy',
    items: [
      {
        orderItemId: line.order_item_id,
        quantity: 1,
        exchangeVariantId: type === 'EXCHANGE' ? exchangeVariant : null,
      },
    ],
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const path = `/admin/returns/${created.body.return_id}`;
  expect((await call(admin, 'post', `${path}/approve`, {})).status).toBe(200);
  const received = await call(admin, 'post', `${path}/receive`, {});
  expect(received.status).toBe(200);
  const inspected = await call(admin, 'post', `${path}/inspect`, {
    items: [
      {
        returnItemId: received.body.items[0].return_item_id,
        condition: 'GOOD',
        acceptedQty: 1,
        restockQty: 0,
      },
    ],
  });
  expect(inspected.status, JSON.stringify(inspected.body)).toBe(200);
  return { returnId: created.body.return_id, path };
}

async function withPromotions(run) {
  const ids = [];
  const code = `QUEUE-${uid().toUpperCase()}`;
  try {
    for (const type of ['FLASH_SALE', 'VOUCHER']) {
      const {
        rows: [promotion],
      } = await db.query(
        `INSERT INTO promotions (name, type, discount_type, discount_value, status, start_at, end_at, usage_limit, created_by)
         VALUES ($1, $2, 'FIXED_AMOUNT', 10000, 'ACTIVE', now() - interval '1 hour', now() + interval '1 hour', 10, $3)
         RETURNING promotion_id`,
        [type + uid(), type, admin.userId]
      );
      ids.push(promotion.promotion_id);
    }
    await db.query(
      'INSERT INTO promotion_products (promotion_id, variant_id, quantity_limit) VALUES ($1, $2, 10)',
      [ids[0], variant]
    );
    await db.query('INSERT INTO vouchers (promotion_id, code, usage_limit) VALUES ($1, $2, 10)', [
      ids[1],
      code,
    ]);
    const usage = async () => {
      const {
        rows: [counts],
      } = await db.query(
        `SELECT pp.quantity_used, f.usage_count AS flash_count, p.usage_count AS promotion_count, v.usage_count AS voucher_count
         FROM promotion_products pp JOIN promotions f ON f.promotion_id = pp.promotion_id
         JOIN vouchers v ON v.code = $2 JOIN promotions p ON p.promotion_id = v.promotion_id
         WHERE pp.promotion_id = $1`,
        [ids[0], code]
      );
      return counts;
    };
    await run(code, usage);
  } finally {
    await db.query(
      "UPDATE promotions SET status = 'ENDED' WHERE promotion_id = ANY($1::bigint[])",
      [ids]
    );
  }
}

beforeAll(async () => {
  await runMigrations({ target: 'test' });
  await runSeed({ target: 'test' });
  db = testOwnerClient();
  await db.connect();
  const login = await request(app).post('/api/v1/auth/login').send({
    email: 'admin@lucid.local',
    password: process.env.SEED_DEMO_PASSWORD,
  });
  expect(login.status).toBe(200);
  admin = login.body;
  const { rows } = await db.query(
    `WITH product AS (
       INSERT INTO products (category_id, brand_id, name, slug, gender, status)
       SELECT category_id, brand_id, 'Pending order fixture', $1, gender, 'ACTIVE'
       FROM products WHERE status = 'ACTIVE' ORDER BY product_id LIMIT 1 RETURNING product_id
     ), options AS (
       SELECT DISTINCT color_id, size_id FROM product_variants ORDER BY color_id, size_id LIMIT 2
     )
     INSERT INTO product_variants (product_id, color_id, size_id, sku, selling_price, status)
     SELECT product_id, color_id, size_id, upper($1) || '-' || row_number() OVER (ORDER BY color_id, size_id), 800000, 'ACTIVE'
     FROM product CROSS JOIN options RETURNING variant_id`,
    [`pending-${uid()}`]
  );
  [variant, exchangeVariant] = rows.map((row) => row.variant_id);
  await db.query('INSERT INTO inventory (variant_id) SELECT unnest($1::bigint[])', [
    [variant, exchangeVariant],
  ]);
  const {
    rows: [receipt],
  } = await db.query(
    `INSERT INTO stock_receipts (receipt_code, supplier_id, created_by)
     SELECT $1, min(supplier_id), $2 FROM suppliers RETURNING receipt_id`,
    [uid(), admin.userId]
  );
  await db.query(
    `INSERT INTO stock_receipt_items (receipt_id, variant_id, quantity, unit_cost)
     SELECT $1, unnest($2::bigint[]), 100, 1000`,
    [receipt.receipt_id, [variant, exchangeVariant]]
  );
  await db.query('CALL sp_receive_stock($1, $2)', [receipt.receipt_id, admin.userId]);
});

afterAll(async () => {
  if (db) await db.end();
  await closePool();
});

it('admits only the fifth pending order across two checkout requests and releases slots on confirmation or cancellation', async () => {
  const customer = await newCustomer();
  await capacity(customer, 0);
  expect((await call(admin, 'get', '/orders/pending-capacity')).status).toBe(403);
  const [toConfirm, toCancel] = await fillPending(customer, 4);
  await capacity(customer, 4);
  await withPromotions(async (voucherCode, usage) => {
    await addItem(customer);
    const before = await orderEffects(customer.userId);
    const keys = [uid(), uid()];
    const results = await Promise.all(keys.map((key) => place(customer, key, { voucherCode })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expectFull(results.find((r) => r.status === 409));
    const winner = results.findIndex((r) => r.status === 201);
    const replay = await place(customer, keys[winner], { voucherCode });
    expect(replay.status).toBe(200);
    expect(replay.body.order_id).toBe(results[winner].body.order_id);
    expect(await usage()).toEqual({
      quantity_used: 1,
      flash_count: 1,
      promotion_count: 1,
      voucher_count: 1,
    });
    expect(await orderEffects(customer.userId)).toEqual({
      ...before,
      orders: before.orders + 1,
      payments: before.payments + 1,
      history: before.history + 1,
      reserves: before.reserves + 1,
      purchased_reserved: before.purchased_reserved + 1,
    });
  });
  await capacity(customer, 5);
  await addItem(customer);
  expectFull(await place(customer));
  expect((await call(customer, 'get', '/cart')).body.skuCount).toBe(1);

  expect(
    (await call(admin, 'patch', `/admin/orders/${toConfirm}/status`, { status: 'CONFIRMED' }))
      .status
  ).toBe(200);
  await capacity(customer, 4);
  expect((await place(customer)).status).toBe(201);
  expect((await call(customer, 'post', `/orders/${toCancel}/cancel`, {})).status).toBe(200);
  await capacity(customer, 4);
  await addItem(customer);
  expect((await place(customer)).status).toBe(201);
  await capacity(customer, 5);
});

it('replays simultaneous requests that use the same idempotency key at the last slot', async () => {
  const customer = await newCustomer();
  await fillPending(customer, 4);
  await addItem(customer);
  const key = uid();
  const results = await Promise.all([place(customer, key), place(customer, key)]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
  expect(results[0].body.order_id).toBe(results[1].body.order_id);
  await capacity(customer, 5);
});

it('rejects raw SQL above the limit, including a stale transaction snapshot', async () => {
  const customer = await newCustomer();
  await fillPending(customer, 4);
  const stale = testOwnerClient();
  await stale.connect();
  const insert = `INSERT INTO orders (order_code, user_id, recipient_name, recipient_phone, shipping_address_snapshot,
                                     subtotal, shipping_fee, total_amount)
                  VALUES ($1, $2, 'Fixture', '0900000000', 'Fixture', 1, 0, 1)`;
  try {
    await stale.query('BEGIN ISOLATION LEVEL REPEATABLE READ; SET LOCAL ROLE lucid_app');
    await stale.query('SELECT count(*) FROM orders WHERE user_id = $1', [customer.userId]);
    await addItem(customer);
    expect((await place(customer)).status).toBe(201);
    await expect(stale.query(insert, [uid(), customer.userId])).rejects.toMatchObject({
      code: '40001',
    });
    await stale.query('ROLLBACK; SET ROLE lucid_app');
    await expect(stale.query(insert, [uid(), customer.userId])).rejects.toThrow(
      'PENDING_ORDER_LIMIT_EXCEEDED'
    );
  } finally {
    await stale.end();
  }
  await capacity(customer, 5);
});

it('keeps exchange inspected at capacity, allows refunds, and retries the exchange after a slot opens', async () => {
  const customer = await newCustomer();
  const [toConfirm] = await fillPending(customer, 5);
  const exchange = await inspectReturn(customer, 'EXCHANGE');
  const before = await orderEffects(customer.userId);
  const blocked = await call(admin, 'post', `${exchange.path}/resolve`, {});
  expectFull(blocked);
  expect(blocked.body.message).toContain('đã kiểm định');
  expect(await orderEffects(customer.userId)).toEqual(before);
  const detail = await call(admin, 'get', exchange.path);
  expect(detail.body).toMatchObject({ status: 'INSPECTED', replacementOrder: null, refund: null });
  expect(detail.body.statusHistory.at(-1).new_status).toBe('INSPECTED');

  const returned = await inspectReturn(customer, 'RETURN');
  const refunded = await call(admin, 'post', `${returned.path}/resolve`, {});
  expect(refunded.status, JSON.stringify(refunded.body)).toBe(200);
  expect(refunded.body.refund.merchandise_amount).toBe('800000.00');
  await capacity(customer, 5);
  expect(
    (await call(admin, 'patch', `/admin/orders/${toConfirm}/status`, { status: 'CONFIRMED' }))
      .status
  ).toBe(200);
  const resolved = await call(admin, 'post', `${exchange.path}/resolve`, {});
  expect(resolved.status, JSON.stringify(resolved.body)).toBe(200);
  expect(resolved.body.replacementOrder.status).toBe('PENDING');
  await capacity(customer, 5);
});

it('shares the last slot between checkout and replacement, preserving stock, quota and history for the losing request', async () => {
  const customer = await newCustomer();
  await fillPending(customer, 4);
  const exchange = await inspectReturn(customer, 'EXCHANGE');
  await addItem(customer);
  await withPromotions(async (voucherCode, usage) => {
    const before = await orderEffects(customer.userId);
    const [checkout, replacement] = await Promise.all([
      place(customer, uid(), { voucherCode }),
      call(admin, 'post', `${exchange.path}/resolve`, {}),
    ]);
    const checkoutWon = checkout.status === 201;
    expect(checkoutWon ? checkout.status : replacement.status).toBe(checkoutWon ? 201 : 200);
    expectFull(checkoutWon ? replacement : checkout);
    const used = Number(checkoutWon);
    expect(await usage()).toEqual({
      quantity_used: used,
      flash_count: used,
      promotion_count: used,
      voucher_count: used,
    });
    expect(await orderEffects(customer.userId)).toEqual({
      ...before,
      orders: before.orders + 1,
      payments: before.payments + 1,
      history: before.history + 1,
      reserves: before.reserves + 1,
      purchased_reserved: before.purchased_reserved + used,
      exchange_reserved: before.exchange_reserved + 1 - used,
    });
    const detail = await call(admin, 'get', exchange.path);
    expect(detail.body.status).toBe(checkoutWon ? 'INSPECTED' : 'RESOLVED');
    expect((await call(customer, 'get', '/cart')).body.skuCount).toBe(checkoutWon ? 0 : 1);
  });
  await capacity(customer, 5);
});

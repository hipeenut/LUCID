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
  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({
      email: `cap-${uid()}@lucid.test`,
      fullName: 'Khách kiểm thử giá trị đơn',
      password: process.env.SEED_DEMO_PASSWORD,
    });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  const customer = response.body;
  const {
    rows: [address],
  } = await db.query(
    `INSERT INTO addresses (user_id, recipient_name, phone, province, district, ward, street_address)
     VALUES ($1, 'Test', '0900000000', 'Hà Nội', 'Ba Đình', 'Điện Biên', 'Fixture') RETURNING address_id`,
    [customer.userId]
  );
  return { ...customer, addressId: address.address_id };
}

async function paidPurchase(userId, amount) {
  const {
    rows: [payment],
  } = await db.query(
    `WITH purchase AS (
       INSERT INTO orders (order_code, user_id, recipient_name, recipient_phone, shipping_address_snapshot,
                           subtotal, shipping_fee, total_amount, status, delivered_at)
       VALUES ($1, $2, 'Fixture', '0900000000', 'Fixture', $3, 0, $3, 'COMPLETED', now()) RETURNING order_id
     )
     INSERT INTO payments (order_id, amount, status, collected_at)
     SELECT order_id, $3, 'COLLECTED', now() FROM purchase RETURNING order_id, payment_id`,
    [uid(), userId, amount]
  );
  return payment;
}

async function setPrice(price, variantId = variant) {
  await db.query('UPDATE product_variants SET selling_price = $1 WHERE variant_id = $2', [
    price,
    variantId,
  ]);
}

function expectExceeded(response, total, limit) {
  expect(response.status, JSON.stringify(response.body)).toBe(409);
  expect(response.body).toMatchObject({
    code: 'ORDER_VALUE_LIMIT_EXCEEDED',
    details: { totalAmount: `${total}.00`, orderValueLimit: `${limit}.00` },
  });
}

async function addItem(customer) {
  const response = await call(customer, 'post', '/cart/items', { variantId: variant, quantity: 1 });
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  customer.selection = response.body.items.map((item) => item.cartItemId);
}

async function promotion(type, discountType, discountAmount, minTotal = 0) {
  const {
    rows: [created],
  } = await db.query(
    `INSERT INTO promotions (name, type, discount_type, discount_value, min_order_value, status, start_at, end_at, created_by)
     VALUES ($1, $2, $3, $4, $5, 'ACTIVE', now() - interval '1 hour', now() + interval '1 hour', $6)
     RETURNING promotion_id`,
    [`Order limit ${uid()}`, type, discountType, discountAmount, minTotal, admin.userId]
  );
  return created.promotion_id;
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
    `WITH fixtures AS (
       INSERT INTO products (category_id, brand_id, name, slug, gender, status)
       SELECT p.category_id, p.brand_id, 'Order limit fixture', f.slug, p.gender, 'ACTIVE'
       FROM (SELECT * FROM products WHERE status = 'ACTIVE' ORDER BY product_id LIMIT 1) p
       CROSS JOIN unnest($1::text[]) AS f(slug) RETURNING product_id, slug
     )
     INSERT INTO product_variants (product_id, color_id, size_id, sku, selling_price, status)
     SELECT f.product_id, pv.color_id, pv.size_id, upper(f.slug), 1000000, 'ACTIVE'
     FROM fixtures f CROSS JOIN (SELECT * FROM product_variants ORDER BY variant_id LIMIT 1) pv
     RETURNING variant_id`,
    [[uid(), uid()]]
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
    'INSERT INTO stock_receipt_items (receipt_id, variant_id, quantity, unit_cost) SELECT $1, unnest($2::bigint[]), 50, 1000',
    [receipt.receipt_id, [variant, exchangeVariant]]
  );
  await db.query('CALL sp_receive_stock($1, $2)', [receipt.receipt_id, admin.userId]);
});

afterAll(async () => {
  if (db) await db.end();
  await closePool();
});

it.each([
  ['Member', 0, 30000000],
  ['Silver', 10000000, 40000000],
  ['Gold', 30000000, 50000000],
  ['Diamond', 70000000, 70000000],
])(
  '%s checks gross merchandise below, at and above the cap (spend %i, cap %i)',
  async (_tier, spending, limit) => {
    const customer = await newCustomer();
    if (spending) await paidPurchase(customer.userId, spending);
    await addItem(customer);
    await setPrice(limit - 1);
    const below = await call(customer, 'post', '/checkout/preview', {
      selectedCartItemIds: customer.selection,
    });
    expect(below.body).toMatchObject({
      totalAmount: `${limit + 29999}.00`,
      shippingFee: '30000.00',
    });

    await setPrice(limit + 1);
    expectExceeded(
      await call(customer, 'post', '/checkout/preview', {
        selectedCartItemIds: customer.selection,
        expectedTotal: '1',
      }),
      limit + 1,
      limit
    );
    expectExceeded(
      await call(customer, 'post', '/orders', {
        selectedCartItemIds: customer.selection,
        addressId: customer.addressId,
        expectedTotal: '1',
      }),
      limit + 1,
      limit
    );
    expect((await call(customer, 'get', '/cart')).body.skuCount).toBe(1);

    await setPrice(limit);
    const atLimit = await call(customer, 'post', '/checkout/preview', {
      selectedCartItemIds: customer.selection,
    });
    expect(atLimit.body.totalAmount).toBe(`${limit + 30000}.00`);
    const placed = await call(customer, 'post', '/orders', {
      selectedCartItemIds: customer.selection,
      addressId: customer.addressId,
      expectedTotal: atLimit.body.totalAmount,
    });
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    expect(placed.body.total_amount).toBe(`${limit + 30000}.00`);
  }
);

it('accounts for direct discount, voucher and freeship and keeps quota and inventory on rejection', async () => {
  const customer = await newCustomer();
  await setPrice(1000000);
  await addItem(customer);
  await setPrice(30020000);
  const flash = await promotion('FLASH_SALE', 'FIXED_AMOUNT', 10000);
  const voucher = await promotion('VOUCHER', 'FIXED_AMOUNT', 10000);
  const code = `CAP-${uid().toUpperCase()}`;
  const ids = [flash, voucher];
  try {
    await db.query(
      'INSERT INTO promotion_products (promotion_id, variant_id, quantity_limit) VALUES ($1, $2, 5)',
      [flash, variant]
    );
    await db.query(
      "INSERT INTO vouchers (promotion_id, code, status, usage_limit) VALUES ($1, $2, 'ACTIVE', 5)",
      [voucher, code]
    );
    const {
      rows: [before],
    } = await db.query('SELECT quantity_reserved FROM inventory WHERE variant_id = $1', [variant]);
    expectExceeded(
      await call(customer, 'post', '/orders', {
        selectedCartItemIds: customer.selection,
        addressId: customer.addressId,
        voucherCode: code,
      }),
      30020000,
      30000000
    );
    const {
      rows: [after],
    } = await db.query(
      `SELECT i.quantity_reserved, p.quantity_used, v.usage_count, v2.usage_count AS promo_usage
       FROM inventory i JOIN promotion_products p USING (variant_id)
       JOIN vouchers v ON v.promotion_id = $2 JOIN promotions v2 ON v2.promotion_id = $2
       WHERE p.promotion_id = $1 AND i.variant_id = $3`,
      [flash, voucher, variant]
    );
    expect(after).toEqual({ ...before, quantity_used: 0, usage_count: 0, promo_usage: 0 });

    ids.push(await promotion('FREE_SHIPPING', 'FREE_SHIP', 30000, 30000000));
    expectExceeded(
      await call(customer, 'post', '/checkout/preview', {
        selectedCartItemIds: customer.selection,
        voucherCode: code,
      }),
      30020000,
      30000000
    );
    await setPrice(30000000);
    const preview = await call(customer, 'post', '/checkout/preview', {
      selectedCartItemIds: customer.selection,
      voucherCode: code,
    });
    expect(preview.body).toMatchObject({
      subtotal: '30000000.00',
      directDiscountAmount: '10000.00',
      voucherDiscountAmount: '10000.00',
      shippingFee: '30000.00',
    });
    const placed = await call(customer, 'post', '/orders', {
      selectedCartItemIds: customer.selection,
      addressId: customer.addressId,
      voucherCode: code,
    });
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
  } finally {
    await db.query(
      "UPDATE promotions SET status = 'ENDED' WHERE promotion_id = ANY($1::bigint[])",
      [ids]
    );
  }
});

it('keeps and replays a booked order after downgrade and blocks a new order at the lower cap', async () => {
  const customer = await newCustomer();
  const paid = await paidPurchase(customer.userId, 10000000);
  await setPrice(34970000);
  await addItem(customer);
  const key = uid();
  const original = await call(customer, 'post', '/orders', {
    selectedCartItemIds: customer.selection,
    addressId: customer.addressId,
  }).set('Idempotency-Key', key);
  expect(original.status, JSON.stringify(original.body)).toBe(201);

  const {
    rows: [returned],
  } = await db.query(
    `INSERT INTO returns (return_code, order_id, requested_by, type, reason)
     VALUES ($1, $2, $3, 'RETURN', 'Fixture') RETURNING return_id`,
    [uid(), paid.order_id, customer.userId]
  );
  await db.query(
    `INSERT INTO refunds (return_id, payment_id, merchandise_amount, shipping_amount, status, processed_by)
                  VALUES ($1, $2, 1, 0, 'COMPLETED', $3)`,
    [returned.return_id, paid.payment_id, admin.userId]
  );
  const replay = await call(customer, 'post', '/orders', {
    selectedCartItemIds: customer.selection,
    addressId: customer.addressId,
  }).set('Idempotency-Key', key);
  expect(replay.status).toBe(200);
  expect(replay.body.order_id).toBe(original.body.order_id);
  const confirmed = await call(admin, 'patch', `/admin/orders/${original.body.order_id}/status`, {
    status: 'CONFIRMED',
  });
  expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
  expect(confirmed.body.total_amount).toBe('35000000.00');

  // The downgrade affects checkout, never cart growth.
  const added = await call(customer, 'post', '/cart/items', { variantId: variant, quantity: 1 });
  expect(added.status).toBe(200);
  customer.selection = added.body.items.map((item) => item.cartItemId);
  expectExceeded(
    await call(customer, 'post', '/orders', {
      selectedCartItemIds: customer.selection,
      addressId: customer.addressId,
    }),
    34970000,
    30000000
  );
});

it('validates replacement COD after exchange credit and shipping, with rollback above the cap', async () => {
  const customer = await newCustomer();
  const paid = await paidPurchase(customer.userId, 800000);
  const {
    rows: [line],
  } = await db.query(
    `INSERT INTO order_items (order_id, variant_id, product_name_snapshot, sku_snapshot, color_name_snapshot,
                              size_code_snapshot, quantity, unit_price, line_total)
     VALUES ($1, $2, 'Fixture', 'Fixture', 'Fixture', 'S', 1, 800000, 800000) RETURNING order_item_id`,
    [paid.order_id, variant]
  );
  const returned = await call(customer, 'post', '/returns', {
    orderId: paid.order_id,
    type: 'EXCHANGE',
    reason: 'Order limit fixture',
    items: [{ orderItemId: line.order_item_id, quantity: 1, exchangeVariantId: exchangeVariant }],
  });
  expect(returned.status, JSON.stringify(returned.body)).toBe(201);
  const returnId = returned.body.return_id;
  const path = `/admin/returns/${returnId}`;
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
  await setPrice(30770001, exchangeVariant);
  const blocked = await call(admin, 'post', `${path}/resolve`, {});
  expectExceeded(blocked, 30000001, 30000000);
  expect(blocked.body.message).toContain('đơn thay thế');
  const {
    rows: [state],
  } = await db.query(
    'SELECT status, EXISTS(SELECT 1 FROM orders WHERE source_return_id = $1) AS replacement FROM returns WHERE return_id = $1',
    [returnId]
  );
  expect(state).toEqual({ status: 'INSPECTED', replacement: false });
  await setPrice(30770000, exchangeVariant);
  const resolved = await call(admin, 'post', `${path}/resolve`, {});
  expect(resolved.status, JSON.stringify(resolved.body)).toBe(200);
  const {
    rows: [order],
  } = await db.query(
    `SELECT o.subtotal, o.shipping_fee, o.exchange_credit_amount, o.total_amount, p.amount
     FROM orders o JOIN payments p USING (order_id) WHERE o.source_return_id = $1`,
    [returnId]
  );
  expect(order).toEqual({
    subtotal: '30770000.00',
    shipping_fee: '30000.00',
    exchange_credit_amount: '800000.00',
    total_amount: '30000000.00',
    amount: '30000000.00',
  });
});

it('enforces numeric precision on the database creation path', async () => {
  const customer = await newCustomer();
  await db.query('SET ROLE lucid_app');
  try {
    await expect(
      db.query(
        `INSERT INTO orders (order_code, user_id, recipient_name, recipient_phone, shipping_address_snapshot,
                          subtotal, shipping_fee, total_amount)
       VALUES ($1, $2, 'Fixture', '0900000000', 'Fixture', 30000000.01, 0, 30000000.01)`,
        [uid(), customer.userId]
      )
    ).rejects.toMatchObject({ code: 'P0001', detail: expect.stringContaining('30000000.01') });
  } finally {
    await db.query('RESET ROLE');
  }
});

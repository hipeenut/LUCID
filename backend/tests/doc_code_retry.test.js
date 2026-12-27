import { fixtureSelection } from './support/cartSelection.js';
import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { closePool, pool, withTransaction } from '../src/config/db.js';
import { DOC_CODE_CONSTRAINTS, insertWithDocCodeRetry } from '../src/utils/sql.js';

const app = createApp();
const demoPassword = process.env.SEED_DEMO_PASSWORD || 'change_me_local_demo_password_only';

async function login(email) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: demoPassword });
  expect(res.status, `login failed for ${email}`).toBe(200);
  return res.body.accessToken;
}

describe('L-02: Bounded SAVEPOINT Document-Code Collision Retry', () => {
  const tokens = {};
  let activeSupplierId;
  let activeVariantId;
  let cust1UserId;
  let cust1AddressId;
  let warehouseUserId;

  beforeAll(async () => {
    tokens.warehouse = await login('warehouse@lucid.local');
    const customer = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `retry-${crypto.randomUUID()}@lucid.test`,
        fullName: 'L02 Retry Tester',
        password: demoPassword,
      });
    expect(customer.status, JSON.stringify(customer.body)).toBe(201);
    tokens.cust1 = customer.body.accessToken;
    cust1UserId = customer.body.userId;

    activeSupplierId = (
      await pool.query(
        "SELECT supplier_id FROM suppliers WHERE status = 'ACTIVE' ORDER BY supplier_id ASC LIMIT 1"
      )
    ).rows[0].supplier_id;

    warehouseUserId = (
      await pool.query("SELECT user_id FROM users WHERE email = 'warehouse@lucid.local'")
    ).rows[0].user_id;
    activeVariantId = (
      await pool.query(
        `SELECT pv.variant_id
         FROM product_variants pv
         JOIN products p ON p.product_id = pv.product_id
         JOIN categories c ON c.category_id = p.category_id
         JOIN brands b ON b.brand_id = p.brand_id
         WHERE pv.status = 'ACTIVE' AND p.status = 'ACTIVE' AND c.status = 'ACTIVE' AND b.status = 'ACTIVE'
         ORDER BY pv.variant_id ASC LIMIT 1`
      )
    ).rows[0].variant_id;

    // Ensure sufficient stock for order collision test via real stock receipt
    const rcp = await request(app)
      .post('/api/v1/admin/stock-receipts')
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({
        supplierId: activeSupplierId,
        items: [{ variantId: activeVariantId, quantity: 10, unitCost: '150000' }],
      });
    expect(rcp.status).toBe(201);
    const posted = await request(app)
      .post(`/api/v1/admin/stock-receipts/${rcp.body.receiptId}/post`)
      .set('Authorization', `Bearer ${tokens.warehouse}`);
    expect(posted.status).toBe(200);

    const addrRes = await request(app)
      .post('/api/v1/addresses')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        recipientName: 'L02 Retry Tester',
        phone: '0912345678',
        province: 'Hà Nội',
        district: 'Thanh Xuân',
        ward: 'Khương Đình',
        streetAddress: '22 Bùi Xương Trạch',
        isDefault: true,
      });
    expect(addrRes.status).toBe(201);
    cust1AddressId = addrRes.body.addressId;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await closePool();
  });

  it('retries strictly on matching doc-code UNIQUE constraint via SAVEPOINT and commits once', async () => {
    const stamp = Date.now();
    const existingCode = `PN-TEST-${stamp}-EXIST`;
    const freshCode = `PN-TEST-${stamp}-FRESH`;

    await pool.query(
      `INSERT INTO stock_receipts (supplier_id, created_by, receipt_code, status)
       VALUES ($1, $2, $3, 'DRAFT')`,
      [activeSupplierId, warehouseUserId, existingCode]
    );

    const sequence = [existingCode, existingCode, freshCode];
    let calls = 0;

    const { receiptId, attempts, code } = await withTransaction(async (client) => {
      const res = await insertWithDocCodeRetry(client, {
        constraintName: DOC_CODE_CONSTRAINTS.STOCK_RECEIPT,
        maxAttempts: 5,
        generateCode: () => sequence[calls++],
        insertFn: (c) =>
          client.query(
            `INSERT INTO stock_receipts (supplier_id, created_by, receipt_code, status)
             VALUES ($1, $2, $3, 'DRAFT') RETURNING receipt_id`,
            [activeSupplierId, warehouseUserId, c]
          ),
      });
      return { receiptId: res.result.rows[0].receipt_id, attempts: res.attempts, code: res.code };
    });

    expect(calls).toBe(3);
    expect(attempts).toBe(3);
    expect(code).toBe(freshCode);

    const verify = await pool.query(
      'SELECT receipt_id, receipt_code FROM stock_receipts WHERE receipt_code = $1',
      [freshCode]
    );
    expect(verify.rowCount).toBe(1);
    expect(verify.rows[0].receipt_id).toBe(receiptId);
  });

  it('never retries an unrelated 23505 UNIQUE constraint (e.g. uq_orders_user_idempotency)', async () => {
    const stamp = Date.now();
    const idemKey = `l02-idem-unique-${stamp}`;
    const seedOrderCode = `ORD-TEST-${stamp}-SEED`;

    await withTransaction(
      async (client) => {
        await client.query(
          `INSERT INTO orders (
             order_code, user_id, idempotency_key,
             recipient_name, recipient_phone, shipping_address_snapshot,
             subtotal, direct_discount_amount, voucher_discount_amount,
             shipping_fee, shipping_discount, exchange_credit_amount, total_amount, status
           ) VALUES ($1, $2, $3, 'Test', '0900000000', 'HN', 100000, 0, 0, 30000, 0, 0, 130000, 'PENDING')`,
          [seedOrderCode, cust1UserId, idemKey]
        );
      },
      { actorId: cust1UserId, reason: 'L02 seed order' }
    );

    let calls = 0;
    await expect(
      withTransaction(
        async (client) => {
          await insertWithDocCodeRetry(client, {
            constraintName: DOC_CODE_CONSTRAINTS.ORDER,
            maxAttempts: 5,
            generateCode: () => {
              calls += 1;
              return `ORD-TEST-${stamp}-NEW-${calls}`;
            },
            insertFn: (orderCode) =>
              client.query(
                `INSERT INTO orders (
                   order_code, user_id, idempotency_key,
                   recipient_name, recipient_phone, shipping_address_snapshot,
                   subtotal, direct_discount_amount, voucher_discount_amount,
                   shipping_fee, shipping_discount, exchange_credit_amount, total_amount, status
                 ) VALUES ($1, $2, $3, 'Test', '0900000000', 'HN', 100000, 0, 0, 30000, 0, 0, 130000, 'PENDING')`,
                [orderCode, cust1UserId, idemKey]
              ),
          });
        },
        { actorId: cust1UserId, reason: 'L02 duplicate idem' }
      )
    ).rejects.toMatchObject({ code: '23505', constraint: 'uq_orders_user_idempotency' });

    expect(calls).toBe(1);
    const cnt = await pool.query(
      'SELECT COUNT(*)::int AS c FROM orders WHERE idempotency_key = $1',
      [idemKey]
    );
    expect(cnt.rows[0].c).toBe(1);
  });

  it('aborts with bounded 409 DOC_CODE_GENERATION_FAILED and rolls back transaction after maxAttempts', async () => {
    const stamp = Date.now();
    const existingCode = `PN-TEST-${stamp}-EXHAUST`;

    await pool.query(
      `INSERT INTO stock_receipts (supplier_id, created_by, receipt_code, status)
       VALUES ($1, $2, $3, 'DRAFT')`,
      [activeSupplierId, warehouseUserId, existingCode]
    );

    const beforeCount = (await pool.query('SELECT COUNT(*)::int AS c FROM stock_receipts')).rows[0]
      .c;
    let calls = 0;

    await expect(
      withTransaction(async (client) => {
        await insertWithDocCodeRetry(client, {
          constraintName: DOC_CODE_CONSTRAINTS.STOCK_RECEIPT,
          maxAttempts: 3,
          generateCode: () => {
            calls += 1;
            return existingCode;
          },
          insertFn: (c) =>
            client.query(
              `INSERT INTO stock_receipts (supplier_id, created_by, receipt_code, status)
               VALUES ($1, $2, $3, 'DRAFT') RETURNING receipt_id`,
              [activeSupplierId, warehouseUserId, c]
            ),
        });
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'DOC_CODE_GENERATION_FAILED' });

    expect(calls).toBe(3);
    const afterCount = (await pool.query('SELECT COUNT(*)::int AS c FROM stock_receipts')).rows[0]
      .c;
    expect(afterCount).toBe(beforeCount);
  });

  it('E2E POST /api/v1/orders recovers transparently from forced order_code collision without double stock reservation', async () => {
    await request(app).delete('/api/v1/cart').set('Authorization', `Bearer ${tokens.cust1}`);
    const add1 = await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ variantId: activeVariantId, quantity: 1 });
    expect(add1.status).toBe(200);

    const order1 = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .set('Idempotency-Key', `l02-ord1-${Date.now()}`)
      .send({
        selectedCartItemIds: await fixtureSelection(app, tokens.cust1),
        addressId: cust1AddressId,
      });
    expect(order1.status).toBe(201);

    const existingSuffixHex = order1.body.order_code.split('-').pop();
    const collidingBytes = Buffer.from(existingSuffixHex, 'hex');
    expect(collidingBytes.length).toBe(4);

    // Prepare cart for Order #2 and record reserved balance BEFORE Order #2
    const add2 = await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ variantId: activeVariantId, quantity: 1 });
    expect(add2.status).toBe(200);

    const invBefore = (
      await pool.query('SELECT quantity_reserved FROM inventory WHERE variant_id = $1', [
        activeVariantId,
      ])
    ).rows[0].quantity_reserved;

    // Force strictly the first 4-byte randomBytes call inside createOrder to collide with order1.body.order_code
    const realRandomBytes = crypto.randomBytes.bind(crypto);
    let forcedUsed = false;
    vi.spyOn(crypto, 'randomBytes').mockImplementation((size, cb) => {
      if (!forcedUsed && size === 4 && !cb) {
        forcedUsed = true;
        return collidingBytes;
      }
      return realRandomBytes(size, cb);
    });

    const order2 = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .set('Idempotency-Key', `l02-ord2-${Date.now()}`)
      .send({
        selectedCartItemIds: await fixtureSelection(app, tokens.cust1),
        addressId: cust1AddressId,
      });

    expect(forcedUsed).toBe(true);
    expect(order2.status).toBe(201);
    expect(order2.body.order_code).not.toBe(order1.body.order_code);

    const invAfter = (
      await pool.query('SELECT quantity_reserved FROM inventory WHERE variant_id = $1', [
        activeVariantId,
      ])
    ).rows[0].quantity_reserved;
    expect(invAfter).toBe(invBefore + 1);

    const movements = (
      await pool.query(
        "SELECT COUNT(*)::int AS c FROM stock_movements WHERE order_id = $1 AND movement_type = 'ORDER_RESERVE'",
        [order2.body.order_id]
      )
    ).rows[0].c;
    expect(movements).toBe(1);

    const historyCnt = (
      await pool.query('SELECT COUNT(*)::int AS c FROM order_status_history WHERE order_id = $1', [
        order2.body.order_id,
      ])
    ).rows[0].c;
    expect(historyCnt).toBe(1);

    const payCnt = (
      await pool.query('SELECT COUNT(*)::int AS c FROM payments WHERE order_id = $1', [
        order2.body.order_id,
      ])
    ).rows[0].c;
    expect(payCnt).toBe(1);
  });

  it('E2E POST /api/v1/admin/stock-receipts recovers transparently from forced receipt_code collision', async () => {
    const rcp1 = await request(app)
      .post('/api/v1/admin/stock-receipts')
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({
        supplierId: activeSupplierId,
        items: [{ variantId: activeVariantId, quantity: 1, unitCost: '150000' }],
      });
    expect(rcp1.status).toBe(201);

    const collidingBytes = Buffer.from(rcp1.body.receiptCode.split('-').pop(), 'hex');
    const realRandomBytes = crypto.randomBytes.bind(crypto);
    let forcedUsed = false;
    vi.spyOn(crypto, 'randomBytes').mockImplementation((size, cb) => {
      if (!forcedUsed && size === 4 && !cb) {
        forcedUsed = true;
        return collidingBytes;
      }
      return realRandomBytes(size, cb);
    });

    const rcp2 = await request(app)
      .post('/api/v1/admin/stock-receipts')
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({
        supplierId: activeSupplierId,
        items: [{ variantId: activeVariantId, quantity: 2, unitCost: '155000' }],
      });

    expect(forcedUsed).toBe(true);
    expect(rcp2.status).toBe(201);
    expect(rcp2.body.receiptCode).not.toBe(rcp1.body.receiptCode);
    expect(rcp2.body.items).toHaveLength(1);
  });
});

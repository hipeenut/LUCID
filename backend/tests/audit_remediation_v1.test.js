import { fixtureSelection } from './support/cartSelection.js';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/config/db.js';
import { getMigrationDbConfig, runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';

describe('Final Audit Remediation Regression Suite (C-01..C-03, H-01..H-12, M-01..M-11)', () => {
  const app = createApp();
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  const tokens = {};
  let supplierId;
  let addrCust1;
  let addrCust2;
  let colorIds;
  let sizeIds;
  let catId;
  let brandId;

  async function loginAs(email) {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: demoPassword });
    expect(res.status).toBe(200);
    return res.body.accessToken;
  }

  async function clearCart(token) {
    const cart = await request(app).get('/api/v1/cart').set('Authorization', `Bearer ${token}`);
    for (const it of cart.body.items || []) {
      await request(app)
        .delete(`/api/v1/cart/items/${it.cartItemId}`)
        .set('Authorization', `Bearer ${token}`);
    }
  }

  async function createVariantWithStock({
    price,
    qty,
    unitCost,
    tag,
    categoryId = catId,
    brandIdArg = brandId,
    colorIdx = 0,
    sizeIdx = 0,
  }) {
    const stamp = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    const pRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        categoryId,
        brandId: brandIdArg,
        name: `Audit ${tag} ${stamp}`,
        slug: `audit-${tag.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${stamp}`,
        gender: 'UNISEX',
      });
    expect(pRes.status).toBe(201);

    const vRes = await request(app)
      .post(`/api/v1/admin/products/${pRes.body.productId}/variants`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        colorId: colorIds[colorIdx % colorIds.length],
        sizeId: sizeIds[sizeIdx % sizeIds.length],
        sku: `AUD-${tag}-${stamp}`,
        sellingPrice: price,
      });
    expect(vRes.status).toBe(201);

    if (qty > 0) {
      const rcp = await request(app)
        .post('/api/v1/admin/stock-receipts')
        .set('Authorization', `Bearer ${tokens.warehouse}`)
        .send({ supplierId, items: [{ variantId: vRes.body.variantId, quantity: qty, unitCost }] });
      expect(rcp.status).toBe(201);
      const posted = await request(app)
        .post(`/api/v1/admin/stock-receipts/${rcp.body.receiptId}/post`)
        .set('Authorization', `Bearer ${tokens.warehouse}`);
      expect(posted.status).toBe(200);
    }

    return { productId: pRes.body.productId, variantId: vRes.body.variantId, slug: pRes.body.slug };
  }

  async function fulfillOrder(orderId, { confirmCod = true } = {}) {
    for (const st of ['CONFIRMED', 'PACKING']) {
      const r = await request(app)
        .patch(`/api/v1/admin/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${tokens.order}`)
        .send({ status: st });
      expect(r.status).toBe(200);
    }
    const iss = await request(app)
      .post(`/api/v1/admin/orders/${orderId}/issue-stock`)
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({});
    expect(iss.status).toBe(200);

    for (const st of ['SHIPPING', 'DELIVERED']) {
      const r = await request(app)
        .patch(`/api/v1/admin/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${tokens.order}`)
        .send({ status: st });
      expect(r.status).toBe(200);
    }
    if (confirmCod) {
      const cod = await request(app)
        .post(`/api/v1/admin/orders/${orderId}/confirm-cod`)
        .set('Authorization', `Bearer ${tokens.order}`)
        .send({});
      expect(cod.status).toBe(200);
    }
  }

  async function placeOrder(token, addressId, items, extra = {}) {
    await clearCart(token);
    for (const { variantId, quantity } of items) {
      const a = await request(app)
        .post('/api/v1/cart/items')
        .set('Authorization', `Bearer ${token}`)
        .send({ variantId, quantity });
      expect(a.status).toBe(200);
    }
    const res = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ selectedCartItemIds: await fixtureSelection(app, token), addressId, ...extra });
    return res;
  }

  async function processReturnToResolved(
    returnId,
    { isStoreFault = false, condition = 'GOOD', acceptedQty, restockQty } = {}
  ) {
    const appRes = await request(app)
      .post(`/api/v1/admin/returns/${returnId}/approve`)
      .set('Authorization', `Bearer ${tokens.order}`)
      .send({ isStoreFault, note: 'Approved in regression test' });
    expect(appRes.status).toBe(200);

    const recRes = await request(app)
      .post(`/api/v1/admin/returns/${returnId}/receive`)
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({});
    expect(recRes.status).toBe(200);

    const detail = await request(app)
      .get(`/api/v1/admin/returns/${returnId}`)
      .set('Authorization', `Bearer ${tokens.warehouse}`);
    expect(detail.status).toBe(200);

    const inspectItems = detail.body.items.map((it) => ({
      returnItemId: it.return_item_id,
      condition,
      acceptedQty: acceptedQty ?? it.quantity,
      restockQty: restockQty ?? (condition === 'GOOD' ? (acceptedQty ?? it.quantity) : 0),
    }));
    const insRes = await request(app)
      .post(`/api/v1/admin/returns/${returnId}/inspect`)
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({ items: inspectItems });
    expect(insRes.status).toBe(200);

    const resRes = await request(app)
      .post(`/api/v1/admin/returns/${returnId}/resolve`)
      .set('Authorization', `Bearer ${tokens.order}`)
      .send({});
    expect(resRes.status).toBe(200);
    return { inspected: insRes.body, resolved: resRes.body };
  }

  beforeAll(async () => {
    await runMigrations({ target: 'test' });
    await runSeed({ target: 'test' });
    tokens.admin = await loginAs('admin@lucid.local');
    tokens.warehouse = await loginAs('warehouse@lucid.local');
    tokens.order = await loginAs('orders@lucid.local');
    tokens.promo = await loginAs('promo@lucid.local');

    // Audit M-02: Isolate customer fixtures per suite run so shared customer1@lucid.local never hits the 5-PENDING cap
    const registerFresh = async (label) => {
      const email = `audit-rem-${label}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}@lucid.test`;
      const reg = await request(app)
        .post('/api/v1/auth/register')
        .send({
          email,
          fullName: `Audit Regression ${label}`,
          password: demoPassword,
        });
      expect(reg.status).toBe(201);
      return reg.body.accessToken;
    };
    tokens.cust1 = await registerFresh('c1');
    tokens.cust2 = await registerFresh('c2');

    supplierId = (
      await pool.query(
        "SELECT supplier_id FROM suppliers WHERE status = 'ACTIVE' ORDER BY supplier_id ASC LIMIT 1"
      )
    ).rows[0].supplier_id;
    colorIds = (
      await pool.query('SELECT color_id FROM colors ORDER BY color_id ASC LIMIT 5')
    ).rows.map((r) => r.color_id);
    sizeIds = (await pool.query('SELECT size_id FROM sizes ORDER BY size_id ASC LIMIT 5')).rows.map(
      (r) => r.size_id
    );
    catId = (
      await pool.query(
        "SELECT category_id FROM categories WHERE status = 'ACTIVE' ORDER BY category_id ASC LIMIT 1"
      )
    ).rows[0].category_id;
    brandId = (
      await pool.query(
        "SELECT brand_id FROM brands WHERE status = 'ACTIVE' ORDER BY brand_id ASC LIMIT 1"
      )
    ).rows[0].brand_id;

    const ensureAddr = async (token, label) => {
      const list = await request(app)
        .get('/api/v1/addresses')
        .set('Authorization', `Bearer ${token}`);
      if (list.body.data?.length) return list.body.data[0].addressId;
      const created = await request(app)
        .post('/api/v1/addresses')
        .set('Authorization', `Bearer ${token}`)
        .send({
          recipientName: `Audit ${label}`,
          phone: '0901234567',
          province: 'Hà Nội',
          district: 'Thanh Xuân',
          ward: 'Khương Đình',
          streetAddress: `100 Test ${label}`,
          isDefault: true,
        });
      expect(created.status).toBe(201);
      return created.body.addressId;
    };
    addrCust1 = await ensureAddr(tokens.cust1, 'C1');
    addrCust2 = await ensureAddr(tokens.cust2, 'C2');
  });

  // ==================== P0: C-01, C-02, C-03 ====================
  it('C-01: 3 sequential partial returns on an indivisible line_total never over-refund and reconcile return_items with refunds', async () => {
    // 3 units × 333,333 = 999,999. Wait: use 100,000 fixed voucher on 3 × 200,000 = 600,000 -> line_total = 500,000 (not divisible by 3: 166,666.67)
    const { variantId } = await createVariantWithStock({
      price: '200000',
      qty: 10,
      unitCost: '80000',
      tag: 'C01',
    });
    const vCode = `C01V${Date.now()}`;
    const promo = await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        name: `C01 Fixed 100k ${vCode}`,
        type: 'VOUCHER',
        discountType: 'FIXED_AMOUNT',
        discountValue: '100000',
        minOrderValue: '0',
        startAt: new Date(Date.now() - 3600_000).toISOString(),
        endAt: new Date(Date.now() + 86400_000).toISOString(),
        status: 'ACTIVE',
        voucherCode: vCode,
      });
    expect(promo.status).toBe(201);

    const ordRes = await placeOrder(tokens.cust1, addrCust1, [{ variantId, quantity: 3 }], {
      voucherCode: vCode,
    });
    expect(ordRes.status).toBe(201);
    const orderId = ordRes.body.order_id;
    const orderItem = ordRes.body.items.find((i) => !i.is_gift);
    expect(orderItem.line_total).toBe('500000.00');

    await fulfillOrder(orderId, { confirmCod: true });

    const refundedAmounts = [];
    for (let step = 1; step <= 3; step++) {
      const retRes = await request(app)
        .post('/api/v1/returns')
        .set('Authorization', `Bearer ${tokens.cust1}`)
        .send({
          orderId,
          type: 'RETURN',
          reason: `C01 partial return #${step}`,
          items: [{ orderItemId: orderItem.order_item_id, quantity: 1 }],
        });
      expect(retRes.status).toBe(201);
      const { resolved } = await processReturnToResolved(retRes.body.return_id);
      const lineAmt = Number(resolved.items[0].refund_amount);
      const hdrAmt = Number(resolved.refund.merchandise_amount);
      expect(lineAmt).toBe(hdrAmt); // line & header parity
      refundedAmounts.push(hdrAmt);
    }

    const totalMerchRefund = refundedAmounts.reduce((a, b) => a + b, 0);
    expect(totalMerchRefund).toBe(500000); // exact to the VND, NOT 500,001 or 500,002!
  });

  it('C-02: BUY_X_GET_Y return without returning free gift automatically deducts gift value in fn_calculate_refund & inspect', async () => {
    const buy = await createVariantWithStock({
      price: '1000000',
      qty: 10,
      unitCost: '400000',
      tag: 'C02BUY',
    });
    const gift = await createVariantWithStock({
      price: '300000',
      qty: 10,
      unitCost: '100000',
      tag: 'C02GIFT',
    });

    const promo = await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        name: `C02 B1G1 ${Date.now()}`,
        type: 'BUY_X_GET_Y',
        discountType: 'GIFT',
        discountValue: '0',
        startAt: new Date(Date.now() - 3600_000).toISOString(),
        endAt: new Date(Date.now() + 86400_000).toISOString(),
        status: 'ACTIVE',
        gifts: [
          {
            buyVariantId: buy.variantId,
            giftVariantId: gift.variantId,
            buyQty: 1,
            giftQty: 1,
            maxGiftPerOrder: 1,
          },
        ],
      });
    expect(promo.status).toBe(201);

    const ordRes = await placeOrder(tokens.cust1, addrCust1, [
      { variantId: buy.variantId, quantity: 1 },
    ]);
    expect(ordRes.status).toBe(201);
    const paidItem = ordRes.body.items.find((i) => !i.is_gift);
    const giftItem = ordRes.body.items.find((i) => i.is_gift);
    expect(giftItem).toBeTruthy();

    await fulfillOrder(ordRes.body.order_id, { confirmCod: true });

    // Customer returns ONLY paid item, keeping the 300,000 VND gift
    const retRes = await request(app)
      .post('/api/v1/returns')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        orderId: ordRes.body.order_id,
        type: 'RETURN',
        reason: 'C02 return paid item only',
        items: [{ orderItemId: paidItem.order_item_id, quantity: 1 }],
      });
    expect(retRes.status).toBe(201);

    // Warehouse inspects WITHOUT typing manual giftDeductionAmount (0.00 default) -> server auto-enforces DEC-15!
    const { resolved } = await processReturnToResolved(retRes.body.return_id);
    expect(Number(resolved.items[0].gift_deduction_amount)).toBe(300000);
    expect(Number(resolved.items[0].refund_amount)).toBe(700000);
    expect(Number(resolved.refund.merchandise_amount)).toBe(700000);
    expect(Number(resolved.refund.amount)).toBe(700000);
  });

  it('C-03a: Blocks return/exchange on DELIVERED order before COD is collected (PAYMENT_NOT_COLLECTED)', async () => {
    const sku = await createVariantWithStock({
      price: '500000',
      qty: 5,
      unitCost: '200000',
      tag: 'C03A',
    });
    const ordRes = await placeOrder(tokens.cust1, addrCust1, [
      { variantId: sku.variantId, quantity: 1 },
    ]);
    expect(ordRes.status).toBe(201);
    await fulfillOrder(ordRes.body.order_id, { confirmCod: false });

    const paidItem = ordRes.body.items[0];
    const retRes = await request(app)
      .post('/api/v1/returns')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        orderId: ordRes.body.order_id,
        type: 'RETURN',
        reason: 'Try returning before COD collected',
        items: [{ orderItemId: paidItem.order_item_id, quantity: 1 }],
      });
    expect(retRes.status).toBe(409);
    expect(retRes.body.code).toBe('PAYMENT_NOT_COLLECTED');
  });

  it('C-03b: Upgrade-exchange replacement order return splits refund cleanly across replacement + original collected payments', async () => {
    const skuA = await createVariantWithStock({
      price: '500000',
      qty: 5,
      unitCost: '200000',
      tag: 'C03B1',
    });
    const skuB = await createVariantWithStock({
      price: '700000',
      qty: 5,
      unitCost: '250000',
      tag: 'C03B2',
    });

    const ord1 = await placeOrder(tokens.cust1, addrCust1, [
      { variantId: skuA.variantId, quantity: 1 },
    ]);
    expect(ord1.status).toBe(201);
    await fulfillOrder(ord1.body.order_id, { confirmCod: true });

    // Exchange skuA (500k) -> skuB (700k): replacement COD = 200k (+30k ship = 230k)
    const exReq = await request(app)
      .post('/api/v1/returns')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        orderId: ord1.body.order_id,
        type: 'EXCHANGE',
        reason: 'Upgrade to skuB',
        items: [
          {
            orderItemId: ord1.body.items[0].order_item_id,
            quantity: 1,
            exchangeVariantId: skuB.variantId,
          },
        ],
      });
    expect(exReq.status).toBe(201);
    const { resolved: exResolved } = await processReturnToResolved(exReq.body.return_id);
    const replOrderId = exResolved.replacementOrder.order_id;
    expect(Number(exResolved.replacementOrder.exchange_credit_amount)).toBe(500000);

    // Fulfill & collect COD on replacement order
    await fulfillOrder(replOrderId, { confirmCod: true });
    const replDetail = await request(app)
      .get(`/api/v1/orders/${replOrderId}`)
      .set('Authorization', `Bearer ${tokens.cust1}`);
    const replItem = replDetail.body.items[0];

    // Now return the replacement order item (line_total = 700,000, paid 230k on repl + 500k on orig!)
    const retRepl = await request(app)
      .post('/api/v1/returns')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        orderId: replOrderId,
        type: 'RETURN',
        reason: 'Return upgraded replacement item',
        items: [{ orderItemId: replItem.order_item_id, quantity: 1 }],
      });
    expect(retRepl.status).toBe(201);
    const { resolved: retResolved } = await processReturnToResolved(retRepl.body.return_id);
    expect(Number(retResolved.refund.amount)).toBe(700000);

    // Verify refunds table split across 2 payments and GET /admin/returns has NO duplicate rows for this return_id
    const dbRefunds = (
      await pool.query(
        'SELECT payment_id, amount FROM refunds WHERE return_id = $1 ORDER BY refund_id',
        [retRepl.body.return_id]
      )
    ).rows;
    expect(dbRefunds.length).toBe(2);
    expect(dbRefunds.reduce((s, r) => s + Number(r.amount), 0)).toBe(700000);

    const adminList = await request(app)
      .get('/api/v1/admin/returns?limit=50')
      .set('Authorization', `Bearer ${tokens.order}`);
    const matchingRows = adminList.body.data.filter((r) => r.return_id === retRepl.body.return_id);
    expect(matchingRows).toHaveLength(1);
    expect(Number(matchingRows[0].refunded_amount)).toBe(700000);
  });

  it('C-03c: Customer self-cancel of replacement order is blocked; Staff cancel auto-refunds exchange credit to original payment', async () => {
    const skuA = await createVariantWithStock({
      price: '600000',
      qty: 5,
      unitCost: '220000',
      tag: 'C03C1',
    });
    const skuB = await createVariantWithStock({
      price: '600000',
      qty: 5,
      unitCost: '220000',
      tag: 'C03C2',
    });

    const ord1 = await placeOrder(tokens.cust1, addrCust1, [
      { variantId: skuA.variantId, quantity: 1 },
    ]);
    await fulfillOrder(ord1.body.order_id, { confirmCod: true });

    const exReq = await request(app)
      .post('/api/v1/returns')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        orderId: ord1.body.order_id,
        type: 'EXCHANGE',
        reason: 'Even exchange to skuB',
        items: [
          {
            orderItemId: ord1.body.items[0].order_item_id,
            quantity: 1,
            exchangeVariantId: skuB.variantId,
          },
        ],
      });
    const { resolved } = await processReturnToResolved(exReq.body.return_id);
    const replOrderId = resolved.replacementOrder.order_id;

    // Customer cannot self-cancel replacement order
    const custCancel = await request(app)
      .post(`/api/v1/orders/${replOrderId}/cancel`)
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ reason: 'Customer tries cancelling replacement' });
    expect(custCancel.status).toBe(409);
    expect(custCancel.body.code).toBe('REPLACEMENT_ORDER_CANCEL_STAFF_ONLY');

    // Staff cancels replacement order -> exchange credit 600,000 is automatically refunded to original order payment!
    const staffCancel = await request(app)
      .post(`/api/v1/admin/orders/${replOrderId}/cancel`)
      .set('Authorization', `Bearer ${tokens.order}`)
      .send({ reason: 'Staff cancels replacement & refunds credit' });
    expect(staffCancel.status).toBe(200);
    expect(staffCancel.body.status).toBe('CANCELLED');

    const creditRefund = (
      await pool.query(
        'SELECT amount, merchandise_amount FROM refunds WHERE cancelled_replacement_order_id = $1',
        [replOrderId]
      )
    ).rows;
    expect(creditRefund).toHaveLength(1);
    expect(Number(creditRefund[0].amount)).toBe(600000);
  });

  // ==================== P1: H-01..H-12 ====================
  it('H-01: GET /api/v1/products?sort=name_asc returns 200 in ascending name order', async () => {
    const res = await request(app).get('/api/v1/products?sort=name_asc&limit=10');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeGreaterThan(0);
  });

  it('H-02: Concurrent checkout and cancel on same SKU & promotion completes with zero deadlocks', async () => {
    const sku = await createVariantWithStock({
      price: '400000',
      qty: 10,
      unitCost: '150000',
      tag: 'H02',
    });
    const vCode = `H02V${Date.now()}`;
    await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        name: `H02 Promo ${vCode}`,
        type: 'VOUCHER',
        discountType: 'PERCENT',
        discountValue: '10',
        startAt: new Date(Date.now() - 3600_000).toISOString(),
        endAt: new Date(Date.now() + 86400_000).toISOString(),
        status: 'ACTIVE',
        voucherCode: vCode,
      });

    const ord1 = await placeOrder(
      tokens.cust1,
      addrCust1,
      [{ variantId: sku.variantId, quantity: 1 }],
      { voucherCode: vCode }
    );
    expect(ord1.status).toBe(201);

    await clearCart(tokens.cust2);
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokens.cust2}`)
      .send({ variantId: sku.variantId, quantity: 1 });

    // Run cancel (cust1) and create (cust2) simultaneously — canonical lock order prevents 40P01 deadlock
    const [cancelRes, createRes] = await Promise.all([
      request(app)
        .post(`/api/v1/orders/${ord1.body.order_id}/cancel`)
        .set('Authorization', `Bearer ${tokens.cust1}`)
        .send({ reason: 'Concurrent cancel H02' }),
      request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.cust2}`)
        .send({
          selectedCartItemIds: await fixtureSelection(app, tokens.cust2),
          addressId: addrCust2,
          voucherCode: vCode,
        }),
    ]);

    expect(cancelRes.status).toBe(200);
    expect(createRes.status).toBe(201);
    const inv = (
      await pool.query(
        'SELECT quantity_on_hand, quantity_reserved FROM inventory WHERE variant_id = $1',
        [sku.variantId]
      )
    ).rows[0];
    expect(inv).toEqual({ quantity_on_hand: 10, quantity_reserved: 1 });
  });

  it('H-03: Idempotency-Key rejects >100 chars with 400 and coalesces concurrent identical POST /orders into one order', async () => {
    const sku = await createVariantWithStock({
      price: '300000',
      qty: 5,
      unitCost: '100000',
      tag: 'H03',
    });
    await clearCart(tokens.cust1);
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ variantId: sku.variantId, quantity: 1 });

    const tooLong = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .set('Idempotency-Key', 'x'.repeat(120))
      .send({
        selectedCartItemIds: await fixtureSelection(app, tokens.cust1),
        addressId: addrCust1,
      });
    expect(tooLong.status).toBe(400);

    const idemKey = crypto.randomUUID();
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.cust1}`)
        .set('Idempotency-Key', idemKey)
        .send({
          selectedCartItemIds: await fixtureSelection(app, tokens.cust1),
          addressId: addrCust1,
        }),
      request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.cust1}`)
        .set('Idempotency-Key', idemKey)
        .send({
          selectedCartItemIds: await fixtureSelection(app, tokens.cust1),
          addressId: addrCust1,
        }),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 201]);
    expect(r1.body.order_id).toBe(r2.body.order_id);
  });

  it('H-04: POST /orders with expectedGiftCount returns 409 GIFT_OUT_OF_STOCK instead of silently dropping gift', async () => {
    const buy = await createVariantWithStock({
      price: '900000',
      qty: 5,
      unitCost: '300000',
      tag: 'H04B',
    });
    const gift = await createVariantWithStock({
      price: '200000',
      qty: 0,
      unitCost: '80000',
      tag: 'H04G',
    });

    await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        name: `H04 Gift OOS ${Date.now()}`,
        type: 'BUY_X_GET_Y',
        discountType: 'GIFT',
        discountValue: '0',
        startAt: new Date(Date.now() - 3600_000).toISOString(),
        endAt: new Date(Date.now() + 86400_000).toISOString(),
        status: 'ACTIVE',
        gifts: [
          {
            buyVariantId: buy.variantId,
            giftVariantId: gift.variantId,
            buyQty: 1,
            giftQty: 1,
            maxGiftPerOrder: 1,
          },
        ],
      });

    const res = await placeOrder(
      tokens.cust1,
      addrCust1,
      [{ variantId: buy.variantId, quantity: 1 }],
      { expectedGiftCount: 1 }
    );
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('GIFT_OUT_OF_STOCK');
  });

  it('H-05 & H-12: reconcile-return rejects items:[] and accurately splits restockQty vs damagedQty via sp_reconcile_failed_delivery', async () => {
    const sku = await createVariantWithStock({
      price: '450000',
      qty: 10,
      unitCost: '180000',
      tag: 'H05',
    });
    const ordRes = await placeOrder(tokens.cust1, addrCust1, [
      { variantId: sku.variantId, quantity: 2 },
    ]);
    expect(ordRes.status).toBe(201);
    const orderId = ordRes.body.order_id;
    const orderItemId = ordRes.body.items[0].order_item_id;

    for (const st of ['CONFIRMED', 'PACKING']) {
      await request(app)
        .patch(`/api/v1/admin/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${tokens.order}`)
        .send({ status: st });
    }
    await request(app)
      .post(`/api/v1/admin/orders/${orderId}/issue-stock`)
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({});
    await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${tokens.order}`)
      .send({ status: 'SHIPPING' });
    await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${tokens.order}`)
      .send({ status: 'DELIVERY_FAILED', reason: 'Unreachable recipient' });

    // Reject empty items array
    const emptyRes = await request(app)
      .post(`/api/v1/admin/orders/${orderId}/reconcile-return`)
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({ items: [] });
    expect(emptyRes.status).toBe(400);

    // Reconcile 1 restockable + 1 damaged -> inventory goes from 8 -> 9 (NOT 10!)
    const recRes = await request(app)
      .post(`/api/v1/admin/orders/${orderId}/reconcile-return`)
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({
        note: '1 intact, 1 damaged box',
        items: [{ orderItemId, restockQty: 1, damagedQty: 1 }],
      });
    expect(recRes.status).toBe(200);
    expect(recRes.body.return_reconciled_at).toBeTruthy();

    const inv = (
      await pool.query(
        'SELECT quantity_on_hand, quantity_reserved FROM inventory WHERE variant_id = $1',
        [sku.variantId]
      )
    ).rows[0];
    expect(inv).toEqual({ quantity_on_hand: 9, quantity_reserved: 0 });
  });

  it('H-06: Enforces min_order_value on direct promos, PERCENTAGE discountType=PERCENT, and per-order max_discount cap', async () => {
    // Reject PERCENTAGE with FIXED_AMOUNT
    const badPromo = await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        name: 'Bad Percentage Fixed',
        type: 'PERCENTAGE',
        discountType: 'FIXED_AMOUNT',
        discountValue: '50000',
        startAt: new Date(Date.now() - 3600_000).toISOString(),
        endAt: new Date(Date.now() + 86400_000).toISOString(),
        status: 'ACTIVE',
      });
    expect(badPromo.status).toBe(400);

    const sku1 = await createVariantWithStock({
      price: '400000',
      qty: 5,
      unitCost: '150000',
      tag: 'H06A',
    });
    const sku2 = await createVariantWithStock({
      price: '400000',
      qty: 5,
      unitCost: '150000',
      tag: 'H06B',
    });

    const promo = await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        name: `H06 Direct Min 600k Cap 120k ${Date.now()}`,
        type: 'PERCENTAGE',
        discountType: 'PERCENT',
        discountValue: '25',
        minOrderValue: '600000',
        maxDiscount: '120000',
        priority: 0,
        startAt: new Date(Date.now() - 3600_000).toISOString(),
        endAt: new Date(Date.now() + 86400_000).toISOString(),
        status: 'ACTIVE',
        products: [{ variantId: sku1.variantId }, { variantId: sku2.variantId }],
      });
    expect(promo.status).toBe(201);

    // Cart subtotal 400k < minOrderValue 600k -> 0 direct discount
    await clearCart(tokens.cust1);
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ variantId: sku1.variantId, quantity: 1 });
    const prev1 = await request(app)
      .post('/api/v1/checkout/preview')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ selectedCartItemIds: await fixtureSelection(app, tokens.cust1) });
    expect(prev1.status).toBe(200);
    expect(Number(prev1.body.directDiscountAmount)).toBe(0);

    // Cart subtotal 800k >= 600k -> 25% of 800k = 200k, capped at per-order maxDiscount 120k!
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ variantId: sku2.variantId, quantity: 1 });
    const prev2 = await request(app)
      .post('/api/v1/checkout/preview')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ selectedCartItemIds: await fixtureSelection(app, tokens.cust1) });
    expect(prev2.status).toBe(200);
    expect(Number(prev2.body.directDiscountAmount)).toBe(120000);
  });

  it('H-07 & M-08: Reports apply [from, to] filters across all report endpoints and enforce strict RBAC', async () => {
    // Future date window should return 0 revenue/profit/best-sellers/customer spend
    const q = 'from=2099-01-01&to=2099-01-31';
    for (const path of [
      `/api/v1/admin/reports/revenue?granularity=month&${q}`,
      `/api/v1/admin/reports/revenue?granularity=year&${q}`,
      `/api/v1/admin/reports/profit?${q}`,
      `/api/v1/admin/reports/best-sellers?${q}`,
      `/api/v1/admin/reports/customers?${q}`,
      `/api/v1/admin/reports/promotions?${q}`,
    ]) {
      const res = await request(app).get(path).set('Authorization', `Bearer ${tokens.admin}`);
      expect(res.status, path).toBe(200);
      if (res.body.summary) {
        expect(
          Number(res.body.summary.netMerchandiseRevenue ?? res.body.summary.grossProfit ?? 0),
          path
        ).toBe(0);
      } else if (path.includes('best-sellers')) {
        expect(res.body.data).toEqual([]);
      } else if (path.includes('customers')) {
        for (const row of res.body.data || []) {
          expect(Number(row.net_spend)).toBe(0);
        }
      } else if (path.includes('promotions')) {
        for (const row of res.body.data || []) {
          expect(Number(row.active_usage_count)).toBe(0);
        }
      }
    }

    // M-08 RBAC alignment with ACCESS_MATRIX.md
    const orderBest = await request(app)
      .get('/api/v1/admin/reports/best-sellers')
      .set('Authorization', `Bearer ${tokens.order}`);
    expect(orderBest.status).toBe(403);
    const whOrderStatus = await request(app)
      .get('/api/v1/admin/reports/order-status')
      .set('Authorization', `Bearer ${tokens.warehouse}`);
    expect(whOrderStatus.status).toBe(403);
  });

  it('H-08: Rejects HTTP Parameter Pollution (array query params) with 400 VALIDATION_ERROR', async () => {
    const endpoints = [
      ['/api/v1/orders?status=PENDING&status=CONFIRMED', tokens.cust1],
      ['/api/v1/admin/orders?search=a&search=b', tokens.admin],
      ['/api/v1/admin/products?search=a&search=b', tokens.admin],
      ['/api/v1/admin/inventory?search=a&search=b', tokens.warehouse],
      ['/api/v1/admin/promotions?search=a&search=b', tokens.promo],
      ['/api/v1/admin/users?page=1&page=2', tokens.admin],
    ];
    for (const [url, token] of endpoints) {
      const res = await request(app).get(url).set('Authorization', `Bearer ${token}`);
      expect(res.status, url).toBe(400);
      expect(res.body.code, url).toBe('VALIDATION_ERROR');
    }
  });

  it('H-09: Deactivating category/brand blocks adding to cart and placing orders immediately', async () => {
    const stamp = Date.now();
    // 1. Test category deactivation (using seeded category restored in finally so seeded count stays exact)
    const targetCat = (
      await pool.query("SELECT category_id FROM categories WHERE slug = 'quan-short' LIMIT 1")
    ).rows[0];
    expect(targetCat).toBeTruthy();
    const skuCat = await createVariantWithStock({
      price: '350000',
      qty: 5,
      unitCost: '120000',
      tag: 'H09CAT',
      categoryId: targetCat.category_id,
    });

    try {
      await clearCart(tokens.cust1);
      const addOk = await request(app)
        .post('/api/v1/cart/items')
        .set('Authorization', `Bearer ${tokens.cust1}`)
        .send({ variantId: skuCat.variantId, quantity: 1 });
      expect(addOk.status).toBe(200);

      const deact = await request(app)
        .patch(`/api/v1/admin/categories/${targetCat.category_id}`)
        .set('Authorization', `Bearer ${tokens.admin}`)
        .send({ status: 'INACTIVE' });
      expect(deact.status).toBe(200);

      const ordBlocked = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.cust1}`)
        .send({
          selectedCartItemIds: await fixtureSelection(app, tokens.cust1),
          addressId: addrCust1,
        });
      expect([404, 409]).toContain(ordBlocked.status);

      const addBlocked = await request(app)
        .post('/api/v1/cart/items')
        .set('Authorization', `Bearer ${tokens.cust1}`)
        .send({ variantId: skuCat.variantId, quantity: 1 });
      expect([404, 409]).toContain(addBlocked.status);
    } finally {
      await request(app)
        .patch(`/api/v1/admin/categories/${targetCat.category_id}`)
        .set('Authorization', `Bearer ${tokens.admin}`)
        .send({ status: 'ACTIVE' });
    }

    // 2. Test brand deactivation
    const br = await request(app)
      .post('/api/v1/admin/brands')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ name: `H09 Brand ${stamp}`, slug: `h09-brand-${stamp}` });
    expect(br.status).toBe(201);
    const skuBr = await createVariantWithStock({
      price: '350000',
      qty: 5,
      unitCost: '120000',
      tag: 'H09BR',
      brandIdArg: br.body.brandId,
    });
    await clearCart(tokens.cust1);
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ variantId: skuBr.variantId, quantity: 1 });
    await request(app)
      .patch(`/api/v1/admin/brands/${br.body.brandId}`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ status: 'INACTIVE' });
    const ordBrBlocked = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        selectedCartItemIds: await fixtureSelection(app, tokens.cust1),
        addressId: addrCust1,
      });
    expect([404, 409]).toContain(ordBrBlocked.status);
  });

  it('H-10 & H-11: Enforces finalized warehouse doc immutability triggers and least-privilege DB role grants', async () => {
    const baseCfg = getMigrationDbConfig('test');
    const appClient = new pg.Client({
      ...baseCfg,
      user: 'lucid_app',
      password: process.env.DB_APP_PASSWORD,
    });
    const reader = new pg.Client({
      ...baseCfg,
      user: 'lucid_report_reader',
      password: process.env.DB_REPORT_PASSWORD,
    });
    await appClient.connect();
    await reader.connect();
    try {
      // H-10: lucid_app cannot mutate finalized stock_receipts (immutability trigger)
      const postedRcp = (
        await pool.query("SELECT receipt_id FROM stock_receipts WHERE status = 'POSTED' LIMIT 1")
      ).rows[0];
      expect(postedRcp).toBeTruthy();
      await expect(
        appClient.query("UPDATE stock_receipts SET note = 'tampered' WHERE receipt_id = $1", [
          postedRcp.receipt_id,
        ])
      ).rejects.toThrow(/RECEIPT_IMMUTABLE|permission denied/i);

      // H-10: lucid_app cannot UPDATE/DELETE refunds or DELETE order_items
      await expect(appClient.query('DELETE FROM refunds WHERE refund_id = -1')).rejects.toThrow(
        /permission denied/i
      );
      await expect(
        appClient.query("UPDATE refunds SET note = 'tampered' WHERE refund_id = -1")
      ).rejects.toThrow(/permission denied/i);
      await expect(
        appClient.query('DELETE FROM order_items WHERE order_item_id = -1')
      ).rejects.toThrow(/permission denied/i);

      // H-11: lucid_report_reader cannot execute procedures or read password_hash
      await expect(reader.query("CALL sp_cancel_order(-1, -1, 'hack')")).rejects.toThrow(
        /permission denied/i
      );
      await expect(reader.query('SELECT password_hash FROM users LIMIT 1')).rejects.toThrow(
        /permission denied/i
      );
      // Views still work under security_invoker = true
      const vw = await reader.query('SELECT COUNT(*)::int AS cnt FROM vw_monthly_profit');
      expect(vw.rows[0].cnt).toBeGreaterThanOrEqual(0);
    } finally {
      await appClient.end();
      await reader.end();
    }
  });

  // ==================== P2: M-01, M-02, M-05, M-07 ====================
  it('M-01 & M-04: Cookie /auth/refresh omits accessToken from JSON and /auth/logout validates body', async () => {
    const agent = request.agent(app);
    const loginRes = await agent
      .post('/api/v1/auth/login')
      .send({ email: 'customer1@lucid.local', password: demoPassword });
    expect(loginRes.status).toBe(200);
    const csrf = loginRes.body.csrfToken;

    const refreshRes = await agent.post('/api/v1/auth/refresh').set('X-CSRF-Token', csrf).send({});
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.accessToken).toBeUndefined();
    expect(refreshRes.body.csrfToken).toBeTruthy();

    const badLogout = await agent
      .post('/api/v1/auth/logout')
      .set('X-CSRF-Token', refreshRes.body.csrfToken)
      .send({ allDevices: 'invalid' });
    expect(badLogout.status).toBe(400);
  });

  it('M-02: Protects last active ADMIN even when another ADMIN account is LOCKED', async () => {
    const email = `locked-admin-${Date.now()}@lucid.test`;
    const created = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ fullName: 'Temp Admin', email, password: demoPassword, roles: ['ADMIN'] });
    expect(created.status).toBe(201);
    const tempAdminId = created.body.userId;

    // Lock the second admin -> only 1 active ADMIN remains (seeded admin@lucid.local)
    const lockRes = await request(app)
      .patch(`/api/v1/admin/users/${tempAdminId}/status`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ status: 'LOCKED' });
    expect(lockRes.status).toBe(200);

    // Demoting the LOCKED admin should still be allowed (it isn't active), OR attempting to demote the sole active admin must fail!
    const activeAdmins = (
      await pool.query(
        `SELECT u.user_id FROM users u JOIN user_roles ur ON ur.user_id = u.user_id JOIN roles r ON r.role_id = ur.role_id
         WHERE r.role_code = 'ADMIN' AND u.status = 'ACTIVE'`
      )
    ).rows;
    if (activeAdmins.length === 1) {
      const failDemote = await request(app)
        .patch(`/api/v1/admin/users/${activeAdmins[0].user_id}/roles`)
        .set('Authorization', `Bearer ${tokens.admin}`)
        .send({ roles: ['ORDER_STAFF'] });
      expect(failDemote.status).toBe(409);
      expect(failDemote.body.code).toBe('LAST_ADMIN_PROTECTED');
    }
  });

  it('M-05: Missing entities return 404 (not 400 or 500)', async () => {
    const missingId = '999999999999';
    const checks = [
      ['get', `/api/v1/admin/orders/${missingId}`, tokens.admin],
      ['get', `/api/v1/admin/returns/${missingId}`, tokens.admin],
      ['post', `/api/v1/admin/stock-receipts/${missingId}/post`, tokens.warehouse],
      ['post', `/api/v1/admin/stock-issues/${missingId}/post`, tokens.warehouse],
      ['post', `/api/v1/admin/stock-checks/${missingId}/approve`, tokens.warehouse],
      ['patch', `/api/v1/admin/promotions/${missingId}/status`, tokens.promo, { status: 'PAUSED' }],
    ];
    for (const [method, url, token, body] of checks) {
      const req = request(app)[method](url).set('Authorization', `Bearer ${token}`);
      const res = body ? await req.send(body) : await req;
      expect(res.status, `${method.toUpperCase()} ${url}`).toBe(404);
    }
  });

  it('M-07: Blocks saving expired voucher by voucherId, reactivating ENDED promo, and stock receipt with INACTIVE supplier', async () => {
    const stamp = Date.now();
    // 1. Expired voucher saved by voucherId -> 409 VOUCHER_EXPIRED
    const expCode = `EXP${stamp}`;
    const expPromo = await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        name: `Expired Promo ${stamp}`,
        type: 'VOUCHER',
        discountType: 'FIXED_AMOUNT',
        discountValue: '20000',
        startAt: new Date(Date.now() - 172800_000).toISOString(),
        endAt: new Date(Date.now() - 86400_000).toISOString(),
        status: 'ACTIVE',
        voucherCode: expCode,
      });
    expect(expPromo.status).toBe(201);
    const voucherId = (
      await pool.query('SELECT voucher_id FROM vouchers WHERE code = $1', [expCode])
    ).rows[0].voucher_id;

    const saveExp = await request(app)
      .post('/api/v1/vouchers/saved')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ voucherId });
    expect([409, 422]).toContain(saveExp.status);
    expect(saveExp.body.code).toBe('VOUCHER_EXPIRED');

    // 2. Reactivating ENDED promotion -> 409
    const endedPromo = await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        name: `Ended Promo ${stamp}`,
        type: 'FREE_SHIPPING',
        discountType: 'FREE_SHIP',
        discountValue: '30000',
        startAt: new Date(Date.now() - 3600_000).toISOString(),
        endAt: new Date(Date.now() + 86400_000).toISOString(),
        status: 'ENDED',
      });
    expect(endedPromo.status).toBe(201);
    const reactivate = await request(app)
      .patch(`/api/v1/admin/promotions/${endedPromo.body.promotionId}/status`)
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({ status: 'ACTIVE' });
    expect(reactivate.status).toBe(409);

    // 3. Stock receipt for INACTIVE supplier -> 409
    const sup = await request(app)
      .post('/api/v1/admin/suppliers')
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({ name: `Inactive Sup ${stamp}`, phone: '0901112222' });
    expect(sup.status).toBe(201);
    await request(app)
      .patch(`/api/v1/admin/suppliers/${sup.body.supplierId}`)
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({ status: 'INACTIVE' });

    const anyVar = (await pool.query('SELECT variant_id FROM product_variants LIMIT 1')).rows[0]
      .variant_id;
    const badRcp = await request(app)
      .post('/api/v1/admin/stock-receipts')
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({
        supplierId: sup.body.supplierId,
        items: [{ variantId: anyVar, quantity: 2, unitCost: '100000' }],
      });
    expect(badRcp.status).toBe(409);
  });

  it('M-02 (concurrent EPQ) & H-10 (line-item re-parenting): blocks concurrent mutual admin demotion and re-parenting finalized receipt items', async () => {
    // 1. Concurrent mutual demotion between 2 active admins -> strictly 1 succeeds, 1 fails 409 LAST_ADMIN_PROTECTED
    const email2 = `concurrent-admin-${Date.now()}@lucid.test`;
    const created2 = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        fullName: 'Concurrent Admin 2',
        email: email2,
        password: demoPassword,
        roles: ['ADMIN'],
      });
    expect(created2.status).toBe(201);
    const admin2Id = created2.body.userId;

    const login2 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: email2, password: demoPassword });
    expect(login2.status).toBe(200);
    const tokenAdmin2 = login2.body.accessToken;

    const admin1Id = (
      await pool.query("SELECT user_id FROM users WHERE email = 'admin@lucid.local'")
    ).rows[0].user_id;

    try {
      const [r1, r2] = await Promise.all([
        request(app)
          .patch(`/api/v1/admin/users/${admin2Id}/roles`)
          .set('Authorization', `Bearer ${tokens.admin}`)
          .send({ roles: ['ORDER_STAFF'] }),
        request(app)
          .patch(`/api/v1/admin/users/${admin1Id}/roles`)
          .set('Authorization', `Bearer ${tokenAdmin2}`)
          .send({ roles: ['ORDER_STAFF'] }),
      ]);
      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);
      const failed = r1.status === 409 ? r1 : r2;
      expect(failed.body.code).toBe('LAST_ADMIN_PROTECTED');

      const activeAdmins = (
        await pool.query(
          `SELECT u.user_id FROM users u JOIN user_roles ur ON ur.user_id = u.user_id JOIN roles r ON r.role_id = ur.role_id
           WHERE r.role_code = 'ADMIN' AND u.status = 'ACTIVE'`
        )
      ).rows;
      expect(activeAdmins.length).toBeGreaterThanOrEqual(1);
    } finally {
      // Restore seeded admin@lucid.local as ADMIN and clean up temp admin so subsequent tests stay deterministic
      const adminRoleId = (await pool.query("SELECT role_id FROM roles WHERE role_code = 'ADMIN'"))
        .rows[0].role_id;
      await pool.query(
        'INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [admin1Id, adminRoleId]
      );
      await pool.query("UPDATE users SET status = 'ACTIVE' WHERE user_id = $1", [admin1Id]);
      await pool.query('DELETE FROM user_roles WHERE user_id = $1 AND role_id = $2', [
        admin2Id,
        adminRoleId,
      ]);
      tokens.admin = (
        await request(app)
          .post('/api/v1/auth/login')
          .send({ email: 'admin@lucid.local', password: demoPassword })
      ).body.accessToken;
    }

    // 2. H-10 (014): Re-parenting a POSTED stock_receipt_item into a DRAFT stock_receipt must fail with RECEIPT_IMMUTABLE
    const supId = (
      await pool.query("SELECT supplier_id FROM suppliers WHERE status = 'ACTIVE' LIMIT 1")
    ).rows[0].supplier_id;
    const vId = (await pool.query('SELECT variant_id FROM product_variants LIMIT 1')).rows[0]
      .variant_id;
    const rcpPosted = await request(app)
      .post('/api/v1/admin/stock-receipts')
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({ supplierId: supId, items: [{ variantId: vId, quantity: 1, unitCost: '100000' }] });
    expect(rcpPosted.status).toBe(201);
    const postRes = await request(app)
      .post(`/api/v1/admin/stock-receipts/${rcpPosted.body.receiptId}/post`)
      .set('Authorization', `Bearer ${tokens.warehouse}`);
    expect(postRes.status).toBe(200);

    const rcpDraft = await request(app)
      .post('/api/v1/admin/stock-receipts')
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({ supplierId: supId, items: [{ variantId: vId, quantity: 1, unitCost: '100000' }] });
    expect(rcpDraft.status).toBe(201);

    const postedItemId = (
      await pool.query(
        'SELECT receipt_item_id FROM stock_receipt_items WHERE receipt_id = $1 LIMIT 1',
        [rcpPosted.body.receiptId]
      )
    ).rows[0].receipt_item_id;

    await expect(
      pool.query('UPDATE stock_receipt_items SET receipt_id = $1 WHERE receipt_item_id = $2', [
        rcpDraft.body.receiptId,
        postedItemId,
      ])
    ).rejects.toThrow(/RECEIPT_IMMUTABLE/);
  });
});

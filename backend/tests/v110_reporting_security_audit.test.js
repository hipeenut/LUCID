import { fixtureSelection } from './support/cartSelection.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closePool, pool } from '../src/config/db.js';
import { getMigrationDbConfig, runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';
import { mapPgError } from '../src/utils/errors.js';

const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD;
if (!DEMO_PASSWORD) throw new Error('SEED_DEMO_PASSWORD must be set for tests.');

describe('v1.1.0 Reporting Views, Security Hardening & Audit Remediations (026)', () => {
  const app = createApp();
  let owner;
  let adminToken;
  let orderStaffToken;
  let warehouseToken;
  let promoToken;
  let customerToken;
  let customerId;
  let addressId;
  let variantId;
  const createdOrderIds = [];

  beforeAll(async () => {
    await runMigrations({ target: 'test' });
    await runSeed({ target: 'test' });
    owner = new pg.Client(getMigrationDbConfig('test'));
    await owner.connect();

    const login = async (email) => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email, password: DEMO_PASSWORD });
      expect(res.status).toBe(200);
      return res.body;
    };

    const adminLogin = await login('admin@lucid.local');
    adminToken = adminLogin.accessToken;
    const adminId = adminLogin.user?.userId || adminLogin.userId;
    orderStaffToken = (await login('orders@lucid.local')).accessToken;
    warehouseToken = (await login('warehouse@lucid.local')).accessToken;
    promoToken = (await login('promo@lucid.local')).accessToken;
    const custReg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `audit-026-${Date.now()}@lucid.test`,
        fullName: 'Khách kiểm thử 026',
        password: DEMO_PASSWORD,
      });
    expect(custReg.status).toBe(201);
    customerToken = custReg.body.accessToken;
    customerId = custReg.body.user?.userId || custReg.body.userId;
    if (!customerId) {
      const me = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${customerToken}`);
      customerId = me.body.user?.userId || me.body.userId;
    }

    const addrRes = await request(app)
      .post('/api/v1/addresses')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        recipientName: 'Khách kiểm thử 026',
        phone: '0901234567',
        province: 'Hà Nội',
        district: 'Ba Đình',
        ward: 'Điện Biên',
        streetAddress: 'Số 10 Điện Biên Phủ',
        isDefault: true,
      });
    expect(addrRes.status).toBe(201);
    addressId = addrRes.body.addressId;

    const slug = `audit-026-${Date.now()}`;
    const {
      rows: [v],
    } = await owner.query(
      `
      WITH prod AS (
        INSERT INTO products (category_id, brand_id, name, slug, gender, status)
        SELECT category_id, brand_id, 'Audit 026 Fixture', $1, 'UNISEX', 'ACTIVE'
        FROM products WHERE status = 'ACTIVE' ORDER BY product_id LIMIT 1 RETURNING product_id
      ), opts AS (
        SELECT DISTINCT color_id, size_id FROM product_variants ORDER BY color_id, size_id LIMIT 1
      )
      INSERT INTO product_variants (product_id, color_id, size_id, sku, selling_price, status)
      SELECT prod.product_id, opts.color_id, opts.size_id, upper($1), 900000, 'ACTIVE'
      FROM prod CROSS JOIN opts RETURNING variant_id
    `,
      [slug]
    );
    variantId = v.variant_id;
    await owner.query('INSERT INTO inventory (variant_id) VALUES ($1)', [variantId]);
    const {
      rows: [rec],
    } = await owner.query(
      `INSERT INTO stock_receipts (receipt_code, supplier_id, created_by)
       SELECT $1, min(supplier_id), $2 FROM suppliers RETURNING receipt_id`,
      [`RC-${slug}`, adminId]
    );
    await owner.query(
      `INSERT INTO stock_receipt_items (receipt_id, variant_id, quantity, unit_cost) VALUES ($1, $2, 20, 400000)`,
      [rec.receipt_id, variantId]
    );
    await owner.query('CALL sp_receive_stock($1, $2)', [rec.receipt_id, adminId]);
  });

  afterAll(async () => {
    for (const id of createdOrderIds) {
      await request(app)
        .post(`/api/v1/orders/${id}/cancel`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ reason: 'Cleanup audit test' });
    }
    await request(app).delete('/api/v1/cart').set('Authorization', `Bearer ${customerToken}`);
    if (owner) await owner.end();
    await closePool();
  });

  it('BUG-H01: /admin/reports/membership & vw_membership_tier_summary reconcile with independent SQL and enforce RBAC', async () => {
    const res = await request(app)
      .get('/api/v1/admin/reports/membership')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.tiers).toHaveLength(4);
    expect(res.body.tiers.map((t) => t.tier_code)).toEqual(['MEMBER', 'SILVER', 'GOLD', 'DIAMOND']);

    // Independent SQL reconciliation against fn_membership_spending & customer_memberships
    const {
      rows: [indep],
    } = await owner.query(`
      SELECT count(*)::int AS total_customers,
             COALESCE(SUM(public.fn_membership_spending(ur.user_id)), 0.00)::numeric(15,2)::text AS total_spend
      FROM user_roles ur JOIN roles r USING (role_id) WHERE r.role_code = 'CUSTOMER'
    `);
    expect(res.body.summary.totalCustomers).toBe(indep.total_customers);
    expect(res.body.summary.totalNetSpend).toBe(indep.total_spend);

    // RBAC: non-ADMIN denied
    const orderDenied = await request(app)
      .get('/api/v1/admin/reports/membership')
      .set('Authorization', `Bearer ${orderStaffToken}`);
    expect(orderDenied.status).toBe(403);
    const custDenied = await request(app)
      .get('/api/v1/admin/reports/membership')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(custDenied.status).toBe(403);
  });

  it('BUG-H01: /admin/reports/pending-orders, /admin/reports/customers?tier= and /admin/dashboard reflect live PENDING orders & RBAC', async () => {
    await request(app).delete('/api/v1/cart').set('Authorization', `Bearer ${customerToken}`);
    const add = await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ variantId, quantity: 1 });
    expect(add.status).toBe(200);

    const ord = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', `audit-026-${Date.now()}`)
      .send({ selectedCartItemIds: await fixtureSelection(app, customerToken), addressId });
    expect(ord.status).toBe(201);
    createdOrderIds.push(ord.body.order_id);

    // ADMIN and ORDER_STAFF can read pending-orders report; WAREHOUSE_STAFF & CUSTOMER denied
    const adminPending = await request(app)
      .get('/api/v1/admin/reports/pending-orders')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminPending.status).toBe(200);
    const custRow = adminPending.body.data.find((r) => String(r.user_id) === String(customerId));
    expect(custRow).toBeTruthy();
    expect(custRow.pending_order_count).toBeGreaterThanOrEqual(1);
    expect(custRow.pending_order_limit).toBe(5);
    expect(custRow.remaining_slots).toBe(5 - custRow.pending_order_count);

    const orderPending = await request(app)
      .get('/api/v1/admin/reports/pending-orders')
      .set('Authorization', `Bearer ${orderStaffToken}`);
    expect(orderPending.status).toBe(200);
    const whDenied = await request(app)
      .get('/api/v1/admin/reports/pending-orders')
      .set('Authorization', `Bearer ${warehouseToken}`);
    expect(whDenied.status).toBe(403);

    // Customers report supports ?tier= and includes tier_code/tier_name/pending_order_count
    const custRep = await request(app)
      .get('/api/v1/admin/reports/customers?tier=MEMBER&limit=100')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(custRep.status).toBe(200);
    expect(custRep.body.data.length).toBeGreaterThanOrEqual(1);
    expect(custRep.body.data.every((r) => r.tier_code === 'MEMBER')).toBe(true);
    let allMemberRows = [...custRep.body.data];
    const totalPages = custRep.body.pagination?.totalPages || 1;
    if (totalPages > 1) {
      const lastPage = await request(app)
        .get(`/api/v1/admin/reports/customers?tier=MEMBER&limit=100&page=${totalPages}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(lastPage.status).toBe(200);
      allMemberRows = allMemberRows.concat(lastPage.body.data);
    }
    expect(
      allMemberRows.some(
        (r) => String(r.user_id) === String(customerId) && r.pending_order_count >= 1
      )
    ).toBe(true);

    // Dashboard scoping
    const adminDash = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDash.status).toBe(200);
    expect(adminDash.body.membership?.tiers).toHaveLength(4);
    expect(adminDash.body.pendingQueue?.summary.totalPendingOrders).toBeGreaterThanOrEqual(1);

    const orderDash = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${orderStaffToken}`);
    expect(orderDash.status).toBe(200);
    expect(orderDash.body.membership).toBeUndefined();
    expect(orderDash.body.pendingQueue?.summary.totalPendingOrders).toBeGreaterThanOrEqual(1);
  });

  it('BUG-H02: lucid_report_reader reads new security_invoker views cleanly while internal triggers and password_hash remain denied', async () => {
    const reader = new pg.Client({
      ...getMigrationDbConfig('test'),
      user: 'lucid_report_reader',
      password: process.env.DB_REPORT_PASSWORD,
    });
    await reader.connect();
    try {
      const tiers = await reader.query('SELECT * FROM vw_membership_tier_summary');
      expect(tiers.rows).toHaveLength(4);
      const pending = await reader.query('SELECT * FROM vw_pending_orders_summary');
      expect(Array.isArray(pending.rows)).toBe(true);
      const custs = await reader.query(
        'SELECT user_id, tier_code, net_spend, pending_order_count FROM vw_customer_statistics LIMIT 5'
      );
      expect(custs.rows.length).toBeGreaterThan(0);

      await expect(
        reader.query('SELECT public.fn_membership_spending($1)', [customerId])
      ).rejects.toThrow(/permission denied/i);
      await expect(
        reader.query('SELECT public.fn_cart_sku_limit($1)', [customerId])
      ).rejects.toThrow(/permission denied/i);
      await expect(
        reader.query('SELECT public.fn_assert_order_value_limit($1, 1000)', [customerId])
      ).rejects.toThrow(/permission denied/i);
      await expect(reader.query('SELECT password_hash FROM users LIMIT 1')).rejects.toThrow(
        /permission denied/i
      );
    } finally {
      await reader.end();
    }

    // Also verify lucid_app cannot directly execute internal trigger functions
    const {
      rows: [privs],
    } = await pool.query(`
      SELECT
        to_regprocedure('public.fn_enforce_cart_sku_growth()') IS NOT NULL AS cart_trig,
        has_function_privilege('lucid_app', 'public.fn_enforce_order_value_limit()', 'EXECUTE') AS ord_trig,
        has_function_privilege('lucid_app', 'public.fn_enforce_pending_order_limit()', 'EXECUTE') AS pend_trig
    `);
    expect(privs).toEqual({ cart_trig: false, ord_trig: false, pend_trig: false });
  });

  it('BUG-M02: trg_order_value_limit blocks direct gross merchandise UPDATE above cap on PENDING orders and NULL p_total', async () => {
    const orderId = createdOrderIds[0];
    expect(orderId).toBeTruthy();
    await owner.query('BEGIN');
    try {
      await owner.query('SAVEPOINT sp_null_total');
      await expect(
        owner.query('SELECT public.fn_assert_order_value_limit($1, NULL)', [customerId])
      ).rejects.toThrow(/ORDER_VALUE_LIMIT_EXCEEDED/);
      await owner.query('ROLLBACK TO SAVEPOINT sp_null_total');

      await owner.query('SAVEPOINT sp_upd_total');
      await expect(
        owner.query('UPDATE public.orders SET subtotal = 999999999.00 WHERE order_id = $1', [
          orderId,
        ])
      ).rejects.toThrow(/ORDER_VALUE_LIMIT_EXCEEDED/);
      await owner.query('ROLLBACK TO SAVEPOINT sp_upd_total');
    } finally {
      await owner.query('ROLLBACK');
    }
  });

  it('BUG-M10: empty ?tier= accepted, tierCode returned, unknown userId history returns 404, malformed detail safe in mapPgError', async () => {
    const res = await request(app)
      .get('/api/v1/admin/membership/customers?tier=')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(res.body.data[0]).toHaveProperty('tierCode');

    const notFound = await request(app)
      .get('/api/v1/admin/membership/customers/999999999/history')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(notFound.status).toBe(404);
    expect(notFound.body.code).toBe('USER_NOT_FOUND');

    const mappedBadJson = mapPgError({
      code: 'P0001',
      message: 'ORDER_VALUE_LIMIT_EXCEEDED::Over limit',
      detail: 'not-valid-json',
    });
    expect(mappedBadJson.statusCode).toBe(409);
    expect(mappedBadJson.code).toBe('ORDER_VALUE_LIMIT_EXCEEDED');

    const mappedCart = mapPgError({
      code: 'P0001',
      message: 'CART_SKU_LIMIT_REACHED::Full',
    });
    expect(mappedCart.statusCode).toBe(409);
    expect(mappedCart.code).toBe('CART_SKU_LIMIT_REACHED');
  });

  it('Migrations 027+030: Admin & Promotion Staff curate up to 15 suggestions, enforce active/max/RBAC & auto-clean on deactivate', async () => {
    const { rows: activeProds } = await owner.query(`
      SELECT p.product_id
      FROM products p
      JOIN categories c ON c.category_id = p.category_id
      JOIN brands b ON b.brand_id = p.brand_id
      JOIN product_variants pv ON pv.product_id = p.product_id AND pv.status = 'ACTIVE'
      WHERE p.status = 'ACTIVE' AND c.status = 'ACTIVE' AND b.status = 'ACTIVE'
      GROUP BY p.product_id
      ORDER BY p.product_id ASC
      LIMIT 16
    `);
    expect(activeProds.length).toBeGreaterThanOrEqual(16);
    const fifteenIds = activeProds.slice(0, 15).map((r) => String(r.product_id));
    const sixteenIds = activeProds.slice(0, 16).map((r) => String(r.product_id));

    // RBAC: CUSTOMER and WAREHOUSE_STAFF denied; PROMOTION_STAFF & ADMIN allowed
    const custDenied = await request(app)
      .put('/api/v1/admin/recommended-products')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productIds: fifteenIds });
    expect(custDenied.status).toBe(403);

    const whDenied = await request(app)
      .get('/api/v1/admin/recommended-products')
      .set('Authorization', `Bearer ${warehouseToken}`);
    expect(whDenied.status).toBe(403);

    // Max 15 slots & duplicate rejection
    const overMax = await request(app)
      .put('/api/v1/admin/recommended-products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productIds: sixteenIds });
    expect(overMax.status).toBe(400);

    const dup = await request(app)
      .put('/api/v1/admin/recommended-products')
      .set('Authorization', `Bearer ${promoToken}`)
      .send({ productIds: [fifteenIds[0], fifteenIds[0]] });
    expect(dup.status).toBe(400);

    // PROMOTION_STAFF can save 15 products in explicit slot order 1..15
    const saved = await request(app)
      .put('/api/v1/admin/recommended-products')
      .set('Authorization', `Bearer ${promoToken}`)
      .send({ productIds: fifteenIds });
    expect(saved.status).toBe(200);
    expect(saved.body.maxSlots).toBe(15);
    expect(saved.body.data.map((r) => String(r.productId))).toEqual(fifteenIds);
    expect(saved.body.data.map((r) => r.slot)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));

    // Public endpoint returns exact 15 in slot order without leaking unit_cost / average_cost
    const pub = await request(app).get('/api/v1/products/recommended');
    expect(pub.status).toBe(200);
    expect(pub.body.maxSlots).toBe(15);
    expect(pub.body.data.map((r) => String(r.productId))).toEqual(fifteenIds);
    expect(pub.body.data[0]).not.toHaveProperty('averageCost');
    expect(pub.body.data[0]).not.toHaveProperty('unitCost');

    // Trigger auto-removes product from recommended_products when deactivated, and blocks re-adding INACTIVE
    const targetId = fifteenIds[14];
    try {
      await owner.query(`UPDATE products SET status = 'INACTIVE' WHERE product_id = $1`, [
        targetId,
      ]);
      const afterDeact = await request(app).get('/api/v1/products/recommended');
      expect(afterDeact.status).toBe(200);
      expect(afterDeact.body.data.map((r) => String(r.productId))).not.toContain(targetId);

      const addInactive = await request(app)
        .put('/api/v1/admin/recommended-products')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ productIds: [targetId] });
      expect(addInactive.status).toBe(400);
      expect(addInactive.body.code).toBe('RECOMMENDED_PRODUCT_INACTIVE');
    } finally {
      await owner.query(`UPDATE products SET status = 'ACTIVE' WHERE product_id = $1`, [targetId]);
    }
  });

  it('Migration 028: Dedicated flash_sales table applies per-product %, stacks with Voucher, deducts & releases quota on cancel', async () => {
    const {
      rows: [prod],
    } = await owner.query(`
      SELECT p.product_id, p.slug, pv.variant_id, pv.selling_price
      FROM products p
      JOIN product_variants pv ON pv.product_id = p.product_id AND pv.status = 'ACTIVE'
      JOIN inventory inv ON inv.variant_id = pv.variant_id AND inv.quantity_available >= 5
      WHERE p.status = 'ACTIVE'
      ORDER BY p.product_id ASC
      LIMIT 1
    `);
    expect(prod).toBeTruthy();

    // Clean any existing flash sales on this product
    await owner.query("UPDATE flash_sales SET status = 'ENDED' WHERE product_id = $1", [
      prod.product_id,
    ]);

    // RBAC: customer denied
    const denied = await request(app)
      .post('/api/v1/admin/flash-sales')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        productId: String(prod.product_id),
        title: 'Unauthorized FS',
        discountPercent: 20,
        quantityLimit: 10,
        startAt: new Date(Date.now() - 60000).toISOString(),
        endAt: new Date(Date.now() + 86400000).toISOString(),
      });
    expect(denied.status).toBe(403);

    // Promotion staff creates dedicated Flash Sale (20% off, 5 units)
    const createdFs = await request(app)
      .post('/api/v1/admin/flash-sales')
      .set('Authorization', `Bearer ${promoToken}`)
      .send({
        productId: String(prod.product_id),
        title: 'Flash Sale Test 20%',
        discountPercent: 20,
        quantityLimit: 5,
        startAt: new Date(Date.now() - 60000).toISOString(),
        endAt: new Date(Date.now() + 86400000).toISOString(),
        status: 'ACTIVE',
      });
    expect(createdFs.status, JSON.stringify(createdFs.body)).toBe(201);
    const fsId = createdFs.body.flashSaleId;

    // Duplicate active Flash Sale on same product rejected with 409
    const dupFs = await request(app)
      .post('/api/v1/admin/flash-sales')
      .set('Authorization', `Bearer ${promoToken}`)
      .send({
        productId: String(prod.product_id),
        title: 'Dup FS',
        discountPercent: 15,
        quantityLimit: 3,
        startAt: new Date(Date.now() - 60000).toISOString(),
        endAt: new Date(Date.now() + 86400000).toISOString(),
        status: 'ACTIVE',
      });
    expect(dupFs.status).toBe(409);

    // Public /flash-sales and /products/:slug reflect dedicated flash sale
    const pubList = await request(app).get('/api/v1/flash-sales');
    expect(pubList.status).toBe(200);
    expect(pubList.body.data.some((x) => String(x.flashSaleId) === String(fsId))).toBe(true);

    const detail = await request(app).get(`/api/v1/products/${prod.slug}`);
    expect(detail.status).toBe(200);
    expect(detail.body.flashSale).toMatchObject({
      flashSaleId: String(fsId),
      stackableWithVoucher: true,
    });

    // Create a stackable voucher and checkout with BOTH Flash Sale + Voucher!
    const vCode = `FSSTACK${Date.now().toString().slice(-5)}`;
    const vPromo = await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${promoToken}`)
      .send({
        name: 'Voucher Cộng Dồn Flash Sale',
        type: 'VOUCHER',
        discountType: 'FIXED_AMOUNT',
        discountValue: '50000.00',
        minOrderValue: '100000.00',
        startAt: new Date(Date.now() - 60000).toISOString(),
        endAt: new Date(Date.now() + 86400000).toISOString(),
        status: 'ACTIVE',
        voucherCode: vCode,
      });
    expect(vPromo.status, JSON.stringify(vPromo.body)).toBe(201);

    // Register fresh customer, add 2 units of Flash Sale product, apply voucher, checkout, then cancel
    const freshEmail = `fs-stack-${Date.now()}@lucid.test`;
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: freshEmail,
      fullName: 'Khách Flash Sale Stack',
      password: process.env.SEED_DEMO_PASSWORD,
    });
    expect(reg.status).toBe(201);
    const freshToken = reg.body.accessToken;

    const addr = await request(app)
      .post('/api/v1/addresses')
      .set('Authorization', `Bearer ${freshToken}`)
      .send({
        recipientName: 'Khách FS',
        phone: '0909000123',
        province: 'Hà Nội',
        district: 'Cầu Giấy',
        ward: 'Dịch Vọng',
        streetAddress: '100 Xuân Thủy',
      });
    expect(addr.status).toBe(201);

    const addCart = await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${freshToken}`)
      .send({ variantId: String(prod.variant_id), quantity: 2 });
    expect(addCart.status).toBe(200);

    const preview = await request(app)
      .post('/api/v1/checkout/preview')
      .set('Authorization', `Bearer ${freshToken}`)
      .send({
        selectedCartItemIds: await fixtureSelection(app, freshToken),
        addressId: addr.body.addressId,
        voucherCode: vCode,
      });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(Number(preview.body.directDiscountAmount)).toBeGreaterThan(0);
    expect(Number(preview.body.voucherDiscountAmount)).toBe(50000);
    expect(preview.body.voucherStatus.applied).toBe(true);
    expect(String(preview.body.items[0].appliedFlashSaleId)).toBe(String(fsId));

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${freshToken}`)
      .send({
        selectedCartItemIds: await fixtureSelection(app, freshToken),
        addressId: addr.body.addressId,
        voucherCode: vCode,
      });
    expect(orderRes.status, JSON.stringify(orderRes.body)).toBe(201);

    // Quota incremented to 2
    const {
      rows: [afterBuy],
    } = await owner.query('SELECT quantity_used FROM flash_sales WHERE flash_sale_id = $1', [fsId]);
    expect(afterBuy.quantity_used).toBe(2);

    // Cancel order -> sp_cancel_order atomically releases flash_sales.quantity_used back to 0!
    const cancelRes = await request(app)
      .post(`/api/v1/orders/${orderRes.body.order_id}/cancel`)
      .set('Authorization', `Bearer ${freshToken}`)
      .send({ reason: 'Kiểm thử hoàn suất Flash Sale' });
    expect(cancelRes.status, JSON.stringify(cancelRes.body)).toBe(200);

    const {
      rows: [afterCancel],
    } = await owner.query('SELECT quantity_used FROM flash_sales WHERE flash_sale_id = $1', [fsId]);
    expect(afterCancel.quantity_used).toBe(0);

    await owner.query("UPDATE flash_sales SET status = 'ENDED' WHERE flash_sale_id = $1", [fsId]);
  });

  it('Migration 029: Hero cover banners enforce landscape orientation (width > height), max 10 cap, and ADMIN RBAC', async () => {
    const sharp = (await import('sharp')).default;
    const portraitBuf = await sharp({
      create: { width: 400, height: 600, channels: 3, background: { r: 20, g: 20, b: 20 } },
    })
      .jpeg()
      .toBuffer();
    const squareBuf = await sharp({
      create: { width: 500, height: 500, channels: 3, background: { r: 20, g: 20, b: 20 } },
    })
      .jpeg()
      .toBuffer();
    const landscapeBuf = await sharp({
      create: { width: 800, height: 450, channels: 3, background: { r: 25, g: 25, b: 25 } },
    })
      .jpeg()
      .toBuffer();

    // Non-admin rejected
    const forbidden = await request(app)
      .post('/api/v1/admin/banners')
      .set('Authorization', `Bearer ${promoToken}`)
      .attach('file', landscapeBuf, 'banner.jpg');
    expect(forbidden.status).toBe(403);

    // Portrait & Square rejected with 400 HERO_BANNER_LANDSCAPE_REQUIRED
    const rejectPortrait = await request(app)
      .post('/api/v1/admin/banners')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', portraitBuf, 'portrait.jpg');
    expect(rejectPortrait.status).toBe(400);
    expect(rejectPortrait.body.code).toBe('HERO_BANNER_LANDSCAPE_REQUIRED');

    const rejectSquare = await request(app)
      .post('/api/v1/admin/banners')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', squareBuf, 'square.jpg');
    expect(rejectSquare.status).toBe(400);
    expect(rejectSquare.body.code).toBe('HERO_BANNER_LANDSCAPE_REQUIRED');

    // Clean & test upload + public listing + max 10 DB trigger
    await owner.query('DELETE FROM hero_banners');
    const createdIds = [];
    try {
      const first = await request(app)
        .post('/api/v1/admin/banners')
        .set('Authorization', `Bearer ${adminToken}`)
        .field('title', 'Banner Ngang 1')
        .field('sortOrder', '1')
        .attach('file', landscapeBuf, 'hero1.jpg');
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      expect(first.body.width).toBe(800);
      expect(first.body.height).toBe(450);
      createdIds.push(first.body.bannerId);

      // Seed 9 more rows directly to reach 10/10, then verify 11th is rejected (409)
      for (let i = 2; i <= 10; i += 1) {
        const ins = await owner.query(
          `INSERT INTO hero_banners (image_url, title, width, height, sort_order, is_active)
           VALUES ($1, $2, 1920, 1080, $3, TRUE) RETURNING banner_id`,
          [`/uploads/test-banner-${i}.jpg`, `Banner ${i}`, i]
        );
        createdIds.push(ins.rows[0].banner_id);
      }

      const eleventh = await request(app)
        .post('/api/v1/admin/banners')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', landscapeBuf, 'hero11.jpg');
      expect(eleventh.status).toBe(409);
      expect(eleventh.body.code).toBe('HERO_BANNERS_LIMIT_REACHED');

      // Direct SQL 11th row also blocked by DB trigger
      await expect(
        owner.query(
          `INSERT INTO hero_banners (image_url, title, width, height, sort_order) VALUES ('/uploads/x.jpg', 'X', 1600, 900, 1)`
        )
      ).rejects.toThrow(/HERO_BANNERS_LIMIT_REACHED/);

      // Direct SQL portrait row blocked by DB CHECK constraint
      await owner.query('DELETE FROM hero_banners WHERE banner_id = $1', [createdIds.pop()]);
      await expect(
        owner.query(
          `INSERT INTO hero_banners (image_url, title, width, height, sort_order) VALUES ('/uploads/p.jpg', 'P', 800, 1200, 1)`
        )
      ).rejects.toThrow(/chk_hero_banners_landscape/);

      const pub = await request(app).get('/api/v1/banners');
      expect(pub.status).toBe(200);
      expect(pub.body.data.length).toBe(9);
    } finally {
      await owner.query('DELETE FROM hero_banners');
    }
  });

  it('Migration 032: Brand banner upload accepts any ratio, crops with sharp, preserves original for re-crop, and clears back to black backdrop', async () => {
    const { default: sharp } = await import('sharp');
    const slug = `brand-banner-test-${Date.now()}`;
    const created = await request(app)
      .post('/api/v1/admin/brands')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Atelier Test Banner',
        slug,
        description: 'Kiểm thử cắt ảnh banner thương hiệu',
      });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.bannerImageUrl).toBeNull();
    expect(created.body.bannerOriginalImageUrl).toBeNull();
    const brandId = created.body.brandId;

    const tallImage = await sharp({
      create: { width: 600, height: 900, channels: 3, background: { r: 45, g: 30, b: 20 } },
    })
      .png()
      .toBuffer();

    try {
      // Non-admin cannot upload brand banner
      const forbidden = await request(app)
        .post(`/api/v1/admin/brands/${brandId}/banner`)
        .set('Authorization', `Bearer ${promoToken}`)
        .attach('image', tallImage, 'tall.png');
      expect(forbidden.status).toBe(403);

      // Invalid crop rejected
      const badCrop = await request(app)
        .post(`/api/v1/admin/brands/${brandId}/banner`)
        .set('Authorization', `Bearer ${adminToken}`)
        .field('crop', JSON.stringify({ x: 0.7, y: 0, width: 0.5, height: 0.3 }))
        .attach('image', tallImage, 'tall.png');
      expect(badCrop.status).toBe(400);
      expect(badCrop.body.code).toBe('INVALID_CROP_CONFIG');

      // Upload portrait image with custom horizontal crop (600x900 -> 600x200 banner strip)
      const uploaded = await request(app)
        .post(`/api/v1/admin/brands/${brandId}/banner`)
        .set('Authorization', `Bearer ${adminToken}`)
        .field('crop', JSON.stringify({ x: 0, y: 0.25, width: 1, height: 0.2222 }))
        .attach('image', tallImage, 'tall.png');
      expect(uploaded.status, JSON.stringify(uploaded.body)).toBe(200);
      expect(uploaded.body.bannerImageUrl).toBeTruthy();
      expect(uploaded.body.bannerOriginalImageUrl).toBeTruthy();
      expect(uploaded.body.bannerImageUrl).not.toBe(uploaded.body.bannerOriginalImageUrl);
      expect(uploaded.body.bannerCropConfig).toMatchObject({ x: 0, width: 1 });

      const preservedOriginalUrl = uploaded.body.bannerOriginalImageUrl;
      const firstCroppedUrl = uploaded.body.bannerImageUrl;

      // Public /brands exposes bannerImageUrl & productCount
      const pubBrands = await request(app).get('/api/v1/brands');
      expect(pubBrands.status).toBe(200);
      const pubEntry = pubBrands.body.data.find((b) => String(b.brandId) === String(brandId));
      expect(pubEntry).toMatchObject({ bannerImageUrl: firstCroppedUrl, productCount: 0 });

      // Re-crop from preserved original without re-uploading
      const recropped = await request(app)
        .patch(`/api/v1/admin/brands/${brandId}/banner/crop`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ crop: { x: 0.1, y: 0.5, width: 0.8, height: 0.2 } });
      expect(recropped.status, JSON.stringify(recropped.body)).toBe(200);
      expect(recropped.body.bannerOriginalImageUrl).toBe(preservedOriginalUrl);
      expect(recropped.body.bannerImageUrl).not.toBe(firstCroppedUrl);
      expect(recropped.body.bannerCropConfig).toMatchObject({
        x: 0.1,
        y: 0.5,
        width: 0.8,
        height: 0.2,
      });

      // Delete banner -> reverts cleanly to null (solid black backdrop)
      const cleared = await request(app)
        .delete(`/api/v1/admin/brands/${brandId}/banner`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(cleared.status, JSON.stringify(cleared.body)).toBe(200);
      expect(cleared.body.bannerImageUrl).toBeNull();
      expect(cleared.body.bannerOriginalImageUrl).toBeNull();
      expect(cleared.body.bannerCropConfig).toBeNull();
    } finally {
      await owner.query('DELETE FROM brands WHERE brand_id = $1', [brandId]);
    }
  });

  it('Migration 033: Hero cover banner supports upload crop, preserves original image for re-alignment, and enforces landscape crop', async () => {
    const { default: sharp } = await import('sharp');
    const wideImage = await sharp({
      create: { width: 1600, height: 1000, channels: 3, background: { r: 18, g: 16, b: 14 } },
    })
      .jpeg()
      .toBuffer();

    await owner.query('DELETE FROM hero_banners');
    try {
      // Upload landscape hero banner with custom crop region (1600x1000 -> 1280x720)
      const created = await request(app)
        .post('/api/v1/admin/banners')
        .set('Authorization', `Bearer ${adminToken}`)
        .field('title', 'Hero Crop Test')
        .field('crop', JSON.stringify({ x: 0.1, y: 0.14, width: 0.8, height: 0.72 }))
        .attach('file', wideImage, 'hero-wide.jpg');
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      expect(created.body.originalImageUrl).toBeTruthy();
      expect(created.body.imageUrl).toBeTruthy();
      expect(created.body.imageUrl).not.toBe(created.body.originalImageUrl);
      expect(created.body.width).toBeGreaterThan(created.body.height);
      expect(created.body.cropConfig).toMatchObject({ x: 0.1, y: 0.14, width: 0.8, height: 0.72 });

      const bannerId = created.body.bannerId;
      const originalUrl = created.body.originalImageUrl;
      const firstCroppedUrl = created.body.imageUrl;

      // Non-admin cannot re-crop hero banner
      const forbidden = await request(app)
        .patch(`/api/v1/admin/banners/${bannerId}/crop`)
        .set('Authorization', `Bearer ${promoToken}`)
        .send({ crop: { x: 0, y: 0.05, width: 1, height: 0.9 } });
      expect(forbidden.status).toBe(403);

      // Portrait crop region rejected with 400 HERO_BANNER_LANDSCAPE_REQUIRED
      const rejectPortraitCrop = await request(app)
        .patch(`/api/v1/admin/banners/${bannerId}/crop`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ crop: { x: 0.25, y: 0, width: 0.2, height: 0.9 } });
      expect(rejectPortraitCrop.status).toBe(400);
      expect(rejectPortraitCrop.body.code).toBe('HERO_BANNER_LANDSCAPE_REQUIRED');

      // Re-crop from preserved original image -> updates imageUrl & cropConfig while keeping originalImageUrl
      const recropped = await request(app)
        .patch(`/api/v1/admin/banners/${bannerId}/crop`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ crop: { x: 0.05, y: 0.05, width: 0.9, height: 0.81 } });
      expect(recropped.status, JSON.stringify(recropped.body)).toBe(200);
      expect(recropped.body.originalImageUrl).toBe(originalUrl);
      expect(recropped.body.imageUrl).not.toBe(firstCroppedUrl);
      expect(recropped.body.width).toBeGreaterThan(recropped.body.height);
      expect(recropped.body.cropConfig).toMatchObject({
        x: 0.05,
        y: 0.05,
        width: 0.9,
        height: 0.81,
      });
    } finally {
      await owner.query('DELETE FROM hero_banners');
    }
  });
});

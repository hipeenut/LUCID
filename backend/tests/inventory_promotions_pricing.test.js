import { fixtureSelection } from './support/cartSelection.js';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/config/db.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';

describe('T09–T12: Inventory (MAC), Stock Docs, 5-Type Promotions & Server Pricing Engine', () => {
  const app = createApp();
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  const tokens = {};
  let supplierId;
  let productId;
  let colorIds = [];
  let sizeIds = [];

  async function loginAs(email) {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: demoPassword });
    expect(res.status).toBe(200);
    return res.body.accessToken;
  }

  async function createFreshVariant(price, suffix) {
    const cRes = await pool.query('SELECT color_id FROM colors ORDER BY color_id ASC');
    const sRes = await pool.query('SELECT size_id FROM sizes ORDER BY size_id ASC');
    const catRes = await pool.query(
      'SELECT category_id FROM categories ORDER BY category_id ASC LIMIT 1'
    );
    const brRes = await pool.query('SELECT brand_id FROM brands ORDER BY brand_id ASC LIMIT 1');

    const pRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        categoryId: catRes.rows[0].category_id,
        brandId: brRes.rows[0].brand_id,
        name: `Test Garment ${suffix}`,
        slug: `test-garment-${suffix}-${Date.now()}`,
        gender: 'UNISEX',
      });
    expect(pRes.status).toBe(201);
    const pid = pRes.body.productId;

    const vRes = await request(app)
      .post(`/api/v1/admin/products/${pid}/variants`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        colorId: cRes.rows[0].color_id,
        sizeId: sRes.rows[0].size_id,
        sku: `TST-${suffix}-${Date.now()}`,
        sellingPrice: price,
        lowStockThreshold: 5,
      });
    expect(vRes.status).toBe(201);
    return { productId: pid, variantId: vRes.body.variantId, sku: vRes.body.sku };
  }

  async function receiveStock(variantId, quantity, unitCost) {
    const createRes = await request(app)
      .post('/api/v1/admin/stock-receipts')
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({
        supplierId,
        note: 'Test receipt',
        items: [{ variantId, quantity, unitCost }],
      });
    expect(createRes.status).toBe(201);
    const postRes = await request(app)
      .post(`/api/v1/admin/stock-receipts/${createRes.body.receiptId}/post`)
      .set('Authorization', `Bearer ${tokens.warehouse}`);
    expect(postRes.status).toBe(200);
    return createRes.body.receiptId;
  }

  beforeAll(async () => {
    await runMigrations({ target: 'test' });
    await runSeed({ target: 'test' });
    tokens.admin = await loginAs('admin@lucid.local');
    tokens.warehouse = await loginAs('warehouse@lucid.local');
    tokens.promo = await loginAs('promo@lucid.local');
    tokens.order = await loginAs('orders@lucid.local');
    tokens.cust1 = await loginAs('customer1@lucid.local');

    const supRes = await pool.query(
      'SELECT supplier_id FROM suppliers ORDER BY supplier_id ASC LIMIT 1'
    );
    supplierId = supRes.rows[0].supplier_id;
    const pRes = await pool.query(
      'SELECT product_id FROM products ORDER BY product_id ASC LIMIT 1'
    );
    productId = pRes.rows[0].product_id;
    colorIds = (
      await pool.query('SELECT color_id FROM colors ORDER BY color_id ASC LIMIT 3')
    ).rows.map((r) => r.color_id);
    sizeIds = (await pool.query('SELECT size_id FROM sizes ORDER BY size_id ASC LIMIT 3')).rows.map(
      (r) => r.size_id
    );
    expect(productId).toBeDefined();
    expect(colorIds.length).toBeGreaterThan(0);
    expect(sizeIds.length).toBeGreaterThan(0);
  });

  it('TC-03 & T09: Nhập kho 100×150.000 rồi 50×180.000 -> MAC = 160.000.0000, cấm chốt lại, cấm sửa phiếu POSTED, cấm UPDATE trực tiếp inventory', async () => {
    const { variantId } = await createFreshVariant('450000.00', 'MAC');

    // Phiếu 1: 100 × 150.000
    const r1 = await receiveStock(variantId, 100, '150000.0000');

    // Cấm chốt lại phiếu đã POSTED (idempotency / double-post guard)
    const doublePost = await request(app)
      .post(`/api/v1/admin/stock-receipts/${r1}/post`)
      .set('Authorization', `Bearer ${tokens.warehouse}`);
    expect(doublePost.status).toBe(409);
    expect(doublePost.body.code).toBe('RECEIPT_ALREADY_POSTED');

    // Cấm chỉnh sửa phiếu đã POSTED
    const editPosted = await request(app)
      .patch(`/api/v1/admin/stock-receipts/${r1}`)
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({ note: 'Hack note' });
    expect(editPosted.status).toBe(409);

    // Phiếu 2: 50 × 180.000 -> MAC = (100*150000 + 50*180000)/150 = 160000.0000
    await receiveStock(variantId, 50, '180000.0000');

    const invRow = (await pool.query('SELECT * FROM inventory WHERE variant_id = $1', [variantId]))
      .rows[0];
    expect(invRow.quantity_on_hand).toBe(150);
    expect(invRow.quantity_reserved).toBe(0);
    expect(invRow.quantity_available).toBe(150);
    expect(invRow.average_cost).toBe('160000.0000');

    // Trigger trg_inventory_audit phải chặn UPDATE trực tiếp inventory ngoài procedure
    await expect(
      pool.query('UPDATE inventory SET quantity_on_hand = 999 WHERE variant_id = $1', [variantId])
    ).rejects.toThrow(/DIRECT_INVENTORY_MUTATION_FORBIDDEN/);

    // RBAC: ORDER_STAFF & CUSTOMER không được gọi nhập kho
    const orderTry = await request(app)
      .post('/api/v1/admin/stock-receipts')
      .set('Authorization', `Bearer ${tokens.order}`)
      .send({ supplierId, items: [{ variantId, quantity: 1, unitCost: '100000.0000' }] });
    expect(orderTry.status).toBe(403);
  });

  it('T10: Xuất kho ngoài đơn không chạm reserved; Kiểm kê chặn stale count & chặn điều chỉnh dưới reserved', async () => {
    const { variantId } = await createFreshVariant('300000.00', 'CHK');
    await receiveStock(variantId, 10, '120000.0000');

    // Tạo phiếu kiểm kê khi on_hand = 10
    const staleChk = await request(app)
      .post('/api/v1/admin/stock-checks')
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({
        reason: 'Kiểm kê định kỳ thử stale',
        items: [{ variantId, countedQty: 8 }],
      });
    expect(staleChk.status).toBe(201);

    // Xuất kho ngoài đơn 2 cái -> on_hand còn 8 (khác expected_qty = 10 của phiếu kiểm kê trên)
    const manualIss = await request(app)
      .post('/api/v1/admin/stock-issues')
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({ reason: 'Hàng mẫu trưng bày', items: [{ variantId, quantity: 2 }] });
    expect(manualIss.status).toBe(201);
    const postIss = await request(app)
      .post(`/api/v1/admin/stock-issues/${manualIss.body.issueId}/post`)
      .set('Authorization', `Bearer ${tokens.warehouse}`);
    expect(postIss.status).toBe(200);

    // Duyệt phiếu kiểm kê cũ -> bị chặn 409 STALE_STOCK_COUNT
    const approveStale = await request(app)
      .post(`/api/v1/admin/stock-checks/${staleChk.body.checkId}/approve`)
      .set('Authorization', `Bearer ${tokens.warehouse}`);
    expect(approveStale.status).toBe(409);
    expect(approveStale.body.code).toBe('STALE_STOCK_COUNT');

    // Tạo phiếu kiểm kê mới khớp expected_qty = 8 -> điều chỉnh xuống 7 -> thành công
    const freshChk = await request(app)
      .post('/api/v1/admin/stock-checks')
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({ reason: 'Kiểm kê chênh lệch 1 cái', items: [{ variantId, countedQty: 7 }] });
    expect(freshChk.status).toBe(201);

    const approveOk = await request(app)
      .post(`/api/v1/admin/stock-checks/${freshChk.body.checkId}/approve`)
      .set('Authorization', `Bearer ${tokens.warehouse}`);
    expect(approveOk.status).toBe(200);

    const invAfter = (
      await pool.query('SELECT * FROM inventory WHERE variant_id = $1', [variantId])
    ).rows[0];
    expect(invAfter.quantity_on_hand).toBe(7);

    // Xuất kho ngoài đơn vượt tồn khả dụng -> bị chặn 409 INSUFFICIENT_AVAILABLE_STOCK
    const overIss = await request(app)
      .post('/api/v1/admin/stock-issues')
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({ reason: 'Xuất quá tồn', items: [{ variantId, quantity: 99 }] });
    expect(overIss.status).toBe(201);
    const postOver = await request(app)
      .post(`/api/v1/admin/stock-issues/${overIss.body.issueId}/post`)
      .set('Authorization', `Bearer ${tokens.warehouse}`);
    expect(postOver.status).toBe(409);
    expect(postOver.body.code).toBe('INSUFFICIENT_AVAILABLE_STOCK');
  });

  it('TC-08, TC-09, TC-10, TC-11 & T11/T12: Thứ tự ưu đãi (1.000.000 - 200.000 - 80.000 + 30.000 - 30.000 = 720.000), Voucher hết hạn, Quà hết tồn', async () => {
    const vMain = await createFreshVariant('1000000.00', 'PRC');
    const vGift = await createFreshVariant('250000.00', 'GFT');
    await receiveStock(vMain.variantId, 20, '400000.0000');
    // Lưu ý: cố tình KHÔNG nhập kho vGift (tồn = 0) để kiểm chứng TC-10!

    const startPast = new Date(Date.now() - 3600 * 1000).toISOString();
    const endFuture = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    const codeGood = `TC11V${Date.now().toString().slice(-5)}`;
    const codeExpired = `EXP${Date.now().toString().slice(-5)}`;

    // 1. Giảm trực tiếp 20% trên vMain (200.000đ) — priority 10
    const pDirect = await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        name: `Direct 20% ${codeGood}`,
        type: 'PERCENTAGE',
        discountType: 'PERCENT',
        discountValue: '20.00',
        startAt: startPast,
        endAt: endFuture,
        priority: 10,
        status: 'ACTIVE',
        products: [{ variantId: vMain.variantId }],
      });
    expect(pDirect.status).toBe(201);

    // 2. BUY_X_GET_Y trên vMain tặng vGift (tồn = 0 -> cảnh báo GIFT_OUT_OF_STOCK, TC-10)
    const pGift = await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        name: `Gift Out Of Stock ${codeGood}`,
        type: 'BUY_X_GET_Y',
        discountType: 'GIFT',
        discountValue: '0.00',
        startAt: startPast,
        endAt: endFuture,
        priority: 5,
        status: 'ACTIVE',
        gifts: [
          { buyVariantId: vMain.variantId, giftVariantId: vGift.variantId, buyQty: 1, giftQty: 1 },
        ],
      });
    expect(pGift.status).toBe(201);

    // 3. Voucher 10% (10% × 800.000 = 80.000đ)
    const pVoucher = await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        name: `Voucher 10% ${codeGood}`,
        type: 'VOUCHER',
        discountType: 'PERCENT',
        discountValue: '10.00',
        minOrderValue: '500000.00',
        startAt: startPast,
        endAt: endFuture,
        status: 'ACTIVE',
        voucherCode: codeGood,
      });
    expect(pVoucher.status).toBe(201);

    // 4. Voucher hết hạn (TC-09)
    const pExp = await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        name: `Voucher Expired ${codeExpired}`,
        type: 'VOUCHER',
        discountType: 'FIXED_AMOUNT',
        discountValue: '100000.00',
        startAt: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
        endAt: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
        status: 'ACTIVE',
        voucherCode: codeExpired,
      });
    expect(pExp.status).toBe(201);

    // 5. Miễn phí vận chuyển cho đơn sau giảm >= 700.000đ
    const pShip = await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        name: `FreeShip ${codeGood}`,
        type: 'FREE_SHIPPING',
        discountType: 'FREE_SHIP',
        discountValue: '30000.00',
        minOrderValue: '700000.00',
        startAt: startPast,
        endAt: endFuture,
        priority: 1,
        status: 'ACTIVE',
      });
    expect(pShip.status).toBe(201);

    // Dọn giỏ hàng cust1 trước rồi thêm 1 × vMain (1.000.000đ)
    const cartBefore = await request(app)
      .get('/api/v1/cart')
      .set('Authorization', `Bearer ${tokens.cust1}`);
    for (const item of cartBefore.body.items || []) {
      await request(app)
        .delete(`/api/v1/cart/items/${item.cartItemId}`)
        .set('Authorization', `Bearer ${tokens.cust1}`);
    }

    const addCart = await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ variantId: vMain.variantId, quantity: 1 });
    expect(addCart.status).toBe(200);

    // Kiểm tra TC-11 + TC-10: 1.000.000 - 200.000 - 80.000 + 30.000 - 30.000 = 720.000
    const preview = await request(app)
      .post('/api/v1/checkout/preview')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        selectedCartItemIds: await fixtureSelection(app, tokens.cust1),
        voucherCode: codeGood,
      });
    expect(preview.status).toBe(200);
    expect(preview.body.subtotal).toBe('1000000.00');
    expect(preview.body.directDiscountAmount).toBe('200000.00');
    expect(preview.body.voucherDiscountAmount).toBe('80000.00');
    expect(preview.body.shippingFee).toBe('30000.00');
    expect(preview.body.shippingDiscount).toBe('30000.00');
    expect(preview.body.totalAmount).toBe('720000.00');
    expect(preview.body.gifts).toEqual([]);
    expect(preview.body.warnings.some((w) => w.code === 'GIFT_OUT_OF_STOCK')).toBe(true);

    // Kiểm tra TC-09: Voucher hết hạn bị từ chối ở preview
    const previewExp = await request(app)
      .post('/api/v1/checkout/preview')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        selectedCartItemIds: await fixtureSelection(app, tokens.cust1),
        voucherCode: codeExpired,
      });
    expect(previewExp.status).toBe(200);
    expect(previewExp.body.voucherStatus.applied).toBe(false);
    expect(previewExp.body.voucherStatus.reason).toBe('VOUCHER_EXPIRED');
    expect(previewExp.body.voucherDiscountAmount).toBe('0.00');

    // Dọn dẹp lại các KM test để không ảnh hưởng bài kiểm thử sau
    for (const pid of [
      pDirect.body.promotionId,
      pGift.body.promotionId,
      pVoucher.body.promotionId,
      pExp.body.promotionId,
      pShip.body.promotionId,
    ]) {
      await request(app)
        .patch(`/api/v1/admin/promotions/${pid}/status`)
        .set('Authorization', `Bearer ${tokens.promo}`)
        .send({ status: 'ENDED' });
    }
  });

  it('v1.2.0 warehouse details retain historical cost, ledger and counts, and enforce role access', async () => {
    const first = await createFreshVariant('500000.00', 'V120-WH-1');
    const second = await createFreshVariant('500000.00', 'V120-WH-2');
    const auth = `Bearer ${tokens.warehouse}`;
    const create = await request(app)
      .post('/api/v1/admin/stock-receipts')
      .set('Authorization', auth)
      .send({
        supplierId,
        note: 'Warehouse detail',
        items: [
          { variantId: first.variantId, quantity: 10, unitCost: '120.1234' },
          { variantId: second.variantId, quantity: 8, unitCost: '200.0000' },
        ],
      });
    expect(create.status).toBe(201);
    const path = `/api/v1/admin/stock-receipts/${create.body.receiptId}`;
    expect(create.body).toMatchObject({
      status: 'DRAFT',
      totalQuantity: '18',
      totalCost: '2801.2340',
      movements: [],
    });
    expect(create.body.items[0].averageCostAfter).toBeNull();

    const posted = await request(app).post(`${path}/post`).set('Authorization', auth);
    expect(posted.status).toBe(200);
    expect(posted.body.postedByName).toBeTruthy();
    expect(posted.body.items[0]).toMatchObject({
      averageCostBefore: '0.0000',
      averageCostAfter: '120.1234',
      lineTotal: '1201.2340',
    });
    expect(posted.body.movements).toHaveLength(2);

    await receiveStock(first.variantId, 10, '200.0000');
    const old = await request(app).get(path).set('Authorization', `Bearer ${tokens.admin}`);
    expect(old.status).toBe(200);
    expect(old.body.items[0].averageCostAfter).toBe('120.1234');
    const ledger = await pool.query(
      'SELECT SUM(delta_on_hand)::int AS quantity FROM stock_movements WHERE receipt_id = $1',
      [create.body.receiptId]
    );
    expect(ledger.rows[0].quantity).toBe(18);

    const issue = await request(app)
      .post('/api/v1/admin/stock-issues')
      .set('Authorization', auth)
      .send({
        reason: 'Samples',
        items: [
          { variantId: first.variantId, quantity: 2 },
          { variantId: second.variantId, quantity: 1 },
        ],
      });
    expect(issue.status).toBe(201);
    expect(issue.body.totalCost).toBeNull();
    const ipath = `/api/v1/admin/stock-issues/${issue.body.issueId}`;
    const issued = await request(app).post(`${ipath}/post`).set('Authorization', auth);
    expect(issued.status).toBe(200);
    expect(issued.body.items[0].historicalUnitCost).toBe('160.0617');
    expect(issued.body.totalQuantity).toBe('3');
    expect(issued.body.movements).toHaveLength(2);

    const check = await request(app)
      .post('/api/v1/admin/stock-checks')
      .set('Authorization', auth)
      .send({
        reason: 'Inventory audit',
        items: [
          { variantId: first.variantId, countedQty: 19, note: 'One found' },
          { variantId: second.variantId, countedQty: 5, note: 'Two missing' },
        ],
      });
    expect(check.status).toBe(201);
    expect(check.body).toMatchObject({
      totalSku: 2,
      totalSurplus: '1',
      totalShortage: '2',
      movements: [],
    });
    const cpath = `/api/v1/admin/stock-checks/${check.body.checkId}`;
    const approved = await request(app).post(`${cpath}/approve`).set('Authorization', auth);
    expect(approved.status).toBe(200);
    expect(approved.body.movements).toHaveLength(2);
    expect(approved.body.approvedByName).toBeTruthy();

    for (const url of [path, ipath, cpath]) {
      for (const role of ['cust1', 'promo', 'order']) {
        const forbidden = await request(app)
          .get(url)
          .set('Authorization', `Bearer ${tokens[role]}`);
        expect(forbidden.status).toBe(403);
      }
      const detail = await request(app).get(url).set('Authorization', auth);
      expect(detail.status).toBe(200);
      const blocked = await request(app)
        .delete(url)
        .set('Authorization', auth)
        .send({ reason: 'Test block' });
      expect(blocked.status).toBe(409);
    }
  });

  it('v1.2.0 supplier archive and draft deletion are transactional, audited and race-safe', async () => {
    const { variantId } = await createFreshVariant('500000.00', 'V120-DELETE');
    const auth = `Bearer ${tokens.warehouse}`;
    const createSupplier = async (suffix) => {
      const response = await request(app)
        .post('/api/v1/admin/suppliers')
        .set('Authorization', auth)
        .send({ name: `V120 supplier ${suffix} ${Date.now()}` });
      expect(response.status).toBe(201);
      return response.body.supplierId;
    };
    const empty = await createSupplier('empty');
    const supPath = `/api/v1/admin/suppliers/${empty}`;
    expect(
      (await request(app).get(`${supPath}/delete-impact`).set('Authorization', auth)).body
    ).toMatchObject({ action: 'ARCHIVE', receiptCount: 0 });
    expect(
      (
        await request(app)
          .delete(supPath)
          .set('Authorization', auth)
          .send({ reason: 'Unused supplier' })
      ).body.action
    ).toBe('ARCHIVE');

    const used = await createSupplier('used');
    const receipt = await request(app)
      .post('/api/v1/admin/stock-receipts')
      .set('Authorization', auth)
      .send({ supplierId: used, items: [{ variantId, quantity: 2, unitCost: '100.0000' }] });
    expect(receipt.status).toBe(201);
    const receiptPath = `/api/v1/admin/stock-receipts/${receipt.body.receiptId}`;
    const usedPath = `/api/v1/admin/suppliers/${used}`;
    expect(
      (
        await request(app)
          .delete(usedPath)
          .set('Authorization', auth)
          .send({ reason: 'Archived supplier' })
      ).body.action
    ).toBe('ARCHIVE');
    expect((await request(app).get(receiptPath).set('Authorization', auth)).status).toBe(200);
    const inactive = await request(app)
      .post('/api/v1/admin/stock-receipts')
      .set('Authorization', auth)
      .send({ supplierId: used, items: [{ variantId, quantity: 2, unitCost: '100.0000' }] });
    expect(inactive.status).toBe(409);

    const issue = await request(app)
      .post('/api/v1/admin/stock-issues')
      .set('Authorization', auth)
      .send({ reason: 'Draft issue', items: [{ variantId, quantity: 1 }] });
    const check = await request(app)
      .post('/api/v1/admin/stock-checks')
      .set('Authorization', auth)
      .send({ reason: 'Draft check', items: [{ variantId, countedQty: 0 }] });
    for (const path of [
      receiptPath,
      `/api/v1/admin/stock-issues/${issue.body.issueId}`,
      `/api/v1/admin/stock-checks/${check.body.checkId}`,
    ]) {
      const impact = await request(app).get(`${path}/delete-impact`).set('Authorization', auth);
      expect(impact.body).toMatchObject({ action: 'DELETE', itemCount: 1, movementCount: 0 });
      const forbidden = await request(app)
        .delete(path)
        .set('Authorization', `Bearer ${tokens.cust1}`)
        .send({ reason: 'Forbidden' });
      expect(forbidden.status).toBe(403);
      const [firstDelete, secondDelete] = await Promise.all(
        [1, 2].map(() =>
          request(app).delete(path).set('Authorization', auth).send({ reason: 'Removed draft' })
        )
      );
      expect([firstDelete.status, secondDelete.status].sort()).toEqual([200, 404]);
      expect((await request(app).get(path).set('Authorization', auth)).status).toBe(404);
    }
    // Legacy cancelled headers remain readable and retain their original lines.
    const cancelledReceipt = await request(app)
      .post('/api/v1/admin/stock-receipts')
      .set('Authorization', auth)
      .send({ supplierId, items: [{ variantId, quantity: 1, unitCost: '10.1234' }] });
    const cancelledIssue = await request(app)
      .post('/api/v1/admin/stock-issues')
      .set('Authorization', auth)
      .send({ reason: 'Cancelled draft', items: [{ variantId, quantity: 1 }] });
    const cancelledCheck = await request(app)
      .post('/api/v1/admin/stock-checks')
      .set('Authorization', auth)
      .send({ reason: 'Cancelled draft', items: [{ variantId, countedQty: 0 }] });
    for (const [resource, table, key, id] of [
      ['stock-receipts', 'stock_receipts', 'receipt_id', cancelledReceipt.body.receiptId],
      ['stock-issues', 'stock_issues', 'issue_id', cancelledIssue.body.issueId],
      ['stock-checks', 'stock_checks', 'check_id', cancelledCheck.body.checkId],
    ]) {
      await pool.query(`UPDATE ${table} SET status = 'CANCELLED' WHERE ${key} = $1`, [id]);
      const path = `/api/v1/admin/${resource}/${id}`;
      const detail = await request(app).get(path).set('Authorization', auth);
      expect(detail.status).toBe(200);
      expect(detail.body).toMatchObject({ status: 'CANCELLED', movements: [] });
      expect(detail.body.items).toHaveLength(1);
      expect(
        (
          await request(app)
            .delete(path)
            .set('Authorization', auth)
            .send({ reason: 'Cancel guard' })
        ).status
      ).toBe(409);
    }

    const batchDraft = await request(app)
      .post('/api/v1/admin/stock-checks')
      .set('Authorization', auth)
      .send({ reason: 'Batch draft check', items: [{ variantId, countedQty: 0 }] });
    const batchFinal = await request(app)
      .post('/api/v1/admin/stock-checks')
      .set('Authorization', auth)
      .send({ reason: 'Batch approved check', items: [{ variantId, countedQty: 0 }] });
    await request(app)
      .post(`/api/v1/admin/stock-checks/${batchFinal.body.checkId}/approve`)
      .set('Authorization', auth);
    const batchIds = [batchDraft.body.checkId, batchFinal.body.checkId];
    const previewBatch = await request(app)
      .post('/api/v1/admin/stock-checks/delete-batch')
      .set('Authorization', auth)
      .send({ ids: batchIds, preview: true });
    expect(previewBatch.status).toBe(200);
    expect(previewBatch.body.results.map((row) => row.action)).toEqual(['DELETE', 'BLOCKED']);
    const executeBatch = await request(app)
      .post('/api/v1/admin/stock-checks/delete-batch')
      .set('Authorization', auth)
      .send({ ids: batchIds, preview: false, reason: 'Batch trial' });
    expect(executeBatch.status).toBe(200);
    expect(executeBatch.body.results.map((row) => row.action)).toEqual(['DELETE', 'BLOCKED']);
    expect(
      (
        await request(app)
          .get(`/api/v1/admin/stock-checks/${batchDraft.body.checkId}`)
          .set('Authorization', auth)
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .get(`/api/v1/admin/stock-checks/${batchFinal.body.checkId}`)
          .set('Authorization', auth)
      ).status
    ).toBe(200);
    const audits = await pool.query(
      "SELECT action FROM data_lifecycle_audit WHERE reason = 'Removed draft' AND actor_id = (SELECT user_id FROM users WHERE email = 'warehouse@lucid.local')"
    );
    expect(audits.rows.filter((row) => row.action === 'deleted').length).toBeGreaterThanOrEqual(3);

    const race = await request(app)
      .post('/api/v1/admin/stock-receipts')
      .set('Authorization', auth)
      .send({ supplierId, items: [{ variantId, quantity: 2, unitCost: '100.0000' }] });
    expect(race.status).toBe(201);
    const racePath = `/api/v1/admin/stock-receipts/${race.body.receiptId}`;
    const [post, remove] = await Promise.all([
      request(app).post(`${racePath}/post`).set('Authorization', auth),
      request(app)
        .delete(racePath)
        .set('Authorization', auth)
        .send({ reason: 'Concurrent delete' }),
    ]);
    expect([post.status, remove.status].filter((status) => status === 200)).toHaveLength(1);
    const stock = await pool.query('SELECT quantity_on_hand FROM inventory WHERE variant_id = $1', [
      variantId,
    ]);
    expect(stock.rows[0].quantity_on_hand).toBe(post.status === 200 ? 2 : 0);
  });
});

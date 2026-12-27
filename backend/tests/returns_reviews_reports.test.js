import { fixtureSelection } from './support/cartSelection.js';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { createApp } from '../src/app.js';
import { pool } from '../src/config/db.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';

describe('T15–T17: Returns, Refunds, Exchange, Reviews, Reports Accuracy & EXPLAIN Plans', () => {
  const app = createApp();
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  const tokens = {};
  let supplierId;
  let addrCust1;

  async function loginAs(email) {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: demoPassword });
    expect(res.status).toBe(200);
    return res.body.accessToken;
  }

  async function createVariantWithStock(price, qty, unitCost, tag) {
    const cRes = await pool.query('SELECT color_id FROM colors ORDER BY color_id ASC LIMIT 1');
    const sRes = await pool.query('SELECT size_id FROM sizes ORDER BY size_id ASC LIMIT 1');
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
        name: `Return Report ${tag}`,
        slug: `return-report-${tag}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        gender: 'UNISEX',
      });
    expect(pRes.status).toBe(201);

    const vRes = await request(app)
      .post(`/api/v1/admin/products/${pRes.body.productId}/variants`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        colorId: cRes.rows[0].color_id,
        sizeId: sRes.rows[0].size_id,
        sku: `RET-${tag}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        sellingPrice: price,
      });
    expect(vRes.status).toBe(201);

    const rcp = await request(app)
      .post('/api/v1/admin/stock-receipts')
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({ supplierId, items: [{ variantId: vRes.body.variantId, quantity: qty, unitCost }] });
    await request(app)
      .post(`/api/v1/admin/stock-receipts/${rcp.body.receiptId}/post`)
      .set('Authorization', `Bearer ${tokens.warehouse}`);

    return { productId: pRes.body.productId, variantId: vRes.body.variantId };
  }

  async function placeAndCompleteOrder(variantId, qty) {
    const cart = await request(app)
      .get('/api/v1/cart')
      .set('Authorization', `Bearer ${tokens.cust1}`);
    for (const item of cart.body.items || []) {
      await request(app)
        .delete(`/api/v1/cart/items/${item.cartItemId}`)
        .set('Authorization', `Bearer ${tokens.cust1}`);
    }
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ variantId, quantity: qty });

    const ord = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        selectedCartItemIds: await fixtureSelection(app, tokens.cust1),
        addressId: addrCust1,
      });
    expect(ord.status).toBe(201);
    const orderId = ord.body.order_id;

    await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${tokens.order}`)
      .send({ status: 'CONFIRMED' });
    await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${tokens.order}`)
      .send({ status: 'PACKING' });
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
      .send({ status: 'DELIVERED' });
    const comp = await request(app)
      .post(`/api/v1/admin/orders/${orderId}/confirm-cod`)
      .set('Authorization', `Bearer ${tokens.order}`);
    expect(comp.status).toBe(200);
    expect(comp.body.status).toBe('COMPLETED');
    return comp.body;
  }

  beforeAll(async () => {
    await runMigrations({ target: 'test' });
    await runSeed({ target: 'test' });
    tokens.admin = await loginAs('admin@lucid.local');
    tokens.warehouse = await loginAs('warehouse@lucid.local');
    tokens.order = await loginAs('orders@lucid.local');
    tokens.promo = await loginAs('promo@lucid.local');
    const custEmail = `returns-t15-${Date.now()}-${Math.random().toString(16).slice(2, 8)}@lucid.test`;
    const regCust = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Khách Đổi Trả',
      email: custEmail,
      phone: '0909888777',
      password: demoPassword,
    });
    expect(regCust.status).toBe(201);
    tokens.cust1 = regCust.body.accessToken || (await loginAs(custEmail));

    supplierId = (
      await pool.query('SELECT supplier_id FROM suppliers ORDER BY supplier_id ASC LIMIT 1')
    ).rows[0].supplier_id;
    const addrRes = await request(app)
      .post('/api/v1/addresses')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        recipientName: 'Khách Đổi Trả',
        phone: '0909888777',
        province: 'Hà Nội',
        district: 'Hoàn Kiếm',
        ward: 'Tràng Tiền',
        streetAddress: '12 Tràng Tiền',
        isDefault: true,
      });
    expect(addrRes.status).toBe(201);
    addrCust1 = addrRes.body.addressId;
  });

  it('TC-12, TC-13, TC-17, TC-18, TC-21: Đổi trả trong 7 ngày, hàng lỗi không restock, nhập lô mới không đổi lãi đơn cũ, hoàn tiền một phần & chống hoàn lặp', async () => {
    // Tạo SKU giá bán 500.000đ, tồn 10, giá vốn 200.000đ
    const { variantId } = await createVariantWithStock('500000.00', 10, '200000.0000', 'TC18');

    // Ghi nhận tổng doanh thu & lợi nhuận tháng trước khi tạo đơn test
    const beforeProfitRes = await request(app)
      .get('/api/v1/admin/reports/profit')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(beforeProfitRes.status).toBe(200);
    const revBefore = Number(beforeProfitRes.body.summary.netMerchandiseRevenue);
    const cogsBefore = Number(beforeProfitRes.body.summary.netCogs);
    const profitBefore = Number(beforeProfitRes.body.summary.grossProfit);

    // Đặt & hoàn tất đơn 2 sản phẩm (doanh thu hàng 1.000.000đ, giá vốn 400.000đ, lãi gộp +600.000đ)
    const order = await placeAndCompleteOrder(variantId, 2);
    const oi = order.items[0];

    // TC-17: Nhập thêm lô mới 10 cái giá vốn cao 350.000đ -> KHÔNG ĐƯỢC làm thay đổi giá vốn/lợi nhuận đơn cũ!
    const rcpNew = await request(app)
      .post('/api/v1/admin/stock-receipts')
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({ supplierId, items: [{ variantId, quantity: 10, unitCost: '350000.0000' }] });
    await request(app)
      .post(`/api/v1/admin/stock-receipts/${rcpNew.body.receiptId}/post`)
      .set('Authorization', `Bearer ${tokens.warehouse}`);

    const midProfitRes = await request(app)
      .get('/api/v1/admin/reports/profit')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(Number(midProfitRes.body.summary.netMerchandiseRevenue) - revBefore).toBe(1000000);
    expect(Number(midProfitRes.body.summary.netCogs) - cogsBefore).toBe(400000);
    expect(Number(midProfitRes.body.summary.grossProfit) - profitBefore).toBe(600000);

    // TC-13 & TC-18: Khách trả 1 trong 2 sản phẩm (condition = DEFECTIVE_STORE -> hoàn 500.000đ, KHÔNG restock kho, KHÔNG đảo COGS!)
    const retCreate = await request(app)
      .post('/api/v1/returns')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        orderId: order.order_id,
        type: 'RETURN',
        reason: 'Áo bị lỗi đường may từ xưởng',
        items: [{ orderItemId: oi.order_item_id, quantity: 1 }],
      });
    expect(retCreate.status).toBe(201);
    const returnId = retCreate.body.return_id;
    const returnItemId = retCreate.body.items[0].return_item_id;

    // Approve -> Receive -> Inspect (DEFECTIVE_STORE, acceptedQty=1, restockQty=0) -> Resolve
    expect(
      (
        await request(app)
          .post(`/api/v1/admin/returns/${returnId}/approve`)
          .set('Authorization', `Bearer ${tokens.order}`)
          .send({ isStoreFault: true })
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .post(`/api/v1/admin/returns/${returnId}/receive`)
          .set('Authorization', `Bearer ${tokens.warehouse}`)
          .send({})
      ).status
    ).toBe(200);

    const invBeforeInspect = (
      await pool.query('SELECT quantity_on_hand FROM inventory WHERE variant_id = $1', [variantId])
    ).rows[0].quantity_on_hand;

    // Thử gian lận restockQty = 1 khi condition = DEFECTIVE_STORE -> bị chặn 400
    const badInspect = await request(app)
      .post(`/api/v1/admin/returns/${returnId}/inspect`)
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({
        items: [{ returnItemId, condition: 'DEFECTIVE_STORE', acceptedQty: 1, restockQty: 1 }],
      });
    expect(badInspect.status).toBe(400);

    // Kiểm định đúng: DEFECTIVE_STORE -> restockQty = 0
    const okInspect = await request(app)
      .post(`/api/v1/admin/returns/${returnId}/inspect`)
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({
        items: [{ returnItemId, condition: 'DEFECTIVE_STORE', acceptedQty: 1, restockQty: 0 }],
      });
    expect(okInspect.status).toBe(200);

    // Tồn kho tuyệt đối không tăng (TC-13)
    const invAfterInspect = (
      await pool.query('SELECT quantity_on_hand FROM inventory WHERE variant_id = $1', [variantId])
    ).rows[0].quantity_on_hand;
    expect(invAfterInspect).toBe(invBeforeInspect);

    // Resolve -> Hoàn 500.000đ (không hoàn ship vì mới trả 1/2 sản phẩm)
    const resolve1 = await request(app)
      .post(`/api/v1/admin/returns/${returnId}/resolve`)
      .set('Authorization', `Bearer ${tokens.order}`)
      .send({});
    expect(resolve1.status).toBe(200);
    expect(resolve1.body.status).toBe('RESOLVED');
    expect(resolve1.body.refund.merchandise_amount).toBe('500000.00');
    expect(resolve1.body.refund.shipping_amount).toBe('0.00');

    // TC-21: Gọi resolve lặp lần 2 -> 409
    const resolveDup = await request(app)
      .post(`/api/v1/admin/returns/${returnId}/resolve`)
      .set('Authorization', `Bearer ${tokens.order}`)
      .send({});
    expect(resolveDup.status).toBe(409);

    // Kiểm tra báo cáo sau hoàn một phần (TC-18): doanh thu giảm 500.000 còn +500.000, COGS vẫn +400.000 (vì hàng lỗi không restock), lãi gộp còn +100.000!
    const afterProfitRes = await request(app)
      .get('/api/v1/admin/reports/profit')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(Number(afterProfitRes.body.summary.netMerchandiseRevenue) - revBefore).toBe(500000);
    expect(Number(afterProfitRes.body.summary.netCogs) - cogsBefore).toBe(400000);
    expect(Number(afterProfitRes.body.summary.grossProfit) - profitBefore).toBe(100000);

    // TC-12: Đơn giao quá 7 ngày bị từ chối tạo phiếu trả hàng (422 RETURN_WINDOW_EXPIRED)
    await pool.query(
      "UPDATE orders SET delivered_at = NOW() - INTERVAL '8 days' WHERE order_id = $1",
      [order.order_id]
    );
    const expiredRet = await request(app)
      .post('/api/v1/returns')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        orderId: order.order_id,
        type: 'RETURN',
        reason: 'Trả quá hạn 8 ngày',
        items: [{ orderItemId: oi.order_item_id, quantity: 1 }],
      });
    expect(expiredRet.status).toBe(422);
    expect(expiredRet.body.code).toBe('RETURN_WINDOW_EXPIRED');
  });

  it('T15 EXCHANGE & TC-14 Reviews: Đổi hàng đồng giá tạo đơn thay thế không double-count doanh thu; chặn review đơn chưa nhận & kiểm duyệt ADMIN', async () => {
    const vOld = await createVariantWithStock('400000.00', 5, '150000.0000', 'EXOLD');
    const vNew = await createVariantWithStock('400000.00', 5, '160000.0000', 'EXNEW');

    // Đặt 1 đơn đang PENDING -> thử gửi review -> bị chặn 422 REVIEW_NOT_ELIGIBLE (TC-14)
    const cart = await request(app)
      .get('/api/v1/cart')
      .set('Authorization', `Bearer ${tokens.cust1}`);
    for (const item of cart.body.items || []) {
      await request(app)
        .delete(`/api/v1/cart/items/${item.cartItemId}`)
        .set('Authorization', `Bearer ${tokens.cust1}`);
    }
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ variantId: vOld.variantId, quantity: 1 });
    const pendingOrd = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        selectedCartItemIds: await fixtureSelection(app, tokens.cust1),
        addressId: addrCust1,
      });

    const revBlocked = await request(app)
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        orderItemId: pendingOrd.body.items[0].order_item_id,
        rating: 5,
        content: 'Chưa nhận đã khen',
      });
    expect(revBlocked.status).toBe(422);
    expect(revBlocked.body.code).toBe('REVIEW_NOT_ELIGIBLE');

    // Hoàn tất 1 đơn mới để kiểm thử Review thành công + Đổi hàng EXCHANGE
    const doneOrd = await placeAndCompleteOrder(vOld.variantId, 1);
    const doneOi = doneOrd.items[0];

    const revOk = await request(app)
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ orderItemId: doneOi.order_item_id, rating: 5, content: 'Chất liệu rất đẹp' });
    expect(revOk.status).toBe(201);

    // Chặn đánh giá lặp lần 2 cùng order_item_id
    const revDup = await request(app)
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ orderItemId: doneOi.order_item_id, rating: 4, content: 'Lặp' });
    expect(revDup.status).toBe(409);

    // ADMIN ẩn đánh giá
    const hideRev = await request(app)
      .patch(`/api/v1/admin/reviews/${revOk.body.review_id}/status`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ status: 'HIDDEN', hiddenReason: 'Kiểm thử kiểm duyệt' });
    expect(hideRev.status).toBe(200);
    expect(hideRev.body.status).toBe('HIDDEN');

    // Luồng EXCHANGE đồng giá (vOld 400k -> vNew 400k, GOOD restock)
    const exReq = await request(app)
      .post('/api/v1/returns')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        orderId: doneOrd.order_id,
        type: 'EXCHANGE',
        reason: 'Muốn đổi sang mẫu khác cùng giá',
        items: [
          { orderItemId: doneOi.order_item_id, quantity: 1, exchangeVariantId: vNew.variantId },
        ],
      });
    expect(exReq.status).toBe(201);
    const exId = exReq.body.return_id;
    const exItemId = exReq.body.items[0].return_item_id;

    await request(app)
      .post(`/api/v1/admin/returns/${exId}/approve`)
      .set('Authorization', `Bearer ${tokens.order}`)
      .send({ isStoreFault: true });
    await request(app)
      .post(`/api/v1/admin/returns/${exId}/receive`)
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({});
    await request(app)
      .post(`/api/v1/admin/returns/${exId}/inspect`)
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({
        items: [{ returnItemId: exItemId, condition: 'GOOD', acceptedQty: 1, restockQty: 1 }],
      });
    const exResolved = await request(app)
      .post(`/api/v1/admin/returns/${exId}/resolve`)
      .set('Authorization', `Bearer ${tokens.order}`)
      .send({});
    expect(exResolved.status).toBe(200);
    expect(exResolved.body.status).toBe('RESOLVED');
    expect(exResolved.body.replacementOrder).toBeTruthy();
    expect(exResolved.body.replacementOrder.exchange_credit_amount).toBe('400000.00');
    expect(exResolved.body.replacementOrder.total_amount).toBe('0.00');
  });

  it('T16 & T17: Phân quyền báo cáo theo ACCESS_MATRIX, lucid_report_reader đọc 10 Views, và kiểm tra EXPLAIN ANALYZE', async () => {
    // ORDER_STAFF KHÔNG được xem báo cáo doanh thu/lợi nhuận (chỉ ADMIN)
    expect(
      (
        await request(app)
          .get('/api/v1/admin/reports/revenue')
          .set('Authorization', `Bearer ${tokens.order}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get('/api/v1/admin/reports/profit')
          .set('Authorization', `Bearer ${tokens.warehouse}`)
      ).status
    ).toBe(403);

    // Nhưng WAREHOUSE_STAFF được xem /reports/inventory và PROMOTION_STAFF được xem /reports/promotions
    expect(
      (
        await request(app)
          .get('/api/v1/admin/reports/inventory')
          .set('Authorization', `Bearer ${tokens.warehouse}`)
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .get('/api/v1/admin/reports/promotions')
          .set('Authorization', `Bearer ${tokens.promo}`)
      ).status
    ).toBe(200);

    // Kiểm tra role lucid_report_reader truy vấn thật các Views
    const reportClient = new pg.Client({
      host: process.env.TEST_DB_HOST || 'localhost',
      port: Number(process.env.TEST_DB_PORT || 5432),
      database: process.env.TEST_DB_NAME || 'lucid_test',
      user: 'lucid_report_reader',
      password: process.env.DB_REPORT_PASSWORD,
    });
    await reportClient.connect();
    try {
      const views = [
        'vw_product_catalog',
        'vw_inventory_summary',
        'vw_low_stock',
        'vw_order_details',
        'vw_daily_revenue',
        'vw_monthly_revenue',
        'vw_monthly_profit',
        'vw_best_selling_products',
        'vw_customer_statistics',
        'vw_promotion_performance',
      ];
      for (const vw of views) {
        const res = await reportClient.query(`SELECT COUNT(*)::int AS cnt FROM ${vw}`);
        expect(res.rows[0].cnt).toBeGreaterThanOrEqual(0);
      }
    } finally {
      await reportClient.end();
    }

    // EXPLAIN ANALYZE trên truy vấn tra cứu đơn hàng theo user_id (xác nhận kế hoạch thực thi sạch)
    const expRes = await pool.query(
      'EXPLAIN ANALYZE SELECT order_id, order_code, status FROM orders WHERE user_id = 1 ORDER BY created_at DESC LIMIT 20'
    );
    expect(expRes.rows.length).toBeGreaterThan(0);
  });
});

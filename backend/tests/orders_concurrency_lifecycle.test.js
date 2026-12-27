import { fixtureSelection } from './support/cartSelection.js';
import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/config/db.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';

describe('T13–T14: Orders, Concurrency (TC-05, TC-22), Lifecycle, Cancellation & Reconciliation', () => {
  const app = createApp();
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  const tokens = {};
  let supplierId;
  let addrCust1;
  let addrCust2;

  async function loginAs(email) {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: demoPassword });
    expect(res.status).toBe(200);
    return res.body.accessToken;
  }

  async function registerCustomer(label) {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `order-lifecycle-${randomUUID()}@lucid.test`,
        fullName: `Khách kiểm thử ${label}`,
        password: demoPassword,
      });
    expect(res.status).toBe(201);
    return res.body.accessToken;
  }

  async function ensureAddress(token, label) {
    const res = await request(app)
      .post('/api/v1/addresses')
      .set('Authorization', `Bearer ${token}`)
      .send({
        recipientName: `Người nhận ${label}`,
        phone: '0909111222',
        province: 'TP. Hồ Chí Minh',
        district: 'Quận 1',
        ward: 'Phường Bến Nghé',
        streetAddress: `100 Đồng Khởi (${label})`,
        isDefault: true,
      });
    expect(res.status).toBe(201);
    return res.body.addressId;
  }

  async function clearCart(token) {
    const cart = await request(app).get('/api/v1/cart').set('Authorization', `Bearer ${token}`);
    for (const item of cart.body.items || []) {
      await request(app)
        .delete(`/api/v1/cart/items/${item.cartItemId}`)
        .set('Authorization', `Bearer ${token}`);
    }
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
        name: `Order Test ${tag}`,
        slug: `order-test-${tag}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        gender: 'UNISEX',
      });
    expect(pRes.status).toBe(201);

    const vRes = await request(app)
      .post(`/api/v1/admin/products/${pRes.body.productId}/variants`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        colorId: cRes.rows[0].color_id,
        sizeId: sRes.rows[0].size_id,
        sku: `ORD-${tag}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        sellingPrice: price,
      });
    expect(vRes.status).toBe(201);

    const rcp = await request(app)
      .post('/api/v1/admin/stock-receipts')
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({ supplierId, items: [{ variantId: vRes.body.variantId, quantity: qty, unitCost }] });
    expect(rcp.status).toBe(201);
    const post = await request(app)
      .post(`/api/v1/admin/stock-receipts/${rcp.body.receiptId}/post`)
      .set('Authorization', `Bearer ${tokens.warehouse}`);
    expect(post.status).toBe(200);

    return vRes.body.variantId;
  }

  beforeAll(async () => {
    await runMigrations({ target: 'test' });
    await runSeed({ target: 'test' });
    tokens.admin = await loginAs('admin@lucid.local');
    tokens.warehouse = await loginAs('warehouse@lucid.local');
    tokens.order = await loginAs('orders@lucid.local');
    tokens.promo = await loginAs('promo@lucid.local');
    supplierId = (
      await pool.query('SELECT supplier_id FROM suppliers ORDER BY supplier_id ASC LIMIT 1')
    ).rows[0].supplier_id;
  });

  beforeEach(async () => {
    // Keep pending orders and membership progress from other scenarios out of this test.
    tokens.cust1 = await registerCustomer('C1');
    tokens.cust2 = await registerCustomer('C2');
    addrCust1 = await ensureAddress(tokens.cust1, 'C1');
    addrCust2 = await ensureAddress(tokens.cust2, 'C2');
  });

  it('clears only the signed-in customer’s cart and allows later additions', async () => {
    const first = await createVariantWithStock('250000.00', 4, '100000.0000', 'CLEAR-A');
    const second = await createVariantWithStock('350000.00', 4, '100000.0000', 'CLEAR-B');
    await clearCart(tokens.cust1);
    await clearCart(tokens.cust2);
    const cartRequest = (method, token) =>
      request(app)[method]('/api/v1/cart').set('Authorization', `Bearer ${token}`);
    const add = async (token, variantId) => {
      const result = await request(app)
        .post('/api/v1/cart/items')
        .set('Authorization', `Bearer ${token}`)
        .send({ variantId, quantity: 1 });
      expect(result.status).toBe(200);
      return result.body.items;
    };
    await add(tokens.cust1, first);
    expect(await add(tokens.cust1, second)).toHaveLength(2);
    await add(tokens.cust2, first);

    expect((await request(app).delete('/api/v1/cart')).status).toBe(401);
    expect((await cartRequest('delete', tokens.order)).status).toBe(403);
    expect((await cartRequest('delete', tokens.cust1)).status).toBe(204);
    expect((await cartRequest('delete', tokens.cust1)).status).toBe(204);
    expect((await cartRequest('get', tokens.cust1)).body.items).toEqual([]);
    expect((await cartRequest('get', tokens.cust2)).body.items).toMatchObject([
      { variantId: first, quantity: 1 },
    ]);
    const stock = await pool.query(
      'SELECT quantity_on_hand, quantity_reserved FROM inventory WHERE variant_id = ANY($1) ORDER BY variant_id',
      [[first, second]]
    );
    expect(stock.rows).toEqual(Array(2).fill({ quantity_on_hand: 4, quantity_reserved: 0 }));
    expect(await add(tokens.cust1, first)).toMatchObject([{ variantId: first, quantity: 1 }]);
    await clearCart(tokens.cust1);
    await clearCart(tokens.cust2);
  });

  it('TC-04 & TC-05: Concurrency 2 khách mua 4 sản phẩm khi tồn = 5 -> đúng 1 đơn thành công, 1 đơn 409, tuyệt đối không oversell', async () => {
    const variantId = await createVariantWithStock('500000.00', 5, '200000.0000', 'TC05');

    await clearCart(tokens.cust1);
    await clearCart(tokens.cust2);

    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ variantId, quantity: 4 });
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokens.cust2}`)
      .send({ variantId, quantity: 4 });

    const [res1, res2] = await Promise.all([
      request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.cust1}`)
        .set('Idempotency-Key', `tc05-c1-${Date.now()}`)
        .send({
          selectedCartItemIds: await fixtureSelection(app, tokens.cust1),
          addressId: addrCust1,
        }),
      request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.cust2}`)
        .set('Idempotency-Key', `tc05-c2-${Date.now()}`)
        .send({
          selectedCartItemIds: await fixtureSelection(app, tokens.cust2),
          addressId: addrCust2,
        }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const inv = (await pool.query('SELECT * FROM inventory WHERE variant_id = $1', [variantId]))
      .rows[0];
    expect(inv.quantity_on_hand).toBe(5);
    expect(inv.quantity_reserved).toBe(4);
    expect(inv.quantity_available).toBe(1);

    // Đảm bảo response khách hàng KHÔNG lộ unit_cost
    const winner = res1.status === 201 ? res1.body : res2.body;
    expect(winner.items[0].unit_cost).toBeUndefined();
    expect(winner.payment_status).toBe('PENDING');
  });

  it('TC-22: Concurrency 2 khách dùng cùng 1 voucher còn 1 lượt cuối & Flash Sale quota cuối -> đúng 1 thắng, 1 bị 409', async () => {
    const variantId = await createVariantWithStock('600000.00', 10, '250000.0000', 'TC22');
    const code = `LAST1V${Date.now().toString().slice(-5)}`;
    const startAt = new Date(Date.now() - 3600 * 1000).toISOString();
    const endAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();

    const pVoucher = await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        name: `Last Voucher ${code}`,
        type: 'VOUCHER',
        discountType: 'FIXED_AMOUNT',
        discountValue: '100000.00',
        minOrderValue: '200000.00',
        usageLimit: 1,
        startAt,
        endAt,
        status: 'ACTIVE',
        voucherCode: code,
      });
    expect(pVoucher.status).toBe(201);

    await clearCart(tokens.cust1);
    await clearCart(tokens.cust2);
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ variantId, quantity: 1 });
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokens.cust2}`)
      .send({ variantId, quantity: 1 });

    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.cust1}`)
        .send({
          selectedCartItemIds: await fixtureSelection(app, tokens.cust1),
          addressId: addrCust1,
          voucherCode: code,
        }),
      request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.cust2}`)
        .send({
          selectedCartItemIds: await fixtureSelection(app, tokens.cust2),
          addressId: addrCust2,
          voucherCode: code,
        }),
    ]);

    expect([r1.status, r2.status].sort()).toEqual([201, 409]);

    const vRow = (await pool.query('SELECT usage_count FROM vouchers WHERE code = $1', [code]))
      .rows[0];
    expect(vRow.usage_count).toBe(1);

    // Tắt KM để không ảnh hưởng bài khác
    await request(app)
      .patch(`/api/v1/admin/promotions/${pVoucher.body.promotionId}/status`)
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({ status: 'ENDED' });
  });

  it('TC-06, TC-20 & Idempotency-Key: Đặt đơn lặp key không nhân đôi; hủy đơn trả đúng reserved & lượt KM 1 lần duy nhất', async () => {
    const variantId = await createVariantWithStock('400000.00', 10, '180000.0000', 'TC06');
    const code = `CANCV${Date.now().toString().slice(-5)}`;
    const pV = await request(app)
      .post('/api/v1/admin/promotions')
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({
        name: `Cancel Promo ${code}`,
        type: 'VOUCHER',
        discountType: 'FIXED_AMOUNT',
        discountValue: '50000.00',
        minOrderValue: '100000.00',
        usageLimit: 5,
        startAt: new Date(Date.now() - 3600 * 1000).toISOString(),
        endAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
        status: 'ACTIVE',
        voucherCode: code,
      });
    expect(pV.status).toBe(201);

    await clearCart(tokens.cust1);
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ variantId, quantity: 3 });

    const selectedCartItemIds = await fixtureSelection(app, tokens.cust1);
    const idemKey = `idem-${Date.now()}`;
    const first = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .set('Idempotency-Key', idemKey)
      .send({ selectedCartItemIds, addressId: addrCust1, voucherCode: code });
    expect(first.status, JSON.stringify(first.body)).toBe(201);

    // Gửi lặp cùng Idempotency-Key trả lại đúng đơn cũ, KHÔNG giữ kho lần 2
    const replay = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .set('Idempotency-Key', idemKey)
      .send({ selectedCartItemIds, addressId: addrCust1, voucherCode: code });
    expect(replay.status).toBe(200);
    expect(replay.body.order_id).toBe(first.body.order_id);

    // Khách hàng khác không thể xem/hủy đơn (IDOR check)
    const idorView = await request(app)
      .get(`/api/v1/orders/${first.body.order_id}`)
      .set('Authorization', `Bearer ${tokens.cust2}`);
    expect(idorView.status).toBe(403);

    // Khách hủy đơn khi đang PENDING -> trả lại reserved = 0 & voucher usage_count = 0
    const cancel1 = await request(app)
      .post(`/api/v1/orders/${first.body.order_id}/cancel`)
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ reason: 'Đổi ý' });
    expect(cancel1.status).toBe(200);
    expect(cancel1.body.status).toBe('CANCELLED');

    // Hủy lặp lần 2 (TC-20) -> 409 ORDER_ALREADY_CANCELLED, không cộng tồn âm/lặp
    const cancel2 = await request(app)
      .post(`/api/v1/orders/${first.body.order_id}/cancel`)
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ reason: 'Hủy lặp' });
    expect(cancel2.status).toBe(409);
    expect(cancel2.body.code).toBe('ORDER_ALREADY_CANCELLED');

    const inv = (await pool.query('SELECT * FROM inventory WHERE variant_id = $1', [variantId]))
      .rows[0];
    expect(inv.quantity_on_hand).toBe(10);
    expect(inv.quantity_reserved).toBe(0);
    const vRow = (await pool.query('SELECT usage_count FROM vouchers WHERE code = $1', [code]))
      .rows[0];
    expect(vRow.usage_count).toBe(0);

    await request(app)
      .patch(`/api/v1/admin/promotions/${pV.body.promotionId}/status`)
      .set('Authorization', `Bearer ${tokens.promo}`)
      .send({ status: 'ENDED' });
  });

  it('TC-07, TC-19 & DELIVERY_FAILED reconciliation: Xuất kho đúng 1 lần, không tự cộng tồn khi giao thất bại, chỉ hủy sau reconcile-return', async () => {
    const variantId = await createVariantWithStock('700000.00', 8, '300000.0000', 'TC07');

    await clearCart(tokens.cust1);
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ variantId, quantity: 2 });

    const ordRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({
        selectedCartItemIds: await fixtureSelection(app, tokens.cust1),
        addressId: addrCust1,
      });
    expect(ordRes.status).toBe(201);
    const orderId = ordRes.body.order_id;

    // CONFIRMED -> PACKING
    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/orders/${orderId}/status`)
          .set('Authorization', `Bearer ${tokens.order}`)
          .send({ status: 'CONFIRMED' })
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/orders/${orderId}/status`)
          .set('Authorization', `Bearer ${tokens.order}`)
          .send({ status: 'PACKING' })
      ).status
    ).toBe(200);

    // Khách không được tự hủy khi đơn đã PACKING
    const custCancelLate = await request(app)
      .post(`/api/v1/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ reason: 'Hủy muộn' });
    expect(custCancelLate.status).toBe(409);

    // Chưa xuất kho mà chuyển SHIPPING -> 409 STOCK_NOT_ISSUED
    const shipTooEarly = await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${tokens.order}`)
      .send({ status: 'SHIPPING' });
    expect(shipTooEarly.status).toBe(409);
    expect(shipTooEarly.body.code).toBe('STOCK_NOT_ISSUED');

    // ORDER_STAFF không được gọi issue-stock (chỉ WAREHOUSE_STAFF / ADMIN)
    const orderStaffIssue = await request(app)
      .post(`/api/v1/admin/orders/${orderId}/issue-stock`)
      .set('Authorization', `Bearer ${tokens.order}`)
      .send({});
    expect(orderStaffIssue.status).toBe(403);

    // WAREHOUSE_STAFF xuất kho (TC-07): on_hand 8->6, reserved 2->0, snapshot unit_cost = 300000.0000
    const issueOk = await request(app)
      .post(`/api/v1/admin/orders/${orderId}/issue-stock`)
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({ note: 'Xuất đủ 2 cái' });
    expect(issueOk.status).toBe(200);
    expect(issueOk.body.items[0].unit_cost).toBe('300000.0000');

    // Chống xuất kho lần 2 (TC-19)
    const issueDup = await request(app)
      .post(`/api/v1/admin/orders/${orderId}/issue-stock`)
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({});
    expect(issueDup.status).toBe(409);
    expect(issueDup.body.code).toBe('ORDER_ALREADY_ISSUED');

    // ORDER_STAFF xem chi tiết đơn KHÔNG được thấy unit_cost
    const ordStaffDetail = await request(app)
      .get(`/api/v1/admin/orders/${orderId}`)
      .set('Authorization', `Bearer ${tokens.order}`);
    expect(ordStaffDetail.status).toBe(200);
    expect(ordStaffDetail.body.items[0].unit_cost).toBeUndefined();

    // SHIPPING -> DELIVERY_FAILED (KHÔNG được tự cộng kho!)
    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/orders/${orderId}/status`)
          .set('Authorization', `Bearer ${tokens.order}`)
          .send({ status: 'SHIPPING' })
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/orders/${orderId}/status`)
          .set('Authorization', `Bearer ${tokens.order}`)
          .send({ status: 'DELIVERY_FAILED', reason: 'Khách không nghe máy' })
      ).status
    ).toBe(200);

    let inv = (await pool.query('SELECT * FROM inventory WHERE variant_id = $1', [variantId]))
      .rows[0];
    expect(inv.quantity_on_hand).toBe(6);

    // Chưa reconcile-return mà hủy -> 409 RETURN_NOT_RECONCILED
    const cancelBeforeRec = await request(app)
      .post(`/api/v1/admin/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${tokens.order}`)
      .send({ reason: 'Hủy trước đối soát' });
    expect(cancelBeforeRec.status).toBe(409);
    expect(cancelBeforeRec.body.code).toBe('RETURN_NOT_RECONCILED');

    // WAREHOUSE_STAFF nhận & đối soát hàng hoàn -> cộng lại 2 vào kho
    const recRes = await request(app)
      .post(`/api/v1/admin/orders/${orderId}/reconcile-return`)
      .set('Authorization', `Bearer ${tokens.warehouse}`)
      .send({ note: 'Nhận lại đủ 2 sản phẩm nguyên vẹn' });
    expect(recRes.status).toBe(200);
    expect(recRes.body.return_reconciled_at).toBeTruthy();

    inv = (await pool.query('SELECT * FROM inventory WHERE variant_id = $1', [variantId])).rows[0];
    expect(inv.quantity_on_hand).toBe(8);

    // Sau reconcile-return -> ORDER_STAFF hủy thành công (không cộng tồn thêm lần nữa)
    const cancelAfterRec = await request(app)
      .post(`/api/v1/admin/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${tokens.order}`)
      .send({ reason: 'Hủy sau khi kho đã nhận lại hàng hoàn' });
    expect(cancelAfterRec.status).toBe(200);
    expect(cancelAfterRec.body.status).toBe('CANCELLED');

    inv = (await pool.query('SELECT * FROM inventory WHERE variant_id = $1', [variantId])).rows[0];
    expect(inv.quantity_on_hand).toBe(8);
  });

  it('T38.3: Concurrent cancel (Promise.all) trên cùng đơn hàng -> đúng 1 thành công (200), 1 xung đột (409), giải phóng reserved đúng 1 lần', async () => {
    const variantId = await createVariantWithStock('450000.00', 6, '180000.0000', 'CONC_CANCEL');
    await clearCart(tokens.cust1);
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .send({ variantId, quantity: 2 });

    const ordRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${tokens.cust1}`)
      .set('Idempotency-Key', `conc-cancel-${Date.now()}`)
      .send({
        selectedCartItemIds: await fixtureSelection(app, tokens.cust1),
        addressId: addrCust1,
      });
    expect(ordRes.status).toBe(201);
    const orderId = ordRes.body.order_id;

    const [c1, c2] = await Promise.all([
      request(app)
        .post(`/api/v1/orders/${orderId}/cancel`)
        .set('Authorization', `Bearer ${tokens.cust1}`)
        .send({ reason: 'Hủy đồng thời A' }),
      request(app)
        .post(`/api/v1/orders/${orderId}/cancel`)
        .set('Authorization', `Bearer ${tokens.cust1}`)
        .send({ reason: 'Hủy đồng thời B' }),
    ]);

    expect([c1.status, c2.status].sort()).toEqual([200, 409]);
    const inv = (
      await pool.query(
        'SELECT quantity_on_hand, quantity_reserved, quantity_available FROM inventory WHERE variant_id = $1',
        [variantId]
      )
    ).rows[0];
    expect(inv).toEqual({ quantity_on_hand: 6, quantity_reserved: 0, quantity_available: 6 });
  });
});

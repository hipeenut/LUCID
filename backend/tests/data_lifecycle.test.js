import crypto from 'node:crypto';
import request from 'supertest';
import { S3Client } from '@aws-sdk/client-s3';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { closePool } from '../src/config/db.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';
import { getR2Config, prepareR2Object } from '../src/services/r2.service.js';
import { queueR2Cleanup, runR2Cleanup } from '../src/services/storageCleanup.service.js';
import { testOwnerClient } from './support/testDb.js';

const app = createApp();
let db;
let admin;
let promo;
let customer;

const uid = () => crypto.randomUUID();
const call = (user, method, path, body = {}) => {
  const req = request(app);
  return req[method]('/api/v1' + path)
    .auth(user.accessToken, { type: 'bearer' })
    .send(body);
};
const mutate = (user, kind, ids) =>
  call(user, 'post', '/admin/lifecycle/' + kind + '/delete', {
    ids,
    reason: 'Lifecycle integration test',
  });

const purge = (user, kind, ids) =>
  call(user, 'post', '/admin/recycle-bin/' + kind + '/purge', {
    ids,
    reason: 'Purge fixture',
    confirmPermanent: true,
  });
const restoreBin = (kind, ids, includeChildren = false) =>
  call(admin, 'post', '/admin/lifecycle/' + kind + '/restore', {
    ids,
    reason: 'Restore fixture',
    includeChildren,
  });

async function login(email) {
  const response = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: process.env.SEED_DEMO_PASSWORD });
  expect(response.status).toBe(200);
  return response.body;
}

async function fixture(stock = 0, brandId = null, parentId = null) {
  const name = 'lifecycle-' + uid();
  const brand = brandId
    ? { brand_id: brandId }
    : (await db.query('INSERT INTO brands(name,slug) VALUES($1,$1) RETURNING brand_id', [name]))
        .rows[0];
  const category = (
    await db.query(
      'INSERT INTO categories(name,slug,parent_id) VALUES($1,$1,$2) RETURNING category_id',
      [name, parentId]
    )
  ).rows[0];
  const product = (
    await db.query(
      'INSERT INTO products(name,slug,category_id,brand_id) VALUES($1,$1,$2,$3) RETURNING product_id',
      [name, category.category_id, brand.brand_id]
    )
  ).rows[0];
  const variant = (
    await db.query(
      `INSERT INTO product_variants(product_id,sku,color_id,size_id,selling_price)
     SELECT $1,upper($2),(SELECT min(color_id) FROM colors WHERE status='ACTIVE'),
       (SELECT min(size_id) FROM sizes WHERE status='ACTIVE'),500000 RETURNING variant_id,color_id,size_id`,
      [product.product_id, name]
    )
  ).rows[0];
  await db.query('INSERT INTO inventory(variant_id) VALUES($1)', [variant.variant_id]);
  if (stock > 0) {
    const receipt = (
      await db.query(
        'INSERT INTO stock_receipts(receipt_code,supplier_id,created_by) SELECT $1,min(supplier_id),$2 FROM suppliers RETURNING receipt_id',
        [uid(), admin.userId]
      )
    ).rows[0];
    await db.query(
      'INSERT INTO stock_receipt_items(receipt_id,variant_id,quantity,unit_cost) VALUES($1,$2,$3,100000)',
      [receipt.receipt_id, variant.variant_id, stock]
    );
    await db.query('CALL sp_receive_stock($1,$2)', [receipt.receipt_id, admin.userId]);
  }
  return { ...brand, ...category, ...product, ...variant };
}

async function place(variantId, voucherCode) {
  const added = await call(customer, 'post', '/cart/items', { variantId, quantity: 1 });
  expect(added.status, JSON.stringify(added.body)).toBe(200);
  const result = await call(customer, 'post', '/orders', {
    selectedCartItemIds: added.body.items.map((i) => i.cartItemId),
    addressId: customer.addressId,
    voucherCode,
  }).set('Idempotency-Key', uid());
  expect(result.status, JSON.stringify(result.body)).toBe(201);
  return result.body.order_id;
}

beforeAll(async () => {
  await runMigrations({ target: 'test' });
  await runSeed({ target: 'test' });
  db = testOwnerClient();
  await db.connect();
  admin = await login('admin@lucid.local');
  promo = await login('promo@lucid.local');
  const registered = await request(app)
    .post('/api/v1/auth/register')
    .send({
      email: uid() + '@lucid.test',
      fullName: 'Lifecycle Test',
      password: process.env.SEED_DEMO_PASSWORD,
    });
  expect(registered.status).toBe(201);
  const {
    rows: [address],
  } = await db.query(
    `INSERT INTO addresses(user_id,recipient_name,phone,province,district,ward,street_address)
    VALUES($1,'Fixture','0900000000','Fixture','Fixture','Fixture','Fixture') RETURNING address_id`,
    [registered.body.userId]
  );
  customer = { ...registered.body, addressId: address.address_id };
});

afterAll(async () => {
  if (db) await db.end();
  await closePool();
});

it('previews and hard-deletes a brand with a clean product and SKU, recording actor and reason', async () => {
  const item = await fixture();
  const preview = await call(admin, 'post', '/admin/lifecycle/brands/preview', {
    ids: [item.brand_id],
  });
  expect(preview.status).toBe(200);
  expect(preview.body).toMatchObject({ products: 1, variants: 1, onHand: 0 });
  const result = await mutate(admin, 'brands', [item.brand_id]);
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  expect(result.body.results).toMatchObject([{ id: item.brand_id, action: 'archived' }]);
  const purgedBrand = await purge(admin, 'brands', [item.brand_id]);
  expect(purgedBrand.body.results[0].action).toBe('deleted');
  expect(
    (await db.query('SELECT FROM products WHERE product_id=$1', [item.product_id])).rowCount
  ).toBe(0);
  expect(
    (await db.query('SELECT FROM product_variants WHERE variant_id=$1', [item.variant_id])).rowCount
  ).toBe(0);
  expect(
    (
      await db.query(
        "SELECT actor_id,reason FROM data_lifecycle_audit WHERE entity_kind='brands' AND entity_id=$1",
        [item.brand_id]
      )
    ).rows
  ).toEqual(
    expect.arrayContaining([
      { actor_id: admin.userId, reason: 'Lifecycle integration test' },
      { actor_id: admin.userId, reason: 'Purge fixture' },
    ])
  );
});

it('archives stocked descendants and rejects restoring a product with an inactive parent', async () => {
  const parent = await fixture();
  const child = await fixture(3, parent.brand_id, parent.category_id);
  const result = await mutate(admin, 'categories', [parent.category_id]);
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  expect(result.body.results).toMatchObject([{ id: parent.category_id, action: 'archived' }]);
  expect(
    (await db.query('SELECT status FROM products WHERE product_id=$1', [child.product_id])).rows[0]
      .status
  ).toBe('INACTIVE');
  expect(
    (
      await db.query('SELECT quantity_on_hand FROM inventory WHERE variant_id=$1', [
        child.variant_id,
      ])
    ).rows[0].quantity_on_hand
  ).toBe(3);
  const restore = await call(admin, 'post', '/admin/lifecycle/products/restore', {
    ids: [child.product_id],
    reason: 'Fixture restore',
  });
  expect(restore.body.results[0]).toMatchObject({ action: 'blocked', reason: expect.any(String) });
});

it('retires a pending order in one transaction, releases reservation and preserves unpurchased cart and wishlist', async () => {
  const item = await fixture(5);
  const orderId = await place(item.variant_id);
  expect(
    (await call(customer, 'post', '/cart/items', { variantId: item.variant_id, quantity: 1 }))
      .status
  ).toBe(200);
  expect((await call(customer, 'post', '/wishlists', { productId: item.product_id })).status).toBe(
    201
  );
  const result = await mutate(admin, 'products', [item.product_id]);
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  expect(result.body.results).toMatchObject([{ action: 'archived' }]);
  const effects = await db.query(
    `SELECT o.status,o.cancel_reason,i.quantity_reserved,i.quantity_on_hand,p.status AS payment
      FROM orders o JOIN payments p USING(order_id) CROSS JOIN inventory i
      WHERE o.order_id=$1 AND i.variant_id=$2`,
    [orderId, item.variant_id]
  );
  expect(effects.rows[0]).toEqual({
    status: 'CANCELLED',
    cancel_reason: 'Lifecycle integration test',
    quantity_reserved: 0,
    quantity_on_hand: 5,
    payment: 'CANCELLED',
  });
  expect(
    (await db.query('SELECT FROM cart_items WHERE variant_id=$1', [item.variant_id])).rowCount
  ).toBe(1);
  expect(
    (await db.query('SELECT FROM wishlists WHERE product_id=$1', [item.product_id])).rowCount
  ).toBe(1);
  expect(
    (
      await call(customer, 'post', '/orders', {
        addressId: customer.addressId,
        selectedCartItemIds: (await call(customer, 'get', '/cart')).body.items.map(
          (i) => i.cartItemId
        ),
      }).set('Idempotency-Key', uid())
    ).status
  ).toBe(409);
  expect((await call(customer, 'delete', '/cart')).status).toBe(204);
  expect((await mutate(admin, 'products', [item.product_id])).status).toBe(200);
  expect(
    (
      await db.query(
        "SELECT FROM stock_movements WHERE order_id=$1 AND movement_type='ORDER_RELEASE'",
        [orderId]
      )
    ).rowCount
  ).toBe(1);
});

it('leaves PACKING orders and inventory intact and flags the order for staff review when status is changed', async () => {
  const item = await fixture(2);
  const orderId = await place(item.variant_id);
  for (const status of ['CONFIRMED', 'PACKING']) {
    expect(
      (await call(admin, 'patch', '/admin/orders/' + orderId + '/status', { status })).status
    ).toBe(200);
  }
  const updated = await call(admin, 'patch', '/admin/products/' + item.product_id, {
    status: 'INACTIVE',
  });
  expect(updated.status, JSON.stringify(updated.body)).toBe(200);
  const order = await call(admin, 'get', '/admin/orders/' + orderId);
  expect(order.body).toMatchObject({ status: 'PACKING', lifecycleReviewRequired: true });
  expect(
    (
      await db.query('SELECT quantity_reserved FROM inventory WHERE variant_id=$1', [
        item.variant_id,
      ])
    ).rows[0].quantity_reserved
  ).toBe(1);
});

it('rejects unauthorized deletes and permits promotion staff to delete unused draft promotions', async () => {
  const item = await fixture();
  expect((await mutate(customer, 'brands', [item.brand_id])).status).toBe(403);
  expect((await mutate(promo, 'brands', [item.brand_id])).status).toBe(403);
  const {
    rows: [draft],
  } = await db.query(
    `INSERT INTO promotions(name,type,discount_type,discount_value,start_at,end_at,status,created_by)
     VALUES($1,'VOUCHER','FIXED_AMOUNT',1000,now(),now()+interval '1 day','DRAFT',$2) RETURNING promotion_id`,
    [uid(), admin.userId]
  );
  const result = await mutate(promo, 'promotions', [draft.promotion_id]);
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  expect(result.body.results[0].action).toBe('archived');
  expect((await purge(promo, 'promotions', [draft.promotion_id])).body.results[0].action).toBe(
    'deleted'
  );
});

it('handles a mixed batch and concurrent removal of an unused brand without orphaning records', async () => {
  const {
    rows: [brand],
  } = await db.query('INSERT INTO brands(name,slug) VALUES($1,$1) RETURNING brand_id', [uid()]);
  const [first, second] = await Promise.all([
    mutate(admin, 'brands', [brand.brand_id, '9223372036854775807']),
    mutate(admin, 'brands', [brand.brand_id]),
  ]);
  expect(first.status).toBe(200);
  expect(second.status).toBe(200);
  const outcomes = [...first.body.results, ...second.body.results];
  expect(outcomes.filter((r) => r.action === 'archived')).toHaveLength(1);
  expect(outcomes.filter((r) => r.action === 'blocked')).toHaveLength(2);
  expect((await purge(admin, 'brands', [brand.brand_id])).body.results[0].action).toBe('deleted');
  expect(
    (await db.query('SELECT 1 FROM brands WHERE brand_id=$1', [brand.brand_id])).rowCount
  ).toBe(0);
});

it('archives a referenced color and size, blocks purchase and allows controlled restoration', async () => {
  const item = await fixture(2);
  const {
    rows: [color],
  } = await db.query('INSERT INTO colors(name) VALUES($1) RETURNING color_id', [uid()]);
  const {
    rows: [size],
  } = await db.query(
    "INSERT INTO sizes(size_type,size_code) VALUES('CLOTHING',$1) RETURNING size_id",
    [uid().slice(0, 18)]
  );
  await db.query('UPDATE product_variants SET color_id=$1,size_id=$2 WHERE variant_id=$3', [
    color.color_id,
    size.size_id,
    item.variant_id,
  ]);
  for (const [kind, id] of [
    ['colors', color.color_id],
    ['sizes', size.size_id],
  ]) {
    const result = await mutate(admin, kind, [id]);
    expect(result.status).toBe(200);
    expect(result.body.results[0].action).toBe('archived');
  }
  const unavailable = await call(customer, 'post', '/cart/items', {
    variantId: item.variant_id,
    quantity: 1,
  });
  expect(unavailable.status).toBe(404);
  expect(unavailable.body.code).toBe('VARIANT_NOT_AVAILABLE');
  for (const [kind, id] of [
    ['colors', color.color_id],
    ['sizes', size.size_id],
    ['variants', item.variant_id],
  ]) {
    const result = await call(admin, 'post', `/admin/lifecycle/${kind}/restore`, {
      ids: [id],
      reason: 'Restore fixture',
    });
    expect(result.status).toBe(200);
    expect(result.body.results[0].action).toBe('restored');
  }
  expect(
    (await call(customer, 'post', '/cart/items', { variantId: item.variant_id, quantity: 1 }))
      .status
  ).toBe(200);
  await call(customer, 'delete', '/cart');
});

it('cancels a confirmed multi-line order as a whole and releases every reserved SKU', async () => {
  const first = await fixture(5);
  const second = await fixture(5);
  expect(
    (await call(customer, 'post', '/cart/items', { variantId: second.variant_id, quantity: 2 }))
      .status
  ).toBe(200);
  const orderId = await place(first.variant_id);
  expect(
    (await call(admin, 'patch', `/admin/orders/${orderId}/status`, { status: 'CONFIRMED' })).status
  ).toBe(200);
  const result = await mutate(admin, 'products', [first.product_id]);
  expect(result.status).toBe(200);
  expect(
    (await db.query('SELECT status FROM orders WHERE order_id=$1', [orderId])).rows[0].status
  ).toBe('CANCELLED');
  const inventory = await db.query(
    'SELECT quantity_on_hand,quantity_reserved FROM inventory WHERE variant_id=ANY($1::bigint[])',
    [[first.variant_id, second.variant_id]]
  );
  expect(inventory.rows).toEqual([
    { quantity_on_hand: 5, quantity_reserved: 0 },
    { quantity_on_hand: 5, quantity_reserved: 0 },
  ]);
  expect(
    (await db.query('SELECT count(*)::int AS count FROM order_items WHERE order_id=$1', [orderId]))
      .rows[0].count
  ).toBe(2);
});

it('preserves shipping and delivered order history when the product is retired', async () => {
  const item = await fixture(5);
  const orderId = await place(item.variant_id);
  for (const status of ['CONFIRMED', 'PACKING']) {
    expect((await call(admin, 'patch', `/admin/orders/${orderId}/status`, { status })).status).toBe(
      200
    );
  }
  expect((await call(admin, 'post', `/admin/orders/${orderId}/issue-stock`)).status).toBe(200);
  expect(
    (await call(admin, 'patch', `/admin/orders/${orderId}/status`, { status: 'SHIPPING' })).status
  ).toBe(200);
  expect((await mutate(admin, 'products', [item.product_id])).body.results[0].action).toBe(
    'archived'
  );
  expect(
    (await db.query('SELECT status FROM orders WHERE order_id=$1', [orderId])).rows[0].status
  ).toBe('SHIPPING');
  expect(
    (await call(admin, 'patch', `/admin/orders/${orderId}/status`, { status: 'DELIVERED' })).status
  ).toBe(200);
  expect((await mutate(admin, 'products', [item.product_id])).body.results[0].action).toBe(
    'blocked'
  );
  expect(
    (await db.query('SELECT status FROM orders WHERE order_id=$1', [orderId])).rows[0].status
  ).toBe('DELIVERED');
  expect(
    (
      await db.query(
        'SELECT quantity_on_hand,quantity_reserved FROM inventory WHERE variant_id=$1',
        [item.variant_id]
      )
    ).rows[0]
  ).toEqual({ quantity_on_hand: 4, quantity_reserved: 0 });
});

it('releases Flash Sale and voucher quota on retirement, preserving historical identities and recommendations', async () => {
  const item = await fixture(5);
  await db.query(
    'INSERT INTO recommended_products(slot,product_id,updated_by) VALUES(15,$1,$2) ON CONFLICT(slot) DO UPDATE SET product_id=EXCLUDED.product_id',
    [item.product_id, admin.userId]
  );
  const {
    rows: [flash],
  } = await db.query(
    `INSERT INTO flash_sales(product_id,title,discount_percent,quantity_limit,start_at,end_at,created_by)
    VALUES($1,'Lifecycle Flash',10,5,now()-interval '1 day',now()+interval '1 day',$2) RETURNING flash_sale_id`,
    [item.product_id, admin.userId]
  );
  const {
    rows: [promotion],
  } = await db.query(
    `INSERT INTO promotions(name,type,discount_type,discount_value,start_at,end_at,status,created_by)
    VALUES($1,'VOUCHER','FIXED_AMOUNT',1000,now()-interval '1 day',now()+interval '1 day','ACTIVE',$2) RETURNING promotion_id`,
    [uid(), admin.userId]
  );
  const code = ('V' + uid().replaceAll('-', '')).toUpperCase();
  const {
    rows: [voucher],
  } = await db.query(
    'INSERT INTO vouchers(promotion_id,code,usage_limit) VALUES($1,$2,5) RETURNING voucher_id',
    [promotion.promotion_id, code]
  );
  const orderId = await place(item.variant_id, code);
  expect(
    (
      await db.query('SELECT quantity_used FROM flash_sales WHERE flash_sale_id=$1', [
        flash.flash_sale_id,
      ])
    ).rows[0].quantity_used
  ).toBe(1);
  expect(
    (await db.query('SELECT usage_count FROM vouchers WHERE voucher_id=$1', [voucher.voucher_id]))
      .rows[0].usage_count
  ).toBe(1);
  expect((await mutate(admin, 'products', [item.product_id])).status).toBe(200);
  expect(
    (
      await db.query('SELECT status,quantity_used FROM flash_sales WHERE flash_sale_id=$1', [
        flash.flash_sale_id,
      ])
    ).rows[0]
  ).toEqual({ status: 'PAUSED', quantity_used: 0 });
  expect(
    (await db.query('SELECT usage_count FROM vouchers WHERE voucher_id=$1', [voucher.voucher_id]))
      .rows[0].usage_count
  ).toBe(0);
  expect(
    (await db.query('SELECT FROM recommended_products WHERE product_id=$1', [item.product_id]))
      .rowCount
  ).toBe(0);
  expect((await mutate(promo, 'flash-sales', [flash.flash_sale_id])).body.results[0].action).toBe(
    'archived'
  );
  expect((await mutate(promo, 'vouchers', [voucher.voucher_id])).body.results[0].action).toBe(
    'archived'
  );
  expect((await mutate(promo, 'promotions', [promotion.promotion_id])).body.results[0].action).toBe(
    'archived'
  );
  expect(
    (
      await db.query('SELECT flash_sale_id FROM order_items WHERE order_id=$1 AND variant_id=$2', [
        orderId,
        item.variant_id,
      ])
    ).rows[0].flash_sale_id
  ).toBe(flash.flash_sale_id);
  expect(
    (
      await db.query('SELECT status FROM promotion_usages WHERE order_id=$1 AND voucher_id=$2', [
        orderId,
        voucher.voucher_id,
      ])
    ).rowCount
  ).toBe(1);
});

it('deletes a draft voucher and pauses a gift promotion when its gift SKU is retired', async () => {
  const buyer = await fixture(3);
  const gift = await fixture(3);
  const {
    rows: [draft],
  } = await db.query(
    `INSERT INTO promotions(name,type,discount_type,discount_value,start_at,end_at,status,created_by)
    VALUES($1,'VOUCHER','FIXED_AMOUNT',1000,now(),now()+interval '1 day','DRAFT',$2) RETURNING promotion_id`,
    [uid(), admin.userId]
  );
  const {
    rows: [voucher],
  } = await db.query('INSERT INTO vouchers(promotion_id,code) VALUES($1,$2) RETURNING voucher_id', [
    draft.promotion_id,
    uid().toUpperCase(),
  ]);
  expect((await mutate(promo, 'vouchers', [voucher.voucher_id])).body.results[0].action).toBe(
    'archived'
  );
  expect((await purge(promo, 'vouchers', [voucher.voucher_id])).body.results[0].action).toBe(
    'deleted'
  );
  const {
    rows: [promoGift],
  } = await db.query(
    `INSERT INTO promotions(name,type,discount_type,start_at,end_at,status,created_by)
    VALUES($1,'BUY_X_GET_Y','GIFT',now()-interval '1 day',now()+interval '1 day','ACTIVE',$2) RETURNING promotion_id`,
    [uid(), admin.userId]
  );
  await db.query(
    'INSERT INTO promotion_gifts(promotion_id,buy_variant_id,gift_variant_id,buy_qty,gift_qty) VALUES($1,$2,$3,1,1)',
    [promoGift.promotion_id, buyer.variant_id, gift.variant_id]
  );
  expect((await mutate(admin, 'variants', [gift.variant_id])).body.results[0].action).toBe(
    'archived'
  );
  expect(
    (
      await db.query('SELECT status FROM promotions WHERE promotion_id=$1', [
        promoGift.promotion_id,
      ])
    ).rows[0].status
  ).toBe('PAUSED');
  expect(
    (await db.query('SELECT FROM promotion_gifts WHERE promotion_id=$1', [promoGift.promotion_id]))
      .rowCount
  ).toBe(1);
});

it('moderates a review with its history and reason retained', async () => {
  const item = await fixture(3);
  const orderId = await place(item.variant_id);
  for (const status of ['CONFIRMED', 'PACKING']) {
    expect((await call(admin, 'patch', `/admin/orders/${orderId}/status`, { status })).status).toBe(
      200
    );
  }
  expect((await call(admin, 'post', `/admin/orders/${orderId}/issue-stock`)).status).toBe(200);
  for (const status of ['SHIPPING', 'DELIVERED']) {
    expect((await call(admin, 'patch', `/admin/orders/${orderId}/status`, { status })).status).toBe(
      200
    );
  }
  expect((await call(admin, 'post', `/admin/orders/${orderId}/confirm-cod`)).status).toBe(200);
  const {
    rows: [orderItem],
  } = await db.query('SELECT order_item_id FROM order_items WHERE order_id=$1 AND variant_id=$2', [
    orderId,
    item.variant_id,
  ]);
  const reviewed = await call(customer, 'post', '/reviews', {
    orderItemId: orderItem.order_item_id,
    rating: 5,
    content: 'Fixture review',
  });
  expect(reviewed.status).toBe(201);
  const {
    rows: [review],
  } = await db.query('SELECT review_id FROM reviews WHERE order_item_id=$1', [
    orderItem.order_item_id,
  ]);
  expect((await mutate(admin, 'reviews', [review.review_id])).body.results[0].action).toBe(
    'archived'
  );
  expect(
    (
      await db.query('SELECT status,hidden_reason,moderated_by FROM reviews WHERE review_id=$1', [
        review.review_id,
      ])
    ).rows[0]
  ).toEqual({
    status: 'HIDDEN',
    hidden_reason: 'Lifecycle integration test',
    moderated_by: admin.userId,
  });
});

it('leaves replacement and return history for staff reconciliation when the replacement SKU is retired', async () => {
  const oldItem = await fixture(3);
  const replacement = await fixture(3);
  const id = await place(oldItem.variant_id);
  for (const status of ['CONFIRMED', 'PACKING'])
    expect((await call(admin, 'patch', `/admin/orders/${id}/status`, { status })).status).toBe(200);
  expect((await call(admin, 'post', `/admin/orders/${id}/issue-stock`)).status).toBe(200);
  for (const status of ['SHIPPING', 'DELIVERED'])
    expect((await call(admin, 'patch', `/admin/orders/${id}/status`, { status })).status).toBe(200);
  expect((await call(admin, 'post', `/admin/orders/${id}/confirm-cod`)).status).toBe(200);
  const {
    rows: [line],
  } = await db.query('SELECT order_item_id FROM order_items WHERE order_id=$1 AND variant_id=$2', [
    id,
    oldItem.variant_id,
  ]);
  const ret = await call(customer, 'post', '/returns', {
    orderId: id,
    type: 'EXCHANGE',
    reason: 'Lifecycle exchange fixture',
    items: [
      { orderItemId: line.order_item_id, quantity: 1, exchangeVariantId: replacement.variant_id },
    ],
  });
  expect(ret.status).toBe(201);
  const path = `/admin/returns/${ret.body.return_id}`;
  expect((await call(admin, 'post', `${path}/approve`)).status).toBe(200);
  const received = await call(admin, 'post', `${path}/receive`);
  expect(received.status).toBe(200);
  expect(
    (
      await call(admin, 'post', `${path}/inspect`, {
        items: [
          {
            returnItemId: received.body.items[0].return_item_id,
            condition: 'GOOD',
            acceptedQty: 1,
            restockQty: 1,
          },
        ],
      })
    ).status
  ).toBe(200);
  expect((await call(admin, 'post', `${path}/resolve`)).status).toBe(200);
  const {
    rows: [order],
  } = await db.query(
    'SELECT order_id,status,exchange_credit_amount,total_amount FROM orders WHERE source_return_id=$1',
    [ret.body.return_id]
  );
  expect(order.status).toBe('PENDING');
  expect((await mutate(admin, 'products', [replacement.product_id])).body.results[0].action).toBe(
    'archived'
  );
  expect(
    (
      await db.query(
        'SELECT order_id,status,exchange_credit_amount,total_amount FROM orders WHERE source_return_id=$1',
        [ret.body.return_id]
      )
    ).rows[0]
  ).toEqual(order);
  expect(
    (await call(admin, 'get', `/admin/orders/${order.order_id}`)).body.lifecycleReviewRequired
  ).toBe(true);
  expect(
    (await db.query('SELECT status FROM returns WHERE return_id=$1', [ret.body.return_id])).rows[0]
      .status
  ).toBe('RESOLVED');
});

it('rolls back audit, stock reservation, order and catalog changes if retirement transaction fails', async () => {
  const item = await fixture(3);
  const id = await place(item.variant_id);
  await db.query('BEGIN');
  try {
    const deleted = await db.query(
      "SELECT fn_delete_lifecycle('products',$1,$2,'Rollback fixture') AS result",
      [item.product_id, admin.userId]
    );
    expect(deleted.rows[0].result.action).toBe('archived');
    expect(
      (await db.query('SELECT status FROM orders WHERE order_id=$1', [id])).rows[0].status
    ).toBe('CANCELLED');
  } finally {
    await db.query('ROLLBACK');
  }
  expect((await db.query('SELECT status FROM orders WHERE order_id=$1', [id])).rows[0].status).toBe(
    'PENDING'
  );
  expect(
    (await db.query('SELECT status FROM products WHERE product_id=$1', [item.product_id])).rows[0]
      .status
  ).toBe('ACTIVE');
  expect(
    (
      await db.query('SELECT quantity_reserved FROM inventory WHERE variant_id=$1', [
        item.variant_id,
      ])
    ).rows[0].quantity_reserved
  ).toBe(1);
  expect(
    (
      await db.query(
        "SELECT FROM data_lifecycle_audit WHERE entity_kind='products' AND entity_id=$1",
        [item.product_id]
      )
    ).rowCount
  ).toBe(0);
  await call(customer, 'post', `/orders/${id}/cancel`);
});

it('rejects missing, empty, duplicate and foreign selection on both endpoints without cart loss', async () => {
  const item = await fixture(3);
  const cart = (
    await call(customer, 'post', '/cart/items', { variantId: item.variant_id, quantity: 1 })
  ).body;
  const id = cart.items[0].cartItemId;
  const other = await login('customer2@lucid.local');
  const foreign = (
    await call(other, 'post', '/cart/items', { variantId: item.variant_id, quantity: 1 })
  ).body.items[0].cartItemId;
  for (const path of ['/checkout/preview', '/orders']) {
    for (const selection of [undefined, [], [id, id], [id, foreign]]) {
      const reply = await call(customer, 'post', path, {
        addressId: customer.addressId,
        selectedCartItemIds: selection,
      });
      expect(reply.status).toBe(selection?.includes(foreign) ? 409 : 400);
    }
  }
  expect((await call(customer, 'get', '/cart')).body.items).toEqual(cart.items);
  await call(customer, 'delete', '/cart');
  await call(other, 'delete', '/cart');
});

it('restores only the original batch, respects independent pauses and allows one concurrent winner', async () => {
  const a = await fixture(),
    b = await fixture(0, a.brand_id),
    c = await fixture(0, a.brand_id);
  await db.query("UPDATE product_variants SET status='INACTIVE' WHERE variant_id=$1", [
    b.variant_id,
  ]);
  await mutate(admin, 'products', [c.product_id]);
  await mutate(admin, 'brands', [a.brand_id]);
  const responses = await Promise.all([
    restoreBin('brands', [a.brand_id], true),
    restoreBin('brands', [a.brand_id], true),
  ]);
  expect(responses.map((r) => r.body.results[0].action).sort()).toEqual(['blocked', 'restored']);
  const rows = (
    await db.query(
      'SELECT p.status,v.status AS sku FROM products p JOIN product_variants v USING(product_id) WHERE p.brand_id=$1 ORDER BY p.product_id',
      [a.brand_id]
    )
  ).rows;
  expect(rows).toEqual([
    { status: 'ACTIVE', sku: 'ACTIVE' },
    { status: 'ACTIVE', sku: 'INACTIVE' },
    { status: 'INACTIVE', sku: 'INACTIVE' },
  ]);
  expect((await restoreBin('products', [c.product_id])).body.results[0].action).toBe('restored');
  expect(
    (await db.query('SELECT status FROM product_variants WHERE variant_id=$1', [c.variant_id]))
      .rows[0].status
  ).toBe('INACTIVE');
});

it('authorizes the recycle bin by role and reports partial purge results', async () => {
  const warehouse = await login('warehouse@lucid.local'),
    orders = await login('orders@lucid.local');
  const clean = await fixture(2),
    inFlight = await fixture(2);
  const packingOrderId = await place(inFlight.variant_id);
  for (const st of ['CONFIRMED', 'PACKING'])
    expect(
      (await call(admin, 'patch', `/admin/orders/${packingOrderId}/status`, { status: st })).status
    ).toBe(200);
  const ids = [clean.product_id, inFlight.product_id];
  await mutate(admin, 'products', ids);
  const url = '/admin/recycle-bin';
  for (const actor of [customer, orders]) expect((await call(actor, 'get', url)).status).toBe(403);
  for (const actor of [promo, warehouse]) {
    expect((await call(actor, 'get', url + '?kind=products')).status).toBe(403);
    expect((await purge(actor, 'products', ids)).status).toBe(403);
  }
  expect((await call(warehouse, 'get', url)).body.kinds).toEqual(['suppliers']);
  const list = await call(admin, 'get', url + '?kind=products&search=Lifecycle&limit=1');
  expect(list.body.data).toHaveLength(1);
  const detail = await call(admin, 'get', url + '/products/' + inFlight.product_id);
  expect(detail.body.purgeReason).toBeTruthy();
  expect(
    (await call(admin, 'post', url + '/products/purge', { ids, reason: 'No confirmation' })).status
  ).toBe(400);
  expect((await purge(admin, 'products', ids)).body.results.map((x) => x.action)).toEqual([
    'deleted',
    'blocked',
  ]);
  expect(
    (
      await call(admin, 'post', `/admin/orders/${packingOrderId}/cancel`, {
        reason: 'Cleanup fixture',
      })
    ).status
  ).toBe(200);
});

it('serializes checkout with archive without stranded reservations', async () => {
  const item = await fixture(3);
  const cart = await call(customer, 'post', '/cart/items', {
    variantId: item.variant_id,
    quantity: 1,
  });
  const [checkout, retire] = await Promise.all([
    call(customer, 'post', '/orders', {
      addressId: customer.addressId,
      selectedCartItemIds: cart.body.items.map((i) => i.cartItemId),
    }),
    mutate(admin, 'products', [item.product_id]),
  ]);
  expect(retire.body.results[0].action).toBe('archived');
  expect([201, 409]).toContain(checkout.status);
  if (checkout.status === 201)
    expect((await call(customer, 'get', '/orders/' + checkout.body.order_id)).body.status).toBe(
      'CANCELLED'
    );
  expect(
    (
      await db.query('SELECT quantity_reserved FROM inventory WHERE variant_id=$1', [
        item.variant_id,
      ])
    ).rows[0].quantity_reserved
  ).toBe(0);
  await call(customer, 'delete', '/cart');
});

it('keeps snapshots and completes shipping, COD, return and refund after brand archive', async () => {
  const item = await fixture(3);
  await db.query(
    "INSERT INTO product_images(product_id,image_url) VALUES($1,'/uploads/history.jpg')",
    [item.product_id]
  );
  const id = await place(item.variant_id);
  const path = '/admin/orders/' + id;
  const before = (await call(customer, 'get', '/orders/' + id)).body.items[0];
  expect(before.brand_name_snapshot).toBeTruthy();
  expect(before.image_url_snapshot).toBe('/uploads/history.jpg');
  for (const status of ['CONFIRMED', 'PACKING'])
    expect((await call(admin, 'patch', path + '/status', { status })).status).toBe(200);
  expect((await call(admin, 'post', path + '/issue-stock')).status).toBe(200);
  expect((await call(admin, 'patch', path + '/status', { status: 'SHIPPING' })).status).toBe(200);
  await db.query('UPDATE brands SET name=$1 WHERE brand_id=$2', [uid(), item.brand_id]);
  await db.query('DELETE FROM product_images WHERE product_id=$1', [item.product_id]);
  expect((await mutate(admin, 'brands', [item.brand_id])).body.results[0].action).toBe('archived');
  for (const [actor, url] of [
    [customer, '/orders/' + id],
    [admin, path],
  ]) {
    const detail = (await call(actor, 'get', url)).body;
    expect(detail.status).toBe('SHIPPING');
    expect(detail.items[0]).toMatchObject({ ...before, is_available: false });
  }
  expect((await purge(admin, 'products', [item.product_id])).body.results[0].action).toBe(
    'blocked'
  );
  expect((await call(admin, 'patch', path + '/status', { status: 'DELIVERED' })).status).toBe(200);
  expect((await call(admin, 'post', path + '/confirm-cod')).status).toBe(200);
  const ret = await call(customer, 'post', '/returns', {
    orderId: id,
    type: 'RETURN',
    reason: 'History test',
    items: [{ orderItemId: before.order_item_id, quantity: 1 }],
  });
  expect(ret.status).toBe(201);
  const url = '/admin/returns/' + ret.body.return_id;
  expect((await call(admin, 'post', url + '/approve')).status).toBe(200);
  const received = await call(admin, 'post', url + '/receive');
  expect(
    (
      await call(admin, 'post', url + '/inspect', {
        items: [
          {
            returnItemId: received.body.items[0].return_item_id,
            condition: 'GOOD',
            acceptedQty: 1,
            restockQty: 1,
          },
        ],
      })
    ).status
  ).toBe(200);
  expect((await call(admin, 'post', url + '/resolve')).status).toBe(200);
  expect((await call(admin, 'post', url + '/resolve')).status).toBe(409);
  expect((await call(customer, 'get', '/orders/' + id)).body.returns[0].refunds).toHaveLength(1);
});

it('distinguishes paused records from deliberate archives and never reactivates expired programs', async () => {
  const item = await fixture();
  await db.query("UPDATE products SET status='INACTIVE' WHERE product_id=$1", [item.product_id]);
  expect((await call(admin, 'get', '/admin/recycle-bin/products/' + item.product_id)).status).toBe(
    404
  );
  expect((await purge(admin, 'products', [item.product_id])).body.results[0].action).toBe(
    'blocked'
  );
  const {
    rows: [program],
  } = await db.query(
    `INSERT INTO promotions(name,type,discount_type,discount_value,start_at,end_at,status,created_by)
     VALUES($1,'VOUCHER','FIXED_AMOUNT',1000,now()-interval '2 days',now()-interval '1 day','ENDED',$2) RETURNING promotion_id`,
    [uid(), admin.userId]
  );
  await mutate(promo, 'promotions', [program.promotion_id]);
  expect((await restoreBin('promotions', [program.promotion_id])).body.results[0].action).toBe(
    'blocked'
  );
});

it('preserves archived banners, supplier permissions and outbox until confirmed purge', async () => {
  const warehouse = await login('warehouse@lucid.local');
  const url = '/uploads/' + uid() + '.jpg';
  const {
    rows: [banner],
  } = await db.query(
    'INSERT INTO hero_banners(image_url,title,width,height,sort_order) VALUES($1,$2,1600,900,1) RETURNING banner_id',
    [url, uid()]
  );
  const ids = [banner.banner_id];
  expect((await mutate(admin, 'banners', ids)).body.results[0].action).toBe('archived');
  expect(
    (await db.query('SELECT FROM storage_cleanup_jobs WHERE image_url=$1', [url])).rowCount
  ).toBe(0);
  expect((await restoreBin('banners', ids)).body.results[0].action).toBe('restored');
  await mutate(admin, 'banners', ids);
  expect((await purge(admin, 'banners', ids)).body.results[0].action).toBe('deleted');
  expect(
    (await db.query('SELECT FROM storage_cleanup_jobs WHERE image_url=$1', [url])).rowCount
  ).toBe(1);
  const supplier = await call(warehouse, 'post', '/admin/suppliers', { name: uid() });
  const sid = supplier.body.supplierId;
  expect(
    (await call(warehouse, 'delete', '/admin/suppliers/' + sid, { reason: 'Archived supplier' }))
      .body.action
  ).toBe('ARCHIVE');
  expect(
    (
      await call(warehouse, 'post', '/admin/lifecycle/suppliers/restore', {
        ids: [sid],
        reason: 'Restore supplier',
      })
    ).body.results[0].action
  ).toBe('restored');
  await mutate(warehouse, 'suppliers', [sid]);
  expect((await purge(warehouse, 'suppliers', [sid])).body.results[0].action).toBe('deleted');
});

it('handles multi-level category archive, child-first batch restore and parent-first batch purge', async () => {
  const tag = 'cat-tree-' + uid().slice(0, 8);
  const {
    rows: [root],
  } = await db.query('INSERT INTO categories(name,slug) VALUES($1,$1) RETURNING category_id', [
    tag + '-root',
  ]);
  const {
    rows: [mid],
  } = await db.query(
    'INSERT INTO categories(name,slug,parent_id) VALUES($1,$1,$2) RETURNING category_id',
    [tag + '-mid', root.category_id]
  );
  const {
    rows: [leaf],
  } = await db.query(
    'INSERT INTO categories(name,slug,parent_id) VALUES($1,$1,$2) RETURNING category_id',
    [tag + '-leaf', mid.category_id]
  );
  expect((await mutate(admin, 'categories', [root.category_id])).body.results[0].action).toBe(
    'archived'
  );
  const archived = await db.query(
    "SELECT id FROM recycle_bin WHERE kind='categories' AND id=ANY($1::bigint[])",
    [[root.category_id, mid.category_id, leaf.category_id]]
  );
  expect(archived.rowCount).toBe(3);

  // Batch restore in reverse (child-first) order must sort parents first and restore all 3
  const restored = await restoreBin(
    'categories',
    [leaf.category_id, mid.category_id, root.category_id],
    false
  );
  expect(restored.status).toBe(200);
  expect(restored.body.results.map((r) => r.action)).toEqual(['restored', 'restored', 'restored']);

  // Re-archive root, then batch purge in parent-first order must sort children first and purge all 3
  expect((await mutate(admin, 'categories', [root.category_id])).body.results[0].action).toBe(
    'archived'
  );
  const purged = await purge(admin, 'categories', [
    root.category_id,
    mid.category_id,
    leaf.category_id,
  ]);
  expect(purged.status).toBe(200);
  expect(purged.body.results.map((r) => r.action)).toEqual(['deleted', 'deleted', 'deleted']);
  expect(
    (
      await db.query('SELECT 1 FROM categories WHERE category_id=ANY($1::bigint[])', [
        [root.category_id, mid.category_id, leaf.category_id],
      ])
    ).rowCount
  ).toBe(0);
});

it('blocks mutating archived ENDED promotions and blocks restoring EXPIRED vouchers', async () => {
  const {
    rows: [ended],
  } = await db.query(
    `INSERT INTO promotions(name,type,discount_type,discount_value,start_at,end_at,status,created_by)
     VALUES($1,'VOUCHER','FIXED_AMOUNT',1000,now()-interval '2 days',now()-interval '1 day','ENDED',$2) RETURNING promotion_id`,
    [uid(), admin.userId]
  );
  const {
    rows: [activePromo],
  } = await db.query(
    `INSERT INTO promotions(name,type,discount_type,discount_value,start_at,end_at,status,created_by)
     VALUES($1,'VOUCHER','FIXED_AMOUNT',1000,now()-interval '1 day',now()+interval '2 days','ACTIVE',$2) RETURNING promotion_id`,
    [uid(), admin.userId]
  );
  const {
    rows: [expVoucher],
  } = await db.query(
    `INSERT INTO vouchers(promotion_id,code,status) VALUES($1,$2,'EXPIRED') RETURNING voucher_id`,
    [activePromo.promotion_id, ('EXP' + uid().replaceAll('-', '')).slice(0, 20).toUpperCase()]
  );
  expect((await mutate(promo, 'promotions', [ended.promotion_id])).body.results[0].action).toBe(
    'archived'
  );
  await expect(
    db.query("UPDATE promotions SET name='Tampered', status='PAUSED' WHERE promotion_id=$1", [
      ended.promotion_id,
    ])
  ).rejects.toThrow(/Bản ghi đã lưu trữ/);
  expect((await mutate(promo, 'vouchers', [expVoucher.voucher_id])).body.results[0].action).toBe(
    'archived'
  );
  const restoreVoucher = await restoreBin('vouchers', [expVoucher.voucher_id]);
  expect(restoreVoucher.body.results[0].action).toBe('blocked');
});

it('protects historical order image_url_snapshot from R2 cleanup after gallery removal', async () => {
  const prevEnv = {};
  const nextEnv = {
    R2_ACCOUNT_ID: 'c'.repeat(32),
    R2_ENDPOINT: `https://${'c'.repeat(32)}.r2.cloudflarestorage.com`,
    R2_BUCKET_NAME: 'lucid-staging-history-sim',
    R2_ACCESS_KEY_ID: 'sim-access-key',
    R2_SECRET_ACCESS_KEY: 'replace_with_sim_secret_key',
    R2_PUBLIC_BASE_URL: 'https://r2-history.example.test',
    R2_OBJECT_PREFIX: 'staging/v120-history',
  };
  for (const [k, v] of Object.entries(nextEnv)) {
    prevEnv[k] = process.env[k];
    process.env[k] = v;
  }
  const sendSpy = vi.spyOn(S3Client.prototype, 'send').mockResolvedValue({});
  try {
    const cfg = getR2Config(process.env);
    const item = await fixture(3);
    const obj = prepareR2Object(
      item.product_id,
      { buffer: Buffer.from('hist-' + uid()), detected: { ext: '.webp', mime: 'image/webp' } },
      cfg
    );
    await db.query(
      'INSERT INTO product_images(product_id,image_url,is_primary) VALUES($1,$2,true)',
      [item.product_id, obj.url]
    );
    const orderId = await place(item.variant_id);
    const snap = (
      await db.query('SELECT image_url_snapshot FROM order_items WHERE order_id=$1', [orderId])
    ).rows[0];
    expect(snap.image_url_snapshot).toBe(obj.url);
    await db.query('DELETE FROM product_images WHERE product_id=$1', [item.product_id]);
    await queueR2Cleanup(db, obj.url, 0);
    const cleanup = await runR2Cleanup({ limit: 5, imageUrl: obj.url });
    expect(cleanup).toEqual({ deleted: 0, referenced: 1, failed: 0 });
    expect(sendSpy).not.toHaveBeenCalled();
    await call(customer, 'post', `/orders/${orderId}/cancel`);
  } finally {
    sendSpy.mockRestore();
    await db.query(
      "DELETE FROM storage_cleanup_jobs WHERE image_url LIKE 'https://r2-history.example.test/%'"
    );
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

it('locks an account with existing orders and preserves its transaction history', async () => {
  const item = await fixture(3);
  const orderId = await place(item.variant_id);
  // The fixture customer has already participated in multiple transactions.
  const result = await mutate(admin, 'users', [customer.userId]);
  expect(result.status).toBe(200);
  expect(result.body.results[0].action).toBe('archived');
  expect(
    (await db.query('SELECT status FROM users WHERE user_id=$1', [customer.userId])).rows[0].status
  ).toBe('LOCKED');
  expect(
    (await db.query('SELECT user_id FROM orders WHERE order_id=$1', [orderId])).rows[0].user_id
  ).toBe(customer.userId);
  expect((await call(customer, 'get', '/orders')).status).toBeGreaterThanOrEqual(400);
});

it('hides archived category immediately with no-store headers and cascades 1-click purge with warehouse snapshots preserved', async () => {
  const item = await fixture(5);
  const receiptRow = (
    await db.query('SELECT receipt_id FROM stock_receipt_items WHERE variant_id=$1 LIMIT 1', [
      item.variant_id,
    ])
  ).rows[0];

  // Archive product first (batch A), then archive category (batch B) — matching real admin flow
  expect((await mutate(admin, 'products', [item.product_id])).body.results[0].action).toBe(
    'archived'
  );
  expect((await mutate(admin, 'categories', [item.category_id])).body.results[0].action).toBe(
    'archived'
  );

  // Public categories endpoint must immediately exclude archived category and disable stale caching
  const pubCats = await request(app).get('/api/v1/categories');
  expect(pubCats.status).toBe(200);
  expect(pubCats.headers['cache-control']).toBe('no-store');
  expect(pubCats.body.data.some((c) => c.categoryId === item.category_id)).toBe(false);

  // Category detail in recycle bin must report purgeable (purgeReason = null) with full impact preview
  const detail = await call(admin, 'get', '/admin/recycle-bin/categories/' + item.category_id);
  expect(detail.status).toBe(200);
  expect(detail.body.purgeReason).toBeNull();
  expect(detail.body.purgeImpact).toMatchObject({
    products: 1,
    variants: 1,
    stockOnHandToWriteOff: 5,
    historicalReceiptsPreserved: 1,
  });

  // 1-click purge on category cascades cleanly to product & stocked SKU
  const purged = await purge(admin, 'categories', [item.category_id]);
  expect(purged.status).toBe(200);
  expect(purged.body.results[0].action).toBe('deleted');
  expect(
    (await db.query('SELECT 1 FROM categories WHERE category_id=$1', [item.category_id])).rowCount
  ).toBe(0);
  expect(
    (await db.query('SELECT 1 FROM products WHERE product_id=$1', [item.product_id])).rowCount
  ).toBe(0);
  expect(
    (await db.query('SELECT 1 FROM product_variants WHERE variant_id=$1', [item.variant_id]))
      .rowCount
  ).toBe(0);

  // Audited LIFECYCLE_PURGE stock write-off balances ledger to 0 and keeps snapshots
  const writeOff = await db.query(
    `SELECT movement_type, delta_on_hand, balance_on_hand_after, sku_snapshot, product_name_snapshot
     FROM stock_movements WHERE source_type='LIFECYCLE' AND sku_snapshot IS NOT NULL ORDER BY movement_id DESC LIMIT 1`
  );
  expect(writeOff.rows[0]).toMatchObject({
    movement_type: 'LIFECYCLE_PURGE',
    delta_on_hand: -5,
    balance_on_hand_after: 0,
  });

  // Posted stock receipt detail remains 100% readable via snapshots
  const receiptDetail = await call(admin, 'get', '/admin/stock-receipts/' + receiptRow.receipt_id);
  expect(receiptDetail.status).toBe(200);
  expect(receiptDetail.body.items).toHaveLength(1);
  expect(receiptDetail.body.items[0].sku).toBeTruthy();
  expect(receiptDetail.body.items[0].productName).toBeTruthy();
});

it('preserves completed order history and best-seller reports after permanently deleting brand, product and SKU', async () => {
  // Register fresh customer because previous test locked the shared customer
  const reg = await request(app)
    .post('/api/v1/auth/register')
    .send({
      email: uid() + '@lucid.test',
      fullName: 'Completed Purge Test',
      password: process.env.SEED_DEMO_PASSWORD,
    });
  expect(reg.status).toBe(201);
  const {
    rows: [addr],
  } = await db.query(
    `INSERT INTO addresses(user_id,recipient_name,phone,province,district,ward,street_address)
     VALUES($1,'Fixture','0900000001','HN','BD','NX','100 Kim Ma') RETURNING address_id`,
    [reg.body.userId]
  );
  const buyer = { ...reg.body, addressId: addr.address_id };
  const item = await fixture(4);
  await db.query(
    "INSERT INTO product_images(product_id,image_url) VALUES($1,'/uploads/completed-snap.jpg')",
    [item.product_id]
  );

  const cart = await call(buyer, 'post', '/cart/items', {
    variantId: item.variant_id,
    quantity: 1,
  });
  const created = await call(buyer, 'post', '/orders', {
    addressId: buyer.addressId,
    selectedCartItemIds: cart.body.items.map((i) => i.cartItemId),
  }).set('Idempotency-Key', uid());
  expect(created.status).toBe(201);
  const oid = created.body.order_id;
  for (const st of ['CONFIRMED', 'PACKING'])
    expect((await call(admin, 'patch', `/admin/orders/${oid}/status`, { status: st })).status).toBe(
      200
    );
  expect((await call(admin, 'post', `/admin/orders/${oid}/issue-stock`)).status).toBe(200);
  for (const st of ['SHIPPING', 'DELIVERED'])
    expect((await call(admin, 'patch', `/admin/orders/${oid}/status`, { status: st })).status).toBe(
      200
    );
  expect((await call(admin, 'post', `/admin/orders/${oid}/confirm-cod`)).status).toBe(200);

  // Archive and 1-click permanently delete the brand (cascading product + SKU)
  expect((await mutate(admin, 'brands', [item.brand_id])).body.results[0].action).toBe('archived');
  expect((await purge(admin, 'brands', [item.brand_id])).body.results[0].action).toBe('deleted');

  // Both customer and admin still read full order details with snapshots intact
  for (const [actor, url] of [
    [buyer, `/orders/${oid}`],
    [admin, `/admin/orders/${oid}`],
  ]) {
    const res = await call(actor, 'get', url);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('COMPLETED');
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({
      variant_id: null,
      is_available: false,
      image_url_snapshot: '/uploads/completed-snap.jpg',
    });
    expect(res.body.items[0].brand_name_snapshot).toBeTruthy();
    expect(res.body.items[0].sku_snapshot).toBeTruthy();
  }

  // Best-sellers view preserves sold SKU via snapshot
  const best = await db.query(
    'SELECT product_name, sku, net_sold_qty FROM vw_best_selling_products WHERE variant_id IS NULL'
  );
  expect(best.rowCount).toBeGreaterThanOrEqual(1);
});

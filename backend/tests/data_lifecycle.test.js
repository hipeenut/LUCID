import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { closePool } from '../src/config/db.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';
import { testOwnerClient } from './support/testDb.js';

const app = createApp();
let db;
let admin;
let promo;
let customer;

const uid = () => crypto.randomUUID();
const call = (user, method, path, body = {}) =>
  request(app)[method]('/api/v1' + path).auth(user.accessToken, { type: 'bearer' }).send(body);
const mutate = (user, kind, ids) => call(user, 'post', '/admin/lifecycle/' + kind + '/delete',
  { ids, reason: 'Lifecycle integration test' });

async function login(email) {
  const response = await request(app).post('/api/v1/auth/login')
    .send({ email, password: process.env.SEED_DEMO_PASSWORD });
  expect(response.status).toBe(200);
  return response.body;
}

async function fixture(stock = 0, brandId = null, parentId = null) {
  const name = 'lifecycle-' + uid();
  const brand = brandId ? { brand_id: brandId } : (await db.query(
    'INSERT INTO brands(name,slug) VALUES($1,$1) RETURNING brand_id', [name])).rows[0];
  const category = (await db.query(
    'INSERT INTO categories(name,slug,parent_id) VALUES($1,$1,$2) RETURNING category_id', [name,parentId])).rows[0];
  const product = (await db.query(
    'INSERT INTO products(name,slug,category_id,brand_id) VALUES($1,$1,$2,$3) RETURNING product_id',
    [name,category.category_id,brand.brand_id])).rows[0];
  const variant = (await db.query(
    `INSERT INTO product_variants(product_id,sku,color_id,size_id,selling_price)
     SELECT $1,upper($2),(SELECT min(color_id) FROM colors WHERE status='ACTIVE'),
       (SELECT min(size_id) FROM sizes WHERE status='ACTIVE'),500000 RETURNING variant_id,color_id,size_id`,
    [product.product_id,name])).rows[0];
  await db.query('INSERT INTO inventory(variant_id) VALUES($1)', [variant.variant_id]);
  if (stock > 0) {
    const receipt = (await db.query(
      'INSERT INTO stock_receipts(receipt_code,supplier_id,created_by) SELECT $1,min(supplier_id),$2 FROM suppliers RETURNING receipt_id',
      [uid(),admin.userId])).rows[0];
    await db.query('INSERT INTO stock_receipt_items(receipt_id,variant_id,quantity,unit_cost) VALUES($1,$2,$3,100000)',
      [receipt.receipt_id,variant.variant_id,stock]);
    await db.query('CALL sp_receive_stock($1,$2)', [receipt.receipt_id,admin.userId]);
  }
  return { ...brand,...category,...product,...variant };
}

async function place(variantId, voucherCode) {
  const added = await call(customer,'post','/cart/items',{ variantId,quantity: 1 });
  expect(added.status,JSON.stringify(added.body)).toBe(200);
  const result = await call(customer,'post','/orders',{ addressId: customer.addressId, voucherCode }).set('Idempotency-Key',uid());
  expect(result.status,JSON.stringify(result.body)).toBe(201);
  return result.body.order_id;
}

beforeAll(async () => {
  await runMigrations({ target:'test' });
  await runSeed({ target:'test' });
  db = testOwnerClient();
  await db.connect();
  admin = await login('admin@lucid.local');
  promo = await login('promo@lucid.local');
  const registered = await request(app).post('/api/v1/auth/register')
    .send({ email:uid()+'@lucid.test', fullName:'Lifecycle Test',password:process.env.SEED_DEMO_PASSWORD });
  expect(registered.status).toBe(201);
  const { rows:[address] } = await db.query(
    `INSERT INTO addresses(user_id,recipient_name,phone,province,district,ward,street_address)
    VALUES($1,'Fixture','0900000000','Fixture','Fixture','Fixture','Fixture') RETURNING address_id`,[registered.body.userId]);
  customer = { ...registered.body,addressId:address.address_id };
});

afterAll(async () => {
  if (db) await db.end();
  await closePool();
});

it('previews and hard-deletes a brand with a clean product and SKU, recording actor and reason', async () => {
  const item = await fixture();
  const preview = await call(admin,'post','/admin/lifecycle/brands/preview',{ ids:[item.brand_id] });
  expect(preview.status).toBe(200);
  expect(preview.body).toMatchObject({ products:1,variants:1,onHand:0 });
  const result = await mutate(admin,'brands',[item.brand_id]);
  expect(result.status,JSON.stringify(result.body)).toBe(200);
  expect(result.body.results).toMatchObject([{ id:item.brand_id,action:'deleted' }]);
  expect((await db.query('SELECT FROM product_variants WHERE variant_id=$1',[item.variant_id])).rowCount).toBe(0);
  expect((await db.query('SELECT actor_id,reason FROM data_lifecycle_audit WHERE entity_kind=\'brands\' AND entity_id=$1',[item.brand_id])).rows)
    .toEqual([{ actor_id:admin.userId,reason:'Lifecycle integration test' }]);
});

it('archives stocked descendants and rejects restoring a product with an inactive parent', async () => {
  const parent = await fixture();
  const child = await fixture(3,parent.brand_id,parent.category_id);
  const result = await mutate(admin,'categories',[parent.category_id]);
  expect(result.status,JSON.stringify(result.body)).toBe(200);
  expect(result.body.results).toMatchObject([{ id:parent.category_id,action:'archived' }]);
  expect((await db.query('SELECT status FROM products WHERE product_id=$1',[child.product_id])).rows[0].status).toBe('INACTIVE');
  expect((await db.query('SELECT quantity_on_hand FROM inventory WHERE variant_id=$1',[child.variant_id])).rows[0].quantity_on_hand).toBe(3);
  const restore = await call(admin,'post','/admin/lifecycle/products/restore',{ ids:[child.product_id],reason:'Fixture restore' });
  expect(restore.status).toBe(409);
});

it('retires a pending order in one transaction, releases reservation and preserves unpurchased cart and wishlist', async () => {
  const item = await fixture(5);
  const orderId = await place(item.variant_id);
  expect((await call(customer,'post','/cart/items',{variantId:item.variant_id,quantity:1})).status).toBe(200);
  expect((await call(customer,'post','/wishlists',{productId:item.product_id})).status).toBe(201);
  const result = await mutate(admin,'products',[item.product_id]);
  expect(result.status,JSON.stringify(result.body)).toBe(200);
  expect(result.body.results).toMatchObject([{ action:'archived' }]);
  const effects = await db.query(
    `SELECT o.status,o.cancel_reason,i.quantity_reserved,i.quantity_on_hand,p.status AS payment
      FROM orders o JOIN payments p USING(order_id) CROSS JOIN inventory i
      WHERE o.order_id=$1 AND i.variant_id=$2`,[orderId,item.variant_id]);
  expect(effects.rows[0]).toEqual({status:'CANCELLED',cancel_reason:'Lifecycle integration test',quantity_reserved:0,quantity_on_hand:5,payment:'CANCELLED'});
  expect((await db.query('SELECT FROM cart_items WHERE variant_id=$1',[item.variant_id])).rowCount).toBe(1);
  expect((await db.query('SELECT FROM wishlists WHERE product_id=$1',[item.product_id])).rowCount).toBe(1);
  expect((await call(customer,'post','/orders',{addressId:customer.addressId}).set('Idempotency-Key',uid())).status).toBe(409);
  expect((await call(customer,'delete','/cart')).status).toBe(204);
  expect((await mutate(admin,'products',[item.product_id])).status).toBe(200);
  expect((await db.query("SELECT FROM stock_movements WHERE order_id=$1 AND movement_type='ORDER_RELEASE'",[orderId])).rowCount).toBe(1);
});

it('leaves PACKING orders and inventory intact and flags the order for staff review when status is changed', async () => {
  const item = await fixture(2);
  const orderId = await place(item.variant_id);
  for (const status of ['CONFIRMED','PACKING']) {
    expect((await call(admin,'patch','/admin/orders/'+orderId+'/status',{status})).status).toBe(200);
  }
  const updated = await call(admin,'patch','/admin/products/'+item.product_id,{status:'INACTIVE'});
  expect(updated.status,JSON.stringify(updated.body)).toBe(200);
  const order = await call(admin,'get','/admin/orders/'+orderId);
  expect(order.body).toMatchObject({status:'PACKING',lifecycleReviewRequired:true});
  expect((await db.query('SELECT quantity_reserved FROM inventory WHERE variant_id=$1',[item.variant_id])).rows[0].quantity_reserved).toBe(1);
});

it('rejects unauthorized deletes and permits promotion staff to delete unused draft promotions', async () => {
  const item = await fixture();
  expect((await mutate(customer,'brands',[item.brand_id])).status).toBe(403);
  expect((await mutate(promo,'brands',[item.brand_id])).status).toBe(403);
  const { rows:[draft] } = await db.query(
    `INSERT INTO promotions(name,type,discount_type,discount_value,start_at,end_at,status,created_by)
     VALUES($1,'VOUCHER','FIXED_AMOUNT',1000,now(),now()+interval '1 day','DRAFT',$2) RETURNING promotion_id`,
    [uid(),admin.userId]);
  const result = await mutate(promo,'promotions',[draft.promotion_id]);
  expect(result.status,JSON.stringify(result.body)).toBe(200);
  expect(result.body.results[0].action).toBe('deleted');
});

it('handles a mixed batch and concurrent removal of an unused brand without orphaning records', async () => {
  const { rows: [brand] } = await db.query('INSERT INTO brands(name,slug) VALUES($1,$1) RETURNING brand_id', [uid()]);
  const [first, second] = await Promise.all([
    mutate(admin, 'brands', [brand.brand_id, '9223372036854775807']),
    mutate(admin, 'brands', [brand.brand_id]),
  ]);
  expect(first.status).toBe(200);
  expect(second.status).toBe(200);
  const outcomes = [...first.body.results, ...second.body.results];
  expect(outcomes.filter(r => r.action === 'deleted')).toHaveLength(1);
  expect(outcomes.filter(r => r.action === 'blocked')).toHaveLength(2);
  expect((await db.query('SELECT 1 FROM brands WHERE brand_id=$1', [brand.brand_id])).rowCount).toBe(0);
});

it('archives a referenced color and size, blocks purchase and allows controlled restoration', async () => {
  const item = await fixture(2);
  const { rows: [color] } = await db.query('INSERT INTO colors(name) VALUES($1) RETURNING color_id', [uid()]);
  const { rows: [size] } = await db.query("INSERT INTO sizes(size_type,size_code) VALUES('CLOTHING',$1) RETURNING size_id", [uid().slice(0, 18)]);
  await db.query('UPDATE product_variants SET color_id=$1,size_id=$2 WHERE variant_id=$3', [color.color_id, size.size_id, item.variant_id]);
  for (const [kind, id] of [['colors', color.color_id], ['sizes', size.size_id]]) {
    const result = await mutate(admin, kind, [id]);
    expect(result.status).toBe(200);
    expect(result.body.results[0].action).toBe('archived');
  }
  const unavailable = await call(customer, 'post', '/cart/items', { variantId: item.variant_id, quantity: 1 });
  expect(unavailable.status).toBe(404);
  expect(unavailable.body.code).toBe('VARIANT_NOT_AVAILABLE');
  for (const [kind, id] of [['colors', color.color_id], ['sizes', size.size_id], ['variants', item.variant_id]]) {
    const result = await call(admin, 'post', `/admin/lifecycle/${kind}/restore`, { ids: [id], reason: 'Restore fixture' });
    expect(result.status).toBe(200);
    expect(result.body.results[0].action).toBe('restored');
  }
  expect((await call(customer, 'post', '/cart/items', { variantId: item.variant_id, quantity: 1 })).status).toBe(200);
  await call(customer, 'delete', '/cart');
});

it('cancels a confirmed multi-line order as a whole and releases every reserved SKU', async () => {
  const first = await fixture(5);
  const second = await fixture(5);
  expect((await call(customer, 'post', '/cart/items', { variantId: second.variant_id, quantity: 2 })).status).toBe(200);
  const orderId = await place(first.variant_id);
  expect((await call(admin, 'patch', `/admin/orders/${orderId}/status`, { status: 'CONFIRMED' })).status).toBe(200);
  const result = await mutate(admin, 'products', [first.product_id]);
  expect(result.status).toBe(200);
  expect((await db.query('SELECT status FROM orders WHERE order_id=$1', [orderId])).rows[0].status).toBe('CANCELLED');
  const inventory = await db.query('SELECT quantity_on_hand,quantity_reserved FROM inventory WHERE variant_id=ANY($1::bigint[])', [[first.variant_id, second.variant_id]]);
  expect(inventory.rows).toEqual([{ quantity_on_hand: 5, quantity_reserved: 0 }, { quantity_on_hand: 5, quantity_reserved: 0 }]);
  expect((await db.query('SELECT count(*)::int AS count FROM order_items WHERE order_id=$1', [orderId])).rows[0].count).toBe(2);
});

it('preserves shipping and delivered order history when the product is retired', async () => {
  const item = await fixture(5);
  const orderId = await place(item.variant_id);
  for (const status of ['CONFIRMED', 'PACKING']) {
    expect((await call(admin, 'patch', `/admin/orders/${orderId}/status`, { status })).status).toBe(200);
  }
  expect((await call(admin, 'post', `/admin/orders/${orderId}/issue-stock`)).status).toBe(200);
  expect((await call(admin, 'patch', `/admin/orders/${orderId}/status`, { status: 'SHIPPING' })).status).toBe(200);
  expect((await mutate(admin, 'products', [item.product_id])).body.results[0].action).toBe('archived');
  expect((await db.query('SELECT status FROM orders WHERE order_id=$1', [orderId])).rows[0].status).toBe('SHIPPING');
  expect((await call(admin, 'patch', `/admin/orders/${orderId}/status`, { status: 'DELIVERED' })).status).toBe(200);
  expect((await mutate(admin, 'products', [item.product_id])).body.results[0].action).toBe('archived');
  expect((await db.query('SELECT status FROM orders WHERE order_id=$1', [orderId])).rows[0].status).toBe('DELIVERED');
  expect((await db.query('SELECT quantity_on_hand,quantity_reserved FROM inventory WHERE variant_id=$1', [item.variant_id])).rows[0]).toEqual({ quantity_on_hand: 4, quantity_reserved: 0 });
});

it('releases Flash Sale and voucher quota on retirement, preserving historical identities and recommendations', async () => {
  const item = await fixture(5);
  await db.query('INSERT INTO recommended_products(slot,product_id,updated_by) VALUES(15,$1,$2) ON CONFLICT(slot) DO UPDATE SET product_id=EXCLUDED.product_id', [item.product_id, admin.userId]);
  const { rows: [flash] } = await db.query(`INSERT INTO flash_sales(product_id,title,discount_percent,quantity_limit,start_at,end_at,created_by)
    VALUES($1,'Lifecycle Flash',10,5,now()-interval '1 day',now()+interval '1 day',$2) RETURNING flash_sale_id`, [item.product_id, admin.userId]);
  const { rows: [promotion] } = await db.query(`INSERT INTO promotions(name,type,discount_type,discount_value,start_at,end_at,status,created_by)
    VALUES($1,'VOUCHER','FIXED_AMOUNT',1000,now()-interval '1 day',now()+interval '1 day','ACTIVE',$2) RETURNING promotion_id`, [uid(), admin.userId]);
  const code = ('V' + uid().replaceAll('-', '')).toUpperCase();
  const { rows: [voucher] } = await db.query('INSERT INTO vouchers(promotion_id,code,usage_limit) VALUES($1,$2,5) RETURNING voucher_id', [promotion.promotion_id, code]);
  const orderId = await place(item.variant_id, code);
  expect((await db.query('SELECT quantity_used FROM flash_sales WHERE flash_sale_id=$1', [flash.flash_sale_id])).rows[0].quantity_used).toBe(1);
  expect((await db.query('SELECT usage_count FROM vouchers WHERE voucher_id=$1', [voucher.voucher_id])).rows[0].usage_count).toBe(1);
  expect((await mutate(admin, 'products', [item.product_id])).status).toBe(200);
  expect((await db.query('SELECT status,quantity_used FROM flash_sales WHERE flash_sale_id=$1', [flash.flash_sale_id])).rows[0]).toEqual({ status: 'PAUSED', quantity_used: 0 });
  expect((await db.query('SELECT usage_count FROM vouchers WHERE voucher_id=$1', [voucher.voucher_id])).rows[0].usage_count).toBe(0);
  expect((await db.query('SELECT FROM recommended_products WHERE product_id=$1', [item.product_id])).rowCount).toBe(0);
  expect((await mutate(promo, 'flash-sales', [flash.flash_sale_id])).body.results[0].action).toBe('archived');
  expect((await mutate(promo, 'vouchers', [voucher.voucher_id])).body.results[0].action).toBe('archived');
  expect((await mutate(promo, 'promotions', [promotion.promotion_id])).body.results[0].action).toBe('archived');
  expect((await db.query('SELECT flash_sale_id FROM order_items WHERE order_id=$1 AND variant_id=$2', [orderId, item.variant_id])).rows[0].flash_sale_id).toBe(flash.flash_sale_id);
  expect((await db.query('SELECT status FROM promotion_usages WHERE order_id=$1 AND voucher_id=$2', [orderId, voucher.voucher_id])).rowCount).toBe(1);
});

it('deletes a draft voucher and pauses a gift promotion when its gift SKU is retired', async () => {
  const buyer = await fixture(3);
  const gift = await fixture(3);
  const { rows: [draft] } = await db.query(`INSERT INTO promotions(name,type,discount_type,discount_value,start_at,end_at,status,created_by)
    VALUES($1,'VOUCHER','FIXED_AMOUNT',1000,now(),now()+interval '1 day','DRAFT',$2) RETURNING promotion_id`, [uid(), admin.userId]);
  const { rows: [voucher] } = await db.query('INSERT INTO vouchers(promotion_id,code) VALUES($1,$2) RETURNING voucher_id', [draft.promotion_id, uid().toUpperCase()]);
  expect((await mutate(promo, 'vouchers', [voucher.voucher_id])).body.results[0].action).toBe('deleted');
  const { rows: [promoGift] } = await db.query(`INSERT INTO promotions(name,type,discount_type,start_at,end_at,status,created_by)
    VALUES($1,'BUY_X_GET_Y','GIFT',now()-interval '1 day',now()+interval '1 day','ACTIVE',$2) RETURNING promotion_id`, [uid(), admin.userId]);
  await db.query('INSERT INTO promotion_gifts(promotion_id,buy_variant_id,gift_variant_id,buy_qty,gift_qty) VALUES($1,$2,$3,1,1)', [promoGift.promotion_id, buyer.variant_id, gift.variant_id]);
  expect((await mutate(admin, 'variants', [gift.variant_id])).body.results[0].action).toBe('archived');
  expect((await db.query('SELECT status FROM promotions WHERE promotion_id=$1', [promoGift.promotion_id])).rows[0].status).toBe('PAUSED');
  expect((await db.query('SELECT FROM promotion_gifts WHERE promotion_id=$1', [promoGift.promotion_id])).rowCount).toBe(1);
});

it('moderates a review with its history and reason retained', async () => {
  const item = await fixture(3);
  const orderId = await place(item.variant_id);
  for (const status of ['CONFIRMED', 'PACKING']) {
    expect((await call(admin, 'patch', `/admin/orders/${orderId}/status`, { status })).status).toBe(200);
  }
  expect((await call(admin, 'post', `/admin/orders/${orderId}/issue-stock`)).status).toBe(200);
  for (const status of ['SHIPPING', 'DELIVERED']) {
    expect((await call(admin, 'patch', `/admin/orders/${orderId}/status`, { status })).status).toBe(200);
  }
  expect((await call(admin, 'post', `/admin/orders/${orderId}/confirm-cod`)).status).toBe(200);
  const { rows: [orderItem] } = await db.query('SELECT order_item_id FROM order_items WHERE order_id=$1 AND variant_id=$2', [orderId, item.variant_id]);
  const reviewed = await call(customer, 'post', '/reviews', { orderItemId: orderItem.order_item_id, rating: 5, content: 'Fixture review' });
  expect(reviewed.status).toBe(201);
  const { rows: [review] } = await db.query('SELECT review_id FROM reviews WHERE order_item_id=$1', [orderItem.order_item_id]);
  expect((await mutate(admin, 'reviews', [review.review_id])).body.results[0].action).toBe('archived');
  expect((await db.query('SELECT status,hidden_reason,moderated_by FROM reviews WHERE review_id=$1', [review.review_id])).rows[0]).toEqual({ status: 'HIDDEN', hidden_reason: 'Lifecycle integration test', moderated_by: admin.userId });
});

it('leaves replacement and return history for staff reconciliation when the replacement SKU is retired', async () => {
  const oldItem = await fixture(3);
  const replacement = await fixture(3);
  const id = await place(oldItem.variant_id);
  for (const status of ['CONFIRMED', 'PACKING']) expect((await call(admin, 'patch', `/admin/orders/${id}/status`, { status })).status).toBe(200);
  expect((await call(admin, 'post', `/admin/orders/${id}/issue-stock`)).status).toBe(200);
  for (const status of ['SHIPPING', 'DELIVERED']) expect((await call(admin, 'patch', `/admin/orders/${id}/status`, { status })).status).toBe(200);
  expect((await call(admin, 'post', `/admin/orders/${id}/confirm-cod`)).status).toBe(200);
  const { rows: [line] } = await db.query('SELECT order_item_id FROM order_items WHERE order_id=$1 AND variant_id=$2', [id, oldItem.variant_id]);
  const ret = await call(customer, 'post', '/returns', { orderId: id, type: 'EXCHANGE', reason: 'Lifecycle exchange fixture', items: [{ orderItemId: line.order_item_id, quantity: 1, exchangeVariantId: replacement.variant_id }] });
  expect(ret.status).toBe(201);
  const path = `/admin/returns/${ret.body.return_id}`;
  expect((await call(admin, 'post', `${path}/approve`)).status).toBe(200);
  const received = await call(admin, 'post', `${path}/receive`);
  expect(received.status).toBe(200);
  expect((await call(admin, 'post', `${path}/inspect`, { items: [{ returnItemId: received.body.items[0].return_item_id, condition: 'GOOD', acceptedQty: 1, restockQty: 1 }] })).status).toBe(200);
  expect((await call(admin, 'post', `${path}/resolve`)).status).toBe(200);
  const { rows: [order] } = await db.query('SELECT order_id,status,exchange_credit_amount,total_amount FROM orders WHERE source_return_id=$1', [ret.body.return_id]);
  expect(order.status).toBe('PENDING');
  expect((await mutate(admin, 'products', [replacement.product_id])).body.results[0].action).toBe('archived');
  expect((await db.query('SELECT order_id,status,exchange_credit_amount,total_amount FROM orders WHERE source_return_id=$1', [ret.body.return_id])).rows[0]).toEqual(order);
  expect((await call(admin, 'get', `/admin/orders/${order.order_id}`)).body.lifecycleReviewRequired).toBe(true);
  expect((await db.query('SELECT status FROM returns WHERE return_id=$1', [ret.body.return_id])).rows[0].status).toBe('RESOLVED');
});

it('rolls back audit, stock reservation, order and catalog changes if retirement transaction fails', async () => {
  const item = await fixture(3);
  const id = await place(item.variant_id);
  await db.query('BEGIN');
  try {
    const deleted = await db.query("SELECT fn_delete_lifecycle('products',$1,$2,'Rollback fixture') AS result", [item.product_id, admin.userId]);
    expect(deleted.rows[0].result.action).toBe('archived');
    expect((await db.query('SELECT status FROM orders WHERE order_id=$1', [id])).rows[0].status).toBe('CANCELLED');
  } finally {
    await db.query('ROLLBACK');
  }
  expect((await db.query('SELECT status FROM orders WHERE order_id=$1', [id])).rows[0].status).toBe('PENDING');
  expect((await db.query('SELECT status FROM products WHERE product_id=$1', [item.product_id])).rows[0].status).toBe('ACTIVE');
  expect((await db.query('SELECT quantity_reserved FROM inventory WHERE variant_id=$1', [item.variant_id])).rows[0].quantity_reserved).toBe(1);
  expect((await db.query("SELECT FROM data_lifecycle_audit WHERE entity_kind='products' AND entity_id=$1", [item.product_id])).rowCount).toBe(0);
  await call(customer, 'post', `/orders/${id}/cancel`);
});

it('locks an account with existing orders and preserves its transaction history', async () => {
  const item = await fixture(3);
  const orderId = await place(item.variant_id);
  // The fixture customer has already participated in multiple transactions.
  const result = await mutate(admin, 'users', [customer.userId]);
  expect(result.status).toBe(200);
  expect(result.body.results[0].action).toBe('archived');
  expect((await db.query('SELECT status FROM users WHERE user_id=$1', [customer.userId])).rows[0].status).toBe('LOCKED');
  expect((await db.query('SELECT user_id FROM orders WHERE order_id=$1', [orderId])).rows[0].user_id).toBe(customer.userId);
  expect((await call(customer, 'get', '/orders')).status).toBeGreaterThanOrEqual(400);
});

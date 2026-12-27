import { fixtureSelection } from './support/cartSelection.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/config/db.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';
import { testOwnerClient } from './support/testDb.js';

const app = createApp();
const tokens = {};
const stamp = Date.now();
let historicalVariant;
let usedPromotionId;
const fixturePromotions = [];
const call = (role, method, path, body) => {
  const req = request(app);
  return req[method]('/api/v1' + path)
    .set('Authorization', `Bearer ${tokens[role]}`)
    .send(body);
};
beforeAll(async () => {
  await runMigrations({ target: 'test' });
  await runSeed({ target: 'test' });
  for (const role of ['admin', 'warehouse', 'orders', 'promo']) {
    const r = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: `${role}@lucid.local`, password: process.env.SEED_DEMO_PASSWORD });
    expect(r.status).toBe(200);
    tokens[role] = r.body.accessToken;
  }
  const shopper = await request(app)
    .post('/api/v1/auth/register')
    .send({
      email: `history-audit-${stamp}@lucid.test`,
      fullName: 'History Audit',
      password: process.env.SEED_DEMO_PASSWORD,
    });
  expect(shopper.status, JSON.stringify(shopper.body)).toBe(201);
  tokens.customer1 = shopper.body.accessToken;
  // Self-contained historical fixture: do not depend on earlier suite runs.
  const refs = (
    await pool.query('SELECT category_id,brand_id FROM products ORDER BY product_id LIMIT 1')
  ).rows[0];
  const color = (await pool.query('SELECT color_id FROM colors ORDER BY color_id LIMIT 1')).rows[0]
    .color_id;
  const size = (await pool.query('SELECT size_id FROM sizes ORDER BY size_id LIMIT 1')).rows[0]
    .size_id;
  const product = await call('admin', 'post', '/admin/products', {
    name: 'History Audit',
    slug: `history-audit-${stamp}`,
    categoryId: refs.category_id,
    brandId: refs.brand_id,
    gender: 'UNISEX',
  });
  expect(product.status).toBe(201);
  const variant = await call(
    'admin',
    'post',
    `/admin/products/${product.body.productId}/variants`,
    { colorId: color, sizeId: size, sku: `HIST-${stamp}`, sellingPrice: '1000000' }
  );
  expect(variant.status).toBe(201);
  historicalVariant = variant.body.variantId;
  const supplier = (
    await pool.query('SELECT supplier_id FROM suppliers ORDER BY supplier_id LIMIT 1')
  ).rows[0].supplier_id;
  const receipt = await call('warehouse', 'post', '/admin/stock-receipts', {
    supplierId: supplier,
    items: [{ variantId: historicalVariant, quantity: 10, unitCost: '100000' }],
  });
  expect(receipt.status).toBe(201);
  expect(
    (await call('warehouse', 'post', `/admin/stock-receipts/${receipt.body.receiptId}/post`)).status
  ).toBe(200);
  const promotion = await call('promo', 'post', '/admin/promotions', {
    name: 'Historical voucher',
    type: 'VOUCHER',
    discountType: 'PERCENT',
    discountValue: '10',
    voucherCode: `HIST${stamp}`,
    startAt: new Date(Date.now() - 86400000).toISOString(),
    endAt: new Date(Date.now() + 86400000).toISOString(),
  });
  expect(promotion.status).toBe(201);
  usedPromotionId = promotion.body.promotionId;
  fixturePromotions.push(usedPromotionId);
  const address = await call('customer1', 'post', '/addresses', {
    recipientName: 'History Audit',
    phone: '0901234567',
    province: 'Hà Nội',
    district: 'Thanh Xuân',
    ward: 'Khương Đình',
    streetAddress: '123 Audit',
  });
  expect(address.status).toBe(201);
  const cart = await call('customer1', 'get', '/cart');
  for (const item of cart.body.items || [])
    await call('customer1', 'delete', `/cart/items/${item.cartItemId}`);
  expect(
    (await call('customer1', 'post', '/cart/items', { variantId: historicalVariant, quantity: 1 }))
      .status
  ).toBe(200);
  const order = await request(app)
    .post('/api/v1/orders')
    .set('Authorization', `Bearer ${tokens.customer1}`)
    .set('Idempotency-Key', `history-${stamp}`)
    .send({
      selectedCartItemIds: await fixtureSelection(app, tokens.customer1),
      addressId: address.body.addressId,
      voucherCode: `HIST${stamp}`,
    });
  expect(order.status, JSON.stringify(order.body)).toBe(201);
});
afterAll(async () => {
  await pool.query(
    "UPDATE promotions SET status = 'ENDED' WHERE status = 'ACTIVE' AND promotion_id = ANY($1::bigint[])",
    [fixturePromotions]
  );
});
describe('T34 Admin CRUD and historical safety', () => {
  it.each([
    [
      'categories',
      'categoryId',
      { name: `Audit Category ${stamp}`, slug: `audit-cat-${stamp}`, sortOrder: 3 },
      { name: `Edited Category ${stamp}`, sortOrder: 4 },
    ],
    [
      'brands',
      'brandId',
      { name: `Audit Brand ${stamp}`, slug: `audit-brand-${stamp}`, description: 'Old' },
      { name: `Edited Brand ${stamp}`, description: 'New' },
    ],
    [
      'suppliers',
      'supplierId',
      {
        name: `Audit Supplier ${stamp}`,
        phone: '0901234567',
        email: 'test@lucid.test',
        address: 'Old',
      },
      {
        name: `Edited Supplier ${stamp}`,
        phone: '0907654321',
        email: 'new@lucid.test',
        address: 'New',
      },
    ],
  ])('%s supports create/update/reload/validation/RBAC', async (endpoint, idKey, create, patch) => {
    const r = await call('admin', 'post', `/admin/${endpoint}`, create);
    expect(r.status).toBe(201);
    const id = r.body[idKey];
    try {
      const edit = await call('admin', 'patch', `/admin/${endpoint}/${id}`, {
        ...patch,
        status: 'INACTIVE',
      });
      expect(edit.status).toBe(200);
      const list = await call('admin', 'get', `/admin/${endpoint}`);
      expect(list.body.data.find((v) => v[idKey] === id)).toMatchObject({
        ...patch,
        status: 'INACTIVE',
      });
      if (endpoint === 'brands') {
        const cleared = await call('admin', 'patch', `/admin/brands/${id}`, { description: null });
        expect(cleared.status).toBe(200);
        expect(cleared.body.description).toBeNull();
      }
      if (endpoint === 'suppliers') {
        const cleared = await call('admin', 'patch', `/admin/suppliers/${id}`, {
          phone: null,
          email: null,
          address: null,
        });
        expect(cleared.status).toBe(200);
        expect(cleared.body.phone).toBeNull();
        expect(cleared.body.email).toBeNull();
        expect(cleared.body.address).toBeNull();
      }
      expect((await call('admin', 'patch', `/admin/${endpoint}/${id}`, { name: ' ' })).status).toBe(
        400
      );
      expect((await call('customer1', 'patch', `/admin/${endpoint}/${id}`, patch)).status).toBe(
        403
      );
      expect((await call('orders', 'patch', `/admin/${endpoint}/${id}`, patch)).status).toBe(403);
    } finally {
      const table = endpoint;
      const col = { categories: 'category_id', brands: 'brand_id', suppliers: 'supplier_id' }[
        endpoint
      ];
      const owner = testOwnerClient();
      await owner.connect();
      try {
        await owner.query(`DELETE FROM ${table} WHERE ${col}=$1`, [id]);
      } finally {
        await owner.end();
      } // Only newly-created unreferenced test fixture.
    }
  });
  it('price update persists but never rewrites order snapshots; invalid prices and roles are blocked', async () => {
    const v = (
      await pool.query(
        'SELECT variant_id,selling_price FROM product_variants WHERE variant_id=$1',
        [historicalVariant]
      )
    ).rows[0];
    const snapshot = (
      await pool.query(
        'SELECT order_item_id,unit_price,line_total FROM order_items WHERE variant_id=$1 ORDER BY order_item_id',
        [v.variant_id]
      )
    ).rows;
    expect(snapshot.length).toBeGreaterThan(0);
    try {
      expect(
        (
          await call('admin', 'patch', `/admin/variants/${v.variant_id}`, {
            sellingPrice: '123456.00',
          })
        ).status
      ).toBe(200);
      expect(
        (
          await pool.query('SELECT selling_price FROM product_variants WHERE variant_id=$1', [
            v.variant_id,
          ])
        ).rows[0].selling_price
      ).toBe('123456.00');
      expect(
        (
          await pool.query(
            'SELECT order_item_id,unit_price,line_total FROM order_items WHERE variant_id=$1 ORDER BY order_item_id',
            [v.variant_id]
          )
        ).rows
      ).toEqual(snapshot);
      for (const sellingPrice of [-1, 'oops'])
        expect(
          (await call('admin', 'patch', `/admin/variants/${v.variant_id}`, { sellingPrice })).status
        ).toBe(400);
      expect(
        (
          await call('warehouse', 'patch', `/admin/variants/${v.variant_id}`, {
            sellingPrice: '100',
          })
        ).status
      ).toBe(403);
    } finally {
      await pool.query('UPDATE product_variants SET selling_price=$1 WHERE variant_id=$2', [
        v.selling_price,
        v.variant_id,
      ]);
    }
  });
  it.each(['PERCENTAGE', 'FLASH_SALE', 'BUY_X_GET_Y', 'VOUCHER', 'FREE_SHIPPING'])(
    'edits %s configuration and reloads complete detail',
    async (type) => {
      const variants = (
        await pool.query('SELECT variant_id FROM product_variants ORDER BY variant_id LIMIT 2')
      ).rows.map((v) => v.variant_id);
      const input = {
        name: `Audit ${type} ${stamp}`,
        type,
        discountType:
          type === 'BUY_X_GET_Y' ? 'GIFT' : type === 'FREE_SHIPPING' ? 'FREE_SHIP' : 'PERCENT',
        discountValue: type === 'BUY_X_GET_Y' ? '0' : '15',
        startAt: new Date(Date.now() - 86400000).toISOString(),
        endAt: new Date(Date.now() + 86400000).toISOString(),
        products: ['PERCENTAGE', 'FLASH_SALE'].includes(type)
          ? [{ variantId: variants[0], quantityLimit: 10 }]
          : [],
        gifts:
          type === 'BUY_X_GET_Y'
            ? [{ buyVariantId: variants[0], giftVariantId: variants[1], buyQty: 2, giftQty: 1 }]
            : [],
        ...(type === 'VOUCHER' ? { voucherCode: `AUD${stamp}` } : {}),
      };
      const created = await call('promo', 'post', '/admin/promotions', input);
      expect(created.status).toBe(201);
      const id = created.body.promotionId;
      fixturePromotions.push(id);
      const patch = {
        name: `Edited ${type} ${stamp}`,
        discountValue: type === 'BUY_X_GET_Y' ? '0' : '20',
        usageLimit: 50,
        perUserLimit: 2,
        priority: 5,
        ...(['PERCENTAGE', 'FLASH_SALE'].includes(type)
          ? { products: [{ variantId: variants[1], quantityLimit: 20 }] }
          : {}),
        ...(type === 'BUY_X_GET_Y'
          ? {
              gifts: [
                {
                  buyVariantId: variants[1],
                  giftVariantId: variants[0],
                  buyQty: 3,
                  giftQty: 2,
                  maxGiftPerOrder: 4,
                },
              ],
            }
          : {}),
      };
      const updated = await call('promo', 'patch', `/admin/promotions/${id}`, patch);
      expect(updated.status).toBe(200);
      expect(updated.body.name).toBe(patch.name);
      const detail = await call('promo', 'get', `/admin/promotions/${id}`);
      expect(detail.body.usageLimit).toBe(50);
      if (patch.products) expect(detail.body.products[0]).toMatchObject(patch.products[0]);
      if (patch.gifts) expect(detail.body.gifts[0]).toMatchObject(patch.gifts[0]);
      expect(
        (
          await call('promo', 'patch', `/admin/promotions/${id}`, {
            discountValue: '150',
            discountType: 'PERCENT',
          })
        ).status
      ).toBe(400);
      expect(
        (await call('warehouse', 'patch', `/admin/promotions/${id}`, { name: 'Forbidden' })).status
      ).toBe(403);
    }
  );
  it('freezes economic structure after any historical promotion use', async () => {
    const used = { promotion_id: usedPromotionId };
    const snapshots = (
      await pool.query(
        'SELECT order_item_id,unit_price,line_total,discount_amount FROM order_items ORDER BY order_item_id'
      )
    ).rows;
    expect(
      (
        await call('promo', 'patch', `/admin/promotions/${used.promotion_id}`, {
          discountValue: '9',
        })
      ).status
    ).toBe(409);
    expect(
      (await call('promo', 'patch', `/admin/promotions/${used.promotion_id}`, { products: [] }))
        .status
    ).toBe(409);
    expect(
      (
        await pool.query(
          'SELECT order_item_id,unit_price,line_total,discount_amount FROM order_items ORDER BY order_item_id'
        )
      ).rows
    ).toEqual(snapshots);
  });
  it('preserves SKUs when switching PERCENTAGE <-> FLASH_SALE without products and rejects voucherCode on non-VOUCHER', async () => {
    const variantId = (
      await pool.query('SELECT variant_id FROM product_variants ORDER BY variant_id LIMIT 1')
    ).rows[0].variant_id;
    const created = await call('promo', 'post', '/admin/promotions', {
      name: `Switch Type ${stamp}`,
      type: 'PERCENTAGE',
      discountType: 'PERCENT',
      discountValue: '15',
      startAt: new Date(Date.now() - 86400000).toISOString(),
      endAt: new Date(Date.now() + 86400000).toISOString(),
      products: [{ variantId, quantityLimit: 10 }],
    });
    expect(created.status).toBe(201);
    const id = created.body.promotionId;
    fixturePromotions.push(id);
    const switched = await call('promo', 'patch', `/admin/promotions/${id}`, {
      type: 'FLASH_SALE',
    });
    expect(switched.status).toBe(200);
    expect(switched.body.type).toBe('FLASH_SALE');
    expect(switched.body.products).toHaveLength(1);
    expect(switched.body.products[0].variantId).toBe(variantId);
    const badVoucher = await call('promo', 'patch', `/admin/promotions/${id}`, {
      voucherCode: `BAD${stamp}`,
    });
    expect(badVoucher.status).toBe(400);
  });

  it('blocks reverting non-DRAFT promotion to DRAFT (NEW-M01) while allowing DRAFT -> ACTIVE', async () => {
    const startAt = new Date(Date.now() - 86400000).toISOString();
    const endAt = new Date(Date.now() + 86400000).toISOString();
    const draft = await call('promo', 'post', '/admin/promotions', {
      name: `Draft Promo ${stamp}`,
      type: 'FREE_SHIPPING',
      discountType: 'FREE_SHIP',
      discountValue: '30000',
      startAt,
      endAt,
      status: 'DRAFT',
    });
    expect(draft.status).toBe(201);
    const promoId = draft.body.promotionId;
    fixturePromotions.push(promoId);
    const activated = await call('promo', 'patch', `/admin/promotions/${promoId}`, {
      status: 'ACTIVE',
    });
    expect(activated.status).toBe(200);
    expect(activated.body.status).toBe('ACTIVE');

    const backToDraft = await call('promo', 'patch', `/admin/promotions/${promoId}`, {
      status: 'DRAFT',
    });
    expect(backToDraft.status).toBe(409);
    expect(backToDraft.body.code).toBe('INVALID_PROMOTION_STATUS_TRANSITION');

    const paused = await call('promo', 'patch', `/admin/promotions/${promoId}`, {
      status: 'PAUSED',
    });
    expect(paused.status).toBe(200);
    const pausedToDraft = await call('promo', 'patch', `/admin/promotions/${promoId}`, {
      status: 'DRAFT',
    });
    expect(pausedToDraft.status).toBe(409);
    expect(pausedToDraft.body.code).toBe('INVALID_PROMOTION_STATUS_TRANSITION');
  });

  it('persists explicit null clearing on optional fields across promotions, users, products, categories and stock receipts (NEW-M02)', async () => {
    const startAt = new Date(Date.now() - 86400000).toISOString();
    const endAt = new Date(Date.now() + 86400000).toISOString();
    const promo = await call('promo', 'post', '/admin/promotions', {
      name: `Clear Desc Promo ${stamp}`,
      description: 'Initial promo description',
      type: 'FREE_SHIPPING',
      discountType: 'FREE_SHIP',
      discountValue: '30000',
      startAt,
      endAt,
    });
    expect(promo.status).toBe(201);
    fixturePromotions.push(promo.body.promotionId);
    const clearedPromo = await call(
      'promo',
      'patch',
      `/admin/promotions/${promo.body.promotionId}`,
      { description: null }
    );
    expect(clearedPromo.status).toBe(200);
    expect(clearedPromo.body.description).toBeNull();
    const reloadedPromo = await call('promo', 'get', `/admin/promotions/${promo.body.promotionId}`);
    expect(reloadedPromo.body.description).toBeNull();

    // User profile phone clear
    const meBefore = await call('customer1', 'get', '/users/me');
    const setPhone = await call('customer1', 'patch', '/users/me', {
      fullName: meBefore.body.fullName,
      phone: '0909888777',
    });
    expect(setPhone.status).toBe(200);
    expect(setPhone.body.phone).toBe('0909888777');
    const clearedPhone = await call('customer1', 'patch', '/users/me', {
      fullName: meBefore.body.fullName,
      phone: null,
    });
    expect(clearedPhone.status).toBe(200);
    expect(clearedPhone.body.phone).toBeNull();
    await call('customer1', 'patch', '/users/me', {
      fullName: meBefore.body.fullName,
      phone: meBefore.body.phone || null,
    });

    // Product description clear
    const refs = (
      await pool.query('SELECT category_id,brand_id FROM products ORDER BY product_id LIMIT 1')
    ).rows[0];
    const prod = await call('admin', 'post', '/admin/products', {
      name: `Clear Prod ${stamp}`,
      slug: `clear-prod-${stamp}`,
      description: 'Has description',
      categoryId: refs.category_id,
      brandId: refs.brand_id,
      gender: 'UNISEX',
    });
    expect(prod.status).toBe(201);
    const clearedProd = await call('admin', 'patch', `/admin/products/${prod.body.productId}`, {
      description: null,
    });
    expect(clearedProd.status).toBe(200);
    expect(clearedProd.body.description).toBeNull();

    // Category parentId set & clear back to root (null)
    const parentCat = await call('admin', 'post', '/admin/categories', {
      name: `Parent Cat ${stamp}`,
      slug: `parent-cat-${stamp}`,
    });
    const childCat = await call('admin', 'post', '/admin/categories', {
      name: `Child Cat ${stamp}`,
      slug: `child-cat-${stamp}`,
      parentId: parentCat.body.categoryId,
    });
    expect(childCat.status).toBe(201);
    expect(childCat.body.parentId).toBe(parentCat.body.categoryId);
    const clearedParent = await call(
      'admin',
      'patch',
      `/admin/categories/${childCat.body.categoryId}`,
      { parentId: null }
    );
    expect(clearedParent.status).toBe(200);
    expect(clearedParent.body.parentId).toBeNull();

    // Stock receipt draft note clear
    const supplier = (
      await pool.query('SELECT supplier_id FROM suppliers ORDER BY supplier_id LIMIT 1')
    ).rows[0].supplier_id;
    const receipt = await call('warehouse', 'post', '/admin/stock-receipts', {
      supplierId: supplier,
      note: 'Initial note',
      items: [{ variantId: historicalVariant, quantity: 1, unitCost: '100000' }],
    });
    expect(receipt.status).toBe(201);
    const clearedReceipt = await call(
      'warehouse',
      'patch',
      `/admin/stock-receipts/${receipt.body.receiptId}`,
      { note: null }
    );
    expect(clearedReceipt.status).toBe(200);
    expect(clearedReceipt.body.note).toBeNull();

    const owner = testOwnerClient();
    await owner.connect();
    try {
      await owner.query('DELETE FROM categories WHERE category_id IN ($1,$2)', [
        childCat.body.categoryId,
        parentCat.body.categoryId,
      ]);
    } finally {
      await owner.end();
    }
  });

  it('supports Admin Colors & Sizes creation with duplicate protection and RBAC (T45)', async () => {
    const colorName = `Obsidian ${stamp}`;
    const c = await call('admin', 'post', '/admin/colors', { name: colorName, hexCode: '#1C1B1A' });
    expect(c.status).toBe(201);
    expect(c.body.name).toBe(colorName);
    expect(
      (await call('admin', 'post', '/admin/colors', { name: colorName, hexCode: '#1C1B1A' })).status
    ).toBe(409);
    expect(
      (await call('customer1', 'post', '/admin/colors', { name: `Nope ${stamp}` })).status
    ).toBe(403);
    expect((await call('orders', 'post', '/admin/colors', { name: `Nope2 ${stamp}` })).status).toBe(
      403
    );

    const sizeCode = `S${String(stamp).slice(-5)}`;
    const s = await call('admin', 'post', '/admin/sizes', {
      sizeCode,
      sizeType: 'CLOTHING',
      sortOrder: 99,
    });
    expect(s.status).toBe(201);
    expect(s.body.sizeCode).toBe(sizeCode);
    expect(
      (
        await call('admin', 'post', '/admin/sizes', {
          sizeCode,
          sizeType: 'CLOTHING',
          sortOrder: 99,
        })
      ).status
    ).toBe(409);
    expect(
      (
        await call('customer1', 'post', '/admin/sizes', {
          sizeCode: `X${String(stamp).slice(-4)}`,
          sizeType: 'CLOTHING',
        })
      ).status
    ).toBe(403);

    const owner = testOwnerClient();
    await owner.connect();
    try {
      await owner.query('DELETE FROM colors WHERE color_id=$1', [c.body.colorId]);
      await owner.query('DELETE FROM sizes WHERE size_id=$1', [s.body.sizeId]);
    } finally {
      await owner.end();
    }
  });
});

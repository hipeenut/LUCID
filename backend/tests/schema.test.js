import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { getMigrationDbConfig, runMigrations } from '../src/db/migrate.js';

const EXPECTED_TABLES = [
  'roles',
  'users',
  'user_roles',
  'addresses',
  'categories',
  'brands',
  'products',
  'colors',
  'sizes',
  'product_variants',
  'product_images',
  'wishlists',
  'suppliers',
  'inventory',
  'stock_receipts',
  'stock_receipt_items',
  'stock_issues',
  'stock_issue_items',
  'stock_movements',
  'stock_checks',
  'stock_check_items',
  'carts',
  'cart_items',
  'orders',
  'order_items',
  'order_status_history',
  'payments',
  'promotions',
  'promotion_products',
  'vouchers',
  'promotion_gifts',
  'promotion_usages',
  'returns',
  'return_items',
  'refunds',
  'reviews',
  'schema_migrations',
  'return_status_history',
];

describe('T04 PostgreSQL Schema, Constraints & Idempotent Migration Tests (lucid_test)', () => {
  let client;

  beforeAll(async () => {
    await runMigrations({ target: 'test' });
    client = new pg.Client(getMigrationDbConfig('test'));
    await client.connect();
  });

  afterAll(async () => {
    if (client) await client.end();
  });

  it('Tạo đủ toàn bộ 36 bảng nghiệp vụ nền + schema_migrations + return_status_history (38 bảng)', async () => {
    const res = await client.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `);
    const actual = res.rows.map((r) => r.table_name);
    for (const tbl of EXPECTED_TABLES) {
      expect(actual).toContain(tbl);
    }
    expect(actual.length).toBeGreaterThanOrEqual(38);
  });

  it('Chạy migration lần thứ 2 là idempotent (0 file lỗi, không phá dữ liệu)', async () => {
    const secondRun = await runMigrations({ target: 'test' });
    expect(secondRun.appliedNow.length).toBe(0);
    expect(secondRun.skipped.length).toBeGreaterThanOrEqual(5);
  });

  it('TC-01 / TC-02 / Active Cart / Inventory Check / FK Restrict / Rollback hoạt động chính xác', async () => {
    await client.query('BEGIN');
    try {
      // 1. Duplicate email (case-insensitive & lowercase check)
      const u1 = await client.query(
        `INSERT INTO users (email, password_hash, full_name)
         VALUES ('t04.dup@lucid.test', '$2b$12$dummyhashvalue000000000000000000000000000000000000000', 'Test User')
         RETURNING user_id`
      );
      const userId = u1.rows[0].user_id;
      expect(typeof userId).toBe('string'); // BIGINT serialized safely as string

      await client.query('SAVEPOINT sp_dup_email');
      await expect(
        client.query(
          `INSERT INTO users (email, password_hash, full_name)
           VALUES ('t04.dup@lucid.test', 'hash2', 'Dup User')`
        )
      ).rejects.toThrow();
      await client.query('ROLLBACK TO SAVEPOINT sp_dup_email');

      // Uppercase email rejected by CHECK
      await client.query('SAVEPOINT sp_upper_email');
      await expect(
        client.query(
          `INSERT INTO users (email, password_hash, full_name)
           VALUES ('T04.UPPER@LUCID.TEST', 'hash2', 'Upper User')`
        )
      ).rejects.toThrow();
      await client.query('ROLLBACK TO SAVEPOINT sp_upper_email');

      // 2. Partial unique: 1 active cart per user
      await client.query(`INSERT INTO carts (user_id, status) VALUES ($1, 'ACTIVE')`, [userId]);
      await client.query('SAVEPOINT sp_dup_cart');
      await expect(
        client.query(`INSERT INTO carts (user_id, status) VALUES ($1, 'ACTIVE')`, [userId])
      ).rejects.toThrow();
      await client.query('ROLLBACK TO SAVEPOINT sp_dup_cart');

      // Converted cart alongside active cart is allowed
      await client.query(`INSERT INTO carts (user_id, status) VALUES ($1, 'CONVERTED')`, [userId]);

      // 3. Catalog + Duplicate SKU & Duplicate (product, color, size)
      const cat = await client.query(
        `INSERT INTO categories (name, slug) VALUES ('T04 Test Cat', 't04-test-cat') RETURNING category_id`
      );
      const br = await client.query(
        `INSERT INTO brands (name, slug) VALUES ('T04 Test Brand', 't04-test-brand') RETURNING brand_id`
      );
      const prod = await client.query(
        `INSERT INTO products (category_id, brand_id, name, slug, gender)
         VALUES ($1, $2, 'T04 Shirt', 't04-shirt', 'UNISEX') RETURNING product_id`,
        [cat.rows[0].category_id, br.rows[0].brand_id]
      );
      const col = await client.query(
        `INSERT INTO colors (name, hex_code) VALUES ('T04 Ink', '#111111') RETURNING color_id`
      );
      const sz = await client.query(
        `INSERT INTO sizes (size_code, size_type) VALUES ('T04-M', 'CLOTHING') RETURNING size_id`
      );
      const v1 = await client.query(
        `INSERT INTO product_variants (product_id, color_id, size_id, sku, selling_price)
         VALUES ($1, $2, $3, 'LUC-T04-001', 1500000.00) RETURNING variant_id`,
        [prod.rows[0].product_id, col.rows[0].color_id, sz.rows[0].size_id]
      );
      const variantId = v1.rows[0].variant_id;

      // Duplicate SKU rejected
      const sz2 = await client.query(
        `INSERT INTO sizes (size_code, size_type) VALUES ('T04-L', 'CLOTHING') RETURNING size_id`
      );
      await client.query('SAVEPOINT sp_dup_sku');
      await expect(
        client.query(
          `INSERT INTO product_variants (product_id, color_id, size_id, sku, selling_price)
           VALUES ($1, $2, $3, 'LUC-T04-001', 1500000.00)`,
          [prod.rows[0].product_id, col.rows[0].color_id, sz2.rows[0].size_id]
        )
      ).rejects.toThrow();
      await client.query('ROLLBACK TO SAVEPOINT sp_dup_sku');

      // Duplicate (product, color, size) rejected
      await client.query('SAVEPOINT sp_dup_triple');
      await expect(
        client.query(
          `INSERT INTO product_variants (product_id, color_id, size_id, sku, selling_price)
           VALUES ($1, $2, $3, 'LUC-T04-002', 1500000.00)`,
          [prod.rows[0].product_id, col.rows[0].color_id, sz.rows[0].size_id]
        )
      ).rejects.toThrow();
      await client.query('ROLLBACK TO SAVEPOINT sp_dup_triple');

      // 4. Inventory 1-1, generated available, CHECK reserved <= on_hand
      const inv = await client.query(
        `INSERT INTO inventory (variant_id, quantity_on_hand, quantity_reserved, average_cost)
         VALUES ($1, 100, 10, 150000.0000) RETURNING quantity_available`,
        [variantId]
      );
      expect(inv.rows[0].quantity_available).toBe(90);

      await client.query('SAVEPOINT sp_inv_over_reserve');
      await expect(
        client.query(`UPDATE inventory SET quantity_reserved = 101 WHERE variant_id = $1`, [
          variantId,
        ])
      ).rejects.toThrow();
      await client.query('ROLLBACK TO SAVEPOINT sp_inv_over_reserve');

      // 5. FK ON DELETE RESTRICT prevents deleting product with variants
      await client.query('SAVEPOINT sp_fk_restrict');
      await expect(
        client.query(`DELETE FROM products WHERE product_id = $1`, [prod.rows[0].product_id])
      ).rejects.toThrow();
      await client.query('ROLLBACK TO SAVEPOINT sp_fk_restrict');
    } finally {
      // Rollback everything inserted in test so lucid_test remains spotless!
      await client.query('ROLLBACK');
    }

    // Verify rollback truly removed test user
    const check = await client.query(`SELECT 1 FROM users WHERE email = 't04.dup@lucid.test'`);
    expect(check.rowCount).toBe(0);
  });
});

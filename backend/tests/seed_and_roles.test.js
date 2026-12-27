import { describe, it, expect, beforeAll } from 'vitest';
import pg from 'pg';
import { getMigrationDbConfig, runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';

describe('T05 Seed Idempotency & Least-Privilege DB Roles (lucid_test)', () => {
  beforeAll(async () => {
    await runMigrations({ target: 'test' });
    await runSeed({ target: 'test' });
  });

  it('Seed chạy lại lần 2 hoàn toàn idempotent và đủ danh mục/SP/SKU/5 vai trò', async () => {
    const client = new pg.Client(getMigrationDbConfig('test'));
    await client.connect();
    try {
      const countSql = `
        SELECT
          (SELECT COUNT(*)::int FROM roles) AS roles_cnt,
          (SELECT COUNT(*)::int FROM categories) AS categories_cnt,
          (SELECT COUNT(*)::int FROM brands) AS brands_cnt,
          (SELECT COUNT(*)::int FROM products) AS products_cnt,
          (SELECT COUNT(*)::int FROM product_variants) AS variants_cnt,
          (SELECT COUNT(*)::int FROM inventory) AS inventory_cnt,
          (SELECT COUNT(*)::int FROM suppliers) AS suppliers_cnt,
          (SELECT COUNT(DISTINCT role_id)::int FROM user_roles) AS assigned_roles_cnt
      `;
      const before = (await client.query(countSql)).rows[0];
      await runSeed({ target: 'test' });
      const c = (await client.query(countSql)).rows[0];

      // Chạy seed lần 2 KHÔNG được sinh thêm bản ghi trùng lặp (idempotent tuyệt đối)
      expect(c).toEqual(before);

      expect(c.roles_cnt).toBe(5);
      const seededCategories = await client.query(
        `SELECT count(*)::int AS count FROM categories WHERE slug = ANY($1::text[])`,
        [
          [
            'ao-thun',
            'ao-so-mi',
            'ao-khoac',
            'quan-dai',
            'quan-short',
            'phu-kien',
            'vay-va-dam',
            'giay-dep',
            'tui-xach',
          ],
        ]
      );
      expect(seededCategories.rows[0].count).toBe(9);
      expect(c.categories_cnt).toBeGreaterThanOrEqual(9);
      expect(c.brands_cnt).toBeGreaterThanOrEqual(6);
      expect(c.products_cnt).toBeGreaterThanOrEqual(24);
      expect(c.variants_cnt).toBeGreaterThanOrEqual(50);
      expect(c.inventory_cnt).toBe(c.variants_cnt); // 1-1 SKU invariant
      expect(c.suppliers_cnt).toBeGreaterThanOrEqual(4);
      expect(c.assigned_roles_cnt).toBe(5);
    } finally {
      await client.end();
    }
  });

  it('Role lucid_report_reader chỉ được đọc, bị chặn ghi và bị chặn đọc bảng users (password_hash)', async () => {
    const baseCfg = getMigrationDbConfig('test');
    const reader = new pg.Client({
      ...baseCfg,
      user: 'lucid_report_reader',
      password: process.env.DB_REPORT_PASSWORD,
    });
    await reader.connect();
    try {
      const okRead = await reader.query('SELECT COUNT(*)::int AS cnt FROM products');
      expect(okRead.rows[0].cnt).toBeGreaterThanOrEqual(24);

      await expect(
        reader.query(`INSERT INTO brands (name, slug) VALUES ('Hack', 'hack')`)
      ).rejects.toThrow(/permission denied/i);

      await expect(reader.query(`DELETE FROM orders WHERE order_id = -1`)).rejects.toThrow(
        /permission denied/i
      );

      await expect(reader.query('SELECT email, password_hash FROM users LIMIT 1')).rejects.toThrow(
        /permission denied/i
      );
    } finally {
      await reader.end();
    }
  });

  it('Role lucid_app không phải owner, bị chặn DDL và bị chặn DELETE bảng lịch sử/đơn hàng', async () => {
    const baseCfg = getMigrationDbConfig('test');
    const appClient = new pg.Client({
      ...baseCfg,
      user: 'lucid_app',
      password: process.env.DB_APP_PASSWORD,
    });
    await appClient.connect();
    try {
      const okRead = await appClient.query('SELECT COUNT(*)::int AS cnt FROM roles');
      expect(okRead.rows[0].cnt).toBe(5);

      await expect(appClient.query('CREATE TABLE should_fail_ddl (id INT)')).rejects.toThrow(
        /permission denied/i
      );

      await expect(appClient.query('DELETE FROM orders WHERE order_id = -1')).rejects.toThrow(
        /permission denied/i
      );

      await expect(
        appClient.query('DELETE FROM stock_movements WHERE movement_id = -1')
      ).rejects.toThrow(/permission denied/i);
    } finally {
      await appClient.end();
    }
  });
});

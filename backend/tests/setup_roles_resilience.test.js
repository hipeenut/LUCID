import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { getMigrationDbConfig, runMigrations } from '../src/db/migrate.js';
import { setupRolesAndGrants } from '../src/db/setupRoles.js';
import { runSeed } from '../src/db/seed.js';

describe('LUCID-11 & LUCID-07: Transactional Role Provisioning & Schema Drift Reconciliation', () => {
  const baseCfg = getMigrationDbConfig('test');
  let adminClient;
  let tmpDir;

  beforeAll(async () => {
    await runMigrations({ target: 'test' });
    await setupRolesAndGrants({ target: 'test' });
    await runSeed({ target: 'test' });
    adminClient = new pg.Client(baseCfg);
    await adminClient.connect();
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lucid-roles-test-'));
  });

  afterAll(async () => {
    if (adminClient) await adminClient.end();
    if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('LUCID-11: rolls back CREATE ROLE, ALTER ROLE password, GRANT CONNECT and grants atomically on SQL failure', async () => {
    const suffix = crypto.randomBytes(4).toString('hex');
    const newRole = `lucid_tmp_new_${suffix}`;
    const existingRole = `lucid_tmp_old_${suffix}`;
    const originalPassword = `OrigPw_${suffix}_1!`;
    const failedNewPassword = `FailPw_${suffix}_2!`;

    const badSqlPath = path.join(tmpDir, 'bad_grants.sql');
    await fs.writeFile(
      badSqlPath,
      `GRANT SELECT ON TABLE public.products TO ${existingRole};\nSELECT * FROM public.non_existent_table_for_rollback_test;\n`,
      'utf8'
    );

    await adminClient.query(
      `CREATE ROLE ${pg.escapeIdentifier(existingRole)} LOGIN PASSWORD '${originalPassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`
    );

    try {
      await expect(
        setupRolesAndGrants({
          target: 'test',
          grantsSqlPath: badSqlPath,
          roles: [
            { name: newRole, password: `NewPw_${suffix}_3!` },
            { name: existingRole, password: failedNewPassword },
          ],
        })
      ).rejects.toThrow(/non_existent_table_for_rollback_test/);

      // 1. Newly created role inside the failed transaction must NOT exist.
      const newExists = await adminClient.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [
        newRole,
      ]);
      expect(newExists.rowCount).toBe(0);

      // 2. Existing role must NOT have an explicit CONNECT ACL entry on the database or SELECT on products.
      const privs = await adminClient.query(
        `SELECT EXISTS (
                  SELECT 1
                  FROM pg_database d, aclexplode(COALESCE(d.datacl, ARRAY[]::aclitem[])) a
                  WHERE d.datname = current_database()
                    AND a.grantee = $1::regrole
                    AND a.privilege_type = 'CONNECT'
                ) AS has_explicit_connect,
                has_table_privilege($1, 'public.products', 'SELECT') AS can_select_products`,
        [existingRole]
      );
      expect(privs.rows[0].has_explicit_connect).toBe(false);
      expect(privs.rows[0].can_select_products).toBe(false);

      // 3. Existing role's password must remain unchanged (rolled back).
      const probeAdmin = new pg.Client({ ...baseCfg, database: 'postgres' });
      await probeAdmin.connect();
      try {
        await probeAdmin.query(
          `GRANT CONNECT ON DATABASE ${pg.escapeIdentifier(baseCfg.database)} TO ${pg.escapeIdentifier(existingRole)}`
        );
      } finally {
        await probeAdmin.end();
      }
      const oldPwClient = new pg.Client({
        ...baseCfg,
        user: existingRole,
        password: originalPassword,
      });
      await oldPwClient.connect();
      await oldPwClient.end();

      const badPwClient = new pg.Client({
        ...baseCfg,
        user: existingRole,
        password: failedNewPassword,
      });
      await expect(badPwClient.connect()).rejects.toThrow(/password authentication failed/i);
      await badPwClient.end().catch(() => {});
    } finally {
      await adminClient
        .query(
          `REVOKE ALL ON DATABASE ${pg.escapeIdentifier(baseCfg.database)} FROM ${pg.escapeIdentifier(existingRole)}`
        )
        .catch(() => {});
      await adminClient
        .query(`DROP ROLE IF EXISTS ${pg.escapeIdentifier(existingRole)}`)
        .catch(() => {});
      await adminClient
        .query(`DROP ROLE IF EXISTS ${pg.escapeIdentifier(newRole)}`)
        .catch(() => {});
    }
  });

  it('LUCID-11: supports idempotent and concurrent provisioning against the same DB without errors or deadlocks', async () => {
    const runs = await Promise.all([
      setupRolesAndGrants({ target: 'test' }),
      setupRolesAndGrants({ target: 'test' }),
      setupRolesAndGrants({ target: 'test' }),
      setupRolesAndGrants({ target: 'test' }),
    ]);
    for (const r of runs) {
      expect(r.rolesConfigured).toEqual(['lucid_owner', 'lucid_app', 'lucid_report_reader']);
      expect(r.clusterLocked).toBe(true);
    }

    const roleFlags = await adminClient.query(
      `SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls
       FROM pg_roles
       WHERE rolname IN ('lucid_owner', 'lucid_app', 'lucid_report_reader')
       ORDER BY rolname`
    );
    expect(roleFlags.rows).toEqual([
      {
        rolname: 'lucid_app',
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolbypassrls: false,
      },
      {
        rolname: 'lucid_owner',
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolbypassrls: false,
      },
      {
        rolname: 'lucid_report_reader',
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolbypassrls: false,
      },
    ]);
  });

  it('LUCID-11: supports concurrent provisioning across two distinct databases in the same PostgreSQL cluster', async () => {
    const secondDb = `lucid_test_roles_${crypto.randomBytes(6).toString('hex')}`;
    const previousName = process.env.TEST_DB_NAME;
    await adminClient.query(`CREATE DATABASE ${pg.escapeIdentifier(secondDb)}`);
    try {
      process.env.TEST_DB_NAME = secondDb;
      await runMigrations({ target: 'test' });
      const secondConfig = getMigrationDbConfig('test');
      const runs = await Promise.all([
        setupRolesAndGrants({ target: 'test', dbConfig: baseCfg }),
        setupRolesAndGrants({ target: 'test', dbConfig: secondConfig }),
        setupRolesAndGrants({ target: 'test', dbConfig: baseCfg }),
        setupRolesAndGrants({ target: 'test', dbConfig: secondConfig }),
      ]);
      expect(runs).toHaveLength(4);
      expect(runs.every((r) => r.clusterLocked === true)).toBe(true);
    } finally {
      if (previousName === undefined) delete process.env.TEST_DB_NAME;
      else process.env.TEST_DB_NAME = previousName;
      await adminClient.query(`DROP DATABASE ${pg.escapeIdentifier(secondDb)} WITH (FORCE)`);
    }
  });

  it('LUCID-07: enables RLS on all 52 tables with zero duplicate policies and enforces least privilege', async () => {
    const summary = (
      await adminClient.query(`
      SELECT
        (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r') AS total_tables,
        (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity) AS rls_tables,
        (SELECT count(*)::int FROM pg_policies WHERE schemaname='public') AS total_policies,
        (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind='f') AS functions,
        (SELECT count(*)::int FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal) AS triggers
    `)
    ).rows[0];

    expect(summary.total_tables).toBe(52);
    expect(summary.rls_tables).toBe(52);
    expect(summary.total_policies).toBe(91);
    expect(summary.functions).toBe(68);
    expect(summary.triggers).toBe(79);

    // Audit S-01: Internal SECURITY DEFINER purge helpers must remain revoked from lucid_app after setupRoles
    const purgePrivs = await adminClient.query(`
      SELECT
        has_function_privilege('lucid_app', 'public.fn_purge_variant_internal(bigint,bigint,text)', 'EXECUTE') AS purge_var,
        has_function_privilege('lucid_app', 'public.fn_purge_product_internal(bigint,bigint,text)', 'EXECUTE') AS purge_prod,
        has_function_privilege('lucid_app', 'public.fn_sku_purge_blocker(bigint)', 'EXECUTE') AS sku_blocker,
        has_function_privilege('lucid_app', 'public.fn_lifecycle_sku_safe(bigint)', 'EXECUTE') AS sku_safe
    `);
    expect(purgePrivs.rows[0]).toEqual({
      purge_var: false,
      purge_prod: false,
      sku_blocker: false,
      sku_safe: false,
    });

    // Zero duplicate permissive policies on the same (tablename, roles, cmd) and no redundant lucid_app_catalog_read
    const dups = await adminClient.query(`
      SELECT tablename, roles, cmd, count(*)::int AS cnt
      FROM pg_policies
      WHERE schemaname = 'public' AND permissive = 'PERMISSIVE'
      GROUP BY tablename, roles, cmd
      HAVING count(*) > 1
    `);
    expect(dups.rows).toEqual([]);

    const legacyCatalogRead = await adminClient.query(`
      SELECT tablename FROM pg_policies WHERE schemaname = 'public' AND policyname = 'lucid_app_catalog_read'
    `);
    expect(legacyCatalogRead.rows).toEqual([]);

    // lucid_report_reader can read vw_customer_statistics through RLS + column grant, while password_hash remains blocked
    const reader = new pg.Client({
      ...baseCfg,
      user: 'lucid_report_reader',
      password: process.env.DB_REPORT_PASSWORD,
    });
    await reader.connect();
    try {
      const stats = await reader.query('SELECT count(*)::int AS cnt FROM vw_customer_statistics');
      expect(stats.rows[0].cnt).toBeGreaterThanOrEqual(1);
      await expect(reader.query('SELECT password_hash FROM users LIMIT 1')).rejects.toThrow(
        /permission denied/i
      );
      await expect(reader.query('SELECT * FROM schema_migrations LIMIT 1')).rejects.toThrow(
        /permission denied/i
      );
      await expect(reader.query('SELECT * FROM addresses LIMIT 1')).rejects.toThrow(
        /permission denied/i
      );
      await expect(reader.query('SELECT * FROM refresh_sessions LIMIT 1')).rejects.toThrow(
        /permission denied/i
      );
    } finally {
      await reader.end();
    }

    // lucid_app is denied schema_migrations and cannot write provenance tables
    const app = new pg.Client({
      ...baseCfg,
      user: 'lucid_app',
      password: process.env.DB_APP_PASSWORD,
    });
    await app.connect();
    try {
      await expect(app.query('SELECT * FROM schema_migrations LIMIT 1')).rejects.toThrow(
        /permission denied/i
      );
      await expect(
        app.query(
          "INSERT INTO catalog_sources (website_url, terms_url) VALUES ('https://x.test', 'https://x.test/t')"
        )
      ).rejects.toThrow(/permission denied/i);
      const provRead = await app.query('SELECT count(*)::int AS cnt FROM catalog_sources');
      expect(provRead.rows[0].cnt).toBe(0);
    } finally {
      await app.end();
    }
  });

  it('denies public and inherited execute on future functions and procedures for each DDL role', async () => {
    await adminClient.query('BEGIN');
    try {
      for (const role of ['postgres', 'lucid_owner']) {
        await adminClient.query(`SET LOCAL ROLE ${pg.escapeIdentifier(role)}`);
        await adminClient.query(`
          CREATE FUNCTION public.probe_${role}() RETURNS int LANGUAGE sql AS 'SELECT 1';
          CREATE PROCEDURE public.proc_${role}() LANGUAGE sql AS 'SELECT 1';
        `);
        await adminClient.query('RESET ROLE');
        const result = await adminClient.query(
          `
          SELECT p.proname, EXISTS (
            SELECT FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
            WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
          ) OR EXISTS (
            SELECT FROM pg_roles r WHERE r.rolname IN
              ('lucid_app','lucid_vercel','lucid_report_reader','anon','authenticated')
              AND has_function_privilege(r.oid, p.oid, 'EXECUTE')
          ) AS exposed FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
            AND p.proname IN ($1, $2)
        `,
          [`probe_${role}`, `proc_${role}`]
        );
        expect(result.rowCount).toBe(2);
        expect(result.rows.every((r) => !r.exposed)).toBe(true);
      }
    } finally {
      await adminClient.query('ROLLBACK');
    }
  });

  it('repairs policy definitions and voucher access in either order, preserves other policies and rolls back errors', async () => {
    const migration = await fs.readFile(
      new URL('../../database/migrations/035_reconcile_schema_drift_and_rls.sql', import.meta.url),
      'utf8'
    );
    const grants = await fs.readFile(
      new URL('../../database/permissions/001_db_roles_and_grants.sql', import.meta.url),
      'utf8'
    );
    const catalog = async () =>
      (
        await adminClient.query(`
      SELECT tablename, policyname, roles::text, cmd, permissive, qual, with_check
      FROM pg_policies WHERE schemaname='public' ORDER BY tablename, policyname
    `)
      ).rows;
    await adminClient.query('BEGIN');
    try {
      await adminClient.query(
        'CREATE POLICY external_read ON public.products FOR SELECT TO lucid_owner USING (false)'
      );
      const expected = await catalog();
      for (const sql of [migration, grants, migration]) {
        await adminClient.query(`
          REVOKE SELECT ON public.user_saved_vouchers FROM lucid_report_reader;
          ALTER POLICY lucid_app_access ON public.products TO PUBLIC USING (false) WITH CHECK (false);
          ALTER POLICY lucid_app_access ON public.orders WITH CHECK (false);
          ALTER POLICY lucid_report_read ON public.categories USING (false);
          DROP POLICY lucid_report_read ON public.user_saved_vouchers;
          CREATE POLICY lucid_report_read ON public.user_saved_vouchers AS RESTRICTIVE FOR ALL
            TO lucid_app USING (true) WITH CHECK (true);
          DROP POLICY lucid_app_membership_read ON public.membership_tiers;
          ALTER POLICY lucid_report_reader_flash_sales_select ON public.flash_sales TO PUBLIC;
          SAVEPOINT before_repair;
        `);
        const drift = await catalog();
        await expect(adminClient.query(sql + '\nSELECT 1/0;')).rejects.toMatchObject({
          code: '22012',
        });
        await adminClient.query('ROLLBACK TO SAVEPOINT before_repair');
        expect(await catalog()).toEqual(drift);
        await adminClient.query(sql);
        await adminClient.query(sql);
        expect(await catalog()).toEqual(expected);
        await adminClient.query('SET LOCAL ROLE lucid_report_reader');
        await adminClient.query('SELECT * FROM public.user_saved_vouchers LIMIT 1');
        await adminClient.query('RESET ROLE');
      }
    } finally {
      await adminClient.query('ROLLBACK');
    }
  });

  it('LUCID-07: blocks reparenting orders.user_id, payments.order_id and refunds.payment_id (FINANCIAL_IDENTITY_IMMUTABLE)', async () => {
    await adminClient.query('BEGIN');
    try {
      const users = (await adminClient.query('SELECT user_id FROM users ORDER BY user_id LIMIT 2'))
        .rows;
      expect(users.length).toBeGreaterThanOrEqual(2);
      const [u1, u2] = users.map((u) => u.user_id);

      const o1 = (
        await adminClient.query(
          `INSERT INTO orders (order_code, user_id, recipient_name, recipient_phone, shipping_address_snapshot, subtotal, shipping_fee, total_amount, status, delivered_at, completed_at)
         VALUES ('ORD-IMM-1', $1, 'A', '0900000001', 'Addr 1', 100000, 30000, 130000, 'COMPLETED', NOW(), NOW()) RETURNING order_id`,
          [u1]
        )
      ).rows[0].order_id;
      const o2 = (
        await adminClient.query(
          `INSERT INTO orders (order_code, user_id, recipient_name, recipient_phone, shipping_address_snapshot, subtotal, shipping_fee, total_amount, status, delivered_at, completed_at)
         VALUES ('ORD-IMM-2', $1, 'B', '0900000002', 'Addr 2', 100000, 30000, 130000, 'COMPLETED', NOW(), NOW()) RETURNING order_id`,
          [u2]
        )
      ).rows[0].order_id;

      await adminClient.query('SAVEPOINT sp_ord');
      await expect(
        adminClient.query('UPDATE orders SET user_id = $1 WHERE order_id = $2', [u2, o1])
      ).rejects.toThrow(/FINANCIAL_IDENTITY_IMMUTABLE/);
      await adminClient.query('ROLLBACK TO SAVEPOINT sp_ord');

      const p1 = (
        await adminClient.query(
          `INSERT INTO payments (order_id, method, amount, status, collected_at) VALUES ($1, 'COD', 130000, 'COLLECTED', NOW()) RETURNING payment_id`,
          [o1]
        )
      ).rows[0].payment_id;
      const p2 = (
        await adminClient.query(
          `INSERT INTO payments (order_id, method, amount, status, collected_at) VALUES ($1, 'COD', 130000, 'COLLECTED', NOW()) RETURNING payment_id`,
          [o2]
        )
      ).rows[0].payment_id;

      await adminClient.query('SAVEPOINT sp_pay');
      await expect(
        adminClient.query('UPDATE payments SET order_id = $1 WHERE payment_id = $2', [o2, p1])
      ).rejects.toThrow(/FINANCIAL_IDENTITY_IMMUTABLE/);
      await adminClient.query('ROLLBACK TO SAVEPOINT sp_pay');

      const ret = (
        await adminClient.query(
          `INSERT INTO returns (return_code, order_id, requested_by, type, status, reason)
         VALUES ('RET-IMM-1', $1, $2, 'RETURN', 'REQUESTED', 'test') RETURNING return_id`,
          [o1, u1]
        )
      ).rows[0].return_id;
      const rf = (
        await adminClient.query(
          `INSERT INTO refunds (return_id, payment_id, merchandise_amount, shipping_amount, status, processed_by)
         VALUES ($1, $2, 10000, 0, 'COMPLETED', $3) RETURNING refund_id`,
          [ret, p1, u1]
        )
      ).rows[0].refund_id;

      await adminClient.query('SAVEPOINT sp_rf');
      await expect(
        adminClient.query('UPDATE refunds SET payment_id = $1 WHERE refund_id = $2', [p2, rf])
      ).rejects.toThrow(/FINANCIAL_IDENTITY_IMMUTABLE/);
      await adminClient.query('ROLLBACK TO SAVEPOINT sp_rf');
    } finally {
      await adminClient.query('ROLLBACK');
    }
  });
});

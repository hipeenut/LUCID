import pg from 'pg';

const preserve = ['addresses', 'roles', 'schema_migrations', 'user_roles', 'users'];

const reset = [
  'brands',
  'cart_items',
  'carts',
  'catalog_sources',
  'categories',
  'colors',
  'customer_memberships',
  'data_lifecycle_audit',
  'flash_sales',
  'hero_banners',
  'image_provenance',
  'inventory',
  'membership_history',
  'membership_tiers',
  'order_items',
  'order_status_history',
  'orders',
  'payments',
  'product_images',
  'product_provenance',
  'product_variants',
  'products',
  'promotion_gifts',
  'promotion_products',
  'promotion_usages',
  'promotions',
  'recommended_products',
  'recycle_bin',
  'refresh_sessions',
  'refunds',
  'return_items',
  'return_status_history',
  'returns',
  'reviews',
  'sizes',
  'stock_check_items',
  'stock_checks',
  'stock_issue_items',
  'stock_issues',
  'stock_movements',
  'stock_receipt_items',
  'stock_receipts',
  'storage_cleanup_jobs',
  'suppliers',
  'user_saved_vouchers',
  'vouchers',
  'wishlists',
];

const legacyTables = new Set([
  'catalog_sources',
  'customer_memberships',
  'image_provenance',
  'membership_history',
  'membership_tiers',
  'product_provenance',
  'storage_cleanup_jobs',
]);
const optionalTables = new Set([
  'data_lifecycle_audit',
  'flash_sales',
  'hero_banners',
  'recommended_products',
  'recycle_bin',
  'refresh_sessions',
]);

const quote = pg.escapeIdentifier;
const relation = (schema, table) => `${quote(schema)}.${quote(table)}`;
const publicRelation = (name) => relation('public', name);

async function inspectSchema(client) {
  const inventory = await client.query(`
    SELECT c.relname AS name, c.relkind AS kind, c.relispartition AS partition,
           EXISTS (SELECT 1 FROM pg_inherits i WHERE c.oid IN (i.inhparent, i.inhrelid)) AS inherited
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'f')
    ORDER BY c.relname
  `);
  const allowed = new Set([...preserve, ...reset]);
  const found = new Set(inventory.rows.map(({ name }) => name));
  const unknown = [...found].filter((name) => !allowed.has(name));
  const missing = [...allowed].filter(
    (name) => !found.has(name) && !legacyTables.has(name) && !optionalTables.has(name)
  );
  const legacyCount = [...legacyTables].filter((name) => found.has(name)).length;
  if (unknown.length || missing.length || (legacyCount && legacyCount !== legacyTables.size)) {
    throw new Error(
      `Unreviewed public schema: unknown=${unknown.join(',')} missing=${missing.join(',')} legacy=${legacyCount}`
    );
  }
  if (
    inventory.rows.some(({ kind, partition, inherited }) => kind !== 'r' || partition || inherited)
  ) {
    throw new Error('Partitioned, inherited or foreign tables require a separate reset plan.');
  }
  return { tables: [...found], resetTables: reset.filter((name) => found.has(name)) };
}

async function inspectDependencies(client, resetTables) {
  const { rows } = await client.query(`
    SELECT k.conname AS constraint, cn.nspname AS child_schema, c.relname AS child_table,
           pn.nspname AS parent_schema, p.relname AS parent_table,
           k.convalidated AS validated, k.confmatchtype AS match_type,
           k.confdeltype AS delete_action,
           ARRAY(SELECT a.attname::text FROM unnest(k.conkey) WITH ORDINALITY f(num, pos)
                 JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = f.num
                 ORDER BY f.pos) AS child_columns,
           ARRAY(SELECT a.attname::text FROM unnest(k.confkey) WITH ORDINALITY f(num, pos)
                 JOIN pg_attribute a ON a.attrelid = p.oid AND a.attnum = f.num
                 ORDER BY f.pos) AS parent_columns
    FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    JOIN pg_class p ON p.oid = k.confrelid
    JOIN pg_namespace cn ON cn.oid = c.relnamespace
    JOIN pg_namespace pn ON pn.oid = p.relnamespace
    WHERE k.contype = 'f' AND 'public' IN (cn.nspname, pn.nspname)
    ORDER BY cn.nspname, c.relname, k.conname
  `);
  const resetSet = new Set(resetTables);
  const inbound = rows.filter(
    (fk) =>
      fk.parent_schema === 'public' &&
      resetSet.has(fk.parent_table) &&
      !(fk.child_schema === 'public' && resetSet.has(fk.child_table))
  );
  if (inbound.length) {
    throw new Error(
      `Reset is referenced by preserved tables: ${inbound.map((fk) => fk.constraint).join(', ')}`
    );
  }
  if (rows.some((fk) => !fk.validated || !['s', 'f'].includes(fk.match_type))) {
    throw new Error('An unvalidated or unsupported foreign key requires review.');
  }
  const truncateTriggers = await client.query(
    `
    SELECT c.relname, t.tgname FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = ANY($1)
      AND t.tgenabled <> 'D' AND (t.tgtype::int & 32) <> 0
  `,
    [resetTables]
  );
  if (truncateTriggers.rowCount) {
    throw new Error('Enabled TRUNCATE triggers require review before reset.');
  }
  return rows;
}

async function verifyForeignKeys(client, dependencies) {
  for (const fk of dependencies) {
    const child = relation(fk.child_schema, fk.child_table);
    const parent = relation(fk.parent_schema, fk.parent_table);
    const keys = fk.child_columns.map((column) => `c.${quote(column)}`);
    const allPresent = keys.map((column) => `${column} IS NOT NULL`).join(' AND ');
    const join = keys
      .map((column, i) => `p.${quote(fk.parent_columns[i])} = ${column}`)
      .join(' AND ');
    const mixedNulls =
      fk.match_type === 'f'
        ? ` OR (NOT (${allPresent}) AND (${keys.map((column) => `${column} IS NOT NULL`).join(' OR ')}))`
        : '';
    const { rowCount } = await client.query(`
      SELECT 1 FROM ${child} c
      WHERE ((${allPresent}) AND NOT EXISTS (SELECT 1 FROM ${parent} p WHERE ${join}))
        ${mixedNulls}
      LIMIT 1
    `);
    if (rowCount) {
      throw new Error(`Invalid reference detected for ${fk.child_table}.${fk.constraint}`);
    }
  }
}

async function snapshot(client, tables) {
  const sql = tables
    .map(
      (name) => `
    SELECT ${pg.escapeLiteral(name)} AS name, count(*)::int AS rows,
           encode(sha256(convert_to(coalesce(string_agg(body, E'\\n' ORDER BY body COLLATE "C"), ''), 'UTF8')), 'hex') AS digest
    FROM (SELECT to_jsonb(t)::text AS body FROM ${publicRelation(name)} t) snapshot
  `
    )
    .join(' UNION ALL ');
  const { rows } = await client.query(sql);
  return new Map(rows.map((row) => [row.name, row]));
}

function checkUnchanged(before, after, tables) {
  for (const name of tables) {
    const previous = before.get(name);
    const current = after.get(name);
    if (previous.rows !== current.rows || previous.digest !== current.digest) {
      throw new Error(`Rows changed unexpectedly in ${name}`);
    }
  }
}

const rowCounts = (data) =>
  Object.fromEntries([...data].map(([name, record]) => [name, record.rows]));

async function rehearse(client, mode) {
  const dry = mode === '--dry-run';
  const transaction = dry ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN';
  await client.query(transaction);
  try {
    await client.query(
      "SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '30s'; SET LOCAL row_security = off"
    );
    await client.query("SET LOCAL TIME ZONE 'UTC'");
    const target = await client.query(`
      SELECT current_database() AS database, host(inet_server_addr()) AS server,
             inet_server_port() AS port
    `);
    const actual = target.rows[0];
    if (
      actual.database !== client.database ||
      actual.server !== '127.0.0.1' ||
      actual.port !== client.port
    ) {
      throw new Error(
        'PostgreSQL reported a different server or database from the requested restore target.'
      );
    }
    const { tables, resetTables } = await inspectSchema(client);
    if (!dry) {
      await client.query(
        `LOCK TABLE ${tables.map(publicRelation).join(', ')} IN ACCESS EXCLUSIVE MODE`
      );
      const lockedSchema = await inspectSchema(client);
      if (lockedSchema.tables.join(',') !== tables.join(',')) {
        throw new Error('The public schema changed while waiting for reset locks.');
      }
    }
    const dependencies = await inspectDependencies(client, resetTables);
    await verifyForeignKeys(client, dependencies);
    const before = await snapshot(client, tables);
    const report = {
      target: actual,
      mode,
      preserve,
      reset: resetTables,
      dependencies,
      foreignKeysVerified: dependencies.length,
      before: rowCounts(before),
    };
    if (dry) {
      await client.query('ROLLBACK');
      return report;
    }

    await client.query(
      `TRUNCATE TABLE ${resetTables.map(publicRelation).join(', ')} CONTINUE IDENTITY RESTRICT`
    );
    const after = await snapshot(client, tables);
    if (resetTables.some((name) => after.get(name).rows !== 0)) {
      throw new Error('Residual rows detected after reset.');
    }
    checkUnchanged(before, after, preserve);
    await verifyForeignKeys(client, dependencies);
    report.after = rowCounts(after);
    report.accountsAndMetadataVerified = true;
    if (mode === '--apply') {
      await client.query('COMMIT');
      report.committed = true;
      return report;
    }

    if (mode === '--simulate-failure') {
      try {
        await client.query('SELECT 1 / 0');
      } catch (error) {
        if (error.code !== '22012') throw error;
        report.expectedFailure = error.code;
      }
      if (!report.expectedFailure) throw new Error('Failed to exercise transaction abort.');
    }
    await client.query('ROLLBACK');
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query('SET LOCAL row_security = off');
    await client.query("SET LOCAL TIME ZONE 'UTC'");
    const restored = await snapshot(client, tables);
    checkUnchanged(before, restored, tables);
    await verifyForeignKeys(client, dependencies);
    await client.query('ROLLBACK');
    report.afterRollback = rowCounts(restored);
    report.rolledBack = true;
    return report;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const mode = args[0] ?? '--dry-run';
  if (
    args.length > 1 ||
    !['--dry-run', '--rollback', '--simulate-failure', '--apply'].includes(mode)
  ) {
    throw new Error(
      'Usage: rehearseReset.js [--dry-run | --rollback | --simulate-failure | --apply]'
    );
  }
  const database = process.env.LUCID_RESET_DB || '';
  const port = Number(process.env.LUCID_RESET_PORT);
  if (
    !/^lucid_restore_[a-z0-9_]+$/.test(database) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new Error(
      'Set LUCID_RESET_DB to a lucid_restore_* database and set LUCID_RESET_PORT explicitly.'
    );
  }
  if (!process.env.LUCID_RESET_USER || !process.env.LUCID_RESET_PASSWORD) {
    throw new Error(
      'Set the credentials of the isolated restore through LUCID_RESET_USER and LUCID_RESET_PASSWORD.'
    );
  }
  const client = new pg.Client({
    host: '127.0.0.1',
    port,
    database,
    user: process.env.LUCID_RESET_USER,
    password: process.env.LUCID_RESET_PASSWORD,
    ssl: false,
    connectionTimeoutMillis: 5000,
  });
  await client.connect();
  try {
    console.log(JSON.stringify(await rehearse(client, mode), null, 2));
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(`[LUCID Reset] ${error.message}`);
  process.exitCode = 1;
});

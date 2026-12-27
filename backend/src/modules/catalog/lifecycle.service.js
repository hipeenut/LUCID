import { pool, withTransaction } from '../../config/db.js';
import { env } from '../../config/env.js';
import { removeLocalImageIfOwned } from '../../services/storage.service.js';
import { runR2Cleanup } from '../../services/storageCleanup.service.js';
import { AppError } from '../../utils/errors.js';

export const MARKETING_KINDS = ['promotions', 'vouchers', 'flash-sales'];
export const RECYCLABLE_KINDS = [
  'brands',
  'categories',
  'products',
  'variants',
  'colors',
  'sizes',
  'suppliers',
  'banners',
  ...MARKETING_KINDS,
];
export const ALL_LIFECYCLE_KINDS = [...RECYCLABLE_KINDS, 'recommendations', 'users', 'reviews'];

const IMAGE_OWNING_KINDS = new Set([
  'products',
  'variants',
  'brands',
  'categories',
  'colors',
  'sizes',
  'banners',
]);

export function getAllowedKindsForRoles(roles = []) {
  if (roles.includes('ADMIN')) return ALL_LIFECYCLE_KINDS;
  return [
    ...(roles.includes('WAREHOUSE_STAFF') ? ['suppliers'] : []),
    ...(roles.includes('PROMOTION_STAFF') ? [...MARKETING_KINDS, 'recommendations'] : []),
  ];
}

export async function getLifecycleImpact(client, kind, selected) {
  const result = await client.query(
    `SELECT fn_lifecycle_preview($1,$2::bigint[]) ||
    CASE WHEN $1='categories' THEN jsonb_build_object('categories',(
      WITH RECURSIVE tree(id) AS (SELECT category_id FROM categories WHERE category_id=ANY($2::bigint[])
        UNION SELECT category_id FROM categories JOIN tree ON parent_id=id)
      SELECT count(*) FROM tree)) ELSE '{}'::jsonb END AS impact`,
    [kind, selected]
  );
  return result.rows[0].impact;
}

async function orderIdsForOperation(client, kind, idsList, operation) {
  if (kind !== 'categories' || idsList.length < 2 || !['restore', 'purge'].includes(operation)) {
    return idsList;
  }
  const { rows } = await client.query(
    `WITH RECURSIVE depth_map(id, depth, path) AS (
       SELECT category_id, 0, ARRAY[category_id] FROM categories WHERE parent_id IS NULL
       UNION ALL
       SELECT c.category_id, d.depth + 1, d.path || c.category_id
       FROM categories c JOIN depth_map d ON c.parent_id = d.id
       WHERE NOT c.category_id = ANY(d.path)
     )
     SELECT req.id::text AS id
     FROM unnest($1::bigint[]) WITH ORDINALITY AS req(id, ord)
     LEFT JOIN depth_map d ON d.id = req.id
     ORDER BY COALESCE(d.depth, 0) ${operation === 'restore' ? 'ASC' : 'DESC'}, req.ord ASC`,
    [idsList]
  );
  return rows.map((r) => r.id);
}

async function cleanupNonR2PurgedImages() {
  const { rows } = await pool.query(
    `SELECT cleanup_id, image_url
     FROM storage_cleanup_jobs
     WHERE completed_at IS NULL AND next_attempt_at <= now()
     ORDER BY cleanup_id ASC
     LIMIT 25`
  );
  for (const job of rows) {
    const used = await pool.query(
      `SELECT 1 FROM product_images WHERE image_url = $1
       UNION ALL SELECT 1 FROM order_items WHERE image_url_snapshot = $1
       UNION ALL SELECT 1 FROM hero_banners WHERE image_url = $1 OR original_image_url = $1
       UNION ALL SELECT 1 FROM brands WHERE banner_image_url = $1 OR banner_original_image_url = $1
       LIMIT 1`,
      [job.image_url]
    );
    if (!used.rowCount) {
      await removeLocalImageIfOwned(job.image_url).catch(() => {});
    }
    await pool
      .query('UPDATE storage_cleanup_jobs SET completed_at = now() WHERE cleanup_id = $1', [
        job.cleanup_id,
      ])
      .catch(() => {});
  }
}

export async function listRecycleBin({ allowedKinds, kind, search, page, limit }) {
  const { rows } = await pool.query(
    `WITH matches AS (
      SELECT b.id::text, b.kind, b.label, b.previous_status AS "previousStatus", b.audit_id,
        a.created_at AS "archivedAt", a.reason, u.full_name AS actor, b.batch_id::text AS "batchId"
      FROM recycle_bin b JOIN data_lifecycle_audit a USING(audit_id) JOIN users u ON u.user_id=a.actor_id
      WHERE b.kind=ANY($1::text[]) AND ($2='' OR strpos(lower(concat_ws(' ',b.label,b.id,a.reason,u.full_name)),lower($2))>0)
    ), slice AS (SELECT * FROM matches ORDER BY audit_id DESC LIMIT $3 OFFSET $4)
    SELECT (SELECT count(*)::int FROM matches) AS total,
      coalesce(json_agg(slice ORDER BY audit_id DESC),'[]') AS data FROM slice`,
    [kind ? [kind] : allowedKinds, search, limit, (page - 1) * limit]
  );
  return {
    ...rows[0],
    page,
    limit,
    kinds: allowedKinds.filter((k) => RECYCLABLE_KINDS.includes(k)),
  };
}

export async function getRecycleBinItemDetail(kind, entityId) {
  const {
    rows: [item],
  } = await pool.query(
    `SELECT b.id::text,b.kind,b.label,b.previous_status AS "previousStatus",
      a.created_at AS "archivedAt",a.reason,u.full_name AS actor,b.batch_id::text AS "batchId",
      fn_recycle_reason(b.kind,b.id,'restore') AS "restoreReason",fn_recycle_reason(b.kind,b.id,'purge') AS "purgeReason",
      fn_recycle_purge_impact(b.kind,b.id) AS "purgeImpact",
      (SELECT count(*)::int FROM recycle_bin z WHERE z.batch_id=b.batch_id AND z.id IS NOT NULL AND z.audit_id<>b.audit_id) AS "relatedCount"
      FROM recycle_bin b JOIN data_lifecycle_audit a USING(audit_id) JOIN users u ON u.user_id=a.actor_id
      WHERE b.kind=$1 AND b.id=$2`,
    [kind, entityId]
  );
  if (!item) throw AppError.notFound('ARCHIVE_NOT_FOUND', 'Bản ghi không còn trong thùng rác.');
  return item;
}

export async function executeLifecycleMutation({
  kind,
  ids,
  reason,
  includeChildren = false,
  actorId,
  operation,
}) {
  const outcome = await withTransaction(async (client) => {
    // Only archive/delete/restore/purge of sellable catalog items serialize against checkout (120037)
    if (kind !== 'banners' && kind !== 'recommendations' && kind !== 'reviews') {
      await client.query('SELECT pg_advisory_xact_lock(120037)');
    }
    const impact = operation === 'delete' ? await getLifecycleImpact(client, kind, ids) : undefined;
    const orderedIds = await orderIdsForOperation(client, kind, ids, operation);
    const results = [];
    for (const entityId of orderedIds) {
      await client.query('SAVEPOINT lifecycle_item');
      try {
        const args = [kind, entityId, actorId, reason];
        const { rows } =
          operation === 'delete'
            ? await client.query('SELECT fn_delete_lifecycle($1,$2,$3,$4) AS result', args)
            : await client.query('SELECT fn_recycle($1,$2,$3,$4,$5,$6) AS result', [
                ...args,
                operation,
                !!includeChildren,
              ]);
        results.push(rows[0].result);
      } catch (error) {
        if (
          !['23503', '23505', '23514', '23P01', 'P0001'].includes(error.code) ||
          error.message.startsWith('FORBIDDEN::')
        )
          throw error;
        await client.query('ROLLBACK TO SAVEPOINT lifecycle_item');
        results.push({
          id: entityId,
          kind,
          action: 'blocked',
          reason:
            error.code === 'P0001' && error.message.includes('::')
              ? error.message.split('::')[1]
              : 'Dữ liệu còn tham chiếu hoặc vi phạm ràng buộc nghiệp vụ.',
        });
      }
      await client.query('RELEASE SAVEPOINT lifecycle_item');
    }
    return { results, impact };
  });

  if (
    operation === 'purge' &&
    IMAGE_OWNING_KINDS.has(kind) &&
    outcome.results.some((r) => r.action === 'deleted')
  ) {
    if (env.storage.driver === 'r2') {
      await runR2Cleanup({ limit: 25 }).catch(() => {});
    } else {
      await cleanupNonR2PurgedImages().catch(() => {});
    }
  }
  return outcome;
}

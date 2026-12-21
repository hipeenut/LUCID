import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../config/db.js';
import { env } from '../../config/env.js';
import { authenticate } from '../../middlewares/auth.middleware.js';
import { bigIntIdSchema, validate } from '../../middlewares/validate.middleware.js';
import { runR2Cleanup } from '../../services/storageCleanup.service.js';
import { AppError } from '../../utils/errors.js';

const marketing = ['promotions', 'vouchers', 'flash-sales'];
const recyclable = [
  'brands',
  'categories',
  'products',
  'variants',
  'colors',
  'sizes',
  'suppliers',
  'banners',
  ...marketing,
];
const kinds = [...recyclable, 'recommendations', 'users', 'reviews'];
const id = bigIntIdSchema.refine(
  (x) => x.length < 19 || (x.length === 19 && x <= '9223372036854775807')
);
const ids = z
  .array(id)
  .min(1)
  .max(100)
  .refine((values) => new Set(values).size === values.length);
const reason = z.string().trim().min(1).max(300);

function allowed(req) {
  const roles = req.user.roles;
  if (roles.includes('ADMIN')) return kinds;
  return [
    ...(roles.includes('WAREHOUSE_STAFF') ? ['suppliers'] : []),
    ...(roles.includes('PROMOTION_STAFF') ? [...marketing, 'recommendations'] : []),
  ];
}

function authorize(req, _res, next) {
  const requested = req.validatedParams?.kind || req.validatedQuery?.kind;
  const scope = allowed(req);
  if (scope.length && (!requested || scope.includes(requested))) return next();
  return next(AppError.forbidden('FORBIDDEN', 'Không có quyền quản lý dữ liệu này.'));
}

async function getImpact(client, kind, selected) {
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

const IMAGE_OWNING_KINDS = new Set([
  'products',
  'variants',
  'brands',
  'categories',
  'colors',
  'sizes',
  'banners',
]);

async function mutate(req, res, operation) {
  const { kind } = req.validatedParams;
  const body = req.validatedBody;
  const outcome = await withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(120037)');
    const impact = operation === 'delete' ? await getImpact(client, kind, body.ids) : undefined;
    const orderedIds = await orderIdsForOperation(client, kind, body.ids, operation);
    const results = [];
    for (const entityId of orderedIds) {
      await client.query('SAVEPOINT lifecycle_item');
      try {
        const args = [kind, entityId, req.user.userId, body.reason];
        const { rows } =
          operation === 'delete'
            ? await client.query('SELECT fn_delete_lifecycle($1,$2,$3,$4) AS result', args)
            : await client.query('SELECT fn_recycle($1,$2,$3,$4,$5,$6) AS result', [
                ...args,
                operation,
                !!body.includeChildren,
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
    env.storage.driver === 'r2' &&
    outcome.results.some((r) => r.action === 'deleted')
  ) {
    await runR2Cleanup({ limit: 25 }).catch(() => {});
  }
  res.json(outcome);
}

export function createLifecycleRouter() {
  const router = Router();
  const params = z.object({ kind: z.enum(kinds) });
  const binParams = z.object({ kind: z.enum(recyclable) });
  const query = z.object({
    kind: z.enum(recyclable).optional(),
    search: z.string().trim().max(150).default(''),
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(15),
  });
  router.get(
    '/admin/recycle-bin',
    authenticate,
    validate({ query }),
    authorize,
    async (req, res) => {
      const { kind, search, page, limit } = req.validatedQuery;
      const { rows } = await pool.query(
        `WITH matches AS (
      SELECT b.id::text, b.kind, b.label, b.previous_status AS "previousStatus", b.audit_id,
        a.created_at AS "archivedAt", a.reason, u.full_name AS actor, b.batch_id::text AS "batchId"
      FROM recycle_bin b JOIN data_lifecycle_audit a USING(audit_id) JOIN users u ON u.user_id=a.actor_id
      WHERE b.kind=ANY($1::text[]) AND ($2='' OR strpos(lower(concat_ws(' ',b.label,b.id,a.reason,u.full_name)),lower($2))>0)
    ), slice AS (SELECT * FROM matches ORDER BY audit_id DESC LIMIT $3 OFFSET $4)
    SELECT (SELECT count(*)::int FROM matches) AS total,
      coalesce(json_agg(slice ORDER BY audit_id DESC),'[]') AS data FROM slice`,
        [kind ? [kind] : allowed(req), search, limit, (page - 1) * limit]
      );
      res.json({
        ...rows[0],
        page,
        limit,
        kinds: allowed(req).filter((k) => recyclable.includes(k)),
      });
    }
  );
  router.get(
    '/admin/recycle-bin/:kind/:id',
    authenticate,
    validate({ params: binParams.extend({ id }) }),
    authorize,
    async (req, res) => {
      const { kind, id: entityId } = req.validatedParams;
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
      res.json(item);
    }
  );
  router.post(
    '/admin/lifecycle/:kind/preview',
    authenticate,
    validate({ params, body: z.object({ ids }) }),
    authorize,
    async (req, res) =>
      res.json(await getImpact(pool, req.validatedParams.kind, req.validatedBody.ids))
  );
  router.post(
    '/admin/lifecycle/:kind/delete',
    authenticate,
    validate({ params, body: z.object({ ids, reason }) }),
    authorize,
    (req, res) => mutate(req, res, 'delete')
  );
  router.post(
    '/admin/lifecycle/:kind/restore',
    authenticate,
    validate({
      params: binParams,
      body: z.object({ ids, reason, includeChildren: z.boolean().optional() }),
    }),
    authorize,
    (req, res) => mutate(req, res, 'restore')
  );
  router.post(
    '/admin/recycle-bin/:kind/purge',
    authenticate,
    validate({
      params: binParams,
      body: z.object({ ids, reason, confirmPermanent: z.literal(true) }),
    }),
    authorize,
    (req, res) => mutate(req, res, 'purge')
  );
  return router;
}

import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../config/db.js';
import { authenticate } from '../../middlewares/auth.middleware.js';
import { bigIntIdSchema, validate } from '../../middlewares/validate.middleware.js';
import { AppError } from '../../utils/errors.js';

const kinds = ['brands', 'categories', 'products', 'variants', 'colors', 'sizes',
  'promotions', 'vouchers', 'flash-sales', 'recommendations', 'users', 'reviews'];
const promotionKinds = new Set(['promotions', 'vouchers', 'flash-sales', 'recommendations']);
const params = z.object({ kind: z.enum(kinds) });
const ids = z.array(bigIntIdSchema).min(1).max(100).refine((values) => new Set(values).size === values.length);
const reason = z.string().trim().min(1).max(300);
const restoreTargets = {
  colors: ['colors','color_id','ACTIVE'],
  sizes: ['sizes','size_id','ACTIVE'],
  brands: ['brands','brand_id','ACTIVE'],
  categories: ['categories','category_id','ACTIVE'],
  products: ['products','product_id','ACTIVE'],
  variants: ['product_variants','variant_id','ACTIVE']
};

function authorize(req, _res, next) {
  if (req.user.roles.includes('ADMIN') ||
    (req.user.roles.includes('PROMOTION_STAFF') && promotionKinds.has(req.validatedParams.kind))) {
    return next();
  }
  return next(AppError.forbidden('FORBIDDEN', 'Không có quyền quản lý dữ liệu này.'));
}

async function getImpact(client, kind, selected) {
  const result = await client.query('SELECT fn_lifecycle_preview($1,$2::bigint[]) AS impact', [kind, selected]);
  return result.rows[0].impact;
}

export function createLifecycleRouter() {
  const router = Router();
  router.post('/admin/lifecycle/:kind/preview', authenticate, validate({ params, body: z.object({ ids }) }), authorize,
    async (req, res) => res.json(await getImpact(pool, req.validatedParams.kind, req.validatedBody.ids))
  );
  router.post('/admin/lifecycle/:kind/delete', authenticate,
    validate({ params, body: z.object({ ids, reason }) }), authorize, async (req, res) => {
      const kind = req.validatedParams.kind;
      const selected = req.validatedBody.ids;
      const outcome = await withTransaction(async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(120037)');
        const impact = await getImpact(client, kind, selected);
        const results = [];
        for (const id of selected) {
          await client.query('SAVEPOINT lifecycle_item');
          try {
            const result = await client.query('SELECT fn_delete_lifecycle($1,$2,$3,$4) AS result',
              [kind, id, req.user.userId, req.validatedBody.reason]);
            results.push(result.rows[0].result);
          } catch (error) {
            if (error.code !== '23503') throw error;
            await client.query('ROLLBACK TO SAVEPOINT lifecycle_item');
            results.push({ id, action: 'blocked', reason: 'Dữ liệu đang được tham chiếu, vui lòng lưu trữ.' });
          }
          await client.query('RELEASE SAVEPOINT lifecycle_item');
        }
        return { results, impact };
      });
      res.json(outcome);
    });
  router.post('/admin/lifecycle/:kind/restore', authenticate,
    validate({ params, body: z.object({ ids, reason }) }), authorize, async (req, res) => {
      const target = restoreTargets[req.validatedParams.kind];
      if (!target) throw AppError.badRequest('INVALID_RESTORE_TARGET', 'Dữ liệu này cần được khôi phục từ màn hình nghiệp vụ.');
      const [table, idColumn, status] = target;
      const results = await withTransaction(async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(120037)');
        const result = [];
        for (const id of req.validatedBody.ids) {
          const updated = await client.query(
            `UPDATE ${table} SET status=$1 WHERE ${idColumn}=$2 AND status='INACTIVE' RETURNING ${idColumn}`, [status,id]);
          result.push({ id, action: updated.rowCount ? 'restored' : 'blocked' });
        }
        return result;
      }, { actorId: req.user.userId, reason: req.validatedBody.reason });
      res.json({ results });
    });
  return router;
}

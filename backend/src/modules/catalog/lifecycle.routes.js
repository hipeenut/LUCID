import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { authenticate, writeRateLimiter } from '../../middlewares/auth.middleware.js';
import { bigIntIdSchema, validate } from '../../middlewares/validate.middleware.js';
import { AppError } from '../../utils/errors.js';
import {
  ALL_LIFECYCLE_KINDS,
  executeLifecycleMutation,
  getAllowedKindsForRoles,
  getLifecycleImpact,
  getRecycleBinItemDetail,
  listRecycleBin,
  RECYCLABLE_KINDS,
} from './lifecycle.service.js';

const id = bigIntIdSchema.refine(
  (x) => x.length < 19 || (x.length === 19 && x <= '9223372036854775807')
);
const ids = z
  .array(id)
  .min(1)
  .max(100)
  .refine((values) => new Set(values).size === values.length);
const reason = z.string().trim().min(1).max(300);

function authorize(req, _res, next) {
  const requested = req.validatedParams?.kind || req.validatedQuery?.kind;
  const scope = getAllowedKindsForRoles(req.user.roles);
  if (scope.length && (!requested || scope.includes(requested))) return next();
  return next(AppError.forbidden('FORBIDDEN', 'Không có quyền quản lý dữ liệu này.'));
}

export function createLifecycleRouter() {
  const router = Router();
  const params = z.object({ kind: z.enum(ALL_LIFECYCLE_KINDS) });
  const binParams = z.object({ kind: z.enum(RECYCLABLE_KINDS) });
  const query = z.object({
    kind: z.enum(RECYCLABLE_KINDS).optional(),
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
      res.json(
        await listRecycleBin({
          allowedKinds: getAllowedKindsForRoles(req.user.roles),
          kind,
          search,
          page,
          limit,
        })
      );
    }
  );

  router.get(
    '/admin/recycle-bin/:kind/:id',
    authenticate,
    validate({ params: binParams.extend({ id }) }),
    authorize,
    async (req, res) => {
      res.json(await getRecycleBinItemDetail(req.validatedParams.kind, req.validatedParams.id));
    }
  );

  router.post(
    '/admin/lifecycle/:kind/preview',
    authenticate,
    validate({ params, body: z.object({ ids }) }),
    authorize,
    async (req, res) =>
      res.json(await getLifecycleImpact(pool, req.validatedParams.kind, req.validatedBody.ids))
  );

  router.post(
    '/admin/lifecycle/:kind/delete',
    authenticate,
    writeRateLimiter,
    validate({ params, body: z.object({ ids, reason }) }),
    authorize,
    async (req, res) =>
      res.json(
        await executeLifecycleMutation({
          kind: req.validatedParams.kind,
          ids: req.validatedBody.ids,
          reason: req.validatedBody.reason,
          actorId: req.user.userId,
          operation: 'delete',
        })
      )
  );

  router.post(
    '/admin/lifecycle/:kind/restore',
    authenticate,
    writeRateLimiter,
    validate({
      params: binParams,
      body: z.object({ ids, reason, includeChildren: z.boolean().optional() }),
    }),
    authorize,
    async (req, res) =>
      res.json(
        await executeLifecycleMutation({
          kind: req.validatedParams.kind,
          ids: req.validatedBody.ids,
          reason: req.validatedBody.reason,
          includeChildren: req.validatedBody.includeChildren,
          actorId: req.user.userId,
          operation: 'restore',
        })
      )
  );

  router.post(
    '/admin/recycle-bin/:kind/purge',
    authenticate,
    writeRateLimiter,
    validate({
      params: binParams,
      body: z.object({ ids, reason, confirmPermanent: z.literal(true) }),
    }),
    authorize,
    async (req, res) =>
      res.json(
        await executeLifecycleMutation({
          kind: req.validatedParams.kind,
          ids: req.validatedBody.ids,
          reason: req.validatedBody.reason,
          actorId: req.user.userId,
          operation: 'purge',
        })
      )
  );

  return router;
}

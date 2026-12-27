import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRoles, writeRateLimiter } from '../../middlewares/auth.middleware.js';
import { bigIntIdSchema, validate } from '../../middlewares/validate.middleware.js';
import { parsePagination } from '../../utils/pagination.js';
import * as reviewsService from './reviews.service.js';

export function createReviewsRouter() {
  const router = Router();

  router.get('/reviews/mine', authenticate, requireRoles('CUSTOMER'), async (req, res) => {
    res.status(200).json(await reviewsService.listMyReviews(req.user.userId));
  });

  router.post(
    '/reviews',
    authenticate,
    requireRoles('CUSTOMER'),
    writeRateLimiter,
    validate({
      body: z.object({
        orderItemId: bigIntIdSchema,
        rating: z.number().int().min(1).max(5),
        content: z.string().trim().max(2000).nullable().optional(),
      }),
    }),
    async (req, res) => {
      res.status(201).json(await reviewsService.createReview(req.user.userId, req.validatedBody));
    }
  );

  router.patch(
    '/reviews/:reviewId',
    authenticate,
    requireRoles('CUSTOMER'),
    validate({
      params: z.object({ reviewId: bigIntIdSchema }),
      body: z.object({
        rating: z.number().int().min(1).max(5).optional(),
        content: z.string().trim().max(2000).nullable().optional(),
      }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await reviewsService.updateReview(
            req.user.userId,
            req.validatedParams.reviewId,
            req.validatedBody
          )
        );
    }
  );

  // Admin moderation
  router.get(
    '/admin/reviews',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      query: z.object({
        status: z.enum(['VISIBLE', 'HIDDEN', '']).optional(),
        rating: z
          .union([z.string().regex(/^[1-5]$/), z.literal('')])
          .optional()
          .transform((v) => (v ? Number(v) : undefined)),
        productId: z
          .union([z.string().regex(/^\d+$/), z.literal('')])
          .optional()
          .transform((v) => (v ? v : undefined)),
        page: z.string().optional(),
        limit: z.string().optional(),
      }),
    }),
    async (req, res) => {
      const pg = parsePagination(req.query);
      const q = req.validatedQuery;
      res.status(200).json(
        await reviewsService.listAdminReviews({
          status: q.status || undefined,
          rating: q.rating,
          productId: q.productId,
          ...pg,
        })
      );
    }
  );

  router.patch(
    '/admin/reviews/:reviewId/status',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      params: z.object({ reviewId: bigIntIdSchema }),
      body: z.object({
        status: z.enum(['VISIBLE', 'HIDDEN']),
        hiddenReason: z.string().trim().max(500).nullable().optional(),
        reason: z.string().trim().max(500).nullable().optional(),
      }),
    }),
    async (req, res) => {
      const body = req.validatedBody;
      res.status(200).json(
        await reviewsService.moderateReview(req.validatedParams.reviewId, req.user.userId, {
          status: body.status,
          hiddenReason: body.hiddenReason ?? body.reason ?? null,
        })
      );
    }
  );

  return router;
}

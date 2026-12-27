import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRoles, writeRateLimiter } from '../../middlewares/auth.middleware.js';
import {
  bigIntIdSchema,
  moneyInputSchema,
  validate,
} from '../../middlewares/validate.middleware.js';
import { parsePagination } from '../../utils/pagination.js';
import * as promotionsService from './promotions.service.js';

const PROMO_WRITE_ROLES = ['PROMOTION_STAFF', 'ADMIN'];
const PROMO_READ_ROLES = ['PROMOTION_STAFF', 'ORDER_STAFF', 'ADMIN'];

const promotionSchema = z.object({
  name: z.string().trim().min(2).max(180),
  description: z.string().nullable().optional(),
  type: z.enum(['PERCENTAGE', 'FLASH_SALE', 'BUY_X_GET_Y', 'VOUCHER', 'FREE_SHIPPING']),
  discountType: z.enum(['PERCENT', 'FIXED_AMOUNT', 'GIFT', 'FREE_SHIP']),
  discountValue: moneyInputSchema,
  minOrderValue: moneyInputSchema.optional(),
  maxDiscount: moneyInputSchema.nullable().optional(),
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
  usageLimit: z.number().int().min(1).max(2147483647).nullable().optional(),
  perUserLimit: z.number().int().min(1).max(2147483647).nullable().optional(),
  priority: z.number().int().min(0).max(2147483647).optional(),
  status: z.enum(['DRAFT', 'ACTIVE', 'PAUSED', 'ENDED']).optional(),
  voucherCode: z.string().trim().min(2).max(50).optional(),
  products: z
    .array(
      z.object({
        variantId: bigIntIdSchema,
        quantityLimit: z.number().int().min(1).max(2147483647).nullable().optional(),
      })
    )
    .optional(),
  gifts: z
    .array(
      z.object({
        buyVariantId: bigIntIdSchema,
        giftVariantId: bigIntIdSchema,
        buyQty: z.number().int().min(1).max(2147483647),
        giftQty: z.number().int().min(1).max(2147483647),
        maxGiftPerOrder: z.number().int().min(1).max(2147483647).nullable().optional(),
      })
    )
    .optional(),
});

export function createPromotionsRouter() {
  const router = Router();

  // ==================== CUSTOMER SAVED VOUCHER WALLET ====================
  router.get('/vouchers/saved', authenticate, requireRoles('CUSTOMER'), async (req, res) => {
    res
      .status(200)
      .json({ data: await promotionsService.listCustomerSavedVouchers(req.user.userId) });
  });

  router.get('/vouchers/available', authenticate, requireRoles('CUSTOMER'), async (req, res) => {
    res
      .status(200)
      .json({ data: await promotionsService.listAvailableVouchersForCustomer(req.user.userId) });
  });

  router.post(
    '/vouchers/saved',
    authenticate,
    requireRoles('CUSTOMER'),
    writeRateLimiter,
    validate({
      body: z
        .object({
          voucherId: bigIntIdSchema.optional(),
          code: z.string().trim().min(2).max(50).optional(),
        })
        .refine((b) => Boolean(b.voucherId || b.code), {
          message: 'Cần truyền voucherId hoặc code để lưu voucher.',
        }),
    }),
    async (req, res) => {
      res
        .status(201)
        .json(await promotionsService.saveCustomerVoucher(req.user.userId, req.validatedBody));
    }
  );

  router.delete(
    '/vouchers/saved/:voucherId',
    authenticate,
    requireRoles('CUSTOMER'),
    validate({ params: z.object({ voucherId: bigIntIdSchema }) }),
    async (req, res) => {
      await promotionsService.removeCustomerSavedVoucher(
        req.user.userId,
        req.validatedParams.voucherId
      );
      res.status(204).end();
    }
  );

  router.get(
    '/admin/promotions',
    authenticate,
    requireRoles(...PROMO_READ_ROLES),
    validate({
      query: z.object({
        type: z
          .enum(['PERCENTAGE', 'FLASH_SALE', 'BUY_X_GET_Y', 'VOUCHER', 'FREE_SHIPPING', ''])
          .optional(),
        status: z.enum(['DRAFT', 'ACTIVE', 'PAUSED', 'ENDED', '']).optional(),
        search: z.string().max(120).optional(),
        page: z.string().optional(),
        limit: z.string().optional(),
      }),
    }),
    async (req, res) => {
      const pg = parsePagination(req.query);
      const q = req.validatedQuery;
      res.status(200).json(
        await promotionsService.listPromotions({
          type: q.type || undefined,
          search: q.search || undefined,
          status: q.status || undefined,
          ...pg,
        })
      );
    }
  );

  router.post(
    '/admin/promotions',
    authenticate,
    requireRoles(...PROMO_WRITE_ROLES),
    validate({
      body: promotionSchema.extend({ discountValue: moneyInputSchema.default('0.00') }),
    }),
    async (req, res) => {
      res
        .status(201)
        .json(await promotionsService.createPromotion(req.user.userId, req.validatedBody));
    }
  );

  router.get(
    '/admin/promotions/:promotionId',
    authenticate,
    requireRoles(...PROMO_READ_ROLES),
    validate({ params: z.object({ promotionId: bigIntIdSchema }) }),
    async (req, res) => {
      res
        .status(200)
        .json(await promotionsService.getPromotionDetail(req.validatedParams.promotionId));
    }
  );

  router.patch(
    '/admin/promotions/:promotionId',
    authenticate,
    requireRoles(...PROMO_WRITE_ROLES),
    validate({
      params: z.object({ promotionId: bigIntIdSchema }),
      body: promotionSchema.partial().strict(),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await promotionsService.updatePromotion(
            req.validatedParams.promotionId,
            req.validatedBody
          )
        );
    }
  );

  router.patch(
    '/admin/promotions/:promotionId/status',
    authenticate,
    requireRoles(...PROMO_WRITE_ROLES),
    validate({
      params: z.object({ promotionId: bigIntIdSchema }),
      body: z.object({ status: z.enum(['ACTIVE', 'PAUSED', 'ENDED']) }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await promotionsService.updatePromotionStatus(
            req.validatedParams.promotionId,
            req.validatedBody.status
          )
        );
    }
  );

  router.get(
    '/admin/vouchers',
    authenticate,
    requireRoles(...PROMO_READ_ROLES),
    validate({
      query: z.object({
        search: z.string().max(120).optional(),
        status: z.enum(['ACTIVE', 'PAUSED', 'EXPIRED', '']).optional(),
        promotionId: z
          .union([bigIntIdSchema, z.literal('')])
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
        await promotionsService.listVouchers({
          search: q.search || undefined,
          status: q.status || undefined,
          promotionId: q.promotionId,
          ...pg,
        })
      );
    }
  );

  router.post(
    '/admin/vouchers',
    authenticate,
    requireRoles(...PROMO_WRITE_ROLES),
    validate({
      body: z.object({
        promotionId: bigIntIdSchema,
        code: z.string().trim().min(2).max(50),
        usageLimit: z.number().int().min(1).max(2147483647).nullable().optional(),
      }),
    }),
    async (req, res) => {
      res.status(201).json(await promotionsService.createVoucher(req.validatedBody));
    }
  );

  router.patch(
    '/admin/vouchers/:voucherId',
    authenticate,
    requireRoles(...PROMO_WRITE_ROLES),
    validate({
      params: z.object({ voucherId: bigIntIdSchema }),
      body: z.object({
        status: z.enum(['ACTIVE', 'PAUSED', 'EXPIRED']).optional(),
        usageLimit: z.number().int().min(1).max(2147483647).nullable().optional(),
      }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await promotionsService.updateVoucher(req.validatedParams.voucherId, req.validatedBody)
        );
    }
  );

  return router;
}

import { dateRangeError } from '../../../../shared/dateRange.js';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRoles } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { parsePagination } from '../../utils/pagination.js';
import * as reportsService from './reports.service.js';

const optionalDateQuery = z
  .union([
    z.string().refine((v) => !dateRangeError(v, null), 'Ngày không hợp lệ (YYYY-MM-DD).'),
    z.literal(''),
  ])
  .optional()
  .transform((v) => (v ? v : null));

const optionalTierQuery = z
  .union([z.enum(['MEMBER', 'SILVER', 'GOLD', 'DIAMOND']), z.literal('')])
  .optional()
  .transform((v) => (v ? v : null));

const dateRangeQuerySchema = z
  .object({ from: optionalDateQuery, to: optionalDateQuery })
  .passthrough()
  .refine((q) => !dateRangeError(q.from, q.to), {
    message: 'Khoảng ngày không hợp lệ: ngày bắt đầu phải trước hoặc bằng ngày kết thúc.',
    path: ['from'],
  });

const customerReportQuerySchema = z
  .object({ from: optionalDateQuery, to: optionalDateQuery, tier: optionalTierQuery })
  .passthrough()
  .refine((q) => !dateRangeError(q.from, q.to), {
    message: 'Khoảng ngày không hợp lệ: ngày bắt đầu phải trước hoặc bằng ngày kết thúc.',
    path: ['from'],
  });

const validateDateRange = validate({ query: dateRangeQuerySchema });

export function createReportsRouter() {
  const router = Router();

  router.get(
    '/admin/dashboard',
    authenticate,
    requireRoles('ADMIN', 'WAREHOUSE_STAFF', 'ORDER_STAFF', 'PROMOTION_STAFF'),
    async (req, res) => {
      res.status(200).json(await reportsService.getDashboardOverview(req.user.roles));
    }
  );

  router.get(
    '/admin/reports/revenue',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      query: z
        .object({
          granularity: z.enum(['day', 'month', 'year', '']).optional(),
          from: optionalDateQuery,
          to: optionalDateQuery,
        })
        .refine((q) => !dateRangeError(q.from, q.to), {
          message: 'Khoảng ngày không hợp lệ: ngày bắt đầu phải trước hoặc bằng ngày kết thúc.',
          path: ['from'],
        }),
    }),
    async (req, res) => {
      const q = req.validatedQuery;
      res.status(200).json(
        await reportsService.getRevenueReport({
          granularity: q.granularity || 'day',
          from: q.from,
          to: q.to,
        })
      );
    }
  );

  router.get(
    '/admin/reports/profit',
    authenticate,
    requireRoles('ADMIN'),
    validateDateRange,
    async (req, res) => {
      res.status(200).json(
        await reportsService.getProfitReport({
          from: req.validatedQuery.from,
          to: req.validatedQuery.to,
        })
      );
    }
  );

  router.get(
    '/admin/reports/best-sellers',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      query: z
        .object({
          from: optionalDateQuery,
          to: optionalDateQuery,
          limit: z
            .union([
              z
                .string()
                .regex(/^\d+$/, 'Giới hạn phải là số nguyên từ 1 đến 100.')
                .refine((v) => Number(v) >= 1 && Number(v) <= 100, 'Giới hạn phải từ 1 đến 100.'),
              z.literal(''),
            ])
            .optional()
            .transform((v) => (v ? Number(v) : 20)),
        })
        .refine((q) => !dateRangeError(q.from, q.to), {
          message: 'Khoảng ngày không hợp lệ: ngày bắt đầu phải trước hoặc bằng ngày kết thúc.',
          path: ['from'],
        }),
    }),
    async (req, res) => {
      res.status(200).json(
        await reportsService.getBestSellersReport({
          limit: req.validatedQuery.limit,
          from: req.validatedQuery.from,
          to: req.validatedQuery.to,
        })
      );
    }
  );

  router.get(
    '/admin/reports/inventory',
    authenticate,
    requireRoles('ADMIN', 'WAREHOUSE_STAFF'),
    validateDateRange,
    async (_req, res) => {
      res.status(200).json(await reportsService.getInventoryReport());
    }
  );

  router.get(
    '/admin/reports/customers',
    authenticate,
    requireRoles('ADMIN'),
    validate({ query: customerReportQuerySchema }),
    async (req, res) => {
      res.status(200).json(
        await reportsService.getCustomersReport({
          ...parsePagination(req.query),
          from: req.validatedQuery.from,
          to: req.validatedQuery.to,
          tier: req.validatedQuery.tier,
        })
      );
    }
  );

  router.get(
    '/admin/reports/membership',
    authenticate,
    requireRoles('ADMIN'),
    async (_req, res) => {
      res.status(200).json(await reportsService.getMembershipReport());
    }
  );

  router.get(
    '/admin/reports/pending-orders',
    authenticate,
    requireRoles('ADMIN', 'ORDER_STAFF'),
    async (_req, res) => {
      res.status(200).json(await reportsService.getPendingOrdersReport());
    }
  );

  router.get(
    '/admin/reports/promotions',
    authenticate,
    requireRoles('ADMIN', 'PROMOTION_STAFF'),
    validateDateRange,
    async (req, res) => {
      res.status(200).json(
        await reportsService.getPromotionsReport({
          from: req.validatedQuery.from,
          to: req.validatedQuery.to,
        })
      );
    }
  );

  router.get(
    '/admin/reports/order-status',
    authenticate,
    requireRoles('ADMIN', 'ORDER_STAFF'),
    validateDateRange,
    async (req, res) => {
      res.status(200).json(
        await reportsService.getOrderStatusReport({
          from: req.validatedQuery.from,
          to: req.validatedQuery.to,
        })
      );
    }
  );

  return router;
}

import { Router } from 'express';
import { z } from 'zod';
import { dateRangeError } from '../../../../shared/dateRange.js';
import { authenticate, requireRoles, writeRateLimiter } from '../../middlewares/auth.middleware.js';
import {
  bigIntIdSchema,
  cartSelectionSchema,
  moneyInputSchema,
  validate,
} from '../../middlewares/validate.middleware.js';
import { AppError } from '../../utils/errors.js';
import { parsePagination } from '../../utils/pagination.js';
import * as ordersService from './orders.service.js';

const ORDER_READ_ROLES = ['ORDER_STAFF', 'WAREHOUSE_STAFF', 'ADMIN'];
const ORDER_MANAGE_ROLES = ['ORDER_STAFF', 'ADMIN'];
const WH_ROLES = ['WAREHOUSE_STAFF', 'ADMIN'];

export function createOrdersRouter() {
  const router = Router();

  // ======================== CUSTOMER ORDERS (T13) ========================

  router.post(
    '/orders',
    authenticate,
    requireRoles('CUSTOMER'),
    writeRateLimiter,
    validate({
      body: z.object({
        addressId: bigIntIdSchema,
        selectedCartItemIds: cartSelectionSchema,
        expectedPreviewToken: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional(),
        voucherCode: z.string().trim().max(50).nullable().optional(),
        expectedTotal: moneyInputSchema.nullable().optional(),
        expectedGiftCount: z.number().int().min(0).max(1000).nullable().optional(),
      }),
    }),
    async (req, res) => {
      const rawIdem = req.headers['idempotency-key'];
      let idempotencyKey = null;
      if (rawIdem !== undefined) {
        if (typeof rawIdem !== 'string') {
          throw AppError.badRequest('VALIDATION_ERROR', 'Header Idempotency-Key không hợp lệ.');
        }
        const trimmed = rawIdem.trim();
        if (trimmed.length > 0) {
          if (trimmed.length < 8 || trimmed.length > 100) {
            throw AppError.badRequest(
              'VALIDATION_ERROR',
              'Header Idempotency-Key phải có độ dài từ 8 đến 100 ký tự.'
            );
          }
          idempotencyKey = trimmed;
        }
      }
      const result = await ordersService.createOrder(req.user.userId, {
        ...req.validatedBody,
        idempotencyKey,
      });
      res.status(result.idempotentReplay ? 200 : 201).json(result.order);
    }
  );

  router.get(
    '/orders',
    authenticate,
    requireRoles('CUSTOMER'),
    validate({
      query: z.object({
        status: z
          .enum([
            'PENDING',
            'CONFIRMED',
            'PACKING',
            'SHIPPING',
            'DELIVERY_FAILED',
            'DELIVERED',
            'COMPLETED',
            'CANCELLED',
            '',
          ])
          .optional(),
        page: z.string().optional(),
        limit: z.string().optional(),
      }),
    }),
    async (req, res) => {
      const pg = parsePagination(req.query);
      res.status(200).json(
        await ordersService.listCustomerOrders(req.user.userId, {
          status: req.validatedQuery.status || undefined,
          ...pg,
        })
      );
    }
  );

  router.get(
    '/orders/pending-capacity',
    authenticate,
    requireRoles('CUSTOMER'),
    async (req, res) => {
      res.json(await ordersService.getPendingOrderCapacity(req.user.userId));
    }
  );

  router.get(
    '/orders/:orderId',
    authenticate,
    requireRoles('CUSTOMER'),
    validate({ params: z.object({ orderId: bigIntIdSchema }) }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await ordersService.getCustomerOrderDetail(req.user.userId, req.validatedParams.orderId)
        );
    }
  );

  router.post(
    '/orders/:orderId/cancel',
    authenticate,
    requireRoles('CUSTOMER'),
    validate({
      params: z.object({ orderId: bigIntIdSchema }),
      body: z.object({ reason: z.string().trim().max(500).optional() }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await ordersService.cancelCustomerOrder(
            req.user.userId,
            req.validatedParams.orderId,
            req.validatedBody
          )
        );
    }
  );

  // ======================== ADMIN / STAFF ORDERS (T14) ========================

  router.get(
    '/admin/orders',
    authenticate,
    requireRoles(...ORDER_READ_ROLES),
    validate({
      query: z
        .object({
          status: z.string().max(40).optional(),
          search: z.string().max(120).optional(),
          from: z
            .union([
              z
                .string()
                .refine((v) => !dateRangeError(v, null), 'Ngày bắt đầu không hợp lệ (YYYY-MM-DD).'),
              z.literal(''),
            ])
            .optional()
            .transform((v) => (v ? v : undefined)),
          to: z
            .union([
              z
                .string()
                .refine(
                  (v) => !dateRangeError(v, null),
                  'Ngày kết thúc không hợp lệ (YYYY-MM-DD).'
                ),
              z.literal(''),
            ])
            .optional()
            .transform((v) => (v ? v : undefined)),
          page: z.string().optional(),
          limit: z.string().optional(),
        })
        .refine((q) => !dateRangeError(q.from || null, q.to || null), {
          message: 'Khoảng ngày không hợp lệ: ngày bắt đầu phải trước hoặc bằng ngày kết thúc.',
          path: ['from'],
        }),
    }),
    async (req, res) => {
      const pg = parsePagination(req.query);
      const q = req.validatedQuery;
      res.status(200).json(
        await ordersService.listAdminOrders({
          status: q.status || undefined,
          search: q.search || undefined,
          from: q.from,
          to: q.to,
          ...pg,
        })
      );
    }
  );

  router.get(
    '/admin/orders/:orderId',
    authenticate,
    requireRoles(...ORDER_READ_ROLES),
    validate({ params: z.object({ orderId: bigIntIdSchema }) }),
    async (req, res) => {
      res
        .status(200)
        .json(await ordersService.getAdminOrderDetail(req.validatedParams.orderId, req.user.roles));
    }
  );

  router.patch(
    '/admin/orders/:orderId/status',
    authenticate,
    requireRoles(...ORDER_MANAGE_ROLES),
    validate({
      params: z.object({ orderId: bigIntIdSchema }),
      body: z.object({
        status: z.enum(['CONFIRMED', 'PACKING', 'SHIPPING', 'DELIVERED', 'DELIVERY_FAILED']),
        reason: z.string().trim().max(500).optional(),
      }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await ordersService.updateAdminOrderStatus(
            req.validatedParams.orderId,
            req.user.userId,
            req.user.roles,
            req.validatedBody
          )
        );
    }
  );

  router.post(
    '/admin/orders/:orderId/issue-stock',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({
      params: z.object({ orderId: bigIntIdSchema }),
      body: z.object({ note: z.string().trim().max(500).nullable().optional() }).optional(),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await ordersService.issueStockForOrder(
            req.validatedParams.orderId,
            req.user.userId,
            req.user.roles,
            req.validatedBody || {}
          )
        );
    }
  );

  router.post(
    '/admin/orders/:orderId/confirm-cod',
    authenticate,
    requireRoles(...ORDER_MANAGE_ROLES),
    validate({ params: z.object({ orderId: bigIntIdSchema }) }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await ordersService.confirmCodPayment(
            req.validatedParams.orderId,
            req.user.userId,
            req.user.roles
          )
        );
    }
  );

  router.post(
    '/admin/orders/:orderId/reconcile-return',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({
      params: z.object({ orderId: bigIntIdSchema }),
      body: z
        .object({
          note: z.string().trim().max(500).nullable().optional(),
          items: z
            .array(
              z.object({
                orderItemId: bigIntIdSchema,
                restockQty: z.number().int().min(0).max(2147483647),
                damagedQty: z.number().int().min(0).max(2147483647).optional(),
              })
            )
            .min(1, 'Danh sách kiểm đếm hàng hoàn phải chứa đầy đủ dòng sản phẩm của đơn hàng.')
            .optional(),
        })
        .optional(),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await ordersService.reconcileFailedDeliveryReturn(
            req.validatedParams.orderId,
            req.user.userId,
            req.user.roles,
            req.validatedBody || {}
          )
        );
    }
  );

  router.post(
    '/admin/orders/:orderId/cancel',
    authenticate,
    requireRoles(...ORDER_MANAGE_ROLES),
    validate({
      params: z.object({ orderId: bigIntIdSchema }),
      body: z.object({ reason: z.string().trim().min(3).max(500) }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await ordersService.cancelAdminOrder(
            req.validatedParams.orderId,
            req.user.userId,
            req.user.roles,
            req.validatedBody
          )
        );
    }
  );

  return router;
}

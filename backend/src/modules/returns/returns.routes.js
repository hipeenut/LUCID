import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRoles, writeRateLimiter } from '../../middlewares/auth.middleware.js';
import {
  bigIntIdSchema,
  moneyInputSchema,
  validate,
} from '../../middlewares/validate.middleware.js';
import { parsePagination } from '../../utils/pagination.js';
import * as returnsService from './returns.service.js';

const RETURN_READ_ROLES = ['ORDER_STAFF', 'WAREHOUSE_STAFF', 'ADMIN'];
const ORDER_ROLES = ['ORDER_STAFF', 'ADMIN'];
const WH_ROLES = ['WAREHOUSE_STAFF', 'ADMIN'];

export function createReturnsRouter() {
  const router = Router();

  // Customer returns
  router.post(
    '/returns',
    authenticate,
    requireRoles('CUSTOMER'),
    writeRateLimiter,
    validate({
      body: z.object({
        orderId: bigIntIdSchema,
        type: z.enum(['RETURN', 'EXCHANGE']),
        reason: z.string().trim().min(5).max(1000),
        items: z
          .array(
            z.object({
              orderItemId: bigIntIdSchema,
              quantity: z.number().int().min(1).max(2147483647),
              exchangeVariantId: bigIntIdSchema.nullable().optional(),
            })
          )
          .min(1),
      }),
    }),
    async (req, res) => {
      res
        .status(201)
        .json(await returnsService.createCustomerReturn(req.user.userId, req.validatedBody));
    }
  );

  router.get(
    '/returns',
    authenticate,
    requireRoles('CUSTOMER'),
    validate({
      query: z.object({
        page: z.string().optional(),
        limit: z.string().optional(),
      }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await returnsService.listCustomerReturns(req.user.userId, parsePagination(req.query))
        );
    }
  );

  router.get(
    '/returns/:returnId',
    authenticate,
    requireRoles('CUSTOMER'),
    validate({ params: z.object({ returnId: bigIntIdSchema }) }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await returnsService.getCustomerReturnDetail(
            req.user.userId,
            req.validatedParams.returnId
          )
        );
    }
  );

  // Admin / Staff returns
  router.get(
    '/admin/returns',
    authenticate,
    requireRoles(...RETURN_READ_ROLES),
    validate({
      query: z.object({
        status: z
          .enum(['REQUESTED', 'APPROVED', 'REJECTED', 'RECEIVED', 'INSPECTED', 'RESOLVED', ''])
          .optional(),
        type: z.enum(['RETURN', 'EXCHANGE', '']).optional(),
        page: z.string().optional(),
        limit: z.string().optional(),
      }),
    }),
    async (req, res) => {
      const pg = parsePagination(req.query);
      const q = req.validatedQuery;
      res.status(200).json(
        await returnsService.listAdminReturns({
          status: q.status || undefined,
          type: q.type || undefined,
          ...pg,
        })
      );
    }
  );

  router.get(
    '/admin/returns/:returnId',
    authenticate,
    requireRoles(...RETURN_READ_ROLES),
    validate({ params: z.object({ returnId: bigIntIdSchema }) }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await returnsService.getAdminReturnDetail(req.validatedParams.returnId, req.user.roles)
        );
    }
  );

  router.post(
    '/admin/returns/:returnId/approve',
    authenticate,
    requireRoles(...ORDER_ROLES),
    validate({
      params: z.object({ returnId: bigIntIdSchema }),
      body: z
        .object({
          isStoreFault: z.boolean().optional(),
          reason: z.string().trim().max(500).nullable().optional(),
          note: z.string().trim().max(500).nullable().optional(),
        })
        .optional(),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await returnsService.approveReturn(
            req.validatedParams.returnId,
            req.user.userId,
            req.user.roles,
            req.validatedBody || {}
          )
        );
    }
  );

  router.post(
    '/admin/returns/:returnId/reject',
    authenticate,
    requireRoles(...ORDER_ROLES),
    validate({
      params: z.object({ returnId: bigIntIdSchema }),
      body: z.object({ reason: z.string().trim().min(3).max(500) }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await returnsService.rejectReturn(
            req.validatedParams.returnId,
            req.user.userId,
            req.user.roles,
            req.validatedBody
          )
        );
    }
  );

  router.post(
    '/admin/returns/:returnId/receive',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({
      params: z.object({ returnId: bigIntIdSchema }),
      body: z.object({ note: z.string().trim().max(500).nullable().optional() }).optional(),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await returnsService.receiveReturn(
            req.validatedParams.returnId,
            req.user.userId,
            req.user.roles,
            req.validatedBody || {}
          )
        );
    }
  );

  router.post(
    '/admin/returns/:returnId/inspect',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({
      params: z.object({ returnId: bigIntIdSchema }),
      body: z.object({
        items: z
          .array(
            z.object({
              returnItemId: bigIntIdSchema,
              condition: z.enum(['GOOD', 'DEFECTIVE_STORE', 'DAMAGED_BY_CUSTOMER']),
              acceptedQty: z.number().int().min(0).max(2147483647),
              restockQty: z.number().int().min(0).max(2147483647),
              giftDeductionAmount: moneyInputSchema.optional(),
              inspectionNote: z.string().trim().max(500).nullable().optional(),
            })
          )
          .min(1),
      }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await returnsService.inspectReturn(
            req.validatedParams.returnId,
            req.user.userId,
            req.user.roles,
            req.validatedBody
          )
        );
    }
  );

  router.post(
    '/admin/returns/:returnId/resolve',
    authenticate,
    requireRoles(...ORDER_ROLES),
    validate({
      params: z.object({ returnId: bigIntIdSchema }),
      body: z.object({ note: z.string().trim().max(500).nullable().optional() }).optional(),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await returnsService.resolveReturn(
            req.validatedParams.returnId,
            req.user.userId,
            req.user.roles,
            req.validatedBody || {}
          )
        );
    }
  );

  return router;
}

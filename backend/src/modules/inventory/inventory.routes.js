import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRoles } from '../../middlewares/auth.middleware.js';
import {
  bigIntIdSchema,
  moneyInputSchema,
  validate,
} from '../../middlewares/validate.middleware.js';
import { parsePagination } from '../../utils/pagination.js';
import * as inventoryService from './inventory.service.js';

const WH_ROLES = ['WAREHOUSE_STAFF', 'ADMIN'];
const STAFF_READ_ROLES = ['ADMIN', 'WAREHOUSE_STAFF', 'ORDER_STAFF', 'PROMOTION_STAFF'];
const optionalBigIntQuery = z
  .union([z.string().regex(/^\d+$/), z.literal('')])
  .optional()
  .transform((v) => (v ? v : undefined));

export function createInventoryRouter() {
  const router = Router();

  // Suppliers
  router.get('/admin/suppliers', authenticate, requireRoles(...WH_ROLES), async (_req, res) => {
    res.status(200).json({ data: await inventoryService.listSuppliers() });
  });

  router.post(
    '/admin/suppliers',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({
      body: z.object({
        name: z.string().trim().min(2).max(180),
        phone: z.string().trim().max(20).nullable().optional(),
        email: z.string().email().nullable().optional(),
        address: z.string().nullable().optional(),
      }),
    }),
    async (req, res) => {
      res.status(201).json(await inventoryService.createSupplier(req.validatedBody));
    }
  );

  router.patch(
    '/admin/suppliers/:supplierId',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({
      params: z.object({ supplierId: bigIntIdSchema }),
      body: z.object({
        name: z.string().trim().min(2).max(180).optional(),
        phone: z.string().trim().max(20).nullable().optional(),
        email: z.string().email().nullable().optional(),
        address: z.string().nullable().optional(),
        status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
      }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await inventoryService.updateSupplier(req.validatedParams.supplierId, req.validatedBody)
        );
    }
  );

  // Inventory summary, low stock, threshold, movements
  router.get(
    '/admin/inventory',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({
      query: z.object({
        search: z.string().max(120).optional(),
        lowStockOnly: z.enum(['true', 'false', '']).optional(),
        page: z.string().optional(),
        limit: z.string().optional(),
      }),
    }),
    async (req, res) => {
      const pg = parsePagination(req.query);
      const q = req.validatedQuery;
      res.status(200).json(
        await inventoryService.listInventory({
          search: q.search || undefined,
          lowStockOnly: q.lowStockOnly === 'true',
          ...pg,
        })
      );
    }
  );

  router.get(
    '/admin/inventory/low-stock',
    authenticate,
    requireRoles(...WH_ROLES),
    async (_req, res) => {
      res.status(200).json({ data: await inventoryService.listLowStock() });
    }
  );

  router.patch(
    '/admin/inventory/:variantId/threshold',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({
      params: z.object({ variantId: bigIntIdSchema }),
      body: z.object({ lowStockThreshold: z.number().int().min(0).max(2147483647) }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await inventoryService.updateLowStockThreshold(
            req.validatedParams.variantId,
            req.validatedBody.lowStockThreshold
          )
        );
    }
  );

  router.get(
    '/admin/variants/search',
    authenticate,
    requireRoles(...STAFF_READ_ROLES),
    validate({
      query: z.object({
        q: z.string().max(120).optional(),
        search: z.string().max(120).optional(),
        limit: z
          .union([z.string().regex(/^\d+$/), z.literal('')])
          .optional()
          .transform((v) => (v ? Number(v) : 50)),
      }),
    }),
    async (req, res) => {
      const includeCost =
        req.user.roles.includes('ADMIN') || req.user.roles.includes('WAREHOUSE_STAFF');
      const q = req.validatedQuery;
      res.status(200).json({
        data: await inventoryService.searchVariants({
          search: q.q || q.search || '',
          limit: q.limit,
          includeCost,
        }),
      });
    }
  );

  router.get(
    '/admin/inventory/movements',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({
      query: z.object({
        variantId: optionalBigIntQuery,
        movementType: z.string().max(40).optional(),
        page: z.string().optional(),
        limit: z.string().optional(),
      }),
    }),
    async (req, res) => {
      const pg = parsePagination(req.query);
      res.status(200).json(
        await inventoryService.listMovements({
          variantId: req.validatedQuery.variantId,
          movementType: req.validatedQuery.movementType || undefined,
          ...pg,
        })
      );
    }
  );

  // Stock receipts (T09)
  router.get(
    '/admin/stock-receipts',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({
      query: z.object({
        search: z.string().max(120).optional(),
        status: z.enum(['DRAFT', 'POSTED', 'CANCELLED', '']).optional(),
        page: z.string().optional(),
        limit: z.string().optional(),
      }),
    }),
    async (req, res) => {
      const q = req.validatedQuery;
      res.status(200).json(
        await inventoryService.listStockReceipts({
          ...parsePagination(req.query),
          search: q.search || undefined,
          status: q.status || undefined,
        })
      );
    }
  );

  router.post(
    '/admin/stock-receipts',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({
      body: z.object({
        supplierId: bigIntIdSchema,
        note: z.string().nullable().optional(),
        items: z
          .array(
            z.object({
              variantId: bigIntIdSchema,
              quantity: z.number().int().min(1).max(2147483647),
              unitCost: moneyInputSchema,
            })
          )
          .min(1),
      }),
    }),
    async (req, res) => {
      res
        .status(201)
        .json(await inventoryService.createStockReceipt(req.user.userId, req.validatedBody));
    }
  );

  router.get(
    '/admin/stock-receipts/:receiptId',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({ params: z.object({ receiptId: bigIntIdSchema }) }),
    async (req, res) => {
      res
        .status(200)
        .json(await inventoryService.getStockReceiptDetail(req.validatedParams.receiptId));
    }
  );

  router.patch(
    '/admin/stock-receipts/:receiptId',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({
      params: z.object({ receiptId: bigIntIdSchema }),
      body: z.object({
        supplierId: bigIntIdSchema.optional(),
        note: z.string().nullable().optional(),
        items: z
          .array(
            z.object({
              variantId: bigIntIdSchema,
              quantity: z.number().int().min(1).max(2147483647),
              unitCost: moneyInputSchema,
            })
          )
          .min(1)
          .optional(),
      }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await inventoryService.updateStockReceipt(
            req.validatedParams.receiptId,
            req.validatedBody
          )
        );
    }
  );

  router.post(
    '/admin/stock-receipts/:receiptId/post',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({ params: z.object({ receiptId: bigIntIdSchema }) }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await inventoryService.postStockReceipt(req.validatedParams.receiptId, req.user.userId)
        );
    }
  );

  // Stock issues (T10 manual out)
  router.get(
    '/admin/stock-issues',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({
      query: z.object({
        search: z.string().max(120).optional(),
        status: z.enum(['DRAFT', 'POSTED', 'CANCELLED', '']).optional(),
        page: z.string().optional(),
        limit: z.string().optional(),
      }),
    }),
    async (req, res) => {
      const q = req.validatedQuery;
      res.status(200).json(
        await inventoryService.listStockIssues({
          ...parsePagination(req.query),
          search: q.search || undefined,
          status: q.status || undefined,
        })
      );
    }
  );

  router.get(
    '/admin/stock-issues/:issueId',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({ params: z.object({ issueId: bigIntIdSchema }) }),
    async (req, res) => {
      res.status(200).json(await inventoryService.getStockIssueDetail(req.validatedParams.issueId));
    }
  );

  router.post(
    '/admin/stock-issues',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({
      body: z.object({
        reason: z.string().trim().min(3),
        items: z
          .array(
            z.object({
              variantId: bigIntIdSchema,
              quantity: z.number().int().min(1).max(2147483647),
            })
          )
          .min(1),
      }),
    }),
    async (req, res) => {
      res
        .status(201)
        .json(await inventoryService.createManualStockIssue(req.user.userId, req.validatedBody));
    }
  );

  router.post(
    '/admin/stock-issues/:issueId/post',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({ params: z.object({ issueId: bigIntIdSchema }) }),
    async (req, res) => {
      res
        .status(200)
        .json(await inventoryService.postStockIssue(req.validatedParams.issueId, req.user.userId));
    }
  );

  // Stock checks (T10)
  router.get(
    '/admin/stock-checks',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({
      query: z.object({
        search: z.string().max(120).optional(),
        status: z.enum(['DRAFT', 'APPROVED', 'CANCELLED', '']).optional(),
        page: z.string().optional(),
        limit: z.string().optional(),
      }),
    }),
    async (req, res) => {
      const q = req.validatedQuery;
      res.status(200).json(
        await inventoryService.listStockChecks({
          ...parsePagination(req.query),
          search: q.search || undefined,
          status: q.status || undefined,
        })
      );
    }
  );

  router.get(
    '/admin/stock-checks/:checkId',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({ params: z.object({ checkId: bigIntIdSchema }) }),
    async (req, res) => {
      res.status(200).json(await inventoryService.getStockCheckDetail(req.validatedParams.checkId));
    }
  );

  router.post(
    '/admin/stock-checks',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({
      body: z.object({
        reason: z.string().trim().min(3),
        items: z
          .array(
            z.object({
              variantId: bigIntIdSchema,
              countedQty: z.number().int().min(0).max(2147483647),
              note: z.string().nullable().optional(),
            })
          )
          .min(1),
      }),
    }),
    async (req, res) => {
      res
        .status(201)
        .json(await inventoryService.createStockCheck(req.user.userId, req.validatedBody));
    }
  );

  router.post(
    '/admin/stock-checks/:checkId/approve',
    authenticate,
    requireRoles(...WH_ROLES),
    validate({ params: z.object({ checkId: bigIntIdSchema }) }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await inventoryService.approveStockCheck(req.validatedParams.checkId, req.user.userId)
        );
    }
  );

  // Warehouse lifecycle controls share database-backed impact and execution rules.
  const entities = {
    suppliers: 'supplier',
    'stock-receipts': 'stock-receipt',
    'stock-issues': 'stock-issue',
    'stock-checks': 'stock-check',
  };
  for (const [path, kind] of Object.entries(entities)) {
    const warehouseId = bigIntIdSchema.refine(
      (id) => BigInt(id) <= 9223372036854775807n,
      'ID vượt phạm vi bigint.'
    );
    const params = z.object({ id: warehouseId });
    router.post(
      `/admin/${path}/delete-batch`,
      authenticate,
      requireRoles(...WH_ROLES),
      validate({
        body: z
          .object({
            ids: z.array(warehouseId).min(1).max(100),
            preview: z.boolean(),
            reason: z.string().trim().min(3).max(1000).optional(),
          })
          .refine((body) => body.preview || Boolean(body.reason), {
            message: 'Cần nhập lý do xóa.',
          }),
      }),
      async (req, res) => {
        res
          .status(200)
          .json(
            await inventoryService.warehouseDeleteBatch(
              kind,
              req.validatedBody.ids,
              req.user.userId,
              req.validatedBody
            )
          );
      }
    );
    router.get(
      `/admin/${path}/:id/delete-impact`,
      authenticate,
      requireRoles(...WH_ROLES),
      validate({ params }),
      async (req, res) => {
        const impact = await inventoryService.warehouseDeleteImpact(
          kind,
          req.validatedParams.id,
          req.user.userId
        );
        if (!impact)
          return res.status(404).json({ code: 'NOT_FOUND', message: 'Không tìm thấy bản ghi.' });
        res.status(200).json(impact);
      }
    );
    router.delete(
      `/admin/${path}/:id`,
      authenticate,
      requireRoles(...WH_ROLES),
      validate({ params, body: z.object({ reason: z.string().trim().min(3).max(1000) }) }),
      async (req, res) => {
        const impact = await inventoryService.deleteWarehouseEntity(
          kind,
          req.validatedParams.id,
          req.user.userId,
          req.validatedBody.reason
        );
        if (!impact)
          return res.status(404).json({ code: 'NOT_FOUND', message: 'Không tìm thấy bản ghi.' });
        res.status(200).json(impact);
      }
    );
  }

  return router;
}

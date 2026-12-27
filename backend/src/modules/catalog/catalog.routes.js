import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../../config/env.js';
import {
  authenticate,
  publicReadRateLimiter,
  requireRoles,
  writeRateLimiter,
} from '../../middlewares/auth.middleware.js';
import {
  bigIntIdSchema,
  moneyInputSchema,
  validate,
} from '../../middlewares/validate.middleware.js';
import { parsePagination } from '../../utils/pagination.js';
import { isSafeInternalPath } from '../../utils/url.js';
import * as catalogService from './catalog.service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.storage.maxSizeBytes, files: 1, fields: 20, parts: 25 },
});

const safeInternalLinkSchema = z
  .string()
  .trim()
  .max(255)
  .nullable()
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || isSafeInternalPath(v), {
    message:
      'Đường dẫn liên kết phải là đường dẫn nội bộ hợp lệ bắt đầu bằng / (không dùng http://, // hay javascript:).',
  });

const STAFF_READ_ROLES = ['ADMIN', 'WAREHOUSE_STAFF', 'ORDER_STAFF', 'PROMOTION_STAFF'];

const optionalPositiveBigInt = z
  .union([z.string().regex(/^\d+$/), z.literal('')])
  .optional()
  .transform((v) => (v ? v : undefined));

const optionalPriceQuery = z
  .union([z.string().regex(/^\d+(\.\d+)?$/), z.literal('')])
  .optional()
  .transform((v) => (v ? Number(v) : undefined));

function setFreshCatalogHeaders(res) {
  res.set('Cache-Control', 'no-store');
  res.set('CDN-Cache-Control', 'no-store');
  res.set('Netlify-CDN-Cache-Control', 'no-store');
}

function setPublicCatalogCache(res, sMaxAge = 30, staleWhileRevalidate = 60) {
  res.set('Cache-Control', 'public, max-age=0, must-revalidate');
  res.set(
    'CDN-Cache-Control',
    `public, s-maxage=${sMaxAge}, stale-while-revalidate=${staleWhileRevalidate}`
  );
  res.set(
    'Netlify-CDN-Cache-Control',
    `public, s-maxage=${sMaxAge}, stale-while-revalidate=${staleWhileRevalidate}`
  );
}

export function createCatalogRouter() {
  const router = Router();

  // ==================== PUBLIC CATALOG ====================
  router.get('/categories', async (_req, res) => {
    setFreshCatalogHeaders(res);
    res.status(200).json({ data: await catalogService.listPublicCategories() });
  });

  router.get('/brands', async (_req, res) => {
    setPublicCatalogCache(res, 60, 120);
    res.status(200).json({ data: await catalogService.listPublicBrands() });
  });

  router.get(
    '/products',
    publicReadRateLimiter,
    validate({
      query: z.object({
        search: z.string().max(120).optional(),
        category: z.string().max(140).optional(),
        brand: z.string().max(140).optional(),
        gender: z.enum(['MEN', 'WOMEN', 'UNISEX', 'UNKNOWN', '']).optional(),
        colorId: optionalPositiveBigInt,
        sizeId: optionalPositiveBigInt,
        minPrice: optionalPriceQuery,
        maxPrice: optionalPriceQuery,
        sort: z.enum(['newest', 'price_asc', 'price_desc', 'name_asc', '']).optional(),
        page: z.string().optional(),
        limit: z.string().optional(),
      }),
    }),
    async (req, res) => {
      const q = req.validatedQuery;
      const pg = parsePagination(req.query, { defaultLimit: 12, maxPage: 1000 });
      const result = await catalogService.listPublicProducts({
        search: q.search,
        category: q.category,
        brand: q.brand,
        gender: q.gender || undefined,
        colorId: q.colorId,
        sizeId: q.sizeId,
        minPrice: q.minPrice,
        maxPrice: q.maxPrice,
        sort: q.sort || undefined,
        ...pg,
      });
      setPublicCatalogCache(res, 30, 60);
      res.status(200).json(result);
    }
  );

  router.get(
    '/products/featured',
    publicReadRateLimiter,
    validate({
      query: z.object({
        limit: z
          .union([z.string().regex(/^\d+$/), z.literal('')])
          .optional()
          .transform((v) => (v ? Number.parseInt(v, 10) : 12)),
      }),
    }),
    async (req, res) => {
      const data = await catalogService.listFeaturedProducts({ limit: req.validatedQuery.limit });
      setPublicCatalogCache(res, 30, 60);
      res.status(200).json({ data });
    }
  );

  router.get(
    '/products/variants/search',
    publicReadRateLimiter,
    validate({
      query: z.object({
        search: z.string().max(120).optional(),
        limit: z
          .union([z.string().regex(/^\d+$/), z.literal('')])
          .optional()
          .transform((v) => (v ? Number.parseInt(v, 10) : 20)),
      }),
    }),
    async (req, res) => {
      const data = await catalogService.searchPublicVariants({
        search: req.validatedQuery.search || '',
        limit: req.validatedQuery.limit,
      });
      setPublicCatalogCache(res, 30, 60);
      res.status(200).json({ data });
    }
  );

  router.get('/products/recommended', async (_req, res) => {
    setPublicCatalogCache(res, 30, 60);
    res.status(200).json(await catalogService.listPublicRecommendedProducts());
  });

  router.get(
    '/products/:slug',
    validate({ params: z.object({ slug: z.string().trim().min(1).max(220) }) }),
    async (req, res) => {
      const product = await catalogService.getPublicProductBySlug(req.validatedParams.slug);
      setPublicCatalogCache(res, 30, 60);
      res.status(200).json(product);
    }
  );

  router.get('/flash-sales', publicReadRateLimiter, async (_req, res) => {
    setPublicCatalogCache(res, 30, 60);
    res.status(200).json({ data: await catalogService.listActiveFlashSales() });
  });

  router.get('/banners', async (_req, res) => {
    setFreshCatalogHeaders(res);
    res.status(200).json(await catalogService.listPublicHeroBanners());
  });

  router.get('/colors', async (_req, res) => {
    setPublicCatalogCache(res, 60, 120);
    res.status(200).json({ data: await catalogService.listColors() });
  });

  router.get('/sizes', async (_req, res) => {
    setPublicCatalogCache(res, 60, 120);
    res.status(200).json({ data: await catalogService.listSizes() });
  });

  // ==================== ADMIN CATALOG ====================
  router.get(
    '/admin/categories',
    authenticate,
    requireRoles(...STAFF_READ_ROLES),
    async (_req, res) => {
      res.status(200).json({ data: await catalogService.listAdminCategories() });
    }
  );

  router.post(
    '/admin/categories',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      body: z.object({
        name: z.string().trim().min(2).max(120),
        slug: z.string().trim().min(2).max(140),
        parentId: bigIntIdSchema.nullable().optional(),
        sortOrder: z.number().int().optional(),
      }),
    }),
    async (req, res) => {
      res.status(201).json(await catalogService.createCategory(req.validatedBody));
    }
  );

  router.patch(
    '/admin/categories/:categoryId',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      params: z.object({ categoryId: bigIntIdSchema }),
      body: z.object({
        name: z.string().trim().min(2).max(120).optional(),
        slug: z.string().trim().min(2).max(140).optional(),
        parentId: bigIntIdSchema.nullable().optional(),
        status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
        sortOrder: z.number().int().optional(),
      }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await catalogService.updateCategory(
            req.validatedParams.categoryId,
            req.validatedBody,
            req.user.userId
          )
        );
    }
  );

  router.get(
    '/admin/brands',
    authenticate,
    requireRoles(...STAFF_READ_ROLES),
    async (_req, res) => {
      res.status(200).json({ data: await catalogService.listAdminBrands() });
    }
  );

  router.post(
    '/admin/brands',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      body: z.object({
        name: z.string().trim().min(2).max(120),
        slug: z.string().trim().min(2).max(140),
        description: z.string().nullable().optional(),
      }),
    }),
    async (req, res) => {
      res.status(201).json(await catalogService.createBrand(req.validatedBody));
    }
  );

  router.patch(
    '/admin/brands/:brandId',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      params: z.object({ brandId: bigIntIdSchema }),
      body: z.object({
        name: z.string().trim().min(2).max(120).optional(),
        slug: z.string().trim().min(2).max(140).optional(),
        description: z.string().nullable().optional(),
        status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
      }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await catalogService.updateBrand(
            req.validatedParams.brandId,
            req.validatedBody,
            req.user.userId
          )
        );
    }
  );

  const cropConfigSchema = z
    .object({
      x: z.coerce.number().min(0).max(1),
      y: z.coerce.number().min(0).max(1),
      width: z.coerce.number().gt(0.05).max(1),
      height: z.coerce.number().gt(0.05).max(1),
    })
    .strict()
    .refine((c) => c.x + c.width <= 1.001 && c.y + c.height <= 1.001, {
      message: 'Khung cắt vượt quá phạm vi ảnh gốc.',
    });

  router.post(
    '/admin/brands/:brandId/banner',
    authenticate,
    requireRoles('ADMIN'),
    writeRateLimiter,
    validate({ params: z.object({ brandId: bigIntIdSchema }) }),
    upload.single('image'),
    async (req, res) => {
      let parsedCrop = null;
      if (req.body?.crop !== undefined && req.body?.crop !== '') {
        let rawObj = req.body.crop;
        if (typeof rawObj === 'string') {
          try {
            rawObj = JSON.parse(rawObj);
          } catch {
            return res.status(400).json({
              code: 'INVALID_CROP_CONFIG',
              message: 'Tham số crop phải là chuỗi JSON hợp lệ.',
            });
          }
        }
        const checked = cropConfigSchema.safeParse(rawObj);
        if (!checked.success) {
          return res.status(400).json({
            code: 'INVALID_CROP_CONFIG',
            message: checked.error.issues[0]?.message || 'Khung cắt banner không hợp lệ.',
          });
        }
        parsedCrop = checked.data;
      }
      res
        .status(200)
        .json(
          await catalogService.uploadBrandBanner(req.validatedParams.brandId, req.file, parsedCrop)
        );
    }
  );

  router.patch(
    '/admin/brands/:brandId/banner/crop',
    authenticate,
    requireRoles('ADMIN'),
    writeRateLimiter,
    validate({
      params: z.object({ brandId: bigIntIdSchema }),
      body: z.object({ crop: cropConfigSchema }).strict(),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await catalogService.recropBrandBanner(
            req.validatedParams.brandId,
            req.validatedBody.crop
          )
        );
    }
  );

  router.delete(
    '/admin/brands/:brandId/banner',
    authenticate,
    requireRoles('ADMIN'),
    writeRateLimiter,
    validate({ params: z.object({ brandId: bigIntIdSchema }) }),
    async (req, res) => {
      res.status(200).json(await catalogService.deleteBrandBanner(req.validatedParams.brandId));
    }
  );

  router.get(
    '/admin/colors',
    authenticate,
    requireRoles(...STAFF_READ_ROLES),
    async (_req, res) => {
      res.status(200).json({ data: await catalogService.listColors(true) });
    }
  );

  router.post(
    '/admin/colors',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      body: z.object({
        name: z.string().trim().min(1).max(60),
        hexCode: z
          .string()
          .regex(/^#[0-9A-Fa-f]{6}$/)
          .nullable()
          .optional(),
      }),
    }),
    async (req, res) => {
      res.status(201).json(await catalogService.createColor(req.validatedBody));
    }
  );

  router.get('/admin/sizes', authenticate, requireRoles(...STAFF_READ_ROLES), async (_req, res) => {
    res.status(200).json({ data: await catalogService.listSizes(true) });
  });

  router.post(
    '/admin/sizes',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      body: z.object({
        sizeCode: z.string().trim().min(1).max(20),
        sizeType: z.enum(['CLOTHING', 'SHOE', 'ONE_SIZE']),
        sortOrder: z.number().int().optional(),
      }),
    }),
    async (req, res) => {
      res.status(201).json(await catalogService.createSize(req.validatedBody));
    }
  );

  router.get(
    '/admin/products',
    authenticate,
    requireRoles(...STAFF_READ_ROLES),
    validate({
      query: z.object({
        search: z.string().max(120).optional(),
        status: z.enum(['ACTIVE', 'INACTIVE', '']).optional(),
        page: z.string().optional(),
        limit: z.string().optional(),
      }),
    }),
    async (req, res) => {
      const pg = parsePagination(req.query);
      const q = req.validatedQuery;
      res.status(200).json(
        await catalogService.listAdminProducts({
          search: q.search || undefined,
          status: q.status || undefined,
          ...pg,
        })
      );
    }
  );

  router.post(
    '/admin/products',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      body: z.object({
        categoryId: bigIntIdSchema,
        brandId: bigIntIdSchema,
        name: z.string().trim().min(2).max(200),
        slug: z.string().trim().min(2).max(220),
        description: z.string().nullable().optional(),
        gender: z.enum(['MEN', 'WOMEN', 'UNISEX', 'UNKNOWN']).default('UNISEX'),
        status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
      }),
    }),
    async (req, res) => {
      res.status(201).json(await catalogService.createProduct(req.validatedBody));
    }
  );

  router.get(
    '/admin/products/:productId',
    authenticate,
    requireRoles(...STAFF_READ_ROLES),
    validate({ params: z.object({ productId: bigIntIdSchema }) }),
    async (req, res) => {
      const includeCost = req.user.roles.some((r) => ['ADMIN', 'WAREHOUSE_STAFF'].includes(r));
      res
        .status(200)
        .json(
          await catalogService.getAdminProductDetail(req.validatedParams.productId, { includeCost })
        );
    }
  );

  router.patch(
    '/admin/products/:productId',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      params: z.object({ productId: bigIntIdSchema }),
      body: z.object({
        categoryId: bigIntIdSchema.optional(),
        brandId: bigIntIdSchema.optional(),
        name: z.string().trim().min(2).max(200).optional(),
        slug: z.string().trim().min(2).max(220).optional(),
        description: z.string().nullable().optional(),
        gender: z.enum(['MEN', 'WOMEN', 'UNISEX', 'UNKNOWN']).optional(),
        status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
      }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await catalogService.updateProduct(
            req.validatedParams.productId,
            req.validatedBody,
            req.user.userId
          )
        );
    }
  );

  router.post(
    '/admin/products/:productId/variants',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      params: z.object({ productId: bigIntIdSchema }),
      body: z.object({
        colorId: bigIntIdSchema,
        sizeId: bigIntIdSchema,
        sku: z.string().trim().min(2).max(64),
        sellingPrice: moneyInputSchema,
        lowStockThreshold: z.number().int().min(0).optional(),
      }),
    }),
    async (req, res) => {
      res
        .status(201)
        .json(await catalogService.createVariant(req.validatedParams.productId, req.validatedBody));
    }
  );

  router.patch(
    '/admin/variants/:variantId',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      params: z.object({ variantId: bigIntIdSchema }),
      body: z.object({
        sellingPrice: moneyInputSchema.optional(),
        status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
      }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await catalogService.updateVariant(
            req.validatedParams.variantId,
            req.validatedBody,
            req.user.userId
          )
        );
    }
  );

  router.post(
    '/admin/products/:productId/images',
    authenticate,
    requireRoles('ADMIN'),
    writeRateLimiter,
    validate({ params: z.object({ productId: bigIntIdSchema }) }),
    upload.single('file'),
    validate({
      body: z.object({
        variantId: z
          .union([bigIntIdSchema, z.literal(''), z.null()])
          .optional()
          .transform((v) => (v ? v : null)),
        altText: z
          .string()
          .trim()
          .max(255)
          .nullable()
          .optional()
          .transform((v) => (v ? v : null)),
        sortOrder: z
          .union([
            z.number().int().min(-100000).max(100000),
            z
              .string()
              .regex(/^-?\d+$/)
              .transform((v) => Number.parseInt(v, 10))
              .refine((v) => v >= -100000 && v <= 100000, 'Thứ tự hiển thị không hợp lệ.'),
            z.literal(''),
          ])
          .optional()
          .transform((v) => (typeof v === 'number' ? v : 0)),
        isPrimary: z
          .union([z.boolean(), z.enum(['true', 'false', ''])])
          .optional()
          .transform((v) => v === true || v === 'true'),
      }),
    }),
    async (req, res) => {
      const created = await catalogService.uploadProductImage(
        req.validatedParams.productId,
        req.file,
        {
          variantId: req.validatedBody.variantId ?? null,
          altText: req.validatedBody.altText ?? null,
          sortOrder: req.validatedBody.sortOrder ?? 0,
          isPrimary: Boolean(req.validatedBody.isPrimary),
        }
      );
      res.status(201).json(created);
    }
  );

  router.patch(
    '/admin/products/:productId/images',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      params: z.object({ productId: bigIntIdSchema }),
      body: z
        .object({
          imageIds: z.array(bigIntIdSchema).min(1).max(100),
          primaryImageId: bigIntIdSchema,
        })
        .strict(),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await catalogService.updateProductImages(req.validatedParams.productId, req.validatedBody)
        );
    }
  );

  router.patch(
    '/admin/images/:imageId',
    authenticate,
    requireRoles('ADMIN'),
    writeRateLimiter,
    validate({ params: z.object({ imageId: bigIntIdSchema }) }),
    upload.single('file'),
    async (req, res) => {
      res
        .status(200)
        .json(await catalogService.replaceProductImage(req.validatedParams.imageId, req.file));
    }
  );

  router.get(
    '/admin/recommended-products',
    authenticate,
    requireRoles('ADMIN', 'PROMOTION_STAFF'),
    async (_req, res) => {
      res.status(200).json(await catalogService.listAdminRecommendedProducts());
    }
  );

  router.put(
    '/admin/recommended-products',
    authenticate,
    requireRoles('ADMIN', 'PROMOTION_STAFF'),
    validate({
      body: z
        .object({
          productIds: z.array(bigIntIdSchema).max(15, 'Chỉ được chọn tối đa 15 sản phẩm gợi ý.'),
        })
        .strict(),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await catalogService.saveAdminRecommendedProducts(
            req.validatedBody.productIds,
            req.user.userId
          )
        );
    }
  );

  // ==================== ADMIN HERO BANNERS (MAX 10 LANDSCAPE) ====================
  router.get('/admin/banners', authenticate, requireRoles('ADMIN'), async (_req, res) => {
    res.status(200).json(await catalogService.listAdminHeroBanners());
  });

  router.post(
    '/admin/banners',
    authenticate,
    requireRoles('ADMIN'),
    writeRateLimiter,
    upload.single('file'),
    validate({
      body: z.object({
        title: z
          .string()
          .trim()
          .max(180)
          .nullable()
          .optional()
          .transform((v) => (v ? v : null)),
        subtitle: z
          .string()
          .trim()
          .max(300)
          .nullable()
          .optional()
          .transform((v) => (v ? v : null)),
        linkUrl: safeInternalLinkSchema,
        sortOrder: z
          .union([
            z.number().int().min(1).max(10),
            z
              .string()
              .regex(/^\d+$/)
              .transform((v) => Number.parseInt(v, 10))
              .refine((v) => v >= 1 && v <= 10),
            z.literal(''),
          ])
          .optional()
          .transform((v) => (typeof v === 'number' ? v : null)),
        isActive: z
          .union([z.boolean(), z.enum(['true', 'false', ''])])
          .optional()
          .transform((v) => (v === undefined || v === '' ? true : v === true || v === 'true')),
        crop: z.any().optional(),
      }),
    }),
    async (req, res) => {
      let parsedCrop = null;
      const rawCropInput = req.body?.crop;
      if (rawCropInput !== undefined && rawCropInput !== '') {
        let rawObj = rawCropInput;
        if (typeof rawObj === 'string') {
          try {
            rawObj = JSON.parse(rawObj);
          } catch {
            return res.status(400).json({
              code: 'INVALID_CROP_CONFIG',
              message: 'Tham số crop phải là chuỗi JSON hợp lệ.',
            });
          }
        }
        const checked = cropConfigSchema.safeParse(rawObj);
        if (!checked.success) {
          return res.status(400).json({
            code: 'INVALID_CROP_CONFIG',
            message: checked.error.issues[0]?.message || 'Khung cắt ảnh bìa không hợp lệ.',
          });
        }
        parsedCrop = checked.data;
      }
      const created = await catalogService.uploadAdminHeroBanner(
        req.file,
        { ...req.validatedBody, crop: parsedCrop },
        req.user.userId
      );
      res.status(201).json(created);
    }
  );

  router.patch(
    '/admin/banners/:bannerId/crop',
    authenticate,
    requireRoles('ADMIN'),
    writeRateLimiter,
    validate({
      params: z.object({ bannerId: bigIntIdSchema }),
      body: z.object({ crop: cropConfigSchema }).strict(),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await catalogService.recropAdminHeroBanner(
            req.validatedParams.bannerId,
            req.validatedBody.crop
          )
        );
    }
  );

  router.patch(
    '/admin/banners/:bannerId',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      params: z.object({ bannerId: bigIntIdSchema }),
      body: z
        .object({
          title: z.string().trim().max(180).nullable().optional(),
          subtitle: z.string().trim().max(300).nullable().optional(),
          linkUrl: safeInternalLinkSchema,
          sortOrder: z.number().int().min(1).max(10).optional(),
          isActive: z.boolean().optional(),
        })
        .strict(),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await catalogService.updateAdminHeroBanner(
            req.validatedParams.bannerId,
            req.validatedBody
          )
        );
    }
  );

  router.delete(
    '/admin/banners/:bannerId',
    authenticate,
    requireRoles('ADMIN'),
    validate({ params: z.object({ bannerId: bigIntIdSchema }) }),
    async (req, res) => {
      await catalogService.deleteAdminHeroBanner(req.validatedParams.bannerId, req.user.userId);
      res.status(204).send();
    }
  );

  // ==================== ADMIN / PROMOTION_STAFF DEDICATED FLASH SALES ====================
  router.get(
    '/admin/flash-sales',
    authenticate,
    requireRoles('ADMIN', 'PROMOTION_STAFF', 'ORDER_STAFF'),
    validate({
      query: z.object({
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
        await catalogService.listAdminFlashSales({
          status: q.status || undefined,
          search: q.search || undefined,
          ...pg,
        })
      );
    }
  );

  router.post(
    '/admin/flash-sales',
    authenticate,
    requireRoles('ADMIN', 'PROMOTION_STAFF'),
    validate({
      body: z
        .object({
          productId: bigIntIdSchema,
          title: z.string().trim().min(2).max(180).optional(),
          discountPercent: z.coerce.number().gt(0).lte(95),
          quantityLimit: z.coerce.number().int().min(1).max(2147483647),
          startAt: z.string().datetime(),
          endAt: z.string().datetime(),
          status: z.enum(['DRAFT', 'ACTIVE', 'PAUSED', 'ENDED']).optional(),
        })
        .strict(),
    }),
    async (req, res) => {
      res
        .status(201)
        .json(await catalogService.createAdminFlashSale(req.user.userId, req.validatedBody));
    }
  );

  router.patch(
    '/admin/flash-sales/:flashSaleId',
    authenticate,
    requireRoles('ADMIN', 'PROMOTION_STAFF'),
    validate({
      params: z.object({ flashSaleId: bigIntIdSchema }),
      body: z
        .object({
          title: z.string().trim().min(2).max(180).optional(),
          discountPercent: z.coerce.number().gt(0).lte(95).optional(),
          quantityLimit: z.coerce.number().int().min(1).max(2147483647).optional(),
          startAt: z.string().datetime().optional(),
          endAt: z.string().datetime().optional(),
          status: z.enum(['DRAFT', 'ACTIVE', 'PAUSED', 'ENDED']).optional(),
        })
        .strict(),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await catalogService.updateAdminFlashSale(
            req.validatedParams.flashSaleId,
            req.validatedBody
          )
        );
    }
  );

  router.delete(
    '/admin/flash-sales/:flashSaleId',
    authenticate,
    requireRoles('ADMIN', 'PROMOTION_STAFF'),
    validate({ params: z.object({ flashSaleId: bigIntIdSchema }) }),
    async (req, res) => {
      await catalogService.deleteAdminFlashSale(req.validatedParams.flashSaleId, req.user.userId);
      res.status(204).send();
    }
  );

  router.delete(
    '/admin/images/:imageId',
    authenticate,
    requireRoles('ADMIN'),
    validate({ params: z.object({ imageId: bigIntIdSchema }) }),
    async (req, res) => {
      await catalogService.deleteProductImage(req.validatedParams.imageId);
      res.status(204).send();
    }
  );

  return router;
}

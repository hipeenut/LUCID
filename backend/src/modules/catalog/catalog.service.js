import { pool, withTransaction } from '../../config/db.js';
import { AppError } from '../../utils/errors.js';
import { formatPaginated } from '../../utils/pagination.js';
import { toVndString } from '../../utils/money.js';
import { escapeLike } from '../../utils/sql.js';
import { env } from '../../config/env.js';
import {
  prepareBrandBannerSource,
  prepareHeroBannerImage,
  prepareProductImage,
  readOwnedImageBuffer,
  removeLocalImageIfOwned,
  renderCroppedBrandBanner,
  savePreparedBuffer,
  saveProductImage,
} from '../../services/storage.service.js';
import {
  ensureR2Object,
  getR2Config,
  getR2ObjectBuffer,
  ownedR2Key,
  prepareR2BannerObject,
  prepareR2Object,
} from '../../services/r2.service.js';
import { finishR2Upload, lockR2Upload, queueR2Cleanup, reserveR2Upload, runR2Cleanup, scheduleImmediateR2Cleanup } from '../../services/storageCleanup.service.js';

const PUBLIC_SORT_WHITELIST = {
  newest: 'p.created_at DESC, p.product_id DESC',
  price_asc: 'min_price ASC, p.product_id DESC',
  price_desc: 'min_price DESC, p.product_id DESC',
  name_asc: 'p.name ASC',
};

export async function listPublicCategories() {
  const res = await pool.query(
    `SELECT category_id, parent_id, name, slug, sort_order
     FROM categories c
     WHERE c.status = 'ACTIVE'
       AND NOT EXISTS (SELECT 1 FROM recycle_bin z WHERE z.kind = 'categories' AND z.id = c.category_id)
     ORDER BY c.sort_order ASC, c.category_id ASC`
  );
  return res.rows.map((r) => ({
    categoryId: r.category_id,
    parentId: r.parent_id,
    name: r.name,
    slug: r.slug,
    sortOrder: r.sort_order,
  }));
}

export async function listPublicBrands() {
  const res = await pool.query(
    `SELECT b.brand_id, b.name, b.slug, b.description, b.banner_image_url,
            COUNT(p.product_id)::int AS product_count
     FROM brands b
     LEFT JOIN products p
       ON p.brand_id = b.brand_id
      AND p.status = 'ACTIVE'
      AND EXISTS (SELECT 1 FROM categories c WHERE c.category_id = p.category_id AND c.status = 'ACTIVE')
     WHERE b.status = 'ACTIVE'
       AND NOT EXISTS (SELECT 1 FROM recycle_bin z WHERE z.kind = 'brands' AND z.id = b.brand_id)
     GROUP BY b.brand_id
     ORDER BY b.name ASC`
  );
  return res.rows.map((r) => ({
    brandId: r.brand_id,
    name: r.name,
    slug: r.slug,
    description: r.description,
    bannerImageUrl: r.banner_image_url || null,
    productCount: r.product_count,
  }));
}

const VI_UPPER = 'ÁÀẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬĐÉÈẺẼẸÊẾỀỂỄỆÍÌỈĨỊÓÒỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÚÙỦŨỤƯỨỪỬỮỰÝỲỶỸỴ';
const VI_LOWER = 'áàảãạăắằẳẵặâấầẩẫậđéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵ';
const VI_ALL_ACCENTS = `${VI_UPPER}${VI_LOWER}`;
const VI_ASCII_LOWER =
  'aaaaaaaaaaaaaaaaadeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyy' +
  'aaaaaaaaaaaaaaaaadeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyy';

function sqlViLower(column) {
  return `LOWER(translate(${column}, '${VI_UPPER}', '${VI_LOWER}'))`;
}

function sqlViFold(column) {
  return `LOWER(translate(${column}, '${VI_ALL_ACCENTS}', '${VI_ASCII_LOWER}'))`;
}

export async function listPublicProducts({
  search,
  category,
  brand,
  gender,
  colorId,
  sizeId,
  minPrice,
  maxPrice,
  sort = 'newest',
  page,
  limit,
  offset,
}) {
  const params = [];
  const conds = [`p.status = 'ACTIVE'`, `c.status = 'ACTIVE'`, `b.status = 'ACTIVE'`];

  if (search && search.trim()) {
    const cleaned = search.trim().toLowerCase();
    const isAsciiOnly = /^[\x20-\x7e]+$/.test(cleaned);
    params.push(`%${escapeLike(cleaned)}%`);
    if (isAsciiOnly) {
      conds.push(
        `(${sqlViFold('p.name')} LIKE $${params.length} ESCAPE '\\' OR ${sqlViFold('b.name')} LIKE $${params.length} ESCAPE '\\')`
      );
    } else {
      conds.push(
        `(${sqlViLower('p.name')} LIKE $${params.length} ESCAPE '\\' OR ${sqlViLower('b.name')} LIKE $${params.length} ESCAPE '\\')`
      );
    }
  }
  if (category) {
    params.push(category.trim());
    conds.push(`c.slug = $${params.length}`);
  }
  if (brand) {
    params.push(brand.trim());
    conds.push(`b.slug = $${params.length}`);
  }
  if (gender) {
    params.push(gender);
    conds.push(`p.gender = $${params.length}`);
  }
  if (colorId) {
    params.push(colorId);
    conds.push(`EXISTS (SELECT 1 FROM product_variants pv2 WHERE pv2.product_id = p.product_id AND pv2.status = 'ACTIVE' AND pv2.color_id = $${params.length})`);
  }
  if (sizeId) {
    params.push(sizeId);
    conds.push(`EXISTS (SELECT 1 FROM product_variants pv2 WHERE pv2.product_id = p.product_id AND pv2.status = 'ACTIVE' AND pv2.size_id = $${params.length})`);
  }
  if (minPrice !== undefined || maxPrice !== undefined) {
    const priceConds = [`pv3.product_id = p.product_id`, `pv3.status = 'ACTIVE'`];
    if (minPrice !== undefined) {
      params.push(minPrice);
      priceConds.push(`pv3.selling_price >= $${params.length}`);
    }
    if (maxPrice !== undefined) {
      params.push(maxPrice);
      priceConds.push(`pv3.selling_price <= $${params.length}`);
    }
    conds.push(`EXISTS (SELECT 1 FROM product_variants pv3 WHERE ${priceConds.join(' AND ')})`);
  }

  const isPriceSort = sort === 'price_asc' || sort === 'price_desc';
  const orderBy = PUBLIC_SORT_WHITELIST[sort] || PUBLIC_SORT_WHITELIST.newest;
  const activeVariantCond = `EXISTS (SELECT 1 FROM product_variants pv0 JOIN inventory inv0 ON inv0.variant_id = pv0.variant_id WHERE pv0.product_id = p.product_id AND pv0.status = 'ACTIVE')`;
  const where = `WHERE ${[...conds, activeVariantCond].join(' AND ')}`;

  const dataParams = [...params, limit, offset];
  const limitParam = `$${dataParams.length - 1}`;
  const offsetParam = `$${dataParams.length}`;

  const dataQuery = isPriceSort
    ? `WITH filtered_products AS (
         SELECT p.product_id, p.name, p.slug, p.gender, p.catalog_price_basis, p.created_at,
                b.name AS brand_name, b.slug AS brand_slug,
                c.name AS category_name, c.slug AS category_slug
         FROM products p
         JOIN categories c ON c.category_id = p.category_id
         JOIN brands b ON b.brand_id = p.brand_id
         ${where}
       ),
       price_summary AS (
         SELECT pv.product_id,
                MIN(pv.selling_price) AS min_price,
                MAX(pv.selling_price) AS max_price
         FROM product_variants pv
         WHERE pv.status = 'ACTIVE'
           AND pv.product_id IN (SELECT product_id FROM filtered_products)
         GROUP BY pv.product_id
       ),
       paged AS (
         SELECT fp.product_id, fp.name, fp.slug, fp.gender, fp.catalog_price_basis, fp.created_at,
                fp.brand_name, fp.brand_slug, fp.category_name, fp.category_slug,
                ps.min_price, ps.max_price,
                COUNT(*) OVER()::int AS _total_count
         FROM filtered_products fp
         JOIN price_summary ps ON ps.product_id = fp.product_id
         ORDER BY ${orderBy.replace(/\bp\./g, 'fp.').replace(/\bmin_price\b/g, 'ps.min_price')}
         LIMIT ${limitParam} OFFSET ${offsetParam}
       )
       SELECT paged.product_id, paged.name, paged.slug, paged.gender, paged.catalog_price_basis,
              paged.brand_name, paged.brand_slug, paged.category_name, paged.category_slug,
              paged.min_price, paged.max_price,
              COALESCE((
                SELECT SUM(inv.quantity_available)::int
                FROM product_variants pv
                JOIN inventory inv ON inv.variant_id = pv.variant_id
                WHERE pv.product_id = paged.product_id AND pv.status = 'ACTIVE'
              ), 0) AS total_available,
              paged._total_count,
              (SELECT pi.image_url FROM product_images pi
               WHERE pi.product_id = paged.product_id
               ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.image_id ASC LIMIT 1) AS primary_image_url
       FROM paged`
    : `WITH paged AS (
         SELECT p.product_id, p.name, p.slug, p.gender, p.catalog_price_basis, p.created_at,
                b.name AS brand_name, b.slug AS brand_slug,
                c.name AS category_name, c.slug AS category_slug,
                COUNT(*) OVER()::int AS _total_count
         FROM products p
         JOIN categories c ON c.category_id = p.category_id
         JOIN brands b ON b.brand_id = p.brand_id
         ${where}
         ORDER BY ${orderBy}
         LIMIT ${limitParam} OFFSET ${offsetParam}
       )
       SELECT paged.product_id, paged.name, paged.slug, paged.gender, paged.catalog_price_basis,
              paged.brand_name, paged.brand_slug, paged.category_name, paged.category_slug,
              vs.min_price, vs.max_price, vs.total_available, paged._total_count,
              (SELECT pi.image_url FROM product_images pi
               WHERE pi.product_id = paged.product_id
               ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.image_id ASC LIMIT 1) AS primary_image_url
       FROM paged
       JOIN LATERAL (
         SELECT MIN(pv.selling_price) AS min_price,
                MAX(pv.selling_price) AS max_price,
                COALESCE(SUM(inv.quantity_available), 0)::int AS total_available
         FROM product_variants pv
         JOIN inventory inv ON inv.variant_id = pv.variant_id
         WHERE pv.product_id = paged.product_id AND pv.status = 'ACTIVE'
       ) vs ON TRUE`;

  const dataRes = await pool.query(dataQuery, dataParams);

  let total = dataRes.rows.length > 0 ? dataRes.rows[0]._total_count : 0;
  if (dataRes.rows.length === 0 && offset > 0) {
    const countRes = await pool.query(
      `SELECT COUNT(*)::int AS total
       FROM products p
       JOIN categories c ON c.category_id = p.category_id
       JOIN brands b ON b.brand_id = p.brand_id
       ${where}`,
      params
    );
    total = countRes.rows[0].total;
  }

  // Public DTO: TUYỆT ĐỐI không chứa average_cost hay unit_cost
  const rows = dataRes.rows.map((r) => ({
    productId: r.product_id,
    name: r.name,
    slug: r.slug,
    gender: r.gender,
    priceBasis: r.catalog_price_basis,
    brandName: r.brand_name,
    brandSlug: r.brand_slug,
    categoryName: r.category_name,
    categorySlug: r.category_slug,
    minPrice: r.min_price,
    maxPrice: r.max_price,
    primaryImageUrl: r.primary_image_url,
    inStock: r.total_available > 0,
    totalAvailable: r.total_available,
  }));

  return formatPaginated(rows, total, page, limit);
}

export async function getPublicProductBySlug(slug) {
  const prodRes = await pool.query(
    `SELECT p.product_id, p.name, p.slug, p.description, p.gender, p.catalog_price_basis,
            pp.source_product_url, pp.attribution, cs.terms_url, cs.website_url AS source_dataset_url,
            b.brand_id, b.name AS brand_name, b.slug AS brand_slug,
            c.category_id, c.name AS category_name, c.slug AS category_slug
     FROM products p
     JOIN categories c ON c.category_id = p.category_id
     JOIN brands b ON b.brand_id = p.brand_id
     LEFT JOIN product_provenance pp ON pp.product_id = p.product_id AND pp.verification_status = 'VERIFIED'
     LEFT JOIN catalog_sources cs ON cs.source_id = pp.source_id AND cs.rights_status = 'VERIFIED'
     WHERE p.slug = $1 AND p.status = 'ACTIVE' AND c.status = 'ACTIVE' AND b.status = 'ACTIVE'`,
    [slug]
  );
  if (prodRes.rowCount === 0) {
    throw AppError.notFound('PRODUCT_NOT_FOUND', 'Sản phẩm không tồn tại hoặc đã ngừng kinh doanh.');
  }
  const p = prodRes.rows[0];

  const [variantsRes, imagesRes, reviewsRes, ratingSummaryRes, promoRes, flashSaleRes] = await Promise.all([
    pool.query(
      `SELECT pv.variant_id, pv.sku, pv.selling_price,
              co.color_id, co.name AS color_name, co.hex_code,
              sz.size_id, sz.size_code, sz.size_type,
              inv.quantity_available
       FROM product_variants pv
       JOIN colors co ON co.color_id = pv.color_id
       JOIN sizes sz ON sz.size_id = pv.size_id
       JOIN inventory inv ON inv.variant_id = pv.variant_id
       WHERE pv.product_id = $1 AND pv.status = 'ACTIVE'
       ORDER BY co.color_id ASC, sz.sort_order ASC`,
      [p.product_id]
    ),
    pool.query(
      `SELECT image_id, variant_id, image_url, alt_text, sort_order, is_primary
       FROM product_images WHERE product_id = $1
       ORDER BY is_primary DESC, sort_order ASC, image_id ASC`,
      [p.product_id]
    ),
    pool.query(
      `SELECT rv.review_id, rv.rating, rv.content, rv.created_at, u.full_name AS author_name
       FROM reviews rv
       JOIN users u ON u.user_id = rv.user_id
       WHERE rv.product_id = $1 AND rv.status = 'VISIBLE'
       ORDER BY rv.created_at DESC LIMIT 50`,
      [p.product_id]
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total_reviews,
              COALESCE(ROUND(AVG(rating)::numeric, 1), 0)::float8 AS avg_rating
       FROM reviews
       WHERE product_id = $1 AND status = 'VISIBLE'`,
      [p.product_id]
    ),
    pool.query(
      `SELECT * FROM (
         SELECT pr.promotion_id, pr.name, pr.type, pr.discount_type, pr.discount_value, pr.max_discount,
                pr.priority, pr.start_at, pr.end_at, pp.variant_id, pp.quantity_limit, pp.quantity_used
         FROM promotions pr
         JOIN promotion_products pp ON pp.promotion_id = pr.promotion_id
         JOIN product_variants pv ON pv.variant_id = pp.variant_id AND pv.status = 'ACTIVE'
         WHERE pv.product_id = $1
           AND pr.status = 'ACTIVE'
           AND pr.type IN ('PERCENTAGE', 'FLASH_SALE')
           AND NOW() BETWEEN pr.start_at AND pr.end_at
           AND (pr.usage_limit IS NULL OR pr.usage_count < pr.usage_limit)
           AND (pp.quantity_limit IS NULL OR pp.quantity_used < pp.quantity_limit)
         UNION ALL
         SELECT pr.promotion_id, pr.name, pr.type, pr.discount_type, pr.discount_value, pr.max_discount,
                pr.priority, pr.start_at, pr.end_at, pg.buy_variant_id AS variant_id, NULL::int AS quantity_limit, 0 AS quantity_used
         FROM promotions pr
         JOIN promotion_gifts pg ON pg.promotion_id = pr.promotion_id
         JOIN product_variants pv ON pv.variant_id = pg.buy_variant_id AND pv.status = 'ACTIVE'
         WHERE pv.product_id = $1
           AND pr.status = 'ACTIVE'
           AND pr.type = 'BUY_X_GET_Y'
           AND NOW() BETWEEN pr.start_at AND pr.end_at
           AND (pr.usage_limit IS NULL OR pr.usage_count < pr.usage_limit)
       ) active_promos
       ORDER BY priority ASC, promotion_id ASC`,
      [p.product_id]
    ),
    pool.query(
      `SELECT flash_sale_id, title, discount_percent, quantity_limit, quantity_used, start_at, end_at
       FROM flash_sales
       WHERE product_id = $1
         AND status = 'ACTIVE'
         AND NOW() BETWEEN start_at AND end_at
         AND quantity_used < quantity_limit
       LIMIT 1`,
      [p.product_id]
    ),
  ]);

  const ratingStats = ratingSummaryRes.rows[0] || { total_reviews: 0, avg_rating: 0 };
  const dedicatedFlash = flashSaleRes.rows[0] || null;
  const dedicatedFlashEntries = dedicatedFlash
    ? variantsRes.rows.map((v) => ({
        promotionId: null,
        flashSaleId: dedicatedFlash.flash_sale_id,
        name: dedicatedFlash.title || 'Flash Sale',
        type: 'FLASH_SALE',
        discountType: 'PERCENT',
        discountValue: dedicatedFlash.discount_percent,
        maxDiscount: null,
        variantId: v.variant_id,
        endAt: dedicatedFlash.end_at,
        quotaRemaining: Math.max(0, dedicatedFlash.quantity_limit - dedicatedFlash.quantity_used),
        stackableWithVoucher: true,
      }))
    : [];

  return {
    productId: p.product_id,
    name: p.name,
    slug: p.slug,
    description: p.description,
    gender: p.gender,
    priceBasis: p.catalog_price_basis,
    attribution: p.attribution && p.terms_url ? {
      credit: p.attribution, sourceUrl: p.source_product_url, licenseUrl: p.terms_url, datasetUrl: p.source_dataset_url,
    } : null,
    brand: { brandId: p.brand_id, name: p.brand_name, slug: p.brand_slug },
    category: { categoryId: p.category_id, name: p.category_name, slug: p.category_slug },
    flashSale: dedicatedFlash
      ? {
          flashSaleId: dedicatedFlash.flash_sale_id,
          title: dedicatedFlash.title,
          discountPercent: dedicatedFlash.discount_percent,
          quantityLimit: dedicatedFlash.quantity_limit,
          quantityUsed: dedicatedFlash.quantity_used,
          quotaRemaining: Math.max(0, dedicatedFlash.quantity_limit - dedicatedFlash.quantity_used),
          startAt: dedicatedFlash.start_at,
          endAt: dedicatedFlash.end_at,
          stackableWithVoucher: true,
        }
      : null,
    variants: variantsRes.rows.map((v) => ({
      variantId: v.variant_id,
      sku: v.sku,
      colorId: v.color_id,
      colorName: v.color_name,
      colorHex: v.hex_code,
      sizeId: v.size_id,
      sizeCode: v.size_code,
      sizeType: v.size_type,
      sellingPrice: v.selling_price,
      availableQuantity: v.quantity_available,
    })),
    images: imagesRes.rows.map((im) => ({
      imageId: im.image_id,
      variantId: im.variant_id,
      imageUrl: im.image_url,
      altText: im.alt_text,
      sortOrder: im.sort_order,
      isPrimary: im.is_primary,
    })),
    activePromotions: [
      ...dedicatedFlashEntries,
      ...promoRes.rows.map((pr) => ({
        promotionId: pr.promotion_id,
        name: pr.name,
        type: pr.type,
        discountType: pr.discount_type,
        discountValue: pr.discount_value,
        maxDiscount: pr.max_discount,
        variantId: pr.variant_id,
        endAt: pr.end_at,
        quotaRemaining:
          pr.quantity_limit != null ? Math.max(0, pr.quantity_limit - pr.quantity_used) : null,
      })),
    ],
    ratingSummary: { average: Number(ratingStats.avg_rating || 0), count: Number(ratingStats.total_reviews || 0) },
    reviews: reviewsRes.rows.map((rv) => ({
      reviewId: rv.review_id,
      rating: rv.rating,
      content: rv.content,
      authorName: rv.author_name,
      createdAt: rv.created_at,
    })),
  };
}

export async function listActiveFlashSales() {
  const [dedicatedRes, legacyRes] = await Promise.all([
    pool.query(
      `SELECT fs.flash_sale_id, fs.title, fs.discount_percent, fs.quantity_limit, fs.quantity_used,
              fs.start_at, fs.end_at,
              p.product_id, p.name AS product_name, p.slug, p.catalog_price_basis,
              b.name AS brand_name,
              (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.product_id
               ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.image_id ASC LIMIT 1) AS primary_image_url,
              MIN(pv.variant_id)::text AS variant_id,
              MIN(pv.sku) AS sku,
              MIN(pv.selling_price) AS selling_price,
              COUNT(DISTINCT pv.variant_id)::int AS variant_count,
              COALESCE(SUM(inv.quantity_available), 0)::int AS quantity_available
       FROM flash_sales fs
       JOIN products p ON p.product_id = fs.product_id AND p.status = 'ACTIVE'
       JOIN categories c ON c.category_id = p.category_id AND c.status = 'ACTIVE'
       JOIN brands b ON b.brand_id = p.brand_id AND b.status = 'ACTIVE'
       JOIN product_variants pv ON pv.product_id = p.product_id AND pv.status = 'ACTIVE'
       JOIN inventory inv ON inv.variant_id = pv.variant_id
       WHERE fs.status = 'ACTIVE'
         AND NOW() BETWEEN fs.start_at AND fs.end_at
         AND fs.quantity_used < fs.quantity_limit
       GROUP BY fs.flash_sale_id, fs.title, fs.discount_percent, fs.quantity_limit, fs.quantity_used,
                fs.start_at, fs.end_at, p.product_id, p.name, p.slug, p.catalog_price_basis, b.name
       ORDER BY fs.end_at ASC, fs.flash_sale_id DESC`
    ),
    pool.query(
      `SELECT pr.promotion_id, pr.name, pr.discount_type, pr.discount_value, pr.max_discount,
              pr.start_at, pr.end_at,
              p.product_id, p.name AS product_name, p.slug, p.catalog_price_basis,
              b.name AS brand_name,
              (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.product_id
               ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1) AS primary_image_url,
              MIN(pv.variant_id)::text AS variant_id,
              MIN(pv.sku) AS sku,
              MIN(pv.selling_price) AS selling_price,
              COUNT(DISTINCT pv.variant_id)::int AS variant_count,
              COALESCE(SUM(inv.quantity_available), 0)::int AS quantity_available,
              CASE WHEN BOOL_OR(pp.quantity_limit IS NULL) THEN NULL
                   ELSE SUM(pp.quantity_limit)::int END AS quantity_limit,
              COALESCE(SUM(pp.quantity_used), 0)::int AS quantity_used
       FROM promotions pr
       JOIN promotion_products pp ON pp.promotion_id = pr.promotion_id
       JOIN product_variants pv ON pv.variant_id = pp.variant_id AND pv.status = 'ACTIVE'
       JOIN products p ON p.product_id = pv.product_id AND p.status = 'ACTIVE'
       JOIN categories c ON c.category_id = p.category_id AND c.status = 'ACTIVE'
       JOIN brands b ON b.brand_id = p.brand_id AND b.status = 'ACTIVE'
       JOIN inventory inv ON inv.variant_id = pv.variant_id
       WHERE pr.type = 'FLASH_SALE' AND pr.status = 'ACTIVE' AND NOW() BETWEEN pr.start_at AND pr.end_at
         AND (pr.usage_limit IS NULL OR pr.usage_count < pr.usage_limit)
       GROUP BY pr.promotion_id, pr.name, pr.discount_type, pr.discount_value, pr.max_discount,
                pr.start_at, pr.end_at, p.product_id, p.name, p.slug, p.catalog_price_basis, b.name
       ORDER BY pr.end_at ASC, p.product_id DESC`
    ),
  ]);

  const seenProducts = new Set();
  const rows = [];

  for (const r of dedicatedRes.rows) {
    seenProducts.add(String(r.product_id));
    rows.push({
      flashSaleId: r.flash_sale_id,
      promotionId: null,
      promotionName: r.title,
      title: r.title,
      discountType: 'PERCENT',
      discountValue: r.discount_percent,
      discountPercent: r.discount_percent,
      maxDiscount: null,
      stackableWithVoucher: true,
      startAt: r.start_at,
      endAt: r.end_at,
      productId: r.product_id,
      productName: r.product_name,
      brandName: r.brand_name,
      slug: r.slug,
      productSlug: r.slug,
      primaryImageUrl: r.primary_image_url,
      variantId: r.variant_id,
      sku: r.sku,
      variantCount: r.variant_count,
      sellingPrice: r.selling_price,
      ...(r.catalog_price_basis && { priceBasis: r.catalog_price_basis }),
      availableQuantity: r.quantity_available,
      quantityLimit: r.quantity_limit,
      quantityUsed: r.quantity_used,
    });
  }

  for (const r of legacyRes.rows) {
    if (seenProducts.has(String(r.product_id))) continue;
    rows.push({
      flashSaleId: null,
      promotionId: r.promotion_id,
      promotionName: r.name,
      title: r.name,
      discountType: r.discount_type,
      discountValue: r.discount_value,
      maxDiscount: r.max_discount,
      stackableWithVoucher: true,
      startAt: r.start_at,
      endAt: r.end_at,
      productId: r.product_id,
      productName: r.product_name,
      brandName: r.brand_name,
      slug: r.slug,
      productSlug: r.slug,
      primaryImageUrl: r.primary_image_url,
      variantId: r.variant_id,
      sku: r.sku,
      variantCount: r.variant_count,
      sellingPrice: r.selling_price,
      ...(r.catalog_price_basis && { priceBasis: r.catalog_price_basis }),
      availableQuantity: r.quantity_available,
      quantityLimit: r.quantity_limit,
      quantityUsed: r.quantity_used,
    });
  }
  return rows;
}

// ==================== ADMIN CATALOG CRUD ====================
export async function listAdminCategories() {
  const res = await pool.query("SELECT * FROM categories WHERE NOT EXISTS(SELECT FROM recycle_bin z WHERE z.kind='categories' AND z.id=categories.category_id) ORDER BY sort_order ASC, category_id ASC");
  return res.rows.map((r) => ({
    categoryId: r.category_id,
    parentId: r.parent_id,
    name: r.name,
    slug: r.slug,
    status: r.status,
    sortOrder: r.sort_order,
  }));
}

export async function createCategory({ name, slug, parentId = null, sortOrder = 0 }) {
  const res = await pool.query(
    `INSERT INTO categories (name, slug, parent_id, sort_order, status)
     VALUES ($1, $2, $3, $4, 'ACTIVE') RETURNING *`,
    [name.trim(), slug.trim().toLowerCase(), parentId, sortOrder]
  );
  const r = res.rows[0];
  return { categoryId: r.category_id, parentId: r.parent_id, name: r.name, slug: r.slug, status: r.status, sortOrder: r.sort_order };
}

export async function updateCategory(categoryId, input, actorId = null) {
  return withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(120037)');
    if (input.parentId !== undefined && input.parentId !== null) {
      if (String(input.parentId) === String(categoryId)) {
        throw AppError.badRequest('CATEGORY_CYCLE', 'Danh mục không thể chọn chính mình làm danh mục cha.');
      }
      const cycleRes = await client.query(
        `WITH RECURSIVE anc AS (
           SELECT category_id, parent_id, 1 AS depth FROM categories WHERE category_id = $1
           UNION ALL
           SELECT c.category_id, c.parent_id, a.depth + 1
           FROM categories c JOIN anc a ON c.category_id = a.parent_id
           WHERE a.depth < 20
         )
         SELECT 1 FROM anc WHERE category_id = $2 LIMIT 1`,
        [input.parentId, categoryId]
      );
      if (cycleRes.rowCount > 0) {
        throw AppError.badRequest('CATEGORY_CYCLE', 'Không thể tạo vòng lặp danh mục cha - con.');
      }
    }
    const res = await client.query(
      `UPDATE categories
       SET name = COALESCE($1, name),
           slug = COALESCE($2, slug),
           parent_id = CASE WHEN $3::boolean THEN $4 ELSE parent_id END,
           status = COALESCE($5, status),
           sort_order = COALESCE($6, sort_order)
       WHERE category_id = $7 RETURNING *`,
      [
        input.name?.trim() ?? null,
        input.slug?.trim().toLowerCase() ?? null,
        input.parentId !== undefined,
        input.parentId ?? null,
        input.status ?? null,
        input.sortOrder ?? null,
        categoryId,
      ]
    );
    if (res.rowCount === 0) throw AppError.notFound('CATEGORY_NOT_FOUND', 'Danh mục không tồn tại.');
    const r = res.rows[0];
    return { categoryId: r.category_id, parentId: r.parent_id, name: r.name, slug: r.slug, status: r.status, sortOrder: r.sort_order };
  }, { actorId, reason: "Cập nhật trạng thái danh mục hàng hóa" });
}

function adminBrandDto(r) {
  return {
    brandId: r.brand_id,
    name: r.name,
    slug: r.slug,
    description: r.description,
    bannerImageUrl: r.banner_image_url || null,
    bannerOriginalImageUrl: r.banner_original_image_url || null,
    bannerCropConfig: r.banner_crop_config || null,
    status: r.status,
  };
}

export async function listAdminBrands() {
  const res = await pool.query("SELECT * FROM brands b WHERE NOT EXISTS(SELECT FROM recycle_bin WHERE kind='brands' AND id=b.brand_id) ORDER BY brand_id ASC");
  return res.rows.map(adminBrandDto);
}

export async function createBrand({ name, slug, description = null }) {
  const res = await pool.query(
    `INSERT INTO brands (name, slug, description, status) VALUES ($1, $2, $3, 'ACTIVE') RETURNING *`,
    [name.trim(), slug.trim().toLowerCase(), description]
  );
  return adminBrandDto(res.rows[0]);
}

export async function updateBrand(brandId, input, actorId = null) {
  return withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(120037)');
    const hasDesc = Object.prototype.hasOwnProperty.call(input, 'description');
    const res = await client.query(
      `UPDATE brands
       SET name = COALESCE($1, name),
           slug = COALESCE($2, slug),
           description = CASE WHEN $3::boolean THEN $4 ELSE description END,
           status = COALESCE($5, status)
       WHERE brand_id = $6 RETURNING *`,
      [input.name?.trim() ?? null, input.slug?.trim().toLowerCase() ?? null, hasDesc, input.description ?? null, input.status ?? null, brandId]
    );
    if (res.rowCount === 0) throw AppError.notFound('BRAND_NOT_FOUND', 'Thương hiệu không tồn tại.');
    return adminBrandDto(res.rows[0]);
  }, { actorId, reason: "Cập nhật trạng thái danh mục hàng hóa" });
}

export async function uploadBrandBanner(brandId, file, rawCrop = null) {
  const exists = await pool.query('SELECT brand_id FROM brands WHERE brand_id = $1', [brandId]);
  if (exists.rowCount === 0) throw AppError.notFound('BRAND_NOT_FOUND', 'Thương hiệu không tồn tại.');

  const original = await prepareBrandBannerSource(file);
  const cropped = await renderCroppedBrandBanner(original.buffer, rawCrop);

  if (env.storage.driver === 'r2') {
    const config = getR2Config();
    const origObj = prepareR2BannerObject(original, config);
    const cropObj = prepareR2BannerObject(cropped, config);
    const uniqueNewUrls = Array.from(new Set([origObj.url, cropObj.url])).sort();

    for (const url of uniqueNewUrls) {
      await reserveR2Upload(url);
    }
    try {
      await ensureR2Object(origObj, config);
      if (cropObj.url !== origObj.url) {
        await ensureR2Object(cropObj, config);
      }
      const { row, oldUrls } = await withTransaction(async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(120037)');
        const cur = await client.query(
          'SELECT banner_image_url, banner_original_image_url FROM brands WHERE brand_id = $1 FOR UPDATE',
          [brandId]
        );
        if (cur.rowCount === 0) throw AppError.notFound('BRAND_NOT_FOUND', 'Thương hiệu không tồn tại.');
        for (const url of uniqueNewUrls) {
          await lockR2Upload(client, url);
        }
        const upd = await client.query(
          `UPDATE brands
           SET banner_image_url = $1,
               banner_original_image_url = $2,
               banner_crop_config = $3::jsonb
           WHERE brand_id = $4
           RETURNING *`,
          [cropObj.url, origObj.url, JSON.stringify(cropped.normalizedCrop), brandId]
        );
        for (const url of uniqueNewUrls) {
          await finishR2Upload(client, url);
        }
        const stale = Array.from(
          new Set([cur.rows[0].banner_image_url, cur.rows[0].banner_original_image_url].filter(Boolean))
        ).filter((u) => !uniqueNewUrls.includes(u) && ownedR2Key(u, config));
        for (const u of stale) {
          await queueR2Cleanup(client, u, 0);
        }
        return { row: upd.rows[0], oldUrls: stale };
      });
      for (const u of oldUrls) {
        await runR2Cleanup({ limit: 1, imageUrl: u }).catch(() => {});
      }
      return adminBrandDto(row);
    } catch (error) {
      for (const url of uniqueNewUrls) {
        await scheduleImmediateR2Cleanup(url).catch(() => {});
        await runR2Cleanup({ limit: 1, imageUrl: url }).catch(() => {});
      }
      throw error;
    }
  }

  const savedOrig = await savePreparedBuffer(original.buffer, original.detected);
  let savedCrop;
  try {
    savedCrop = await savePreparedBuffer(cropped.buffer, cropped.detected);
  } catch (err) {
    await removeLocalImageIfOwned(savedOrig.url).catch(() => {});
    throw err;
  }

  try {
    const { row, oldUrls } = await withTransaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(120037)');
      const cur = await client.query(
        'SELECT banner_image_url, banner_original_image_url FROM brands WHERE brand_id = $1 FOR UPDATE',
        [brandId]
      );
      if (cur.rowCount === 0) throw AppError.notFound('BRAND_NOT_FOUND', 'Thương hiệu không tồn tại.');
      const upd = await client.query(
        `UPDATE brands
         SET banner_image_url = $1,
             banner_original_image_url = $2,
             banner_crop_config = $3::jsonb
         WHERE brand_id = $4
         RETURNING *`,
        [savedCrop.url, savedOrig.url, JSON.stringify(cropped.normalizedCrop), brandId]
      );
      const stale = Array.from(
        new Set([cur.rows[0].banner_image_url, cur.rows[0].banner_original_image_url].filter(Boolean))
      ).filter((u) => u !== savedCrop.url && u !== savedOrig.url);
      return { row: upd.rows[0], oldUrls: stale };
    });
    for (const u of oldUrls) {
      await removeLocalImageIfOwned(u).catch(() => {});
    }
    return adminBrandDto(row);
  } catch (error) {
    await removeLocalImageIfOwned(savedOrig.url).catch(() => {});
    await removeLocalImageIfOwned(savedCrop.url).catch(() => {});
    throw error;
  }
}

export async function recropBrandBanner(brandId, rawCrop) {
  const curRes = await pool.query(
    'SELECT brand_id, banner_image_url, banner_original_image_url FROM brands WHERE brand_id = $1',
    [brandId]
  );
  if (curRes.rowCount === 0) throw AppError.notFound('BRAND_NOT_FOUND', 'Thương hiệu không tồn tại.');
  const origUrl = curRes.rows[0].banner_original_image_url;
  if (!origUrl) {
    throw AppError.notFound('ORIGINAL_BANNER_NOT_FOUND', 'Thương hiệu này chưa có ảnh banner gốc để căn chỉnh lại.');
  }

  let originalBuffer;
  if (env.storage.driver === 'r2') {
    const config = getR2Config();
    const key = ownedR2Key(origUrl, config);
    if (!key) {
      throw AppError.badRequest('ORIGINAL_BANNER_UNREADABLE', 'Ảnh banner gốc không nằm trong vùng lưu trữ R2 hợp lệ.');
    }
    originalBuffer = await getR2ObjectBuffer(key, config);
  } else {
    originalBuffer = await readOwnedImageBuffer(origUrl);
  }

  const cropped = await renderCroppedBrandBanner(originalBuffer, rawCrop);

  if (env.storage.driver === 'r2') {
    const config = getR2Config();
    const cropObj = prepareR2BannerObject(cropped, config);
    await reserveR2Upload(cropObj.url);
    try {
      await ensureR2Object(cropObj, config);
      const { row, oldUrl } = await withTransaction(async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(120037)');
        const cur = await client.query(
          'SELECT banner_image_url, banner_original_image_url FROM brands WHERE brand_id = $1 FOR UPDATE',
          [brandId]
        );
        if (cur.rowCount === 0) throw AppError.notFound('BRAND_NOT_FOUND', 'Thương hiệu không tồn tại.');
        if (cur.rows[0].banner_original_image_url !== origUrl) {
          throw AppError.conflict('BANNER_CHANGED', 'Ảnh banner gốc vừa được cập nhật. Vui lòng tải lại trang và thử lại.');
        }
        await lockR2Upload(client, cropObj.url);
        const upd = await client.query(
          `UPDATE brands
           SET banner_image_url = $1,
               banner_crop_config = $2::jsonb
           WHERE brand_id = $3
           RETURNING *`,
          [cropObj.url, JSON.stringify(cropped.normalizedCrop), brandId]
        );
        await finishR2Upload(client, cropObj.url);
        const prevCrop = cur.rows[0].banner_image_url;
        const stale =
          prevCrop && prevCrop !== cropObj.url && prevCrop !== origUrl && ownedR2Key(prevCrop, config)
            ? prevCrop
            : null;
        if (stale) await queueR2Cleanup(client, stale, 0);
        return { row: upd.rows[0], oldUrl: stale };
      });
      if (oldUrl) await runR2Cleanup({ limit: 1, imageUrl: oldUrl }).catch(() => {});
      return adminBrandDto(row);
    } catch (error) {
      await scheduleImmediateR2Cleanup(cropObj.url).catch(() => {});
      await runR2Cleanup({ limit: 1, imageUrl: cropObj.url }).catch(() => {});
      throw error;
    }
  }

  const savedCrop = await savePreparedBuffer(cropped.buffer, cropped.detected);
  try {
    const { row, oldUrl } = await withTransaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(120037)');
      const cur = await client.query(
        'SELECT banner_image_url, banner_original_image_url FROM brands WHERE brand_id = $1 FOR UPDATE',
        [brandId]
      );
      if (cur.rowCount === 0) throw AppError.notFound('BRAND_NOT_FOUND', 'Thương hiệu không tồn tại.');
      if (cur.rows[0].banner_original_image_url !== origUrl) {
        throw AppError.conflict('BANNER_CHANGED', 'Ảnh banner gốc vừa được cập nhật. Vui lòng tải lại trang và thử lại.');
      }
      const upd = await client.query(
        `UPDATE brands
         SET banner_image_url = $1,
             banner_crop_config = $2::jsonb
         WHERE brand_id = $3
         RETURNING *`,
        [savedCrop.url, JSON.stringify(cropped.normalizedCrop), brandId]
      );
      const prevCrop = cur.rows[0].banner_image_url;
      const stale = prevCrop && prevCrop !== savedCrop.url && prevCrop !== origUrl ? prevCrop : null;
      return { row: upd.rows[0], oldUrl: stale };
    });
    if (oldUrl) await removeLocalImageIfOwned(oldUrl).catch(() => {});
    return adminBrandDto(row);
  } catch (error) {
    await removeLocalImageIfOwned(savedCrop.url).catch(() => {});
    throw error;
  }
}

export async function deleteBrandBanner(brandId) {
  const isR2 = env.storage.driver === 'r2';
  const r2Config = isR2 ? getR2Config() : null;
  const { row, oldUrls } = await withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(120037)');
    const cur = await client.query(
      'SELECT banner_image_url, banner_original_image_url FROM brands WHERE brand_id = $1 FOR UPDATE',
      [brandId]
    );
    if (cur.rowCount === 0) throw AppError.notFound('BRAND_NOT_FOUND', 'Thương hiệu không tồn tại.');
    const upd = await client.query(
      `UPDATE brands
       SET banner_image_url = NULL,
           banner_original_image_url = NULL,
           banner_crop_config = NULL
       WHERE brand_id = $1
       RETURNING *`,
      [brandId]
    );
    const stale = Array.from(
      new Set([cur.rows[0].banner_image_url, cur.rows[0].banner_original_image_url].filter(Boolean))
    );
    if (isR2) {
      for (const u of stale) {
        if (ownedR2Key(u, r2Config)) await queueR2Cleanup(client, u, 0);
      }
    }
    return { row: upd.rows[0], oldUrls: stale };
  });

  if (isR2) {
    for (const u of oldUrls) {
      if (ownedR2Key(u, r2Config)) await runR2Cleanup({ limit: 1, imageUrl: u }).catch(() => {});
    }
  } else {
    for (const u of oldUrls) {
      await removeLocalImageIfOwned(u).catch(() => {});
    }
  }
  return adminBrandDto(row);
}

export async function listColors(includeInactive = false) {
  const res = await pool.query(`SELECT color_id, name, hex_code, status FROM colors WHERE NOT EXISTS(SELECT FROM recycle_bin z WHERE z.kind='colors' AND z.id=colors.color_id) AND ($1 OR status = 'ACTIVE') ORDER BY color_id ASC`, [includeInactive]);
  return res.rows.map((r) => ({ colorId: r.color_id, name: r.name, hexCode: r.hex_code, status: r.status }));
}

export async function createColor({ name, hexCode = null }) {
  const res = await pool.query('INSERT INTO colors (name, hex_code) VALUES ($1, $2) RETURNING *', [
    name.trim(),
    hexCode,
  ]);
  return { colorId: res.rows[0].color_id, name: res.rows[0].name, hexCode: res.rows[0].hex_code };
}

export async function listSizes(includeInactive = false) {
  const res = await pool.query(`SELECT size_id, size_code, size_type, sort_order, status FROM sizes WHERE NOT EXISTS(SELECT FROM recycle_bin z WHERE z.kind='sizes' AND z.id=sizes.size_id) AND ($1 OR status = 'ACTIVE') ORDER BY sort_order ASC, size_id ASC`, [includeInactive]);
  return res.rows.map((r) => ({ sizeId: r.size_id, sizeCode: r.size_code, sizeType: r.size_type, sortOrder: r.sort_order, status: r.status }));
}

export async function createSize({ sizeCode, sizeType, sortOrder = 0 }) {
  const res = await pool.query(
    'INSERT INTO sizes (size_code, size_type, sort_order) VALUES ($1, $2, $3) RETURNING *',
    [sizeCode.trim().toUpperCase(), sizeType, sortOrder]
  );
  const r = res.rows[0];
  return { sizeId: r.size_id, sizeCode: r.size_code, sizeType: r.size_type, sortOrder: r.sort_order };
}

export async function listAdminProducts({ search, status, page, limit, offset }) {
  const params = [];
  const conds = ["NOT EXISTS(SELECT FROM recycle_bin z WHERE z.kind='products' AND z.id=p.product_id)"];
  if (search && search.trim()) {
    const cleaned = search.trim().toLowerCase();
    const isAsciiOnly = /^[\x20-\x7e]+$/.test(cleaned);
    params.push(`%${escapeLike(cleaned)}%`);
    if (isAsciiOnly) {
      conds.push(
        `(${sqlViFold('p.name')} LIKE $${params.length} ESCAPE '\\' OR LOWER(p.slug) LIKE $${params.length} ESCAPE '\\' OR ${sqlViFold('b.name')} LIKE $${params.length} ESCAPE '\\')`
      );
    } else {
      conds.push(
        `(${sqlViLower('p.name')} LIKE $${params.length} ESCAPE '\\' OR LOWER(p.slug) LIKE $${params.length} ESCAPE '\\' OR ${sqlViLower('b.name')} LIKE $${params.length} ESCAPE '\\')`
      );
    }
  }
  if (status) {
    params.push(status);
    conds.push(`p.status = $${params.length}`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const cnt = await pool.query(
    `SELECT COUNT(*)::int AS total FROM products p JOIN brands b ON b.brand_id = p.brand_id ${where}`,
    params
  );
  params.push(limit, offset);
  const res = await pool.query(
    `SELECT p.*, c.name AS category_name, b.name AS brand_name,
            (SELECT COUNT(*)::int FROM product_variants pv WHERE pv.product_id = p.product_id
              AND NOT EXISTS(SELECT FROM recycle_bin z WHERE z.kind='variants' AND z.id=pv.variant_id)) AS variant_count,
            (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.product_id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1) AS primary_image_url
     FROM products p
     JOIN categories c ON c.category_id = p.category_id
     JOIN brands b ON b.brand_id = p.brand_id
     ${where}
     ORDER BY p.product_id DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return formatPaginated(
    res.rows.map((r) => ({
      productId: r.product_id,
      categoryId: r.category_id,
      categoryName: r.category_name,
      brandId: r.brand_id,
      brandName: r.brand_name,
      name: r.name,
      slug: r.slug,
      description: r.description,
      gender: r.gender,
      status: r.status,
      variantCount: r.variant_count,
      primaryImageUrl: r.primary_image_url,
      createdAt: r.created_at,
    })),
    cnt.rows[0].total,
    page,
    limit
  );
}

export async function getAdminProductDetail(productId, { includeCost = false } = {}) {
  const prodRes = await pool.query(
    `SELECT p.*, c.name AS category_name, b.name AS brand_name
     FROM products p
     JOIN categories c ON c.category_id = p.category_id
     JOIN brands b ON b.brand_id = p.brand_id
     WHERE p.product_id = $1 AND NOT EXISTS(SELECT FROM recycle_bin z WHERE z.kind='products' AND z.id=p.product_id)`,
    [productId]
  );
  if (prodRes.rowCount === 0) throw AppError.notFound('PRODUCT_NOT_FOUND', 'Sản phẩm không tồn tại.');
  const p = prodRes.rows[0];

  const [vRes, iRes] = await Promise.all([
    pool.query(
      `SELECT pv.*, co.name AS color_name, co.hex_code, sz.size_code, sz.size_type,
              inv.quantity_on_hand, inv.quantity_reserved, inv.quantity_available, inv.average_cost, inv.low_stock_threshold
       FROM product_variants pv
       JOIN colors co ON co.color_id = pv.color_id
       JOIN sizes sz ON sz.size_id = pv.size_id
       JOIN inventory inv ON inv.variant_id = pv.variant_id
       WHERE pv.product_id = $1 AND NOT EXISTS(SELECT FROM recycle_bin z WHERE z.kind='variants' AND z.id=pv.variant_id) ORDER BY pv.variant_id ASC`,
      [productId]
    ),
    pool.query('SELECT * FROM product_images WHERE product_id = $1 ORDER BY sort_order ASC, image_id ASC', [
      productId,
    ]),
  ]);

  return {
    productId: p.product_id,
    categoryId: p.category_id,
    categoryName: p.category_name,
    brandId: p.brand_id,
    brandName: p.brand_name,
    name: p.name,
    slug: p.slug,
    description: p.description,
    gender: p.gender,
    status: p.status,
    variants: vRes.rows.map((v) => {
      const dto = {
        variantId: v.variant_id,
        sku: v.sku,
        colorId: v.color_id,
        colorName: v.color_name,
        colorHex: v.hex_code,
        sizeId: v.size_id,
        sizeCode: v.size_code,
        sizeType: v.size_type,
        sellingPrice: v.selling_price,
        status: v.status,
        quantityOnHand: v.quantity_on_hand,
        quantityReserved: v.quantity_reserved,
        quantityAvailable: v.quantity_available,
        lowStockThreshold: v.low_stock_threshold,
      };
      if (includeCost) dto.averageCost = v.average_cost;
      return dto;
    }),
    images: iRes.rows.map((im) => ({
      imageId: im.image_id,
      variantId: im.variant_id,
      imageUrl: im.image_url,
      altText: im.alt_text,
      sortOrder: im.sort_order,
      isPrimary: im.is_primary,
    })),
  };
}

export async function createProduct({ categoryId, brandId, name, slug, description = null, gender = 'UNISEX', status = 'ACTIVE' }) {
  const res = await pool.query(
    `INSERT INTO products (category_id, brand_id, name, slug, description, gender, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [categoryId, brandId, name.trim(), slug.trim().toLowerCase(), description, gender, status]
  );
  const r = res.rows[0];
  return {
    productId: r.product_id,
    categoryId: r.category_id,
    brandId: r.brand_id,
    name: r.name,
    slug: r.slug,
    description: r.description,
    gender: r.gender,
    status: r.status,
  };
}

export async function updateProduct(productId, input, actorId = null) {
  return withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(120037)');
    const hasDesc = Object.prototype.hasOwnProperty.call(input, 'description');
    const res = await client.query(
      `UPDATE products
       SET category_id = COALESCE($1, category_id),
           brand_id = COALESCE($2, brand_id),
           name = COALESCE($3, name),
           slug = COALESCE($4, slug),
           description = CASE WHEN $5::boolean THEN $6 ELSE description END,
           gender = COALESCE($7, gender),
           status = COALESCE($8, status)
       WHERE product_id = $9 RETURNING *`,
      [
        input.categoryId ?? null,
        input.brandId ?? null,
        input.name?.trim() ?? null,
        input.slug?.trim().toLowerCase() ?? null,
        hasDesc,
        input.description ?? null,
        input.gender ?? null,
        input.status ?? null,
        productId,
      ]
    );
    if (res.rowCount === 0) throw AppError.notFound('PRODUCT_NOT_FOUND', 'Sản phẩm không tồn tại.');
    const r = res.rows[0];
    return {
      productId: r.product_id,
      categoryId: r.category_id,
      brandId: r.brand_id,
      name: r.name,
      slug: r.slug,
      description: r.description,
      gender: r.gender,
      status: r.status,
    };
  }, { actorId, reason: "Cập nhật trạng thái danh mục hàng hóa" });
}

export async function createVariant(productId, { colorId, sizeId, sku, sellingPrice, lowStockThreshold = 5 }) {
  return withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(120037)');
    const pRes = await client.query('SELECT 1 FROM products WHERE product_id = $1', [productId]);
    if (pRes.rowCount === 0) throw AppError.notFound('PRODUCT_NOT_FOUND', 'Sản phẩm không tồn tại.');

    const vRes = await client.query(
      `INSERT INTO product_variants (product_id, color_id, size_id, sku, selling_price, status)
       VALUES ($1, $2, $3, $4, $5, 'ACTIVE') RETURNING *`,
      [productId, colorId, sizeId, sku.trim().toUpperCase(), toVndString(sellingPrice)]
    );
    const v = vRes.rows[0];

    // Tự động tạo bản ghi inventory 1-1 trong cùng transaction (BR-10)
    await client.query(
      `INSERT INTO inventory (variant_id, quantity_on_hand, quantity_reserved, average_cost, low_stock_threshold)
       VALUES ($1, 0, 0, 0.0000, $2)`,
      [v.variant_id, lowStockThreshold]
    );

    return {
      variantId: v.variant_id,
      productId: v.product_id,
      colorId: v.color_id,
      sizeId: v.size_id,
      sku: v.sku,
      sellingPrice: v.selling_price,
      status: v.status,
      quantityOnHand: 0,
      quantityReserved: 0,
      quantityAvailable: 0,
      lowStockThreshold,
    };
  });
}

export async function updateVariant(variantId, { sellingPrice, status }, actorId = null) {
  return withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(120037)');
    const res = await client.query(
      `UPDATE product_variants
       SET selling_price = COALESCE($1, selling_price),
           status = COALESCE($2, status)
       WHERE variant_id = $3 RETURNING *`,
      [sellingPrice !== undefined ? toVndString(sellingPrice) : null, status ?? null, variantId]
    );
    if (res.rowCount === 0) throw AppError.notFound('VARIANT_NOT_FOUND', 'Biến thể SKU không tồn tại.');
    const v = res.rows[0];
    return {
      variantId: v.variant_id,
      productId: v.product_id,
      sku: v.sku,
      sellingPrice: v.selling_price,
      status: v.status,
    };
  }, { actorId, reason: "Cập nhật trạng thái danh mục hàng hóa" });
}

function imageResource(row) {
  return { imageId: row.image_id, productId: row.product_id, variantId: row.variant_id, imageUrl: row.image_url,
    altText: row.alt_text, sortOrder: row.sort_order, isPrimary: row.is_primary };
}

async function writeProductImage(productId, file, write) {
  const config = env.storage.driver === 'r2' ? getR2Config() : null;
  const image = config
    ? prepareR2Object(productId, await prepareProductImage(file, { optimize: true }), config)
    : await saveProductImage(file);
  if (config) {
    // Commit cleanup intent and perform R2 S3 network I/O outside any PostgreSQL transaction
    // so DB connections and row locks are never held across external storage latency.
    await reserveR2Upload(image.url);
    await ensureR2Object(image, config);
  }
  try {
    return await withTransaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(120037)');
      const parent = await client.query('SELECT product_id FROM products WHERE product_id = $1 FOR UPDATE', [productId]);
      if (!parent.rowCount) throw AppError.notFound('PRODUCT_NOT_FOUND', 'Sản phẩm không tồn tại.');
      if (config) await lockR2Upload(client, image.url);
      const result = await write(client, image.url, config);
      if (config) await finishR2Upload(client, image.url);
      return result;
    });
  } catch (error) {
    if (config) {
      await scheduleImmediateR2Cleanup(image.url).catch(() => {});
      await runR2Cleanup({ limit: 1, imageUrl: image.url }).catch(() => {});
    } else {
      await removeLocalImageIfOwned(image.url);
    }
    throw error;
  }
}

async function queueRemovedImage(client, url, config) {
  if (config && ownedR2Key(url, config)) await queueR2Cleanup(client, url);
}

async function cleanRemovedImage(url, config) {
  if (config) {
    if (ownedR2Key(url, config)) await runR2Cleanup({ limit: 1, imageUrl: url }).catch(() => {});
    return;
  }
  const used = await pool.query('SELECT 1 FROM product_images WHERE image_url = $1 UNION ALL SELECT 1 FROM order_items WHERE image_url_snapshot=$1 LIMIT 1', [url]);
  if (!used.rowCount) await removeLocalImageIfOwned(url);
}

export async function uploadProductImage(productId, file, { variantId = null, altText = null, sortOrder = 0, isPrimary = false }) {
  // M-06: Verify product (and optional variant ownership) BEFORE uploading to external storage
  const preCheck = await pool.query('SELECT product_id FROM products WHERE product_id = $1', [productId]);
  if (preCheck.rowCount === 0) {
    throw AppError.notFound('PRODUCT_NOT_FOUND', 'Sản phẩm không tồn tại.');
  }
  if (variantId) {
    const varCheck = await pool.query(
      'SELECT variant_id FROM product_variants WHERE variant_id = $1 AND product_id = $2',
      [variantId, productId]
    );
    if (varCheck.rowCount === 0) {
      throw AppError.badRequest('VARIANT_NOT_IN_PRODUCT', 'Biến thể không thuộc sản phẩm này.');
    }
  }

  return writeProductImage(productId, file, async (client, url, config) => {
    if (config) {
      const { rows: [replay] } = await client.query(
        `SELECT * FROM product_images WHERE product_id = $1 AND variant_id IS NOT DISTINCT FROM $2
           AND image_url = $3 ORDER BY image_id LIMIT 1`, [productId, variantId, url]
      );
      if (replay) return imageResource(replay);
    }
    const existing = await client.query('SELECT 1 FROM product_images WHERE product_id = $1 LIMIT 1', [productId]);
    const primary = isPrimary || existing.rowCount === 0;
    if (primary) await client.query('UPDATE product_images SET is_primary = FALSE WHERE product_id = $1', [productId]);
    const { rows: [created] } = await client.query(
      `INSERT INTO product_images (product_id, variant_id, image_url, alt_text, sort_order, is_primary)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`, [productId, variantId, url, altText, sortOrder, primary]
    );
    return imageResource(created);
  });
}

export async function replaceProductImage(imageId, file) {
  const { rows: [image] } = await pool.query('SELECT product_id FROM product_images WHERE image_id = $1', [imageId]);
  if (!image) throw AppError.notFound('IMAGE_NOT_FOUND', 'Hình ảnh không tồn tại.');
  const result = await writeProductImage(image.product_id, file, async (client, url, config) => {
    const { rows: [previous] } = await client.query('SELECT * FROM product_images WHERE image_id = $1', [imageId]);
    if (!previous) throw AppError.notFound('IMAGE_NOT_FOUND', 'Hình ảnh không tồn tại.');
    if (previous.image_url === url) return { image: previous, config };
    const { rows: [updated] } = await client.query(
      'UPDATE product_images SET image_url = $1 WHERE image_id = $2 RETURNING *', [url, imageId]
    );
    await queueRemovedImage(client, previous.image_url, config);
    return { image: updated, oldUrl: previous.image_url, config };
  });
  if (result.oldUrl) await cleanRemovedImage(result.oldUrl, result.config);
  return imageResource(result.image);
}

export async function updateProductImages(productId, { imageIds, primaryImageId }) {
  await withTransaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(120037)');
    const parent=await client.query('SELECT product_id FROM products WHERE product_id=$1 FOR UPDATE',[productId]);
    if(!parent.rowCount)throw AppError.notFound('PRODUCT_NOT_FOUND','Sản phẩm không tồn tại.');
    const actual=await client.query('SELECT image_id FROM product_images WHERE product_id=$1 ORDER BY image_id',[productId]);
    const ids=new Set(imageIds);
    if(ids.size!==imageIds.length || actual.rowCount!==ids.size || actual.rows.some(r=>!ids.has(r.image_id)) || !ids.has(primaryImageId))throw AppError.conflict('GALLERY_CHANGED','Danh sách ảnh không hợp lệ hoặc đã thay đổi. Vui lòng tải lại.');
    await client.query('UPDATE product_images SET is_primary=FALSE WHERE product_id=$1',[productId]);
    await client.query('UPDATE product_images SET sort_order=array_position($1::bigint[],image_id)-1, is_primary=(image_id=$2::bigint) WHERE product_id=$3',[imageIds,primaryImageId,productId]);
  });
  return { productId, imageIds, primaryImageId };
}

export async function deleteProductImage(imageId) {
  const config = env.storage.driver === 'r2' ? getR2Config() : null;
  const url=await withTransaction(async client=>{
    await client.query('SELECT pg_advisory_xact_lock(120037)');
    const found=await client.query('SELECT product_id FROM product_images WHERE image_id=$1',[imageId]);
    if(!found.rowCount)throw AppError.notFound('IMAGE_NOT_FOUND','Hình ảnh không tồn tại.');
    const productId=found.rows[0].product_id;
    await client.query('SELECT product_id FROM products WHERE product_id=$1 FOR UPDATE',[productId]);
    const removed=await client.query('DELETE FROM product_images WHERE image_id=$1 RETURNING image_url,is_primary',[imageId]);
    if(!removed.rowCount)throw AppError.notFound('IMAGE_NOT_FOUND','Hình ảnh không tồn tại.');
    if(removed.rows[0].is_primary)await client.query('UPDATE product_images SET is_primary=TRUE WHERE image_id=(SELECT image_id FROM product_images WHERE product_id=$1 ORDER BY sort_order,image_id LIMIT 1)',[productId]);
    await queueRemovedImage(client, removed.rows[0].image_url, config);
    return removed.rows[0].image_url;
  });
  await cleanRemovedImage(url, config);
}

// ==================== RECOMMENDED / SUGGESTED PRODUCTS CAROUSEL (MAX 15 SLOTS) ====================
const MAX_RECOMMENDED_SLOTS = 15;

export async function listPublicRecommendedProducts() {
  const res = await pool.query(
    `WITH variant_summary AS (
       SELECT pv.product_id,
              MIN(pv.selling_price) AS min_price,
              MAX(pv.selling_price) AS max_price,
              COALESCE(SUM(inv.quantity_available), 0)::int AS total_available
       FROM product_variants pv
       JOIN inventory inv ON inv.variant_id = pv.variant_id
       WHERE pv.status = 'ACTIVE'
       GROUP BY pv.product_id
     )
     SELECT rp.slot,
            p.product_id, p.name, p.slug, p.gender, p.catalog_price_basis,
            b.name AS brand_name, b.slug AS brand_slug,
            c.name AS category_name, c.slug AS category_slug,
            vs.min_price, vs.max_price, vs.total_available,
            (SELECT pi.image_url FROM product_images pi
             WHERE pi.product_id = p.product_id
             ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.image_id ASC LIMIT 1) AS primary_image_url
     FROM recommended_products rp
     JOIN products p ON p.product_id = rp.product_id
     JOIN categories c ON c.category_id = p.category_id
     JOIN brands b ON b.brand_id = p.brand_id
     JOIN variant_summary vs ON vs.product_id = p.product_id
     WHERE p.status = 'ACTIVE' AND c.status = 'ACTIVE' AND b.status = 'ACTIVE'
     ORDER BY rp.slot ASC
     LIMIT $1`,
    [MAX_RECOMMENDED_SLOTS]
  );

  return {
    maxSlots: MAX_RECOMMENDED_SLOTS,
    data: res.rows.map((r) => ({
      slot: r.slot,
      productId: r.product_id,
      name: r.name,
      slug: r.slug,
      gender: r.gender,
      priceBasis: r.catalog_price_basis,
      brandName: r.brand_name,
      brandSlug: r.brand_slug,
      categoryName: r.category_name,
      categorySlug: r.category_slug,
      minPrice: r.min_price,
      maxPrice: r.max_price,
      primaryImageUrl: r.primary_image_url,
      inStock: r.total_available > 0,
      totalAvailable: r.total_available,
    })),
  };
}

export async function listAdminRecommendedProducts() {
  const res = await pool.query(
    `WITH variant_summary AS (
       SELECT pv.product_id,
              MIN(pv.selling_price) AS min_price,
              MAX(pv.selling_price) AS max_price,
              COUNT(pv.variant_id)::int AS variant_count
       FROM product_variants pv
       WHERE pv.status = 'ACTIVE'
       GROUP BY pv.product_id
     )
     SELECT rp.slot, rp.updated_at, rp.updated_by,
            p.product_id, p.name, p.slug, p.status, p.gender,
            b.name AS brand_name, c.name AS category_name,
            vs.min_price, vs.max_price, COALESCE(vs.variant_count, 0)::int AS variant_count,
            (SELECT pi.image_url FROM product_images pi
             WHERE pi.product_id = p.product_id
             ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.image_id ASC LIMIT 1) AS primary_image_url
     FROM recommended_products rp
     JOIN products p ON p.product_id = rp.product_id
     JOIN categories c ON c.category_id = p.category_id
     JOIN brands b ON b.brand_id = p.brand_id
     LEFT JOIN variant_summary vs ON vs.product_id = p.product_id
     ORDER BY rp.slot ASC`
  );

  return {
    maxSlots: MAX_RECOMMENDED_SLOTS,
    data: res.rows.map((r) => ({
      slot: r.slot,
      productId: r.product_id,
      name: r.name,
      slug: r.slug,
      status: r.status,
      gender: r.gender,
      brandName: r.brand_name,
      categoryName: r.category_name,
      minPrice: r.min_price,
      maxPrice: r.max_price,
      variantCount: r.variant_count,
      primaryImageUrl: r.primary_image_url,
      updatedBy: r.updated_by,
      updatedAt: r.updated_at,
    })),
  };
}

export async function saveAdminRecommendedProducts(productIds, actorId) {
  const uniqueIds = new Set(productIds.map(String));
  if (uniqueIds.size !== productIds.length) {
    throw AppError.badRequest('DUPLICATE_RECOMMENDED_PRODUCT', 'Danh sách sản phẩm đề xuất không được chứa sản phẩm trùng lặp.');
  }
  if (productIds.length > MAX_RECOMMENDED_SLOTS) {
    throw AppError.badRequest('RECOMMENDED_SLOTS_EXCEEDED', `Chỉ được chọn tối đa ${MAX_RECOMMENDED_SLOTS} sản phẩm đề xuất.`);
  }

  await withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(120037)');
    // Serialize concurrent Admin curation updates (avoid slot/product unique collisions)
    await client.query('SELECT pg_advisory_xact_lock(2026121327)');

    if (productIds.length > 0) {
      const checkRes = await client.query(
        `SELECT p.product_id, p.status AS product_status, c.status AS category_status, b.status AS brand_status
         FROM products p
         JOIN categories c ON c.category_id = p.category_id
         JOIN brands b ON b.brand_id = p.brand_id
         WHERE p.product_id = ANY($1::bigint[])`,
        [productIds]
      );
      if (checkRes.rowCount !== productIds.length) {
        throw AppError.notFound('PRODUCT_NOT_FOUND', 'Một hoặc nhiều sản phẩm được chọn không tồn tại.');
      }
      const inactive = checkRes.rows.find(
        (r) => r.product_status !== 'ACTIVE' || r.category_status !== 'ACTIVE' || r.brand_status !== 'ACTIVE'
      );
      if (inactive) {
        throw AppError.badRequest(
          'RECOMMENDED_PRODUCT_INACTIVE',
          'Chỉ có thể chọn sản phẩm đang kinh doanh (ACTIVE) thuộc danh mục và thương hiệu đang hoạt động để đề xuất.'
        );
      }
    }

    await client.query('DELETE FROM recommended_products');
    for (let i = 0; i < productIds.length; i += 1) {
      await client.query(
        `INSERT INTO recommended_products (slot, product_id, updated_by, updated_at)
         VALUES ($1, $2, $3, NOW())`,
        [i + 1, productIds[i], actorId]
      );
    }
  });

  return listAdminRecommendedProducts();
}

// ==================== HERO COVER BANNERS (MAX 10 LANDSCAPE IMAGES) ====================
const MAX_HERO_BANNERS = 10;

function heroBannerDto(r, { includeAdmin = false } = {}) {
  return {
    bannerId: r.banner_id,
    imageUrl: r.image_url,
    ...(includeAdmin
      ? {
          originalImageUrl: r.original_image_url || r.image_url,
          cropConfig: r.crop_config || null,
        }
      : {}),
    title: r.title,
    subtitle: r.subtitle,
    linkUrl: r.link_url,
    width: r.width,
    height: r.height,
    sortOrder: r.sort_order,
    isActive: r.is_active,
    createdBy: r.created_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function listPublicHeroBanners() {
  const res = await pool.query(
    `SELECT banner_id, image_url, title, subtitle, link_url, width, height, sort_order, is_active, created_at, updated_at
     FROM hero_banners
     WHERE is_active = TRUE
     ORDER BY sort_order ASC, banner_id ASC
     LIMIT $1`,
    [MAX_HERO_BANNERS]
  );
  return {
    maxBanners: MAX_HERO_BANNERS,
    data: res.rows.map((r) => heroBannerDto(r)),
  };
}

export async function listAdminHeroBanners() {
  const res = await pool.query(
    `SELECT * FROM hero_banners h WHERE NOT EXISTS(SELECT FROM recycle_bin WHERE kind='banners' AND id=h.banner_id) ORDER BY sort_order ASC, banner_id ASC LIMIT $1`,
    [MAX_HERO_BANNERS]
  );
  return {
    maxBanners: MAX_HERO_BANNERS,
    data: res.rows.map((r) => heroBannerDto(r, { includeAdmin: true })),
  };
}

export async function uploadAdminHeroBanner(
  file,
  { title = null, subtitle = null, linkUrl = null, sortOrder = null, isActive = true, crop = null } = {},
  actorId = null
) {
  const countRes = await pool.query("SELECT COUNT(*)::int AS cnt FROM hero_banners h WHERE NOT EXISTS(SELECT FROM recycle_bin WHERE kind='banners' AND id=h.banner_id)");
  if (countRes.rows[0].cnt >= MAX_HERO_BANNERS) {
    throw AppError.conflict(
      'HERO_BANNERS_LIMIT_REACHED',
      `Chỉ được lưu tối đa ${MAX_HERO_BANNERS} ảnh bìa trang chủ. Vui lòng xóa bớt ảnh cũ trước khi tải lên.`
    );
  }

  const nextSort = sortOrder ?? Math.min(MAX_HERO_BANNERS, countRes.rows[0].cnt + 1);
  const original = await prepareHeroBannerImage(file);
  let cropped = null;
  if (crop) {
    cropped = await renderCroppedBrandBanner(original.buffer, crop);
    if (!(cropped.width > cropped.height)) {
      throw AppError.badRequest(
        'HERO_BANNER_LANDSCAPE_REQUIRED',
        `Vùng cắt ảnh bìa phải có định dạng ngang (chiều rộng > chiều cao). Vùng chọn hiện tại là ${cropped.width}×${cropped.height}px.`
      );
    }
  }
  const finalAsset = cropped || original;
  const cropJson = cropped ? JSON.stringify(cropped.normalizedCrop) : null;

  if (env.storage.driver === 'r2') {
    const config = getR2Config();
    const origObj = prepareR2BannerObject(original, config);
    const cropObj = cropped ? prepareR2BannerObject(cropped, config) : origObj;
    const uniqueUrls = Array.from(new Set([origObj.url, cropObj.url])).sort();
    for (const url of uniqueUrls) {
      await reserveR2Upload(url);
    }
    try {
      await ensureR2Object(origObj, config);
      if (cropObj.url !== origObj.url) {
        await ensureR2Object(cropObj, config);
      }
      const row = await withTransaction(async (client) => {
        for (const url of uniqueUrls) {
          await lockR2Upload(client, url);
        }
        const ins = await client.query(
          `INSERT INTO hero_banners (image_url, original_image_url, crop_config, title, subtitle, link_url, width, height, sort_order, is_active, created_by)
           VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10, $11)
           RETURNING *`,
          [
            cropObj.url,
            origObj.url,
            cropJson,
            title,
            subtitle,
            linkUrl,
            finalAsset.width,
            finalAsset.height,
            nextSort,
            Boolean(isActive),
            actorId,
          ]
        );
        for (const url of uniqueUrls) {
          await finishR2Upload(client, url);
        }
        return ins.rows[0];
      });
      return heroBannerDto(row, { includeAdmin: true });
    } catch (error) {
      for (const url of uniqueUrls) {
        await scheduleImmediateR2Cleanup(url).catch(() => {});
        await runR2Cleanup({ limit: 1, imageUrl: url }).catch(() => {});
      }
      throw error;
    }
  }

  const savedOrig = await savePreparedBuffer(original.buffer, original.detected);
  let savedCrop = savedOrig;
  if (cropped) {
    try {
      savedCrop = await savePreparedBuffer(cropped.buffer, cropped.detected);
    } catch (error) {
      await removeLocalImageIfOwned(savedOrig.url).catch(() => {});
      throw error;
    }
  }
  try {
    const ins = await pool.query(
      `INSERT INTO hero_banners (image_url, original_image_url, crop_config, title, subtitle, link_url, width, height, sort_order, is_active, created_by)
       VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        savedCrop.url,
        savedOrig.url,
        cropJson,
        title,
        subtitle,
        linkUrl,
        finalAsset.width,
        finalAsset.height,
        nextSort,
        Boolean(isActive),
        actorId,
      ]
    );
    return heroBannerDto(ins.rows[0], { includeAdmin: true });
  } catch (error) {
    await removeLocalImageIfOwned(savedOrig.url).catch(() => {});
    if (savedCrop.url !== savedOrig.url) {
      await removeLocalImageIfOwned(savedCrop.url).catch(() => {});
    }
    throw error;
  }
}

export async function recropAdminHeroBanner(bannerId, rawCrop) {
  const curRes = await pool.query(
    'SELECT banner_id, image_url, original_image_url FROM hero_banners WHERE banner_id = $1',
    [bannerId]
  );
  if (curRes.rowCount === 0) throw AppError.notFound('BANNER_NOT_FOUND', 'Ảnh bìa không tồn tại.');
  const origUrl = curRes.rows[0].original_image_url || curRes.rows[0].image_url;
  if (!origUrl) {
    throw AppError.notFound('ORIGINAL_BANNER_NOT_FOUND', 'Không tìm thấy ảnh bìa gốc để căn chỉnh.');
  }

  let originalBuffer;
  if (env.storage.driver === 'r2') {
    const config = getR2Config();
    const key = ownedR2Key(origUrl, config);
    if (!key) {
      throw AppError.badRequest('ORIGINAL_BANNER_UNREADABLE', 'Ảnh bìa gốc không nằm trong vùng lưu trữ R2 hợp lệ.');
    }
    originalBuffer = await getR2ObjectBuffer(key, config);
  } else {
    originalBuffer = await readOwnedImageBuffer(origUrl);
  }

  const cropped = await renderCroppedBrandBanner(originalBuffer, rawCrop);
  if (!(cropped.width > cropped.height)) {
    throw AppError.badRequest(
      'HERO_BANNER_LANDSCAPE_REQUIRED',
      `Vùng cắt ảnh bìa phải có định dạng ngang (chiều rộng > chiều cao). Vùng chọn hiện tại là ${cropped.width}×${cropped.height}px.`
    );
  }

  if (env.storage.driver === 'r2') {
    const config = getR2Config();
    const cropObj = prepareR2BannerObject(cropped, config);
    await reserveR2Upload(cropObj.url);
    try {
      await ensureR2Object(cropObj, config);
      const { row, oldUrl } = await withTransaction(async (client) => {
        const cur = await client.query(
          'SELECT image_url, original_image_url FROM hero_banners WHERE banner_id = $1 FOR UPDATE',
          [bannerId]
        );
        if (cur.rowCount === 0) throw AppError.notFound('BANNER_NOT_FOUND', 'Ảnh bìa không tồn tại.');
        const currentOrig = cur.rows[0].original_image_url || cur.rows[0].image_url;
        if (currentOrig !== origUrl) {
          throw AppError.conflict('BANNER_CHANGED', 'Ảnh bìa gốc vừa được thay đổi. Vui lòng tải lại trang và thử lại.');
        }
        await lockR2Upload(client, cropObj.url);
        const upd = await client.query(
          `UPDATE hero_banners
           SET image_url = $1,
               original_image_url = COALESCE(original_image_url, $2),
               crop_config = $3::jsonb,
               width = $4,
               height = $5
           WHERE banner_id = $6
           RETURNING *`,
          [cropObj.url, origUrl, JSON.stringify(cropped.normalizedCrop), cropped.width, cropped.height, bannerId]
        );
        await finishR2Upload(client, cropObj.url);
        const prevCrop = cur.rows[0].image_url;
        const stale =
          prevCrop && prevCrop !== cropObj.url && prevCrop !== origUrl && ownedR2Key(prevCrop, config)
            ? prevCrop
            : null;
        if (stale) await queueR2Cleanup(client, stale, 0);
        return { row: upd.rows[0], oldUrl: stale };
      });
      if (oldUrl) await runR2Cleanup({ limit: 1, imageUrl: oldUrl }).catch(() => {});
      return heroBannerDto(row, { includeAdmin: true });
    } catch (error) {
      await scheduleImmediateR2Cleanup(cropObj.url).catch(() => {});
      await runR2Cleanup({ limit: 1, imageUrl: cropObj.url }).catch(() => {});
      throw error;
    }
  }

  const savedCrop = await savePreparedBuffer(cropped.buffer, cropped.detected);
  try {
    const { row, oldUrl } = await withTransaction(async (client) => {
      const cur = await client.query(
        'SELECT image_url, original_image_url FROM hero_banners WHERE banner_id = $1 FOR UPDATE',
        [bannerId]
      );
      if (cur.rowCount === 0) throw AppError.notFound('BANNER_NOT_FOUND', 'Ảnh bìa không tồn tại.');
      const upd = await client.query(
        `UPDATE hero_banners
         SET image_url = $1,
             original_image_url = COALESCE(original_image_url, $2),
             crop_config = $3::jsonb,
             width = $4,
             height = $5
         WHERE banner_id = $6
         RETURNING *`,
        [savedCrop.url, origUrl, JSON.stringify(cropped.normalizedCrop), cropped.width, cropped.height, bannerId]
      );
      const prevCrop = cur.rows[0].image_url;
      const stale = prevCrop && prevCrop !== savedCrop.url && prevCrop !== origUrl ? prevCrop : null;
      return { row: upd.rows[0], oldUrl: stale };
    });
    if (oldUrl) await removeLocalImageIfOwned(oldUrl).catch(() => {});
    return heroBannerDto(row, { includeAdmin: true });
  } catch (error) {
    await removeLocalImageIfOwned(savedCrop.url).catch(() => {});
    throw error;
  }
}

export async function updateAdminHeroBanner(bannerId, input) {
  const hasTitle = Object.prototype.hasOwnProperty.call(input, 'title');
  const hasSubtitle = Object.prototype.hasOwnProperty.call(input, 'subtitle');
  const hasLink = Object.prototype.hasOwnProperty.call(input, 'linkUrl');
  const res = await pool.query(
    `UPDATE hero_banners
     SET title = CASE WHEN $1::boolean THEN $2 ELSE title END,
         subtitle = CASE WHEN $3::boolean THEN $4 ELSE subtitle END,
         link_url = CASE WHEN $5::boolean THEN $6 ELSE link_url END,
         sort_order = COALESCE($7, sort_order),
         is_active = COALESCE($8, is_active)
     WHERE banner_id = $9
     RETURNING *`,
    [
      hasTitle,
      input.title ?? null,
      hasSubtitle,
      input.subtitle ?? null,
      hasLink,
      input.linkUrl ?? null,
      input.sortOrder ?? null,
      input.isActive ?? null,
      bannerId,
    ]
  );
  if (res.rowCount === 0) throw AppError.notFound('BANNER_NOT_FOUND', 'Ảnh bìa không tồn tại.');
  return heroBannerDto(res.rows[0], { includeAdmin: true });
}

export async function deleteAdminHeroBanner(bannerId, actorId) {
  const { rows: [row] } = await pool.query(
    "SELECT fn_delete_lifecycle('banners',$1,$2,'Lưu trữ ảnh bìa trang chủ') AS result", [bannerId, actorId]
  );
  if (row.result.action === 'blocked') throw AppError.notFound('BANNER_NOT_FOUND', row.result.reason);
}

// ==================== DEDICATED FLASH SALES CRUD (ADMIN & PROMOTION_STAFF) ====================
function flashSaleAdminDto(r) {
  return {
    flashSaleId: r.flash_sale_id,
    productId: r.product_id,
    productName: r.product_name,
    productSlug: r.product_slug,
    brandName: r.brand_name,
    categoryName: r.category_name,
    primaryImageUrl: r.primary_image_url,
    minPrice: r.min_price,
    title: r.title,
    discountPercent: r.discount_percent,
    quantityLimit: r.quantity_limit,
    quantityUsed: r.quantity_used,
    quotaRemaining: Math.max(0, r.quantity_limit - r.quantity_used),
    startAt: r.start_at,
    endAt: r.end_at,
    status: r.status,
    createdBy: r.created_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function listAdminFlashSales({ status, search, page, limit, offset }) {
  const params = [];
  const conds = ["NOT EXISTS(SELECT FROM recycle_bin z WHERE z.kind='flash-sales' AND z.id=fs.flash_sale_id)"];
  if (status) {
    params.push(status);
    conds.push(`fs.status = $${params.length}`);
  }
  if (search && search.trim()) {
    params.push(`%${escapeLike(search.trim().toLowerCase())}%`);
    conds.push(`(LOWER(fs.title) LIKE $${params.length} ESCAPE '\\' OR LOWER(p.name) LIKE $${params.length} ESCAPE '\\' OR LOWER(b.name) LIKE $${params.length} ESCAPE '\\')`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const cnt = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM flash_sales fs
     JOIN products p ON p.product_id = fs.product_id
     JOIN brands b ON b.brand_id = p.brand_id
     ${where}`,
    params
  );
  params.push(limit, offset);
  const res = await pool.query(
    `SELECT fs.*, p.name AS product_name, p.slug AS product_slug,
            b.name AS brand_name, c.name AS category_name,
            (SELECT MIN(pv.selling_price) FROM product_variants pv WHERE pv.product_id = p.product_id AND pv.status = 'ACTIVE') AS min_price,
            (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.product_id ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.image_id ASC LIMIT 1) AS primary_image_url
     FROM flash_sales fs
     JOIN products p ON p.product_id = fs.product_id
     JOIN brands b ON b.brand_id = p.brand_id
     JOIN categories c ON c.category_id = p.category_id
     ${where}
     ORDER BY fs.flash_sale_id DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return formatPaginated(res.rows.map(flashSaleAdminDto), cnt.rows[0].total, page, limit);
}

export async function createAdminFlashSale(actorId, input) {
  if (new Date(input.startAt) >= new Date(input.endAt)) {
    throw AppError.badRequest('INVALID_TIME_WINDOW', 'Thời gian bắt đầu phải nhỏ hơn thời gian kết thúc.');
  }
  const pCheck = await pool.query("SELECT product_id FROM products WHERE product_id = $1 AND status = 'ACTIVE'", [
    input.productId,
  ]);
  if (pCheck.rowCount === 0) {
    throw AppError.notFound('PRODUCT_NOT_FOUND', 'Sản phẩm không tồn tại hoặc đang ngừng bán.');
  }
  try {
    const ins = await pool.query(
      `INSERT INTO flash_sales (product_id, title, discount_percent, quantity_limit, start_at, end_at, status, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING flash_sale_id`,
      [
        input.productId,
        (input.title || 'Flash Sale').trim(),
        toVndString(input.discountPercent),
        input.quantityLimit,
        input.startAt,
        input.endAt,
        input.status || 'ACTIVE',
        actorId,
      ]
    );
    const id = ins.rows[0].flash_sale_id;
    const rowRes = await pool.query(
      `SELECT fs.*, p.name AS product_name, p.slug AS product_slug,
              b.name AS brand_name, c.name AS category_name,
              (SELECT MIN(pv.selling_price) FROM product_variants pv WHERE pv.product_id = p.product_id AND pv.status = 'ACTIVE') AS min_price,
              (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.product_id ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.image_id ASC LIMIT 1) AS primary_image_url
       FROM flash_sales fs
       JOIN products p ON p.product_id = fs.product_id
       JOIN brands b ON b.brand_id = p.brand_id
       JOIN categories c ON c.category_id = p.category_id
       WHERE fs.flash_sale_id = $1`,
      [id]
    );
    return flashSaleAdminDto(rowRes.rows[0]);
  } catch (err) {
    if (err?.code === '23505' && err?.constraint?.includes('uq_flash_sales_active_product')) {
      throw AppError.conflict(
        'DUPLICATE_ACTIVE_FLASH_SALE',
        'Sản phẩm này hiện đã có một chương trình Flash Sale đang hoạt động. Vui lòng tạm dừng hoặc kết thúc chương trình cũ trước.'
      );
    }
    throw err;
  }
}

export async function updateAdminFlashSale(flashSaleId, input) {
  return withTransaction(async (client) => {
    const curRes = await client.query('SELECT * FROM flash_sales WHERE flash_sale_id = $1 FOR UPDATE', [flashSaleId]);
    if (curRes.rowCount === 0) throw AppError.notFound('FLASH_SALE_NOT_FOUND', 'Chương trình Flash Sale không tồn tại.');
    const cur = curRes.rows[0];
    const nextStart = input.startAt ?? cur.start_at;
    const nextEnd = input.endAt ?? cur.end_at;
    if (new Date(nextStart) >= new Date(nextEnd)) {
      throw AppError.badRequest('INVALID_TIME_WINDOW', 'Thời gian bắt đầu phải nhỏ hơn thời gian kết thúc.');
    }
    if (input.quantityLimit != null && input.quantityLimit < cur.quantity_used) {
      throw AppError.conflict('QUOTA_BELOW_USAGE', `Số lượng áp dụng không được nhỏ hơn số suất đã bán (${cur.quantity_used}).`);
    }
    try {
      await client.query(
        `UPDATE flash_sales
         SET title = COALESCE($1, title),
             discount_percent = COALESCE($2, discount_percent),
             quantity_limit = COALESCE($3, quantity_limit),
             start_at = COALESCE($4, start_at),
             end_at = COALESCE($5, end_at),
             status = COALESCE($6, status)
         WHERE flash_sale_id = $7`,
        [
          input.title?.trim() ?? null,
          input.discountPercent !== undefined ? toVndString(input.discountPercent) : null,
          input.quantityLimit ?? null,
          input.startAt ?? null,
          input.endAt ?? null,
          input.status ?? null,
          flashSaleId,
        ]
      );
    } catch (err) {
      if (err?.code === '23505' && err?.constraint?.includes('uq_flash_sales_active_product')) {
        throw AppError.conflict(
          'DUPLICATE_ACTIVE_FLASH_SALE',
          'Sản phẩm này đã có Flash Sale khác đang hoạt động.'
        );
      }
      throw err;
    }
    const rowRes = await client.query(
      `SELECT fs.*, p.name AS product_name, p.slug AS product_slug,
              b.name AS brand_name, c.name AS category_name,
              (SELECT MIN(pv.selling_price) FROM product_variants pv WHERE pv.product_id = p.product_id AND pv.status = 'ACTIVE') AS min_price,
              (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.product_id ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.image_id ASC LIMIT 1) AS primary_image_url
       FROM flash_sales fs
       JOIN products p ON p.product_id = fs.product_id
       JOIN brands b ON b.brand_id = p.brand_id
       JOIN categories c ON c.category_id = p.category_id
       WHERE fs.flash_sale_id = $1`,
      [flashSaleId]
    );
    return flashSaleAdminDto(rowRes.rows[0]);
  });
}

export async function deleteAdminFlashSale(flashSaleId, actorId) {
  const result = await pool.query(
    "SELECT fn_delete_lifecycle('flash-sales',$1,$2,$3) AS result",
    [flashSaleId, actorId, 'Xóa chương trình Flash Sale']
  );
  if (result.rows[0].result.action === 'blocked') {
    throw AppError.notFound('FLASH_SALE_NOT_FOUND', 'Không tìm thấy chương trình Flash Sale.');
  }
}

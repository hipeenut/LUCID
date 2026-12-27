import { pool, withTransaction } from '../../config/db.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { formatPaginated } from '../../utils/pagination.js';
import { toVndString } from '../../utils/money.js';
import { escapeLike } from '../../utils/sql.js';
import {
  prepareHeroBannerImage,
  readOwnedImageBuffer,
  removeLocalImageIfOwned,
  renderCroppedBrandBanner,
  savePreparedBuffer,
} from '../../services/storage.service.js';
import {
  ensureR2Object,
  getR2Config,
  getR2ObjectBuffer,
  ownedR2Key,
  prepareR2BannerObject,
} from '../../services/r2.service.js';
import {
  finishR2Upload,
  lockR2Upload,
  queueR2Cleanup,
  reserveR2Upload,
  runR2Cleanup,
  scheduleImmediateR2Cleanup,
} from '../../services/storageCleanup.service.js';

// ==================== PUBLIC & ADMIN FLASH SALES ====================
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
       ORDER BY fs.end_at ASC, fs.flash_sale_id DESC
       LIMIT 100`
    ),
    pool.query(
      `SELECT pr.promotion_id, pr.name, pr.discount_type, pr.discount_value, pr.max_discount,
              pr.start_at, pr.end_at,
              p.product_id, p.name AS product_name, p.slug, p.catalog_price_basis,
              b.name AS brand_name,
              (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.product_id
               ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.image_id ASC LIMIT 1) AS primary_image_url,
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
       ORDER BY pr.end_at ASC, p.product_id DESC
       LIMIT 100`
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
    throw AppError.badRequest(
      'DUPLICATE_RECOMMENDED_PRODUCT',
      'Danh sách sản phẩm đề xuất không được chứa sản phẩm trùng lặp.'
    );
  }
  if (productIds.length > MAX_RECOMMENDED_SLOTS) {
    throw AppError.badRequest(
      'RECOMMENDED_SLOTS_EXCEEDED',
      `Chỉ được chọn tối đa ${MAX_RECOMMENDED_SLOTS} sản phẩm đề xuất.`
    );
  }

  await withTransaction(async (client) => {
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
        throw AppError.notFound(
          'PRODUCT_NOT_FOUND',
          'Một hoặc nhiều sản phẩm được chọn không tồn tại.'
        );
      }
      const inactive = checkRes.rows.find(
        (r) =>
          r.product_status !== 'ACTIVE' ||
          r.category_status !== 'ACTIVE' ||
          r.brand_status !== 'ACTIVE'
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
  {
    title = null,
    subtitle = null,
    linkUrl = null,
    sortOrder = null,
    isActive = true,
    crop = null,
  } = {},
  actorId = null
) {
  const countRes = await pool.query(
    "SELECT COUNT(*)::int AS cnt FROM hero_banners h WHERE NOT EXISTS(SELECT FROM recycle_bin WHERE kind='banners' AND id=h.banner_id)"
  );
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
    throw AppError.notFound(
      'ORIGINAL_BANNER_NOT_FOUND',
      'Không tìm thấy ảnh bìa gốc để căn chỉnh.'
    );
  }

  let originalBuffer;
  if (env.storage.driver === 'r2') {
    const config = getR2Config();
    const key = ownedR2Key(origUrl, config);
    if (!key) {
      throw AppError.badRequest(
        'ORIGINAL_BANNER_UNREADABLE',
        'Ảnh bìa gốc không nằm trong vùng lưu trữ R2 hợp lệ.'
      );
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
        if (cur.rowCount === 0)
          throw AppError.notFound('BANNER_NOT_FOUND', 'Ảnh bìa không tồn tại.');
        const currentOrig = cur.rows[0].original_image_url || cur.rows[0].image_url;
        if (currentOrig !== origUrl) {
          throw AppError.conflict(
            'BANNER_CHANGED',
            'Ảnh bìa gốc vừa được thay đổi. Vui lòng tải lại trang và thử lại.'
          );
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
          [
            cropObj.url,
            origUrl,
            JSON.stringify(cropped.normalizedCrop),
            cropped.width,
            cropped.height,
            bannerId,
          ]
        );
        await finishR2Upload(client, cropObj.url);
        const prevCrop = cur.rows[0].image_url;
        const stale =
          prevCrop &&
          prevCrop !== cropObj.url &&
          prevCrop !== origUrl &&
          ownedR2Key(prevCrop, config)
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
        [
          savedCrop.url,
          origUrl,
          JSON.stringify(cropped.normalizedCrop),
          cropped.width,
          cropped.height,
          bannerId,
        ]
      );
      const prevCrop = cur.rows[0].image_url;
      const stale =
        prevCrop && prevCrop !== savedCrop.url && prevCrop !== origUrl ? prevCrop : null;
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
  const {
    rows: [row],
  } = await pool.query(
    "SELECT fn_delete_lifecycle('banners',$1,$2,'Lưu trữ ảnh bìa trang chủ') AS result",
    [bannerId, actorId]
  );
  if (row.result.action === 'blocked')
    throw AppError.notFound('BANNER_NOT_FOUND', row.result.reason);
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
  const conds = [
    "NOT EXISTS(SELECT FROM recycle_bin z WHERE z.kind='flash-sales' AND z.id=fs.flash_sale_id)",
  ];
  if (status) {
    params.push(status);
    conds.push(`fs.status = $${params.length}`);
  }
  if (search && search.trim()) {
    params.push(`%${escapeLike(search.trim().toLowerCase())}%`);
    conds.push(
      `(LOWER(fs.title) LIKE $${params.length} ESCAPE '\\' OR LOWER(p.name) LIKE $${params.length} ESCAPE '\\' OR LOWER(b.name) LIKE $${params.length} ESCAPE '\\')`
    );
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
    throw AppError.badRequest(
      'INVALID_TIME_WINDOW',
      'Thời gian bắt đầu phải nhỏ hơn thời gian kết thúc.'
    );
  }
  const pCheck = await pool.query(
    "SELECT product_id FROM products WHERE product_id = $1 AND status = 'ACTIVE'",
    [input.productId]
  );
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
    const curRes = await client.query(
      'SELECT * FROM flash_sales WHERE flash_sale_id = $1 FOR UPDATE',
      [flashSaleId]
    );
    if (curRes.rowCount === 0)
      throw AppError.notFound('FLASH_SALE_NOT_FOUND', 'Chương trình Flash Sale không tồn tại.');
    const cur = curRes.rows[0];
    const nextStart = input.startAt ?? cur.start_at;
    const nextEnd = input.endAt ?? cur.end_at;
    if (new Date(nextStart) >= new Date(nextEnd)) {
      throw AppError.badRequest(
        'INVALID_TIME_WINDOW',
        'Thời gian bắt đầu phải nhỏ hơn thời gian kết thúc.'
      );
    }
    if (input.quantityLimit != null && input.quantityLimit < cur.quantity_used) {
      throw AppError.conflict(
        'QUOTA_BELOW_USAGE',
        `Số lượng áp dụng không được nhỏ hơn số suất đã bán (${cur.quantity_used}).`
      );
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
  const result = await pool.query("SELECT fn_delete_lifecycle('flash-sales',$1,$2,$3) AS result", [
    flashSaleId,
    actorId,
    'Xóa chương trình Flash Sale',
  ]);
  if (result.rows[0].result.action === 'blocked') {
    throw AppError.notFound('FLASH_SALE_NOT_FOUND', 'Không tìm thấy chương trình Flash Sale.');
  }
}

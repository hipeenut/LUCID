import { pool, withTransaction } from '../../config/db.js';
import { AppError } from '../../utils/errors.js';
import { formatPaginated } from '../../utils/pagination.js';
import { toVndString } from '../../utils/money.js';
import { escapeLike } from '../../utils/sql.js';

function validatePromotionBusinessRules(input) {
  const expectedTypes =
    input.type === 'PERCENTAGE'
      ? ['PERCENT']
      : input.type === 'BUY_X_GET_Y'
        ? ['GIFT']
        : input.type === 'FREE_SHIPPING'
          ? ['FREE_SHIP']
          : ['PERCENT', 'FIXED_AMOUNT'];
  if (!expectedTypes.includes(input.discountType)) {
    throw AppError.badRequest(
      'INVALID_DISCOUNT_TYPE',
      'Kiểu giảm không phù hợp loại chương trình.'
    );
  }
  if (
    input.products &&
    new Set(input.products.map((p) => p.variantId)).size !== input.products.length
  ) {
    throw AppError.badRequest('DUPLICATE_VARIANT', 'SKU áp dụng không được trùng.');
  }
  if (new Date(input.startAt) >= new Date(input.endAt)) {
    throw AppError.badRequest(
      'INVALID_TIME_WINDOW',
      'Thời gian bắt đầu phải nhỏ hơn thời gian kết thúc.'
    );
  }
  if (
    input.discountType === 'PERCENT' &&
    (Number(input.discountValue) <= 0 || Number(input.discountValue) > 100)
  ) {
    throw AppError.badRequest(
      'INVALID_DISCOUNT_VALUE',
      'Phần trăm giảm giá phải nằm trong khoảng (0, 100].'
    );
  }
  if (input.discountType === 'FIXED_AMOUNT' && Number(input.discountValue) <= 0) {
    throw AppError.badRequest('INVALID_DISCOUNT_VALUE', 'Số tiền giảm giá cố định phải lớn hơn 0.');
  }
  if (input.type === 'BUY_X_GET_Y' && (!input.gifts || input.gifts.length === 0)) {
    throw AppError.badRequest(
      'GIFTS_REQUIRED',
      'Chương trình Mua X tặng Y phải cấu hình ít nhất 1 cặp quà tặng.'
    );
  }
  if (
    ['PERCENTAGE', 'FLASH_SALE'].includes(input.type) &&
    (!input.products || input.products.length === 0)
  ) {
    throw AppError.badRequest(
      'PRODUCTS_REQUIRED',
      'Chương trình giảm giá trực tiếp/Flash Sale phải chọn ít nhất 1 SKU.'
    );
  }
}

export async function listPromotions({ type, status, search, page, limit, offset }) {
  const params = [];
  const conds = [
    "NOT EXISTS(SELECT FROM recycle_bin z WHERE z.kind='promotions' AND z.id=pr.promotion_id)",
  ];
  if (search && search.trim()) {
    params.push(`%${escapeLike(search.trim().toLowerCase())}%`);
    conds.push(`LOWER(pr.name) LIKE $${params.length} ESCAPE '\\'`);
  }
  if (type) {
    params.push(type);
    conds.push(`pr.type = $${params.length}`);
  }
  if (status) {
    params.push(status);
    conds.push(`pr.status = $${params.length}`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const cnt = await pool.query(`SELECT COUNT(*)::int AS total FROM promotions pr ${where}`, params);
  params.push(limit, offset);
  const res = await pool.query(
    `SELECT pr.*,
            (SELECT COUNT(*)::int FROM promotion_products pp WHERE pp.promotion_id = pr.promotion_id) AS sku_count,
            (SELECT COUNT(*)::int FROM vouchers v WHERE v.promotion_id = pr.promotion_id) AS voucher_count
     FROM promotions pr ${where}
     ORDER BY pr.promotion_id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return formatPaginated(
    res.rows.map((r) => ({
      promotionId: r.promotion_id,
      name: r.name,
      description: r.description,
      type: r.type,
      discountType: r.discount_type,
      discountValue: r.discount_value,
      minOrderValue: r.min_order_value,
      maxDiscount: r.max_discount,
      startAt: r.start_at,
      endAt: r.end_at,
      usageLimit: r.usage_limit,
      usageCount: r.usage_count,
      perUserLimit: r.per_user_limit,
      priority: r.priority,
      status: r.status,
      skuCount: r.sku_count,
      voucherCount: r.voucher_count,
      createdAt: r.created_at,
    })),
    cnt.rows[0].total,
    page,
    limit
  );
}

export async function getPromotionDetail(promotionId) {
  const pRes = await pool.query(
    'SELECT p.*, EXISTS(SELECT 1 FROM promotion_usages pu WHERE pu.promotion_id=p.promotion_id) AS has_history FROM promotions p WHERE promotion_id = $1',
    [promotionId]
  );
  if (pRes.rowCount === 0)
    throw AppError.notFound('PROMOTION_NOT_FOUND', 'Chương trình khuyến mãi không tồn tại.');
  const r = pRes.rows[0];
  const [prodRes, giftRes, vouchRes] = await Promise.all([
    pool.query(
      `SELECT pp.*, pv.sku, p.name AS product_name
       FROM promotion_products pp
       JOIN product_variants pv ON pv.variant_id = pp.variant_id
       JOIN products p ON p.product_id = pv.product_id
       WHERE pp.promotion_id = $1 ORDER BY pp.variant_id ASC`,
      [promotionId]
    ),
    pool.query(
      `SELECT pg.*, b.sku AS buy_sku, g.sku AS gift_sku
       FROM promotion_gifts pg
       JOIN product_variants b ON b.variant_id = pg.buy_variant_id
       JOIN product_variants g ON g.variant_id = pg.gift_variant_id
       WHERE pg.promotion_id = $1 ORDER BY pg.gift_id ASC`,
      [promotionId]
    ),
    pool.query('SELECT * FROM vouchers WHERE promotion_id = $1 ORDER BY voucher_id ASC', [
      promotionId,
    ]),
  ]);

  return {
    promotionId: r.promotion_id,
    hasHistory: r.has_history || false,
    name: r.name,
    description: r.description,
    type: r.type,
    discountType: r.discount_type,
    discountValue: r.discount_value,
    minOrderValue: r.min_order_value,
    maxDiscount: r.max_discount,
    startAt: r.start_at,
    endAt: r.end_at,
    usageLimit: r.usage_limit,
    usageCount: r.usage_count,
    perUserLimit: r.per_user_limit,
    priority: r.priority,
    status: r.status,
    products: prodRes.rows.map((x) => ({
      variantId: x.variant_id,
      sku: x.sku,
      productName: x.product_name,
      quantityLimit: x.quantity_limit,
      quantityUsed: x.quantity_used,
    })),
    gifts: giftRes.rows.map((x) => ({
      giftId: x.gift_id,
      buyVariantId: x.buy_variant_id,
      buySku: x.buy_sku,
      giftVariantId: x.gift_variant_id,
      giftSku: x.gift_sku,
      buyQty: x.buy_qty,
      giftQty: x.gift_qty,
      maxGiftPerOrder: x.max_gift_per_order,
    })),
    vouchers: vouchRes.rows.map((v) => ({
      voucherId: v.voucher_id,
      code: v.code,
      status: v.status,
      usageLimit: v.usage_limit,
      usageCount: v.usage_count,
    })),
  };
}

export async function createPromotion(actorId, input) {
  validatePromotionBusinessRules(input);
  const promotionId = await withTransaction(async (client) => {
    const pRes = await client.query(
      `INSERT INTO promotions (
         name, description, type, discount_type, discount_value,
         min_order_value, max_discount, start_at, end_at,
         usage_limit, per_user_limit, priority, status, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING promotion_id`,
      [
        input.name.trim(),
        input.description ?? null,
        input.type,
        input.discountType,
        toVndString(input.discountValue),
        toVndString(input.minOrderValue ?? 0),
        input.maxDiscount != null ? toVndString(input.maxDiscount) : null,
        input.startAt,
        input.endAt,
        input.usageLimit ?? null,
        input.perUserLimit ?? null,
        input.priority ?? 100,
        input.status ?? 'ACTIVE',
        actorId,
      ]
    );
    const id = pRes.rows[0].promotion_id;

    if (input.products?.length) {
      for (const p of input.products) {
        await client.query(
          `INSERT INTO promotion_products (promotion_id, variant_id, quantity_limit)
           VALUES ($1, $2, $3) ON CONFLICT (promotion_id, variant_id) DO UPDATE SET quantity_limit = EXCLUDED.quantity_limit`,
          [id, p.variantId, p.quantityLimit ?? null]
        );
      }
    }
    if (input.gifts?.length) {
      for (const g of input.gifts) {
        await client.query(
          `INSERT INTO promotion_gifts (promotion_id, buy_variant_id, gift_variant_id, buy_qty, gift_qty, max_gift_per_order)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [id, g.buyVariantId, g.giftVariantId, g.buyQty, g.giftQty, g.maxGiftPerOrder ?? null]
        );
      }
    }
    if (input.voucherCode && input.type === 'VOUCHER') {
      await client.query(
        `INSERT INTO vouchers (promotion_id, code, status, usage_limit)
         VALUES ($1, $2, 'ACTIVE', $3)`,
        [id, input.voucherCode.trim().toUpperCase(), input.usageLimit ?? null]
      );
    }
    return id;
  });
  return getPromotionDetail(promotionId);
}

export async function updatePromotion(promotionId, input) {
  await withTransaction(async (client) => {
    const ex = await client.query('SELECT * FROM promotions WHERE promotion_id = $1 FOR UPDATE', [
      promotionId,
    ]);
    if (ex.rowCount === 0)
      throw AppError.notFound('PROMOTION_NOT_FOUND', 'Chương trình không tồn tại.');
    const cur = ex.rows[0];
    const history = await client.query(
      'SELECT 1 FROM promotion_usages WHERE promotion_id=$1 LIMIT 1',
      [promotionId]
    );
    const structural = [
      'type',
      'discountType',
      'discountValue',
      'minOrderValue',
      'maxDiscount',
      'startAt',
      'products',
      'gifts',
      'voucherCode',
    ];
    if (history.rowCount && structural.some((key) => input[key] !== undefined)) {
      throw AppError.conflict(
        'PROMOTION_HISTORY_LOCKED',
        'Chương trình đã có lịch sử sử dụng. Chỉ sửa tên, mô tả, thời điểm kết thúc, hạn mức, độ ưu tiên và trạng thái.'
      );
    }
    if (input.usageLimit != null && input.usageLimit < cur.usage_count)
      throw AppError.conflict(
        'QUOTA_BELOW_USAGE',
        'Hạn mức không được thấp hơn số lượt đã sử dụng.'
      );
    if (input.perUserLimit != null) {
      const max = await client.query(
        "SELECT COUNT(*)::int AS n FROM promotion_usages WHERE promotion_id=$1 AND status='APPLIED' GROUP BY user_id ORDER BY n DESC LIMIT 1",
        [promotionId]
      );
      if (max.rows[0]?.n > input.perUserLimit)
        throw AppError.conflict('QUOTA_BELOW_USAGE', 'Hạn mức mỗi khách thấp hơn số lượt đã dùng.');
    }
    // M-07: Sequential queries on single transaction client (never Promise.all on pg.Client)
    const products = await client.query(
      'SELECT variant_id AS "variantId", quantity_limit AS "quantityLimit" FROM promotion_products WHERE promotion_id=$1',
      [promotionId]
    );
    const gifts = await client.query(
      'SELECT buy_variant_id AS "buyVariantId", gift_variant_id AS "giftVariantId", buy_qty AS "buyQty", gift_qty AS "giftQty" FROM promotion_gifts WHERE promotion_id=$1',
      [promotionId]
    );
    const nextType = input.type || cur.type;
    if (input.voucherCode && nextType !== 'VOUCHER') {
      throw AppError.badRequest(
        'VOUCHER_CODE_NOT_ALLOWED',
        'Chỉ chương trình loại VOUCHER mới được cấu hình mã voucher.'
      );
    }
    validatePromotionBusinessRules({
      type: cur.type,
      discountType: cur.discount_type,
      discountValue: cur.discount_value,
      startAt: cur.start_at,
      endAt: cur.end_at,
      products: products.rows,
      gifts: gifts.rows,
      ...input,
    });
    if (input.products !== undefined || !['PERCENTAGE', 'FLASH_SALE'].includes(nextType)) {
      await client.query('DELETE FROM promotion_products WHERE promotion_id=$1', [promotionId]);
      if (['PERCENTAGE', 'FLASH_SALE'].includes(nextType)) {
        for (const item of input.products || []) {
          await client.query(
            'INSERT INTO promotion_products(promotion_id,variant_id,quantity_limit) VALUES($1,$2,$3)',
            [promotionId, item.variantId, item.quantityLimit ?? null]
          );
        }
      }
    }
    if (input.gifts !== undefined || nextType !== 'BUY_X_GET_Y') {
      await client.query('DELETE FROM promotion_gifts WHERE promotion_id=$1', [promotionId]);
      if (nextType === 'BUY_X_GET_Y') {
        for (const item of input.gifts || []) {
          await client.query(
            'INSERT INTO promotion_gifts(promotion_id,buy_variant_id,gift_variant_id,buy_qty,gift_qty,max_gift_per_order) VALUES($1,$2,$3,$4,$5,$6)',
            [
              promotionId,
              item.buyVariantId,
              item.giftVariantId,
              item.buyQty,
              item.giftQty,
              item.maxGiftPerOrder ?? null,
            ]
          );
        }
      }
    }
    if (input.type && input.type !== cur.type && cur.type === 'VOUCHER') {
      const voucher = await client.query('SELECT 1 FROM vouchers WHERE promotion_id=$1 LIMIT 1', [
        promotionId,
      ]);
      if (voucher.rowCount) {
        throw AppError.conflict(
          'PROMOTION_VOUCHER_TYPE_LOCKED',
          'Chương trình đã phát hành mã voucher, không thể đổi loại.'
        );
      }
    }
    if (input.voucherCode) {
      const voucher = await client.query(
        'SELECT voucher_id FROM vouchers WHERE promotion_id=$1 ORDER BY voucher_id LIMIT 1',
        [promotionId]
      );
      const nextUsageLimit = input.usageLimit !== undefined ? input.usageLimit : cur.usage_limit;
      if (voucher.rowCount) {
        await client.query('UPDATE vouchers SET code=$1 WHERE voucher_id=$2', [
          input.voucherCode.trim().toUpperCase(),
          voucher.rows[0].voucher_id,
        ]);
      } else {
        await client.query(
          "INSERT INTO vouchers(promotion_id,code,status,usage_limit) VALUES($1,$2,'ACTIVE',$3)",
          [promotionId, input.voucherCode.trim().toUpperCase(), nextUsageLimit ?? null]
        );
      }
    }
    await client.query(
      'UPDATE promotions SET type=COALESCE($1,type), discount_type=COALESCE($2,discount_type) WHERE promotion_id=$3',
      [input.type ?? null, input.discountType ?? null, promotionId]
    );

    const startAt = input.startAt ?? cur.start_at;
    const endAt = input.endAt ?? cur.end_at;
    if (new Date(startAt) >= new Date(endAt)) {
      throw AppError.badRequest('INVALID_TIME_WINDOW', 'Thời gian bắt đầu phải nhỏ hơn kết thúc.');
    }
    if (input.status === 'DRAFT' && cur.status !== 'DRAFT') {
      throw AppError.conflict(
        'INVALID_PROMOTION_STATUS_TRANSITION',
        'Chương trình đã kích hoạt, tạm dừng hoặc kết thúc không thể chuyển ngược về trạng thái nháp.'
      );
    }
    if (cur.status === 'ENDED' && input.status && input.status !== 'ENDED') {
      throw AppError.conflict(
        'INVALID_PROMOTION_STATUS_TRANSITION',
        'Chương trình đã kết thúc (ENDED) không thể kích hoạt lại.'
      );
    }

    const hasDescription = Object.prototype.hasOwnProperty.call(input, 'description');
    await client.query(
      `UPDATE promotions
       SET name = COALESCE($1, name),
           description = CASE WHEN $2::boolean THEN $3 ELSE description END,
           discount_value = COALESCE($4, discount_value),
           min_order_value = COALESCE($5, min_order_value),
           max_discount = CASE WHEN $6::boolean THEN $7 ELSE max_discount END,
           start_at = $8,
           end_at = $9,
           usage_limit = CASE WHEN $10::boolean THEN $11 ELSE usage_limit END,
           per_user_limit = CASE WHEN $12::boolean THEN $13 ELSE per_user_limit END,
           priority = COALESCE($14, priority),
           status = COALESCE($15, status)
       WHERE promotion_id = $16`,
      [
        input.name?.trim() ?? null,
        hasDescription,
        input.description ?? null,
        input.discountValue !== undefined ? toVndString(input.discountValue) : null,
        input.minOrderValue !== undefined ? toVndString(input.minOrderValue) : null,
        input.maxDiscount !== undefined,
        input.maxDiscount != null ? toVndString(input.maxDiscount) : null,
        startAt,
        endAt,
        input.usageLimit !== undefined,
        input.usageLimit ?? null,
        input.perUserLimit !== undefined,
        input.perUserLimit ?? null,
        input.priority ?? null,
        input.status ?? null,
        promotionId,
      ]
    );
  });
  return getPromotionDetail(promotionId);
}

export async function updatePromotionStatus(promotionId, status) {
  return withTransaction(async (client) => {
    const ex = await client.query(
      'SELECT status FROM promotions WHERE promotion_id = $1 FOR UPDATE',
      [promotionId]
    );
    if (ex.rowCount === 0)
      throw AppError.notFound('PROMOTION_NOT_FOUND', 'Chương trình không tồn tại.');
    if (ex.rows[0].status === 'ENDED' && status !== 'ENDED') {
      throw AppError.conflict(
        'INVALID_PROMOTION_STATUS_TRANSITION',
        'Chương trình đã kết thúc (ENDED) không thể kích hoạt hoặc tạm dừng lại.'
      );
    }
    const res = await client.query(
      'UPDATE promotions SET status = $1 WHERE promotion_id = $2 RETURNING promotion_id, status',
      [status, promotionId]
    );
    return { promotionId: res.rows[0].promotion_id, status: res.rows[0].status };
  });
}

export async function listVouchers({
  page = 1,
  limit = 20,
  offset = 0,
  search,
  status,
  promotionId,
} = {}) {
  const params = [];
  const conds = [
    "NOT EXISTS(SELECT FROM recycle_bin z WHERE z.kind='vouchers' AND z.id=v.voucher_id)",
  ];
  if (search && search.trim()) {
    params.push(`%${escapeLike(search.trim().toLowerCase())}%`);
    conds.push(
      `(LOWER(v.code) LIKE $${params.length} ESCAPE '\\' OR LOWER(p.name) LIKE $${params.length} ESCAPE '\\')`
    );
  }
  if (status) {
    params.push(status);
    conds.push(`v.status = $${params.length}`);
  }
  if (promotionId) {
    params.push(promotionId);
    conds.push(`v.promotion_id = $${params.length}`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const cnt = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM vouchers v
     JOIN promotions p ON p.promotion_id = v.promotion_id
     ${where}`,
    params
  );
  params.push(limit, offset);
  const res = await pool.query(
    `SELECT v.*, p.name AS promotion_name, p.discount_type, p.discount_value, p.min_order_value, p.max_discount, p.start_at, p.end_at, p.status AS promotion_status
     FROM vouchers v
     JOIN promotions p ON p.promotion_id = v.promotion_id
     ${where}
     ORDER BY v.voucher_id DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  const rows = res.rows.map((v) => ({
    voucherId: v.voucher_id,
    promotionId: v.promotion_id,
    promotionName: v.promotion_name,
    code: v.code,
    status: v.status,
    promotionStatus: v.promotion_status,
    discountType: v.discount_type,
    discountValue: v.discount_value,
    minOrderValue: v.min_order_value,
    maxDiscount: v.max_discount,
    startAt: v.start_at,
    endAt: v.end_at,
    usageLimit: v.usage_limit,
    usageCount: v.usage_count,
  }));
  return formatPaginated(rows, cnt.rows[0].total, page, limit);
}

export async function createVoucher({ promotionId, code, usageLimit = null }) {
  const pRes = await pool.query('SELECT type FROM promotions WHERE promotion_id = $1', [
    promotionId,
  ]);
  if (pRes.rowCount === 0)
    throw AppError.notFound('PROMOTION_NOT_FOUND', 'Chương trình không tồn tại.');
  if (pRes.rows[0].type !== 'VOUCHER') {
    throw AppError.badRequest(
      'INVALID_PROMOTION_TYPE',
      'Chỉ được gán mã voucher cho chương trình loại VOUCHER.'
    );
  }
  const res = await pool.query(
    `INSERT INTO vouchers (promotion_id, code, status, usage_limit)
     VALUES ($1, $2, 'ACTIVE', $3) RETURNING *`,
    [promotionId, code.trim().toUpperCase(), usageLimit]
  );
  const v = res.rows[0];
  return {
    voucherId: v.voucher_id,
    promotionId: v.promotion_id,
    code: v.code,
    status: v.status,
    usageLimit: v.usage_limit,
    usageCount: v.usage_count,
  };
}

export async function updateVoucher(voucherId, { status, usageLimit }) {
  return withTransaction(async (client) => {
    const ex = await client.query(
      'SELECT status, usage_count FROM vouchers WHERE voucher_id = $1 FOR UPDATE',
      [voucherId]
    );
    if (ex.rowCount === 0) throw AppError.notFound('VOUCHER_NOT_FOUND', 'Voucher không tồn tại.');
    const cur = ex.rows[0];
    if (cur.status === 'EXPIRED' && status && status !== 'EXPIRED') {
      throw AppError.conflict(
        'INVALID_VOUCHER_STATUS_TRANSITION',
        'Voucher đã hết hạn (EXPIRED) không thể kích hoạt lại.'
      );
    }
    if (usageLimit != null && usageLimit < cur.usage_count) {
      throw AppError.conflict(
        'QUOTA_BELOW_USAGE',
        'Hạn mức voucher không được thấp hơn số lượt đã sử dụng.'
      );
    }
    const res = await client.query(
      `UPDATE vouchers
       SET status = COALESCE($1, status),
           usage_limit = CASE WHEN $2::boolean THEN $3 ELSE usage_limit END
       WHERE voucher_id = $4 RETURNING *`,
      [status ?? null, usageLimit !== undefined, usageLimit ?? null, voucherId]
    );
    const v = res.rows[0];
    return {
      voucherId: v.voucher_id,
      promotionId: v.promotion_id,
      code: v.code,
      status: v.status,
      usageLimit: v.usage_limit,
      usageCount: v.usage_count,
    };
  });
}

// ==================== CUSTOMER SAVED VOUCHER WALLET ====================

function formatCustomerVoucherRow(r) {
  const now = Date.now();
  const starts = new Date(r.start_at).getTime();
  const ends = new Date(r.end_at).getTime();
  const myUsed = Number(r.my_used_count || 0);
  const vLimit = r.voucher_usage_limit != null ? Number(r.voucher_usage_limit) : null;
  const vUsed = Number(r.voucher_usage_count || 0);
  const pLimit = r.promo_usage_limit != null ? Number(r.promo_usage_limit) : null;
  const pUsed = Number(r.promo_usage_count || 0);
  const perUser = r.per_user_limit != null ? Number(r.per_user_limit) : null;

  let unavailableReason = null;
  if (r.voucher_status !== 'ACTIVE' || r.promotion_status !== 'ACTIVE') {
    unavailableReason = 'VOUCHER_INACTIVE';
  } else if (now < starts || now > ends) {
    unavailableReason = 'VOUCHER_EXPIRED';
  } else if ((vLimit !== null && vUsed >= vLimit) || (pLimit !== null && pUsed >= pLimit)) {
    unavailableReason = 'VOUCHER_LIMIT_EXCEEDED';
  } else if (perUser !== null && myUsed >= perUser) {
    unavailableReason = 'VOUCHER_USER_LIMIT_EXCEEDED';
  }

  return {
    voucherId: r.voucher_id,
    promotionId: r.promotion_id,
    code: r.code,
    promotionName: r.promotion_name,
    description: r.description,
    discountType: r.discount_type,
    discountValue: r.discount_value,
    minOrderValue: r.min_order_value,
    maxDiscount: r.max_discount,
    startAt: r.start_at,
    endAt: r.end_at,
    usageLimit: r.voucher_usage_limit,
    usageCount: vUsed,
    perUserLimit: perUser,
    myUsedCount: myUsed,
    isSaved: Boolean(r.saved_at),
    savedAt: r.saved_at || null,
    isUsable: unavailableReason === null,
    unavailableReason,
  };
}

export async function listCustomerSavedVouchers(userId) {
  const res = await pool.query(
    `SELECT v.voucher_id, v.promotion_id, v.code, v.status AS voucher_status,
            v.usage_limit AS voucher_usage_limit, v.usage_count AS voucher_usage_count,
            p.name AS promotion_name, p.description, p.discount_type, p.discount_value,
            p.min_order_value, p.max_discount, p.start_at, p.end_at,
            p.usage_limit AS promo_usage_limit, p.usage_count AS promo_usage_count,
            p.per_user_limit, p.status AS promotion_status,
            usv.saved_at,
            (SELECT COUNT(*)::int FROM promotion_usages pu
             WHERE pu.promotion_id = p.promotion_id AND pu.user_id = $1 AND pu.status = 'APPLIED') AS my_used_count
     FROM user_saved_vouchers usv
     JOIN vouchers v ON v.voucher_id = usv.voucher_id
     JOIN promotions p ON p.promotion_id = v.promotion_id
     WHERE usv.user_id = $1
     ORDER BY usv.saved_at DESC, v.voucher_id DESC
     LIMIT 200`,
    [userId]
  );
  return res.rows.map(formatCustomerVoucherRow);
}

export async function listAvailableVouchersForCustomer(userId) {
  const res = await pool.query(
    `SELECT v.voucher_id, v.promotion_id, v.code, v.status AS voucher_status,
            v.usage_limit AS voucher_usage_limit, v.usage_count AS voucher_usage_count,
            p.name AS promotion_name, p.description, p.discount_type, p.discount_value,
            p.min_order_value, p.max_discount, p.start_at, p.end_at,
            p.usage_limit AS promo_usage_limit, p.usage_count AS promo_usage_count,
            p.per_user_limit, p.status AS promotion_status,
            usv.saved_at,
            (SELECT COUNT(*)::int FROM promotion_usages pu
             WHERE pu.promotion_id = p.promotion_id AND pu.user_id = $1 AND pu.status = 'APPLIED') AS my_used_count
     FROM vouchers v
     JOIN promotions p ON p.promotion_id = v.promotion_id
     LEFT JOIN user_saved_vouchers usv ON usv.voucher_id = v.voucher_id AND usv.user_id = $1
     WHERE v.status = 'ACTIVE'
       AND p.status = 'ACTIVE'
       AND p.type = 'VOUCHER'
       AND NOW() <= p.end_at
     ORDER BY p.end_at ASC, v.voucher_id DESC
     LIMIT 200`,
    [userId]
  );
  return res.rows.map(formatCustomerVoucherRow);
}

export async function saveCustomerVoucher(userId, { voucherId, code }) {
  let targetId = voucherId || null;
  if (!targetId && code) {
    const found = await pool.query(
      `SELECT v.voucher_id, v.status AS v_status, p.status AS p_status, p.end_at
       FROM vouchers v
       JOIN promotions p ON p.promotion_id = v.promotion_id
       WHERE UPPER(v.code) = UPPER($1)`,
      [code.trim()]
    );
    if (found.rowCount === 0) {
      throw AppError.notFound('VOUCHER_NOT_FOUND', 'Mã voucher không tồn tại.');
    }
    const row = found.rows[0];
    if (row.v_status !== 'ACTIVE' || row.p_status !== 'ACTIVE') {
      throw AppError.unprocessable('VOUCHER_INACTIVE', 'Mã voucher này hiện không còn hoạt động.');
    }
    if (new Date(row.end_at) < new Date()) {
      throw AppError.unprocessable('VOUCHER_EXPIRED', 'Mã voucher này đã hết hạn.');
    }
    targetId = row.voucher_id;
  } else if (targetId) {
    const found = await pool.query(
      `SELECT v.voucher_id, v.status AS v_status, p.status AS p_status, p.end_at
       FROM vouchers v
       JOIN promotions p ON p.promotion_id = v.promotion_id
       WHERE v.voucher_id = $1`,
      [targetId]
    );
    if (found.rowCount === 0) {
      throw AppError.notFound('VOUCHER_NOT_FOUND', 'Voucher không tồn tại.');
    }
    if (found.rows[0].v_status !== 'ACTIVE' || found.rows[0].p_status !== 'ACTIVE') {
      throw AppError.unprocessable('VOUCHER_INACTIVE', 'Voucher này hiện không còn hoạt động.');
    }
    if (new Date(found.rows[0].end_at) < new Date()) {
      throw AppError.unprocessable('VOUCHER_EXPIRED', 'Voucher này đã hết hạn.');
    }
  } else {
    throw AppError.badRequest('VOUCHER_REQUIRED', 'Vui lòng nhập mã hoặc chọn voucher cần lưu.');
  }

  await pool.query(
    `INSERT INTO user_saved_vouchers (user_id, voucher_id)
     VALUES ($1, $2)
     ON CONFLICT (user_id, voucher_id) DO NOTHING`,
    [userId, targetId]
  );

  const saved = await listCustomerSavedVouchers(userId);
  return saved.find((x) => String(x.voucherId) === String(targetId)) || saved[0];
}

export async function removeCustomerSavedVoucher(userId, voucherId) {
  await pool.query('DELETE FROM user_saved_vouchers WHERE user_id = $1 AND voucher_id = $2', [
    userId,
    voucherId,
  ]);
}

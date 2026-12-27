import { createHash } from 'node:crypto';
import {
  Decimal,
  allocateVoucherLargestRemainder,
  roundVnd,
  toVndString,
} from '../../utils/money.js';
import { AppError } from '../../utils/errors.js';
import { compareBigIntAsc } from '../../utils/sql.js';

export const DEFAULT_SHIPPING_FEE = new Decimal('30000');

function computeLineDiscount(lineGross, quantity, discountType, discountValue, remainingCap) {
  let d = new Decimal(0);
  if (discountType === 'PERCENT') {
    d = roundVnd(lineGross.times(discountValue).div(100));
  } else if (discountType === 'FIXED_AMOUNT') {
    d = roundVnd(new Decimal(discountValue).times(quantity));
  }
  if (remainingCap != null) {
    d = Decimal.min(d, remainingCap);
  }
  return Decimal.max(0, Decimal.min(d, lineGross));
}

/**
 * Server-side Pricing Engine (T12, DEC-09 → DEC-13).
 * Chạy được trên cả pool (read-only preview) lẫn transaction client (createOrder).
 */
export async function calculateCartPricing(
  client,
  { userId, voucherCode = null, selectedCartItemIds, now = new Date() }
) {
  // 1. Lấy giỏ hàng ACTIVE của user (kèm trạng thái category & brand theo H-09)
  const cartRes = await client.query(
    `SELECT ci.cart_item_id, ci.variant_id, ci.quantity,
            pv.sku, pv.selling_price, pv.status AS variant_status,
            p.product_id, p.name AS product_name, p.status AS product_status, p.catalog_price_basis,
            cat.status AS category_status, b.status AS brand_status,
            co.name AS color_name, co.status AS color_status, sz.size_code, sz.status AS size_status,
            coalesce(inv.quantity_available, 0) AS quantity_available
     FROM carts c
     JOIN cart_items ci ON ci.cart_id = c.cart_id
     JOIN product_variants pv ON pv.variant_id = ci.variant_id
     JOIN products p ON p.product_id = pv.product_id
     JOIN categories cat ON cat.category_id = p.category_id
     JOIN brands b ON b.brand_id = p.brand_id
     JOIN colors co ON co.color_id = pv.color_id
     JOIN sizes sz ON sz.size_id = pv.size_id
     LEFT JOIN inventory inv ON inv.variant_id = pv.variant_id
     WHERE c.user_id = $1 AND c.status = 'ACTIVE'
       AND ci.cart_item_id = ANY($2::bigint[])
     ORDER BY ci.variant_id ASC`,
    [userId, selectedCartItemIds]
  );

  if (!selectedCartItemIds?.length || cartRes.rowCount !== selectedCartItemIds.length) {
    throw AppError.conflict(
      'CART_SELECTION_CHANGED',
      'Dòng giỏ hàng đã thay đổi hoặc không thuộc tài khoản này.'
    );
  }
  if (cartRes.rowCount === 0) {
    throw AppError.badRequest('CART_EMPTY', 'Giỏ hàng của bạn đang trống.');
  }
  const cartLines = cartRes.rows;
  const warnings = [];

  // Kiểm tra trạng thái ACTIVE (SP/SKU/Danh mục/Thương hiệu/Màu/Size) & tồn khả dụng cho từng dòng hàng mua
  for (const line of cartLines) {
    if (
      line.product_status !== 'ACTIVE' ||
      line.variant_status !== 'ACTIVE' ||
      line.category_status !== 'ACTIVE' ||
      line.brand_status !== 'ACTIVE' ||
      line.color_status !== 'ACTIVE' ||
      line.size_status !== 'ACTIVE'
    ) {
      throw AppError.conflict(
        'PRODUCT_INACTIVE',
        `Sản phẩm ${line.product_name} (${line.sku}) đã ngừng kinh doanh.`
      );
    }
    if (line.quantity > line.quantity_available) {
      throw AppError.conflict(
        'INSUFFICIENT_STOCK',
        `SKU ${line.sku} chỉ còn ${line.quantity_available} sản phẩm khả dụng.`
      );
    }
  }

  const cartGrossSubtotal = cartLines.reduce(
    (acc, l) => acc.plus(new Decimal(l.selling_price).times(l.quantity)),
    new Decimal(0)
  );
  const limitRes = await client.query(
    'SELECT public.fn_assert_order_value_limit($1, $2), public.fn_cart_value_limit($1) AS order_value_limit',
    [userId, cartGrossSubtotal.toFixed(2)]
  );
  const orderValueLimit = limitRes.rows[0].order_value_limit;
  const variantIds = cartLines.map((l) => l.variant_id);
  const productIds = [...new Set(cartLines.map((l) => l.product_id))];

  // 2A. Lấy Flash Sale từ bảng riêng `flash_sales` theo từng sản phẩm (tách biệt hoàn toàn khỏi voucher)
  const dedicatedFlashRes = await client.query(
    `SELECT fs.flash_sale_id, fs.product_id, fs.title, fs.discount_percent,
            fs.quantity_limit, fs.quantity_used, fs.start_at, fs.end_at
     FROM flash_sales fs
     WHERE fs.status = 'ACTIVE'
       AND $1::timestamptz BETWEEN fs.start_at AND fs.end_at
       AND fs.product_id = ANY($2::bigint[])`,
    [now.toISOString(), productIds]
  );
  const dedicatedFlashByProduct = new Map(
    dedicatedFlashRes.rows.map((r) => [String(r.product_id), r])
  );
  const plannedFlashSaleUsage = new Map(); // flashSaleId -> qty

  // 2B. Lấy toàn bộ ưu đãi trực tiếp đang hiệu lực (tuần tự để an toàn trên cùng 1 pg.Client trong transaction)
  const directProdRes = await client.query(
    `SELECT pr.promotion_id, pr.name, pr.type, pr.discount_type, pr.discount_value, pr.min_order_value, pr.max_discount,
            pr.usage_limit, pr.usage_count, pr.per_user_limit, pr.priority,
            pp.variant_id, pp.quantity_limit, pp.quantity_used
     FROM promotions pr
     JOIN promotion_products pp ON pp.promotion_id = pr.promotion_id
     WHERE pr.status = 'ACTIVE'
       AND pr.type IN ('PERCENTAGE', 'FLASH_SALE')
       AND $1::timestamptz BETWEEN pr.start_at AND pr.end_at
       AND pp.variant_id = ANY($2::bigint[])`,
    [now.toISOString(), variantIds]
  );
  const giftRulesRes = await client.query(
    `SELECT pr.promotion_id, pr.name, pr.type, pr.min_order_value,
            pr.usage_limit, pr.usage_count, pr.per_user_limit, pr.priority,
            pg.buy_variant_id, pg.gift_variant_id, pg.buy_qty, pg.gift_qty, pg.max_gift_per_order,
            gpv.sku AS gift_sku, gpv.selling_price AS gift_price, gpv.status AS gift_variant_status,
            gp.name AS gift_product_name, gp.status AS gift_product_status,
            gcat.status AS gift_category_status, gb.status AS gift_brand_status,
            gco.name AS gift_color_name, gsz.size_code AS gift_size_code,
            ginv.quantity_available AS gift_available
     FROM promotions pr
     JOIN promotion_gifts pg ON pg.promotion_id = pr.promotion_id
     JOIN product_variants gpv ON gpv.variant_id = pg.gift_variant_id
     JOIN products gp ON gp.product_id = gpv.product_id
     JOIN categories gcat ON gcat.category_id = gp.category_id
     JOIN brands gb ON gb.brand_id = gp.brand_id
     JOIN colors gco ON gco.color_id = gpv.color_id
     JOIN sizes gsz ON gsz.size_id = gpv.size_id
     JOIN inventory ginv ON ginv.variant_id = gpv.variant_id
     WHERE pr.status = 'ACTIVE'
       AND pr.type = 'BUY_X_GET_Y'
       AND $1::timestamptz BETWEEN pr.start_at AND pr.end_at
       AND pg.buy_variant_id = ANY($2::bigint[])`,
    [now.toISOString(), variantIds]
  );
  const userUsageRes = await client.query(
    `SELECT promotion_id, COUNT(*)::int AS cnt
     FROM promotion_usages
     WHERE user_id = $1 AND status = 'APPLIED'
     GROUP BY promotion_id`,
    [userId]
  );

  const userUsedMap = new Map(userUsageRes.rows.map((r) => [r.promotion_id, r.cnt]));
  const qtyByVariant = new Map(cartLines.map((l) => [l.variant_id, l.quantity]));
  const plannedGiftUsageByVariant = new Map();
  const plannedGiftByPromoAndVariant = new Map(); // `${promoId}:${giftVariantId}` -> qty

  const pricedItems = [];
  const gifts = [];
  const directPromotionTotals = new Map(); // promotionId -> Decimal discount
  const appliedFlashSaleQty = new Map(); // flashSaleId -> qty

  // 3. Đánh giá từng dòng: ưu tiên Flash Sale từ bảng riêng `flash_sales`, hoặc ưu đãi trực tiếp theo DEC-09
  for (const line of cartLines) {
    const unitPrice = new Decimal(line.selling_price);
    const lineGross = unitPrice.times(line.quantity);
    const candidates = [];

    // Ứng viên Flash Sale từ bảng riêng `flash_sales` (giảm % theo sản phẩm, cộng dồn được với Voucher ở bước 4)
    const dfs = dedicatedFlashByProduct.get(String(line.product_id));
    if (dfs) {
      const alreadyPlanned = plannedFlashSaleUsage.get(dfs.flash_sale_id) || 0;
      const remaining = dfs.quantity_limit - dfs.quantity_used - alreadyPlanned;
      if (line.quantity > remaining) {
        warnings.push({
          code: 'FLASH_SALE_QUOTA_EXCEEDED',
          message: `Sản phẩm ${line.product_name} (${line.sku}) vượt suất Flash Sale còn lại (${Math.max(0, remaining)} sản phẩm), không áp dụng Flash Sale cho dòng này.`,
        });
      } else {
        const discount = computeLineDiscount(
          lineGross,
          line.quantity,
          'PERCENT',
          dfs.discount_percent,
          null
        );
        if (discount.gt(0)) {
          candidates.push({
            promotionId: null,
            flashSaleId: dfs.flash_sale_id,
            name: dfs.title || 'Flash Sale',
            type: 'FLASH_SALE',
            priority: -1,
            savingsValue: discount,
            monetaryDiscount: discount,
            gift: null,
          });
        }
      }
    }

    // Ứng viên PERCENTAGE / FLASH_SALE (legacy promotions)
    for (const pr of directProdRes.rows) {
      if (pr.variant_id !== line.variant_id) continue;
      if (pr.usage_limit != null && pr.usage_count >= pr.usage_limit) continue;
      if (pr.per_user_limit != null && (userUsedMap.get(pr.promotion_id) || 0) >= pr.per_user_limit)
        continue;
      if (pr.min_order_value != null && cartGrossSubtotal.lt(pr.min_order_value)) continue;

      if (pr.type === 'FLASH_SALE' && pr.quantity_limit != null) {
        const remaining = pr.quantity_limit - pr.quantity_used;
        if (line.quantity > remaining) {
          warnings.push({
            code: 'FLASH_SALE_QUOTA_EXCEEDED',
            message: `SKU ${line.sku} vượt suất Flash Sale còn lại (${Math.max(0, remaining)} sản phẩm), không áp dụng Flash Sale cho dòng này.`,
          });
          continue;
        }
      }

      // H-06: Enforce max_discount cap aggregated across all cart lines of the same promotion
      let remainingCap = null;
      if (pr.max_discount != null) {
        const alreadyUsed = directPromotionTotals.get(pr.promotion_id) || new Decimal(0);
        remainingCap = Decimal.max(0, roundVnd(pr.max_discount).minus(alreadyUsed));
        if (remainingCap.lte(0)) continue;
      }

      const discount = computeLineDiscount(
        lineGross,
        line.quantity,
        pr.discount_type,
        pr.discount_value,
        remainingCap
      );
      if (discount.lte(0)) continue;
      candidates.push({
        promotionId: pr.promotion_id,
        name: pr.name,
        type: pr.type,
        priority: pr.priority,
        savingsValue: discount,
        monetaryDiscount: discount,
        gift: null,
      });
    }

    // Ứng viên BUY_X_GET_Y
    for (const gr of giftRulesRes.rows) {
      if (gr.buy_variant_id !== line.variant_id) continue;
      if (gr.usage_limit != null && gr.usage_count >= gr.usage_limit) continue;
      if (gr.per_user_limit != null && (userUsedMap.get(gr.promotion_id) || 0) >= gr.per_user_limit)
        continue;
      if (gr.min_order_value != null && cartGrossSubtotal.lt(gr.min_order_value)) continue;
      if (line.quantity < gr.buy_qty) continue;

      let totalGiftQty = Math.floor(line.quantity / gr.buy_qty) * gr.gift_qty;
      if (gr.max_gift_per_order != null) {
        const promoGiftKey = `${gr.promotion_id}:${gr.gift_variant_id}`;
        const alreadyPromoGifts = plannedGiftByPromoAndVariant.get(promoGiftKey) || 0;
        const remainingGiftCap = Math.max(0, gr.max_gift_per_order - alreadyPromoGifts);
        totalGiftQty = Math.min(totalGiftQty, remainingGiftCap);
      }
      if (totalGiftQty <= 0) continue;

      const alreadyNeeded =
        (qtyByVariant.get(gr.gift_variant_id) || 0) +
        (plannedGiftUsageByVariant.get(gr.gift_variant_id) || 0);
      const giftActive =
        gr.gift_variant_status === 'ACTIVE' &&
        gr.gift_product_status === 'ACTIVE' &&
        gr.gift_category_status === 'ACTIVE' &&
        gr.gift_brand_status === 'ACTIVE';
      if (!giftActive || alreadyNeeded + totalGiftQty > gr.gift_available) {
        warnings.push({
          code: 'GIFT_OUT_OF_STOCK',
          message: `Quà tặng ${gr.gift_product_name} (${gr.gift_sku}) đã hết tồn kho nên chương trình "${gr.name}" không được áp dụng.`,
        });
        continue;
      }

      const refPrice = new Decimal(gr.gift_price);
      candidates.push({
        promotionId: gr.promotion_id,
        name: gr.name,
        type: 'BUY_X_GET_Y',
        priority: gr.priority,
        savingsValue: refPrice.times(totalGiftQty),
        monetaryDiscount: new Decimal(0),
        gift: {
          variantId: gr.gift_variant_id,
          sku: gr.gift_sku,
          productName: gr.gift_product_name,
          colorName: gr.gift_color_name,
          sizeCode: gr.gift_size_code,
          quantity: totalGiftQty,
          giftReferencePrice: refPrice,
          sourcePromotionId: gr.promotion_id,
        },
      });
    }

    // Chọn 1 ưu đãi thắng cuộc theo DEC-09 (dedicated flash_sales có priority = -1)
    candidates.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      const savCmp = b.savingsValue.comparedTo(a.savingsValue);
      if (savCmp !== 0) return savCmp;
      return compareBigIntAsc(
        a.promotionId || a.flashSaleId || 0,
        b.promotionId || b.flashSaleId || 0
      );
    });

    const winner = candidates[0] || null;
    const directDiscount = winner ? winner.monetaryDiscount : new Decimal(0);

    if (winner) {
      if (winner.flashSaleId) {
        plannedFlashSaleUsage.set(
          winner.flashSaleId,
          (plannedFlashSaleUsage.get(winner.flashSaleId) || 0) + line.quantity
        );
        appliedFlashSaleQty.set(
          winner.flashSaleId,
          (appliedFlashSaleQty.get(winner.flashSaleId) || 0) + line.quantity
        );
      } else if (winner.promotionId) {
        const prev = directPromotionTotals.get(winner.promotionId) || new Decimal(0);
        directPromotionTotals.set(winner.promotionId, prev.plus(directDiscount));
      }
      if (winner.gift) {
        gifts.push(winner.gift);
        plannedGiftUsageByVariant.set(
          winner.gift.variantId,
          (plannedGiftUsageByVariant.get(winner.gift.variantId) || 0) + winner.gift.quantity
        );
        const promoGiftKey = `${winner.gift.sourcePromotionId}:${winner.gift.variantId}`;
        plannedGiftByPromoAndVariant.set(
          promoGiftKey,
          (plannedGiftByPromoAndVariant.get(promoGiftKey) || 0) + winner.gift.quantity
        );
      }
    }

    pricedItems.push({
      variantId: line.variant_id,
      sku: line.sku,
      productName: line.product_name,
      priceBasis: line.catalog_price_basis,
      colorName: line.color_name,
      sizeCode: line.size_code,
      quantity: line.quantity,
      unitPrice,
      lineGross,
      directDiscount,
      netBeforeVoucher: lineGross.minus(directDiscount),
      voucherDiscount: new Decimal(0),
      appliedPromotionId: winner?.promotionId || null,
      appliedFlashSaleId: winner?.flashSaleId || null,
      appliedPromotionType: winner ? winner.type : null,
    });
  }

  const subtotal = pricedItems.reduce((acc, it) => acc.plus(it.lineGross), new Decimal(0));
  const directDiscountTotal = pricedItems.reduce(
    (acc, it) => acc.plus(it.directDiscount),
    new Decimal(0)
  );
  const subtotalAfterDirect = subtotal.minus(directDiscountTotal);

  // 4. Đánh giá tối đa 1 VOUCHER trên subtotalAfterDirect (DEC-10) bằng fn_validate_voucher
  let voucherDiscountTotal = new Decimal(0);
  let appliedVoucher = null;
  let voucherStatus = null;

  if (voucherCode && voucherCode.trim()) {
    const cleanCode = voucherCode.trim().toUpperCase();
    const vRes = await client.query('SELECT * FROM fn_validate_voucher($1, $2, $3, $4)', [
      cleanCode,
      userId,
      toVndString(subtotalAfterDirect),
      now.toISOString(),
    ]);
    const v = vRes.rows[0];
    if (v?.is_valid) {
      const calcRes = await client.query('SELECT fn_calculate_discount($1, $2, $3, $4) AS disc', [
        toVndString(subtotalAfterDirect),
        v.discount_type,
        v.discount_value,
        v.max_discount,
      ]);
      voucherDiscountTotal = new Decimal(calcRes.rows[0].disc);
      appliedVoucher = {
        promotionId: v.promotion_id,
        voucherId: v.voucher_id,
        code: cleanCode,
        discountAmount: voucherDiscountTotal,
      };
      voucherStatus = { applied: true, code: cleanCode, reason: null };
    } else {
      voucherStatus = {
        applied: false,
        code: cleanCode,
        reason: v?.error_code || 'VOUCHER_INVALID',
      };
    }
  }

  // Phân bổ voucher xuống từng dòng bằng Largest Remainder (DEC-13)
  const allocations = allocateVoucherLargestRemainder(
    pricedItems.map((it) => ({ key: it.variantId, eligibleAmount: it.netBeforeVoucher })),
    voucherDiscountTotal
  );
  for (const it of pricedItems) {
    it.voucherDiscount = allocations.get(it.variantId) || new Decimal(0);
    it.lineTotal = it.lineGross.minus(it.directDiscount).minus(it.voucherDiscount);
  }

  // 5. Phí ship 30.000 VND & tự động chọn 1 FREE_SHIPPING trên merchandiseNetBeforeShip (DEC-10)
  const merchandiseNetBeforeShip = subtotalAfterDirect.minus(voucherDiscountTotal);
  const shippingFee = DEFAULT_SHIPPING_FEE;
  let shippingDiscount = new Decimal(0);
  let appliedFreeShip = null;

  const fsRes = await client.query(
    `SELECT pr.promotion_id, pr.name, pr.min_order_value, pr.max_discount, pr.usage_limit, pr.usage_count, pr.per_user_limit, pr.priority
     FROM promotions pr
     WHERE pr.type = 'FREE_SHIPPING'
       AND pr.status = 'ACTIVE'
       AND $1::timestamptz BETWEEN pr.start_at AND pr.end_at
       AND pr.min_order_value <= $2
     ORDER BY pr.priority ASC, pr.promotion_id ASC`,
    [now.toISOString(), toVndString(merchandiseNetBeforeShip)]
  );
  for (const fs of fsRes.rows) {
    if (fs.usage_limit != null && fs.usage_count >= fs.usage_limit) continue;
    if (fs.per_user_limit != null && (userUsedMap.get(fs.promotion_id) || 0) >= fs.per_user_limit)
      continue;
    shippingDiscount =
      fs.max_discount != null
        ? Decimal.max(0, Decimal.min(shippingFee, roundVnd(fs.max_discount)))
        : shippingFee;
    if (shippingDiscount.lte(0)) continue;
    appliedFreeShip = {
      promotionId: fs.promotion_id,
      name: fs.name,
      discountAmount: shippingDiscount,
    };
    break;
  }

  // 6. Tính tổng COD theo SRS và kiểm tra hạn mức trên cùng số tiền do server tính.
  const totalRes = await client.query(
    `SELECT public.fn_calculate_order_total($1, $2, $3, $4, $5) AS total`,
    [
      subtotal.toFixed(2),
      directDiscountTotal.toFixed(2),
      toVndString(voucherDiscountTotal),
      toVndString(shippingFee),
      toVndString(shippingDiscount),
    ]
  );
  const totalAmount = new Decimal(totalRes.rows[0].total);

  const result = {
    selectedCartItemIds: cartLines.map((line) => line.cart_item_id),
    orderValueLimit,
    items: pricedItems.map((it) => ({
      variantId: it.variantId,
      sku: it.sku,
      productName: it.productName,
      ...(it.priceBasis && { priceBasis: it.priceBasis }),
      colorName: it.colorName,
      sizeCode: it.sizeCode,
      quantity: it.quantity,
      unitPrice: it.unitPrice.toFixed(2),
      directDiscountAmount: it.directDiscount.toFixed(2),
      voucherDiscountAmount: it.voucherDiscount.toFixed(2),
      lineTotal: it.lineTotal.toFixed(2),
      appliedPromotionId: it.appliedPromotionId,
      appliedFlashSaleId: it.appliedFlashSaleId,
      appliedPromotionType: it.appliedPromotionType,
    })),
    gifts: gifts.map((g) => ({
      variantId: g.variantId,
      sku: g.sku,
      productName: g.productName,
      colorName: g.colorName,
      sizeCode: g.sizeCode,
      quantity: g.quantity,
      giftReferencePrice: toVndString(g.giftReferencePrice),
      sourcePromotionId: g.sourcePromotionId,
    })),
    subtotal: subtotal.toFixed(2),
    directDiscountAmount: directDiscountTotal.toFixed(2),
    voucherDiscountAmount: toVndString(voucherDiscountTotal),
    shippingFee: toVndString(shippingFee),
    shippingDiscount: toVndString(shippingDiscount),
    totalAmount: toVndString(totalAmount),
    voucherStatus,
    warnings,
    // Metadata nội bộ để orderService ghi promotion_usages trong transaction
    _meta: {
      directPromotionTotals,
      appliedFlashSaleQty,
      appliedVoucher,
      appliedFreeShip,
    },
  };
  result.previewToken = createHash('sha256')
    .update(
      JSON.stringify({
        selectedCartItemIds: result.selectedCartItemIds,
        orderValueLimit,
        items: result.items,
        gifts: result.gifts,
        subtotal: result.subtotal,
        shippingFee: result.shippingFee,
        shippingDiscount: result.shippingDiscount,
        totalAmount: result.totalAmount,
        voucherStatus,
        appliedFreeShip: appliedFreeShip?.promotionId ?? null,
        appliedVoucher: appliedVoucher?.voucherId ?? null,
      })
    )
    .digest('hex');
  return result;
}

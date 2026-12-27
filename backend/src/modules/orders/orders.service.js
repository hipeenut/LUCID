import { pool, withTransaction } from '../../config/db.js';
import { AppError } from '../../utils/errors.js';
import { Decimal, toVndString } from '../../utils/money.js';
import { formatPaginated } from '../../utils/pagination.js';
import {
  DOC_CODE_CONSTRAINTS,
  compareBigIntAsc,
  escapeLike,
  generateDocCode,
  insertWithDocCodeRetry,
} from '../../utils/sql.js';
import { calculateCartPricing } from '../shopping/pricing.service.js';

function generateOrderCode() {
  return generateDocCode('ORD');
}

function generateIssueCode() {
  return generateDocCode('ISS');
}

async function fetchHydratedOrder(client, orderId, { includeUnitCost = false } = {}) {
  const ordRes = await client.query(
    `SELECT o.order_id, o.order_code, o.user_id, u.full_name AS customer_name, u.email AS customer_email,
            o.replacement_for_order_id, o.source_return_id,
            o.recipient_name, o.recipient_phone, o.shipping_address_snapshot,
            o.subtotal, o.direct_discount_amount, o.voucher_discount_amount, o.discount_amount,
            o.shipping_fee, o.shipping_discount, o.exchange_credit_amount, o.total_amount,
            o.status, o.delivery_attempt_count, o.delivered_at, o.return_reconciled_at,
            o.cancelled_at, o.cancel_reason, o.completed_at, o.created_at, o.updated_at,
            p.payment_id, p.method AS payment_method, p.amount AS payment_amount,
            p.status AS payment_status, p.collected_at, p.confirmed_by
     FROM orders o
     JOIN users u ON u.user_id = o.user_id
     LEFT JOIN payments p ON p.order_id = o.order_id
     WHERE o.order_id = $1`,
    [orderId]
  );

  if (ordRes.rowCount === 0) {
    throw AppError.notFound('ORDER_NOT_FOUND', 'Đơn hàng không tồn tại.');
  }

  const order = ordRes.rows[0];
  const unitCostCol = includeUnitCost ? ', oi.unit_cost' : '';

  const [itemsRes, historyRes, issuesRes, returnsRes] = await Promise.all([
    client.query(
      `SELECT oi.order_item_id, oi.variant_id, pv.product_id,
              oi.brand_name_snapshot, oi.image_url_snapshot,
              CASE WHEN oi.brand_name_snapshot IS NULL THEN b.name END AS current_brand_name,
              COALESCE(
                pv.status='ACTIVE' AND p.status='ACTIVE' AND b.status='ACTIVE' AND c.status='ACTIVE'
                AND co.status='ACTIVE' AND sz.status='ACTIVE',
                false
              ) AS is_available,
              oi.product_name_snapshot, oi.sku_snapshot, oi.color_name_snapshot, oi.size_code_snapshot,
              oi.quantity, oi.unit_price${unitCostCol},
              oi.direct_discount_amount, oi.voucher_discount_amount, oi.discount_amount,
              oi.line_total, oi.is_gift, oi.gift_reference_price, oi.source_promotion_id,
              EXISTS (SELECT 1 FROM reviews r WHERE r.order_item_id = oi.order_item_id) AS has_review,
              COALESCE((
                SELECT SUM(ri.quantity)::int
                FROM return_items ri
                JOIN returns ret ON ret.return_id = ri.return_id
                WHERE ri.order_item_id = oi.order_item_id AND ret.status <> 'REJECTED'
              ), 0) AS requested_return_qty
       FROM order_items oi
       LEFT JOIN product_variants pv ON pv.variant_id = oi.variant_id
       LEFT JOIN products p ON p.product_id = pv.product_id
       LEFT JOIN brands b ON b.brand_id = p.brand_id
       LEFT JOIN categories c ON c.category_id = p.category_id
       LEFT JOIN colors co ON co.color_id = pv.color_id
       LEFT JOIN sizes sz ON sz.size_id = pv.size_id
       WHERE oi.order_id = $1
       ORDER BY oi.is_gift ASC, oi.order_item_id ASC`,
      [orderId]
    ),
    client.query(
      `SELECT h.history_id, h.old_status, h.new_status, h.actor_id, u.full_name AS actor_name, h.reason, h.created_at
       FROM order_status_history h
       JOIN users u ON u.user_id = h.actor_id
       WHERE h.order_id = $1
       ORDER BY h.history_id ASC`,
      [orderId]
    ),
    client.query(
      `SELECT issue_id, issue_code, issue_type, status, posted_at, created_at
       FROM stock_issues
       WHERE order_id = $1
       ORDER BY issue_id DESC`,
      [orderId]
    ),
    client.query(
      `SELECT return_id, return_code, type, status, reason, requested_at, resolved_at,
              (SELECT json_agg(json_build_object('amount',f.amount,'status',f.status,'refunded_at',f.refunded_at)
                 ORDER BY f.refund_id) FROM refunds f WHERE f.return_id=returns.return_id) AS refunds
       FROM returns
       WHERE order_id = $1
       ORDER BY return_id DESC`,
      [orderId]
    ),
  ]);

  return {
    ...order,
    is_stock_issued: issuesRes.rows.some((i) => i.status === 'POSTED'),
    items: itemsRes.rows,
    statusHistory: historyRes.rows,
    stockIssues: issuesRes.rows,
    returns: returnsRes.rows,
  };
}

export async function createOrder(
  userId,
  {
    addressId,
    voucherCode = null,
    expectedTotal = null,
    expectedGiftCount = null,
    idempotencyKey = null,
    selectedCartItemIds,
    expectedPreviewToken = null,
  }
) {
  if (
    !Array.isArray(selectedCartItemIds) ||
    !selectedCartItemIds.length ||
    new Set(selectedCartItemIds).size !== selectedCartItemIds.length
  ) {
    throw AppError.badRequest('INVALID_SELECTION', 'Hãy chọn các dòng giỏ hàng hợp lệ.');
  }
  const cleanIdem =
    idempotencyKey && String(idempotencyKey).trim() ? String(idempotencyKey).trim() : null;

  if (cleanIdem) {
    const existingRes = await pool.query(
      'SELECT order_id FROM orders WHERE user_id = $1 AND idempotency_key = $2',
      [userId, cleanIdem]
    );
    if (existingRes.rowCount > 0) {
      const order = await fetchHydratedOrder(pool, existingRes.rows[0].order_id, {
        includeUnitCost: false,
      });
      return { order, idempotentReplay: true };
    }
  }

  try {
    const orderId = await withTransaction(
      async (client) => {
        await client.query('SELECT pg_advisory_xact_lock_shared(120037)');
        // H-03: Serialize concurrent checkouts for the SAME user so duplicate Idempotency-Key replays cleanly (200)
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtext('lucid_checkout_' || $1::text))",
          [String(userId)]
        );

        if (cleanIdem) {
          const dup = await client.query(
            'SELECT order_id FROM orders WHERE user_id = $1 AND idempotency_key = $2',
            [userId, cleanIdem]
          );
          if (dup.rowCount > 0) {
            return { existingId: dup.rows[0].order_id };
          }
        }

        // 1. Kiểm tra & snapshot địa chỉ giao hàng của chính khách hàng
        const addrRes = await client.query(
          `SELECT recipient_name, phone, province, district, ward, street_address,
                  public.fn_assert_pending_order_capacity($2)
           FROM addresses
           WHERE address_id = $1 AND user_id = $2`,
          [addressId, userId]
        );
        if (addrRes.rowCount === 0) {
          throw AppError.notFound('ADDRESS_NOT_FOUND', 'Địa chỉ giao hàng không tồn tại.');
        }
        const addr = addrRes.rows[0];
        const addressSnapshot = [addr.street_address, addr.ward, addr.district, addr.province]
          .filter(Boolean)
          .join(', ');

        // 2. Khóa giỏ hàng ACTIVE của chính user để tránh double checkout song song cùng user
        const cartLock = await client.query(
          `SELECT cart_id FROM carts WHERE user_id = $1 AND status = 'ACTIVE' FOR UPDATE`,
          [userId]
        );
        if (cartLock.rowCount === 0) {
          if (cleanIdem) {
            const dupAfterCart = await client.query(
              'SELECT order_id FROM orders WHERE user_id = $1 AND idempotency_key = $2',
              [userId, cleanIdem]
            );
            if (dupAfterCart.rowCount > 0) {
              return { existingId: dupAfterCart.rows[0].order_id };
            }
          }
          throw AppError.badRequest('CART_EMPTY', 'Giỏ hàng của bạn đang trống.');
        }
        const cartId = cartLock.rows[0].cart_id;

        // 3. H-02 Canonical Lock Order: Lock inventory (variant_id ASC) for all cart SKUs + candidate active gift SKUs
        // BEFORE reading pricing & BEFORE locking promotions/promotion_products/vouchers!
        const candidateVariantsRes = await client.query(
          `SELECT DISTINCT v_id FROM (
             SELECT ci.variant_id AS v_id
             FROM cart_items ci
             WHERE ci.cart_id = $1 AND ci.cart_item_id = ANY($2::bigint[])
             UNION
             SELECT pg.gift_variant_id AS v_id
             FROM cart_items ci
             JOIN promotion_gifts pg ON pg.buy_variant_id = ci.variant_id
             JOIN promotions pr ON pr.promotion_id = pg.promotion_id
             WHERE ci.cart_id = $1 AND ci.cart_item_id = ANY($2::bigint[])
               AND pr.status = 'ACTIVE'
               AND pr.type = 'BUY_X_GET_Y'
               AND NOW() BETWEEN pr.start_at AND pr.end_at
           ) all_v
           ORDER BY v_id ASC`,
          [cartId, selectedCartItemIds]
        );
        const lockedVariantIds = candidateVariantsRes.rows.map((r) => r.v_id);
        if (lockedVariantIds.length > 0) {
          await client.query(
            'SELECT variant_id FROM product_variants WHERE variant_id = ANY($1::bigint[]) ORDER BY variant_id FOR SHARE',
            [lockedVariantIds]
          );
          await client.query(
            `SELECT variant_id FROM inventory WHERE variant_id = ANY($1::bigint[]) ORDER BY variant_id ASC FOR UPDATE`,
            [lockedVariantIds]
          );
        }

        // 4. Tính lại toàn bộ giá & ưu đãi ở server dưới khóa tồn kho mới nhất
        await client.query('SELECT user_id FROM users WHERE user_id = $1 FOR NO KEY UPDATE', [
          userId,
        ]);
        const pricing = await calculateCartPricing(client, {
          userId,
          voucherCode,
          selectedCartItemIds,
        });

        if (expectedPreviewToken && expectedPreviewToken !== pricing.previewToken) {
          throw AppError.conflict(
            'PRICE_CHANGED',
            'Giỏ hàng, hạng thành viên hoặc ưu đãi đã thay đổi. Vui lòng xác nhận lại.'
          );
        }

        if (
          voucherCode &&
          voucherCode.trim() &&
          (!pricing.voucherStatus || !pricing.voucherStatus.applied)
        ) {
          const reasonCode = pricing.voucherStatus?.reason || 'VOUCHER_INVALID';
          throw AppError.conflict(
            reasonCode,
            'Mã voucher không hợp lệ hoặc không đủ điều kiện áp dụng.'
          );
        }

        // H-04 / DEC-12: Không âm thầm tạo đơn thiếu quà khi quà vừa hết tồn giữa preview và submit
        const actualGiftCount = pricing.gifts.reduce((acc, g) => acc + Number(g.quantity || 0), 0);
        const hasGiftStockWarning = (pricing.warnings || []).some(
          (w) => w.code === 'GIFT_OUT_OF_STOCK'
        );
        if (hasGiftStockWarning && expectedGiftCount !== 0) {
          throw AppError.conflict(
            'GIFT_OUT_OF_STOCK',
            'Quà tặng khuyến mãi đã hết tồn kho. Vui lòng xem lại bản xem trước đơn hàng để xác nhận đặt hàng không kèm quà.'
          );
        }
        if (expectedGiftCount != null && actualGiftCount < expectedGiftCount) {
          throw AppError.conflict(
            'GIFT_OUT_OF_STOCK',
            'Quà tặng khuyến mãi vừa thay đổi hoặc hết tồn kho. Vui lòng tải lại trang thanh toán.'
          );
        }

        if (
          expectedTotal != null &&
          !new Decimal(expectedTotal).equals(new Decimal(pricing.totalAmount))
        ) {
          throw AppError.conflict(
            'PRICE_CHANGED',
            'Giá sản phẩm hoặc khuyến mãi vừa thay đổi. Vui lòng kiểm tra lại tổng tiền trước khi đặt hàng.',
            { expectedTotal: toVndString(expectedTotal), currentTotal: pricing.totalAmount }
          );
        }

        // 5. Canonical Lock Order (matching sp_cancel_order):
        //    inventory (already locked ASC) -> flash_sales (ASC) -> promotions (ASC) -> promotion_products (ASC) -> vouchers (ASC)
        const nowIso = new Date().toISOString();
        const nowTs = new Date(nowIso).getTime();

        const appliedFlashSales = pricing._meta.appliedFlashSaleQty || new Map();
        const sortedFlashSaleIds = [...appliedFlashSales.keys()].sort(compareBigIntAsc);
        for (const fsId of sortedFlashSaleIds) {
          const needQty = appliedFlashSales.get(fsId);
          const fsRes = await client.query(
            `SELECT flash_sale_id, status, start_at, end_at, quantity_limit, quantity_used
             FROM flash_sales
             WHERE flash_sale_id = $1
             FOR UPDATE`,
            [fsId]
          );
          if (fsRes.rowCount === 0) {
            throw AppError.conflict(
              'FLASH_SALE_QUOTA_EXCEEDED',
              'Chương trình Flash Sale không còn tồn tại.'
            );
          }
          const fsRow = fsRes.rows[0];
          if (
            fsRow.status !== 'ACTIVE' ||
            nowTs < new Date(fsRow.start_at).getTime() ||
            nowTs > new Date(fsRow.end_at).getTime()
          ) {
            throw AppError.conflict(
              'FLASH_SALE_QUOTA_EXCEEDED',
              'Chương trình Flash Sale đã hết hiệu lực.'
            );
          }
          if (fsRow.quantity_used + needQty > fsRow.quantity_limit) {
            throw AppError.conflict(
              'FLASH_SALE_QUOTA_EXCEEDED',
              'Sản phẩm vừa hết suất Flash Sale. Vui lòng kiểm tra lại giá trước khi đặt.'
            );
          }
        }

        const promoUsageEntries = new Map(); // promotionId -> { promotionId, voucherId, discountAmount }
        for (const [promoId, disc] of pricing._meta.directPromotionTotals.entries()) {
          promoUsageEntries.set(promoId, {
            promotionId: promoId,
            voucherId: null,
            discountAmount: disc,
          });
        }
        if (pricing._meta.appliedVoucher) {
          const v = pricing._meta.appliedVoucher;
          promoUsageEntries.set(v.promotionId, {
            promotionId: v.promotionId,
            voucherId: v.voucherId,
            discountAmount: v.discountAmount,
          });
        }
        if (pricing._meta.appliedFreeShip) {
          const fs = pricing._meta.appliedFreeShip;
          promoUsageEntries.set(fs.promotionId, {
            promotionId: fs.promotionId,
            voucherId: null,
            discountAmount: fs.discountAmount,
          });
        }

        const sortedPromoIds = [...promoUsageEntries.keys()].sort(compareBigIntAsc);

        for (const promoId of sortedPromoIds) {
          const pRes = await client.query(
            `SELECT promotion_id, type, status, start_at, end_at, usage_limit, usage_count, per_user_limit
             FROM promotions
             WHERE promotion_id = $1
             FOR UPDATE`,
            [promoId]
          );
          if (pRes.rowCount === 0) {
            throw AppError.conflict(
              'PROMOTION_UNAVAILABLE',
              'Chương trình khuyến mãi không còn tồn tại.'
            );
          }
          const pr = pRes.rows[0];
          if (
            pr.status !== 'ACTIVE' ||
            nowTs < new Date(pr.start_at).getTime() ||
            nowTs > new Date(pr.end_at).getTime()
          ) {
            throw AppError.conflict(
              'PROMOTION_EXPIRED',
              'Chương trình khuyến mãi đã hết hiệu lực.'
            );
          }
          if (pr.usage_limit != null && pr.usage_count >= pr.usage_limit) {
            const errCode =
              pr.type === 'VOUCHER' ? 'VOUCHER_LIMIT_EXCEEDED' : 'PROMOTION_LIMIT_EXCEEDED';
            throw AppError.conflict(errCode, 'Chương trình khuyến mãi đã hết lượt sử dụng.');
          }
          if (pr.per_user_limit != null) {
            const uRes = await client.query(
              `SELECT COUNT(*)::int AS cnt
               FROM promotion_usages
               WHERE promotion_id = $1 AND user_id = $2 AND status = 'APPLIED'`,
              [promoId, userId]
            );
            if (uRes.rows[0].cnt >= pr.per_user_limit) {
              const errCode =
                pr.type === 'VOUCHER'
                  ? 'VOUCHER_PER_USER_LIMIT_EXCEEDED'
                  : 'PROMOTION_LIMIT_EXCEEDED';
              throw AppError.conflict(
                errCode,
                'Bạn đã đạt giới hạn lượt sử dụng chương trình khuyến mãi này.'
              );
            }
          }
        }

        // Khóa quota Flash Sale SKU theo thứ tự (promotion_id ASC, variant_id ASC) trước vouchers
        const flashItems = pricing.items
          .filter((it) => it.appliedPromotionType === 'FLASH_SALE' && it.appliedPromotionId)
          .sort((a, b) => {
            const pCmp = compareBigIntAsc(a.appliedPromotionId, b.appliedPromotionId);
            return pCmp !== 0 ? pCmp : compareBigIntAsc(a.variantId, b.variantId);
          });

        for (const fi of flashItems) {
          const ppRes = await client.query(
            `SELECT quantity_limit, quantity_used
             FROM promotion_products
             WHERE promotion_id = $1 AND variant_id = $2
             FOR UPDATE`,
            [fi.appliedPromotionId, fi.variantId]
          );
          const pp = ppRes.rows[0];
          if (!pp) {
            throw AppError.conflict(
              'FLASH_SALE_QUOTA_EXCEEDED',
              'Sản phẩm không còn thuộc suất Flash Sale.'
            );
          }
          if (pp.quantity_limit != null && pp.quantity_used + fi.quantity > pp.quantity_limit) {
            throw AppError.conflict(
              'FLASH_SALE_QUOTA_EXCEEDED',
              `SKU ${fi.sku} vừa hết suất Flash Sale. Vui lòng kiểm tra lại giá.`
            );
          }
        }

        if (pricing._meta.appliedVoucher) {
          const vRes = await client.query(
            `SELECT voucher_id, status, usage_limit, usage_count
             FROM vouchers
             WHERE voucher_id = $1
             FOR UPDATE`,
            [pricing._meta.appliedVoucher.voucherId]
          );
          const vRow = vRes.rows[0];
          if (!vRow || vRow.status !== 'ACTIVE') {
            throw AppError.conflict('VOUCHER_INACTIVE', 'Mã voucher không còn hoạt động.');
          }
          if (vRow.usage_limit != null && vRow.usage_count >= vRow.usage_limit) {
            throw AppError.conflict('VOUCHER_LIMIT_EXCEEDED', 'Mã voucher đã hết lượt sử dụng.');
          }
        }

        // Recheck pricing after quota locks so changed promotion terms cannot be silently booked.
        const lockedPricing = await calculateCartPricing(client, {
          userId,
          voucherCode,
          selectedCartItemIds,
        });
        if (lockedPricing.previewToken !== pricing.previewToken) {
          throw AppError.conflict(
            'PRICE_CHANGED',
            'Giá hoặc ưu đãi vừa thay đổi. Vui lòng xác nhận lại.'
          );
        }

        // 5. Tạo đơn hàng (trg_order_status_history tự động ghi mốc PENDING; retry bounded nếu trùng order_code)
        const { result: orderInsert } = await insertWithDocCodeRetry(client, {
          constraintName: DOC_CODE_CONSTRAINTS.ORDER,
          generateCode: () => generateOrderCode(),
          insertFn: (orderCode) =>
            client.query(
              `INSERT INTO orders (
                 order_code, user_id, idempotency_key,
                 recipient_name, recipient_phone, shipping_address_snapshot,
                 subtotal, direct_discount_amount, voucher_discount_amount,
                 shipping_fee, shipping_discount, exchange_credit_amount, total_amount, status
               ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 0.00, $12, 'PENDING')
               RETURNING order_id`,
              [
                orderCode,
                userId,
                cleanIdem,
                addr.recipient_name,
                addr.phone,
                addressSnapshot,
                pricing.subtotal,
                pricing.directDiscountAmount,
                pricing.voucherDiscountAmount,
                pricing.shippingFee,
                pricing.shippingDiscount,
                pricing.totalAmount,
              ]
            ),
        });
        const newOrderId = orderInsert.rows[0].order_id;

        // 6. Lưu snapshot chi tiết hàng bán (unit_cost để NULL cho tới khi xuất kho!)
        for (const it of pricing.items) {
          await client.query(
            `INSERT INTO order_items (
               order_id, variant_id, product_name_snapshot, sku_snapshot,
               color_name_snapshot, size_code_snapshot, quantity, unit_price, unit_cost,
               direct_discount_amount, voucher_discount_amount, line_total,
               is_gift, gift_reference_price, source_promotion_id, flash_sale_id
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL, $9, $10, $11, FALSE, 0.00, $12, $13)`,
            [
              newOrderId,
              it.variantId,
              it.productName,
              it.sku,
              it.colorName,
              it.sizeCode,
              it.quantity,
              it.unitPrice,
              it.directDiscountAmount,
              it.voucherDiscountAmount,
              it.lineTotal,
              it.appliedPromotionId,
              it.appliedFlashSaleId || null,
            ]
          );
        }

        // 7. Lưu snapshot dòng quà tặng (unit_price = 0, line_total = 0, is_gift = TRUE)
        for (const g of pricing.gifts) {
          await client.query(
            `INSERT INTO order_items (
               order_id, variant_id, product_name_snapshot, sku_snapshot,
               color_name_snapshot, size_code_snapshot, quantity, unit_price, unit_cost,
               direct_discount_amount, voucher_discount_amount, line_total,
               is_gift, gift_reference_price, source_promotion_id
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0.00, NULL, 0.00, 0.00, 0.00, TRUE, $8, $9)`,
            [
              newOrderId,
              g.variantId,
              g.productName,
              g.sku,
              g.colorName,
              g.sizeCode,
              g.quantity,
              g.giftReferencePrice,
              g.sourcePromotionId,
            ]
          );
        }

        // 8. Ghi nhận promotion_usages & tăng bộ đếm quota
        for (const promoId of sortedPromoIds) {
          const entry = promoUsageEntries.get(promoId);
          await client.query(
            `INSERT INTO promotion_usages (promotion_id, order_id, user_id, voucher_id, discount_amount, status)
             VALUES ($1, $2, $3, $4, $5, 'APPLIED')`,
            [promoId, newOrderId, userId, entry.voucherId, toVndString(entry.discountAmount)]
          );
          await client.query(
            'UPDATE promotions SET usage_count = usage_count + 1 WHERE promotion_id = $1',
            [promoId]
          );
          if (entry.voucherId) {
            await client.query(
              'UPDATE vouchers SET usage_count = usage_count + 1 WHERE voucher_id = $1',
              [entry.voucherId]
            );
          }
        }

        for (const fsId of sortedFlashSaleIds) {
          const needQty = appliedFlashSales.get(fsId);
          await client.query(
            `UPDATE flash_sales
             SET quantity_used = quantity_used + $1
             WHERE flash_sale_id = $2`,
            [needQty, fsId]
          );
        }

        for (const fi of flashItems) {
          await client.query(
            `UPDATE promotion_products
             SET quantity_used = quantity_used + $1
             WHERE promotion_id = $2 AND variant_id = $3`,
            [fi.quantity, fi.appliedPromotionId, fi.variantId]
          );
        }

        // 9. Gọi sp_create_order khóa inventory theo variant_id ASC, giữ hàng (cả quà) & tạo payment COD PENDING
        await client.query('CALL sp_create_order($1, $2)', [newOrderId, userId]);

        // 10. Chuyển trạng thái giỏ hàng sang CONVERTED và làm sạch cart_items
        await client.query(
          'DELETE FROM cart_items WHERE cart_id = $1 AND cart_item_id = ANY($2::bigint[])',
          [cartId, pricing.selectedCartItemIds]
        );
        await client.query(
          "UPDATE carts SET status = 'CONVERTED' WHERE cart_id = $1 AND NOT EXISTS (SELECT 1 FROM cart_items WHERE cart_id = $1)",
          [cartId]
        );

        return { createdId: newOrderId };
      },
      { actorId: userId, reason: 'Khởi tạo đơn hàng COD' }
    );

    if (orderId.existingId) {
      const order = await fetchHydratedOrder(pool, orderId.existingId, { includeUnitCost: false });
      return { order, idempotentReplay: true };
    }

    const order = await fetchHydratedOrder(pool, orderId.createdId, { includeUnitCost: false });
    return { order, idempotentReplay: false };
  } catch (err) {
    if (cleanIdem && err?.code === '23505' && err?.constraint?.includes('idempotency')) {
      const existingRes = await pool.query(
        'SELECT order_id FROM orders WHERE user_id = $1 AND idempotency_key = $2',
        [userId, cleanIdem]
      );
      if (existingRes.rowCount > 0) {
        const order = await fetchHydratedOrder(pool, existingRes.rows[0].order_id, {
          includeUnitCost: false,
        });
        return { order, idempotentReplay: true };
      }
    }
    throw err;
  }
}

export async function getPendingOrderCapacity(userId) {
  const {
    rows: [capacity],
  } = await pool.query(
    `SELECT pending_order_count AS "pendingOrderCount", pending_order_limit AS "pendingOrderLimit"
     FROM public.fn_pending_order_capacity($1)`,
    [userId]
  );
  return capacity;
}

export async function listCustomerOrders(userId, { status, page, limit, offset }) {
  const conditions = ['o.user_id = $1'];
  const params = [userId];
  let idx = 2;

  if (status) {
    conditions.push(`o.status = $${idx++}`);
    params.push(status);
  }
  const where = `WHERE ${conditions.join(' AND ')}`;

  const [countRes, dataRes] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int AS total FROM orders o ${where}`, params),
    pool.query(
      `SELECT o.order_id, o.order_code, o.status, o.subtotal, o.discount_amount,
              o.shipping_fee, o.shipping_discount, o.exchange_credit_amount, o.total_amount,
              o.delivered_at, o.completed_at, o.created_at,
              p.status AS payment_status,
              (SELECT COUNT(*)::int FROM order_items oi WHERE oi.order_id = o.order_id) AS line_count,
              (SELECT COALESCE(SUM(oi.quantity), 0)::int FROM order_items oi WHERE oi.order_id = o.order_id) AS total_quantity
       FROM orders o
       LEFT JOIN payments p ON p.order_id = o.order_id
       ${where}
       ORDER BY o.order_id DESC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, limit, offset]
    ),
  ]);

  return formatPaginated(dataRes.rows, countRes.rows[0].total, page, limit);
}

export async function getCustomerOrderDetail(userId, orderId) {
  const order = await fetchHydratedOrder(pool, orderId, { includeUnitCost: false });
  if (order.user_id !== userId) {
    throw AppError.forbidden('FORBIDDEN', 'Bạn không có quyền xem đơn hàng này.');
  }
  return order;
}

export async function cancelCustomerOrder(userId, orderId, { reason }) {
  await withTransaction(
    async (client) => {
      const check = await client.query('SELECT user_id FROM orders WHERE order_id = $1', [orderId]);
      if (check.rowCount === 0) {
        throw AppError.notFound('ORDER_NOT_FOUND', 'Đơn hàng không tồn tại.');
      }
      if (check.rows[0].user_id !== userId) {
        throw AppError.forbidden('FORBIDDEN', 'Bạn không có quyền hủy đơn hàng này.');
      }
      await client.query('CALL sp_cancel_order($1, $2, $3, true)', [
        orderId,
        userId,
        reason || 'Khách hàng tự hủy đơn',
      ]);
    },
    { actorId: userId, reason: reason || 'Khách hàng tự hủy đơn' }
  );
  return getCustomerOrderDetail(userId, orderId);
}

// ======================= ADMIN / STAFF ORDERS (T14) =======================

export async function listAdminOrders({ status, search, from, to, page, limit, offset }) {
  const conditions = [];
  const params = [];
  let idx = 1;

  if (status) {
    conditions.push(`status = $${idx++}`);
    params.push(status);
  }
  if (search && search.trim()) {
    conditions.push(
      `(order_code ILIKE $${idx} ESCAPE '\\' OR customer_name ILIKE $${idx} ESCAPE '\\' OR customer_email ILIKE $${idx} ESCAPE '\\')`
    );
    params.push(`%${escapeLike(search.trim())}%`);
    idx += 1;
  }
  if (from) {
    conditions.push(`(created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $${idx++}::date`);
    params.push(from);
  }
  if (to) {
    conditions.push(`(created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $${idx++}::date`);
    params.push(to);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRes, dataRes] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int AS total FROM vw_order_details ${where}`, params),
    pool.query(
      `SELECT v.*, v.status IN ('PENDING','CONFIRMED','PACKING') AND EXISTS (
         SELECT 1 FROM data_lifecycle_audit a WHERE a.entity_kind='orders' AND a.entity_id=v.order_id AND a.action='staff_review'
       ) AS "lifecycleReviewRequired" FROM vw_order_details v ${where} ORDER BY order_id DESC LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, limit, offset]
    ),
  ]);

  return formatPaginated(dataRes.rows, countRes.rows[0].total, page, limit);
}

export async function getAdminOrderDetail(orderId, actorRoles = []) {
  const includeUnitCost = actorRoles.includes('ADMIN') || actorRoles.includes('WAREHOUSE_STAFF');
  const order = await fetchHydratedOrder(pool, orderId, { includeUnitCost });
  const review = await pool.query(
    `SELECT reason FROM data_lifecycle_audit WHERE entity_kind='orders' AND entity_id=$1 AND action='staff_review'
      ORDER BY audit_id DESC LIMIT 1`,
    [orderId]
  );
  return {
    ...order,
    lifecycleReviewRequired:
      ['PENDING', 'CONFIRMED', 'PACKING'].includes(order.status) && review.rowCount > 0,
    lifecycleReviewReason: review.rows[0]?.reason || null,
  };
}

export async function updateAdminOrderStatus(orderId, actorId, actorRoles, { status, reason }) {
  if (status === 'DELIVERY_FAILED' && (!reason || !reason.trim())) {
    throw AppError.badRequest('REASON_REQUIRED', 'Vui lòng nhập lý do giao hàng thất bại.');
  }

  await withTransaction(
    async (client) => {
      const ordRes = await client.query(
        'SELECT order_id, status, return_reconciled_at FROM orders WHERE order_id = $1 FOR UPDATE',
        [orderId]
      );
      if (ordRes.rowCount === 0) {
        throw AppError.notFound('ORDER_NOT_FOUND', 'Đơn hàng không tồn tại.');
      }
      if (
        status === 'SHIPPING' &&
        ordRes.rows[0].status === 'DELIVERY_FAILED' &&
        ordRes.rows[0].return_reconciled_at
      ) {
        throw AppError.conflict(
          'ALREADY_RECONCILED',
          'Đơn giao thất bại đã được kho đối soát và hoàn hàng về kho, không thể tiếp tục giao lại.'
        );
      }

      if (status === 'SHIPPING') {
        await client.query(
          `UPDATE orders
           SET status = 'SHIPPING',
               delivery_attempt_count = delivery_attempt_count + 1
           WHERE order_id = $1`,
          [orderId]
        );
      } else if (status === 'DELIVERED') {
        await client.query(
          `UPDATE orders
           SET status = 'DELIVERED',
               delivered_at = COALESCE(delivered_at, NOW())
           WHERE order_id = $1`,
          [orderId]
        );
      } else {
        await client.query('UPDATE orders SET status = $1 WHERE order_id = $2', [status, orderId]);
      }
    },
    { actorId, reason: reason || `Cập nhật trạng thái đơn sang ${status}` }
  );

  return getAdminOrderDetail(orderId, actorRoles);
}

export async function issueStockForOrder(orderId, actorId, actorRoles, { note = null } = {}) {
  await withTransaction(
    async (client) => {
      const ordRes = await client.query(
        'SELECT order_id, order_code, status FROM orders WHERE order_id = $1 FOR UPDATE',
        [orderId]
      );
      if (ordRes.rowCount === 0) {
        throw AppError.notFound('ORDER_NOT_FOUND', 'Đơn hàng không tồn tại.');
      }
      const order = ordRes.rows[0];
      if (order.status !== 'PACKING') {
        throw AppError.conflict(
          'INVALID_STATUS_TRANSITION',
          'Chỉ được xuất kho cho đơn hàng đang ở trạng thái PACKING.'
        );
      }

      const issuedCheck = await client.query(
        "SELECT 1 FROM stock_issues WHERE order_id = $1 AND status = 'POSTED'",
        [orderId]
      );
      if (issuedCheck.rowCount > 0) {
        throw AppError.conflict('ORDER_ALREADY_ISSUED', 'Đơn hàng này đã được xuất kho trước đó.');
      }

      const itemsRes = await client.query(
        `SELECT order_item_id, variant_id, quantity
         FROM order_items
         WHERE order_id = $1
         ORDER BY variant_id ASC, order_item_id ASC`,
        [orderId]
      );
      if (itemsRes.rowCount === 0) {
        throw AppError.badRequest(
          'EMPTY_ORDER',
          'Đơn hàng không có chi tiết sản phẩm để xuất kho.'
        );
      }

      const { result: issRes } = await insertWithDocCodeRetry(client, {
        constraintName: DOC_CODE_CONSTRAINTS.STOCK_ISSUE,
        generateCode: () => generateIssueCode(),
        insertFn: (issueCode) =>
          client.query(
            `INSERT INTO stock_issues (order_id, created_by, issue_code, issue_type, status, reason)
             VALUES ($1, $2, $3, 'ORDER_FULFILLMENT', 'DRAFT', $4)
             RETURNING issue_id`,
            [orderId, actorId, issueCode, note || `Xuất kho thực hiện đơn ${order.order_code}`]
          ),
      });
      const issueId = issRes.rows[0].issue_id;

      for (const it of itemsRes.rows) {
        await client.query(
          `INSERT INTO stock_issue_items (issue_id, variant_id, order_item_id, quantity, unit_cost)
           VALUES ($1, $2, $3, $4, 0.0000)`,
          [issueId, it.variant_id, it.order_item_id, it.quantity]
        );
      }

      await client.query('CALL sp_issue_stock($1, $2)', [issueId, actorId]);
    },
    { actorId }
  );

  return getAdminOrderDetail(orderId, actorRoles);
}

export async function confirmCodPayment(orderId, actorId, actorRoles) {
  await withTransaction(
    async (client) => {
      await client.query('CALL sp_confirm_delivery($1, $2)', [orderId, actorId]);
    },
    { actorId, reason: 'Xác nhận đã thu tiền COD và hoàn thành đơn' }
  );
  return getAdminOrderDetail(orderId, actorRoles);
}

export async function reconcileFailedDeliveryReturn(
  orderId,
  actorId,
  actorRoles,
  { items = undefined, note = null } = {}
) {
  await withTransaction(
    async (client) => {
      let spItemsJson = null;

      if (items !== undefined && items !== null) {
        if (!Array.isArray(items) || items.length === 0) {
          throw AppError.badRequest(
            'INVALID_RECONCILE_ITEMS',
            'Danh sách đối soát hàng hoàn không được để trống; hãy khai báo đủ từng dòng sản phẩm kèm số lượng nhập lại và số lượng hư hại.'
          );
        }

        const oiRes = await client.query(
          `SELECT order_item_id, variant_id, quantity
           FROM order_items
           WHERE order_id = $1
           ORDER BY variant_id ASC, order_item_id ASC`,
          [orderId]
        );
        if (oiRes.rowCount === 0) {
          throw AppError.notFound(
            'ORDER_NOT_FOUND',
            'Đơn hàng không tồn tại hoặc không có chi tiết sản phẩm.'
          );
        }
        const oiMap = new Map(oiRes.rows.map((r) => [r.order_item_id, r]));

        if (items.length !== oiRes.rowCount) {
          throw AppError.badRequest(
            'INVALID_RECONCILE_ITEMS',
            'Cần khai báo đối soát cho toàn bộ dòng sản phẩm của đơn hàng.'
          );
        }

        const seenOrderItemIds = new Set();
        const normalized = [];
        for (const it of items) {
          if (seenOrderItemIds.has(it.orderItemId)) {
            throw AppError.badRequest(
              'DUPLICATE_ORDER_ITEM',
              'Danh sách đối soát chứa dòng sản phẩm bị trùng lặp.'
            );
          }
          seenOrderItemIds.add(it.orderItemId);
          const oi = oiMap.get(it.orderItemId);
          if (!oi) {
            throw AppError.badRequest(
              'INVALID_ORDER_ITEM',
              'Dòng sản phẩm không thuộc đơn hàng này.'
            );
          }
          const damagedQty =
            it.damagedQty !== undefined ? it.damagedQty : oi.quantity - it.restockQty;
          if (it.restockQty < 0 || damagedQty < 0 || it.restockQty + damagedQty !== oi.quantity) {
            throw AppError.badRequest(
              'INVALID_RESTOCK_QTY',
              'Số lượng nhập lại kho cộng số lượng hư hại phải bằng đúng số lượng đã xuất của từng dòng.'
            );
          }
          normalized.push({
            order_item_id: it.orderItemId,
            restock_qty: it.restockQty,
            damaged_qty: damagedQty,
          });
        }
        spItemsJson = JSON.stringify(normalized);
      }

      // H-05 & H-12: Delegate inventory restock & audit ledger entirely to sp_reconcile_failed_delivery
      await client.query('CALL sp_reconcile_failed_delivery($1, $2, $3::jsonb, $4)', [
        orderId,
        actorId,
        spItemsJson,
        note || null,
      ]);
    },
    { actorId }
  );

  return getAdminOrderDetail(orderId, actorRoles);
}

export async function cancelAdminOrder(orderId, actorId, actorRoles, { reason }) {
  if (!reason || !reason.trim()) {
    throw AppError.badRequest('REASON_REQUIRED', 'Vui lòng nhập lý do hủy đơn hàng.');
  }
  await withTransaction(
    async (client) => {
      await client.query('CALL sp_cancel_order($1, $2, $3, false)', [
        orderId,
        actorId,
        reason.trim(),
      ]);
    },
    { actorId, reason: reason.trim() }
  );
  return getAdminOrderDetail(orderId, actorRoles);
}

import Decimal from 'decimal.js';
import { pool, withTransaction } from '../../config/db.js';
import { AppError } from '../../utils/errors.js';
import { calculateCartPricing } from './pricing.service.js';

function formatVndLabel(value) {
  const num = Math.round(Number(value || 0));
  return `${num.toLocaleString('vi-VN')} ₫`;
}

// ==================== WISHLISTS ====================
export async function listWishlist(userId) {
  const res = await pool.query(
    `SELECT w.product_id, w.created_at, p.name, p.slug, p.gender, p.catalog_price_basis, b.name AS brand_name,
            (SELECT MIN(pv.selling_price) FROM product_variants pv WHERE pv.product_id = p.product_id AND pv.status = 'ACTIVE') AS min_price,
            (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.product_id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1) AS primary_image_url
     FROM wishlists w
     JOIN products p ON p.product_id = w.product_id
     JOIN categories c ON c.category_id = p.category_id
     JOIN brands b ON b.brand_id = p.brand_id
     WHERE w.user_id = $1 AND p.status = 'ACTIVE' AND c.status = 'ACTIVE' AND b.status = 'ACTIVE'
     ORDER BY w.created_at DESC`,
    [userId]
  );
  return res.rows.map((r) => ({
    productId: r.product_id,
    name: r.name,
    slug: r.slug,
    gender: r.gender,
    brandName: r.brand_name,
    minPrice: r.min_price,
    ...(r.catalog_price_basis && { priceBasis: r.catalog_price_basis }),
    primaryImageUrl: r.primary_image_url,
    createdAt: r.created_at,
  }));
}

export async function addWishlist(userId, productId) {
  const pRes = await pool.query(
    `SELECT 1
     FROM products p
     JOIN categories c ON c.category_id = p.category_id
     JOIN brands b ON b.brand_id = p.brand_id
     WHERE p.product_id = $1 AND p.status = 'ACTIVE' AND c.status = 'ACTIVE' AND b.status = 'ACTIVE'`,
    [productId]
  );
  if (pRes.rowCount === 0) throw AppError.notFound('PRODUCT_NOT_FOUND', 'Sản phẩm không tồn tại.');
  await pool.query(
    `INSERT INTO wishlists (user_id, product_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [userId, productId]
  );
  return { productId };
}

export async function removeWishlist(userId, productId) {
  await pool.query('DELETE FROM wishlists WHERE user_id = $1 AND product_id = $2', [userId, productId]);
}

// ==================== ACTIVE CART ====================
async function lockActiveCart(client, userId) {
  const { rows: [cart] } = await client.query(
    "SELECT cart_id FROM carts WHERE user_id = $1 AND status = 'ACTIVE' FOR UPDATE",
    [userId]
  );
  return cart?.cart_id;
}

async function ensureActiveCartId(client, userId) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const cartId = await lockActiveCart(client, userId);
    if (cartId) return cartId;
    const ins = await client.query(
      `INSERT INTO carts (user_id, status) VALUES ($1, 'ACTIVE')
       ON CONFLICT (user_id) WHERE status = 'ACTIVE' DO NOTHING
       RETURNING cart_id`,
      [userId]
    );
    if (ins.rowCount > 0) return ins.rows[0].cart_id;
  }
  throw AppError.conflict('CART_CONCURRENT_UPDATE', 'Giỏ hàng đang được cập nhật đồng thời. Vui lòng thử lại.');
}

export async function getCart(userId) {
  const res = await pool.query(
    `WITH lines AS (
      SELECT ci.cart_item_id, ci.variant_id, ci.quantity,
            pv.sku, pv.selling_price, pv.status AS variant_status,
            p.product_id, p.name AS product_name, p.slug, p.status AS product_status, p.catalog_price_basis,
            cat.status AS category_status, b.status AS brand_status,
            co.name AS color_name, sz.size_code,
            coalesce(inv.quantity_available, 0) AS quantity_available,
            (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.product_id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1) AS image_url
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
    )
    SELECT policy.sku_limit, policy.order_value_limit, lines.*
    FROM (
      SELECT public.fn_cart_sku_limit($1) AS sku_limit,
             public.fn_cart_value_limit($1) AS order_value_limit
    ) policy
    LEFT JOIN lines ON true
    ORDER BY lines.cart_item_id ASC`,
    [userId]
  );
  const items = res.rows.filter((r) => r.cart_item_id !== null);
  const skuLimit = res.rows[0].sku_limit;
  const orderValueLimit = res.rows[0].order_value_limit;
  const totalItems = items.reduce((sum, r) => sum + Number(r.quantity || 0), 0);
  const cartValueDec = items.reduce(
    (sum, r) => sum.plus(new Decimal(r.selling_price || 0).mul(r.quantity || 0)),
    new Decimal(0)
  );
  const orderValueLimitDec = orderValueLimit != null ? new Decimal(orderValueLimit) : null;
  const remainingValueDec = orderValueLimitDec
    ? Decimal.max(0, orderValueLimitDec.minus(cartValueDec))
    : null;
  return {
    skuCount: items.length,
    totalItems,
    skuLimit,
    itemLimit: skuLimit,
    remainingCapacity: skuLimit != null ? Math.max(0, skuLimit - totalItems) : null,
    cartValue: cartValueDec.toFixed(2),
    orderValueLimit,
    remainingValue: remainingValueDec ? remainingValueDec.toFixed(2) : null,
    atSkuLimit: skuLimit != null && (totalItems >= skuLimit || items.length >= skuLimit),
    overSkuLimit: skuLimit != null && (totalItems > skuLimit || items.length > skuLimit),
    atValueLimit: orderValueLimitDec != null && cartValueDec.gte(orderValueLimitDec),
    overValueLimit: orderValueLimitDec != null && cartValueDec.gt(orderValueLimitDec),
    items: items.map((r) => ({
      cartItemId: r.cart_item_id,
      variantId: r.variant_id,
      productId: r.product_id,
      productName: r.product_name,
      slug: r.slug,
      sku: r.sku,
      colorName: r.color_name,
      sizeCode: r.size_code,
      sellingPrice: r.selling_price,
      ...(r.catalog_price_basis && { priceBasis: r.catalog_price_basis }),
      quantity: r.quantity,
      availableQuantity: r.quantity_available,
      imageUrl: r.image_url,
      isActive:
        r.product_status === 'ACTIVE' &&
        r.variant_status === 'ACTIVE' &&
        r.category_status === 'ACTIVE' &&
        r.brand_status === 'ACTIVE',
    })),
  };
}

export async function addCartItem(userId, { variantId, quantity }) {
  await withTransaction(async (client) => {
    const vRes = await client.query(
      `SELECT pv.variant_id, pv.selling_price, pv.status AS v_status, p.status AS p_status,
              cat.status AS c_status, b.status AS b_status, inv.quantity_available
       FROM product_variants pv
       JOIN products p ON p.product_id = pv.product_id
       JOIN categories cat ON cat.category_id = p.category_id
       JOIN brands b ON b.brand_id = p.brand_id
       JOIN inventory inv ON inv.variant_id = pv.variant_id
       WHERE pv.variant_id = $1`,
      [variantId]
    );
    const v = vRes.rows[0];
    if (
      !v ||
      v.v_status !== 'ACTIVE' ||
      v.p_status !== 'ACTIVE' ||
      v.c_status !== 'ACTIVE' ||
      v.b_status !== 'ACTIVE'
    ) {
      throw AppError.notFound('VARIANT_NOT_AVAILABLE', 'Biến thể sản phẩm không tồn tại hoặc đã ngừng bán.');
    }

    const cartId = await ensureActiveCartId(client, userId);
    const limitRes = await client.query(
      `SELECT public.fn_cart_sku_limit($1) AS sku_limit,
              public.fn_cart_value_limit($1) AS order_value_limit,
              COUNT(*)::int AS sku_count,
              COALESCE(SUM(ci.quantity), 0)::int AS total_qty,
              COALESCE(SUM(ci.quantity * pv.selling_price), 0)::numeric(14,2) AS cart_value
       FROM cart_items ci
       JOIN product_variants pv ON pv.variant_id = ci.variant_id
       WHERE ci.cart_id = $2`,
      [userId, cartId]
    );
    const {
      sku_limit: skuLimit,
      order_value_limit: orderValueLimit,
      sku_count: skuCount,
      total_qty: totalQty,
      cart_value: cartValue,
    } = limitRes.rows[0];
    const existing = await client.query(
      'SELECT cart_item_id, quantity FROM cart_items WHERE cart_id = $1 AND variant_id = $2 FOR UPDATE',
      [cartId, variantId]
    );
    const newSkuCount = existing.rowCount > 0 ? skuCount : skuCount + 1;
    const newTotalQty = totalQty + quantity;
    if (
      skuLimit == null ||
      skuCount >= skuLimit ||
      totalQty >= skuLimit ||
      newSkuCount > skuLimit ||
      newTotalQty > skuLimit
    ) {
      throw AppError.conflict(
        'CART_SKU_LIMIT_REACHED',
        `Ngừng thêm sản phẩm: Giỏ hàng đã đạt hoặc vượt giới hạn tối đa ${skuLimit} sản phẩm của hạng thành viên hiện tại. Vui lòng giảm số lượng hoặc xóa bớt sản phẩm trong giỏ.`,
        { totalItems: totalQty, skuCount, skuLimit, remainingCapacity: Math.max(0, (skuLimit || 0) - totalQty) }
      );
    }

    const cartValueDec = new Decimal(cartValue || 0);
    const valueLimitDec = orderValueLimit != null ? new Decimal(orderValueLimit) : null;
    const nextCartValueDec = cartValueDec.plus(new Decimal(v.selling_price).mul(quantity));
    if (!valueLimitDec || cartValueDec.gte(valueLimitDec) || nextCartValueDec.gt(valueLimitDec)) {
      const remainingValueDec = valueLimitDec ? Decimal.max(0, valueLimitDec.minus(cartValueDec)) : new Decimal(0);
      const alreadyAtLimit = valueLimitDec && cartValueDec.gte(valueLimitDec);
      throw AppError.conflict(
        'CART_VALUE_LIMIT_REACHED',
        alreadyAtLimit
          ? `Ngừng thêm sản phẩm: Giá trị giỏ hàng (${formatVndLabel(cartValueDec)}) đã đạt giới hạn tối đa ${formatVndLabel(valueLimitDec)} của hạng thành viên hiện tại. Vui lòng giảm số lượng hoặc xóa bớt sản phẩm trong giỏ.`
          : `Ngừng thêm sản phẩm: Thêm sản phẩm này sẽ nâng giá trị giỏ hàng lên ${formatVndLabel(nextCartValueDec)}, vượt giới hạn tối đa ${formatVndLabel(valueLimitDec)} của hạng thành viên hiện tại (hạn mức còn lại: ${formatVndLabel(remainingValueDec)}).`,
        {
          cartValue: cartValueDec.toFixed(2),
          nextCartValue: nextCartValueDec.toFixed(2),
          orderValueLimit: valueLimitDec ? valueLimitDec.toFixed(2) : '0.00',
          remainingValue: remainingValueDec.toFixed(2),
        }
      );
    }

    const newQty = (existing.rows[0]?.quantity || 0) + quantity;
    if (newQty > v.quantity_available) {
      throw AppError.conflict(
        'INSUFFICIENT_STOCK',
        `Số lượng yêu cầu (${newQty}) vượt quá tồn khả dụng (${v.quantity_available}).`
      );
    }

    if (existing.rowCount > 0) {
      await client.query('UPDATE cart_items SET quantity = $1 WHERE cart_item_id = $2', [
        newQty,
        existing.rows[0].cart_item_id,
      ]);
    } else {
      await client.query('INSERT INTO cart_items (cart_id, variant_id, quantity) VALUES ($1, $2, $3)', [
        cartId,
        variantId,
        newQty,
      ]);
    }
  });
  return getCart(userId);
}

export async function updateCartItem(userId, cartItemId, { quantity }) {
  await withTransaction(async (client) => {
    await lockActiveCart(client, userId);
    const ownerCheck = await client.query(
      `SELECT c.user_id, c.status AS cart_status
       FROM cart_items ci
       JOIN carts c ON c.cart_id = ci.cart_id
       WHERE ci.cart_item_id = $1`,
      [cartItemId]
    );
    if (ownerCheck.rowCount === 0 || ownerCheck.rows[0].cart_status !== 'ACTIVE') {
      throw AppError.notFound('CART_ITEM_NOT_FOUND', 'Dòng giỏ hàng không tồn tại.');
    }
    if (ownerCheck.rows[0].user_id !== userId) throw AppError.forbidden();

    const ciRes = await client.query(
      `SELECT ci.quantity, c.user_id, c.status AS cart_status,
              pv.selling_price, pv.status AS v_status, p.status AS p_status, cat.status AS c_status, b.status AS b_status,
              coalesce(inv.quantity_available, 0) AS quantity_available
       FROM cart_items ci
       JOIN carts c ON c.cart_id = ci.cart_id
       JOIN product_variants pv ON pv.variant_id = ci.variant_id
       JOIN products p ON p.product_id = pv.product_id
       JOIN categories cat ON cat.category_id = p.category_id
       JOIN brands b ON b.brand_id = p.brand_id
       LEFT JOIN inventory inv ON inv.variant_id = ci.variant_id
       WHERE ci.cart_item_id = $1 AND c.user_id = $2 FOR UPDATE OF ci`,
      [cartItemId, userId]
    );
    if (ciRes.rowCount === 0 || ciRes.rows[0].cart_status !== 'ACTIVE') {
      throw AppError.notFound('CART_ITEM_NOT_FOUND', 'Dòng giỏ hàng không tồn tại.');
    }
    const row = ciRes.rows[0];
    if (quantity === row.quantity) return;
    if (quantity > row.quantity) {
      const limRes = await client.query(
        `SELECT public.fn_cart_sku_limit($1) AS sku_limit,
                public.fn_cart_value_limit($1) AS order_value_limit,
                COUNT(*)::int AS sku_count,
                COALESCE(SUM(ci.quantity), 0)::int AS total_qty,
                COALESCE(SUM(ci.quantity * pv.selling_price), 0)::numeric(14,2) AS cart_value
         FROM cart_items ci
         JOIN product_variants pv ON pv.variant_id = ci.variant_id
         WHERE ci.cart_id = (SELECT cart_id FROM cart_items WHERE cart_item_id = $2)`,
        [userId, cartItemId]
      );
      const {
        sku_limit: skuLimit,
        order_value_limit: orderValueLimit,
        sku_count: skuCount,
        total_qty: totalQty,
        cart_value: cartValue,
      } = limRes.rows[0];
      const nextTotalQty = totalQty - row.quantity + quantity;
      if (skuLimit == null || skuCount >= skuLimit || totalQty >= skuLimit || nextTotalQty > skuLimit) {
        throw AppError.conflict(
          'CART_SKU_LIMIT_REACHED',
          `Ngừng thêm sản phẩm: Giỏ hàng đã đạt hoặc vượt giới hạn tối đa ${skuLimit} sản phẩm của hạng thành viên hiện tại. Vui lòng giảm số lượng hoặc xóa bớt sản phẩm trong giỏ.`,
          { totalItems: totalQty, skuCount, skuLimit, remainingCapacity: Math.max(0, (skuLimit || 0) - totalQty) }
        );
      }
      const cartValueDec = new Decimal(cartValue || 0);
      const valueLimitDec = orderValueLimit != null ? new Decimal(orderValueLimit) : null;
      const deltaQty = quantity - row.quantity;
      const nextCartValueDec = cartValueDec.plus(new Decimal(row.selling_price).mul(deltaQty));
      if (!valueLimitDec || cartValueDec.gte(valueLimitDec) || nextCartValueDec.gt(valueLimitDec)) {
        const remainingValueDec = valueLimitDec ? Decimal.max(0, valueLimitDec.minus(cartValueDec)) : new Decimal(0);
        const alreadyAtLimit = valueLimitDec && cartValueDec.gte(valueLimitDec);
        throw AppError.conflict(
          'CART_VALUE_LIMIT_REACHED',
          alreadyAtLimit
            ? `Ngừng thêm sản phẩm: Giá trị giỏ hàng (${formatVndLabel(cartValueDec)}) đã đạt giới hạn tối đa ${formatVndLabel(valueLimitDec)} của hạng thành viên hiện tại. Vui lòng giảm số lượng hoặc xóa bớt sản phẩm trong giỏ.`
            : `Ngừng thêm sản phẩm: Tăng số lượng sẽ nâng giá trị giỏ hàng lên ${formatVndLabel(nextCartValueDec)}, vượt giới hạn tối đa ${formatVndLabel(valueLimitDec)} của hạng thành viên hiện tại (hạn mức còn lại: ${formatVndLabel(remainingValueDec)}).`,
          {
            cartValue: cartValueDec.toFixed(2),
            nextCartValue: nextCartValueDec.toFixed(2),
            orderValueLimit: valueLimitDec ? valueLimitDec.toFixed(2) : '0.00',
            remainingValue: remainingValueDec.toFixed(2),
          }
        );
      }
      if (
        row.v_status !== 'ACTIVE' ||
        row.p_status !== 'ACTIVE' ||
        row.c_status !== 'ACTIVE' ||
        row.b_status !== 'ACTIVE'
      ) {
        throw AppError.conflict('PRODUCT_INACTIVE', 'Sản phẩm trong giỏ hàng hiện đã ngừng kinh doanh.');
      }
      if (quantity > row.quantity_available) {
        throw AppError.conflict(
          'INSUFFICIENT_STOCK',
          `Chỉ còn ${row.quantity_available} sản phẩm khả dụng.`
        );
      }
    }
    await client.query('UPDATE cart_items SET quantity = $1 WHERE cart_item_id = $2', [quantity, cartItemId]);
  });
  return getCart(userId);
}

export async function deleteCartItem(userId, cartItemId) {
  await withTransaction(async (client) => {
    const cartId = await lockActiveCart(client, userId);
    const res = await client.query('DELETE FROM cart_items WHERE cart_id = $1 AND cart_item_id = $2', [cartId, cartItemId]);
    if (res.rowCount === 0) throw AppError.notFound('CART_ITEM_NOT_FOUND', 'Không tìm thấy sản phẩm trong giỏ.');
  });
}

export async function clearCart(userId) {
  await withTransaction(async (client) => {
    const cartId = await lockActiveCart(client, userId);
    if (cartId) {
      await client.query('DELETE FROM cart_items WHERE cart_id = $1', [cartId]);
    }
  });
}

// ==================== CHECKOUT PREVIEW (READ-ONLY) ====================
export async function previewCheckout(userId, { addressId = null, voucherCode = null }) {
  if (addressId) {
    const addrRes = await pool.query(
      'SELECT address_id FROM addresses WHERE address_id = $1 AND user_id = $2',
      [addressId, userId]
    );
    if (addrRes.rowCount === 0) {
      throw AppError.notFound('ADDRESS_NOT_FOUND', 'Địa chỉ giao hàng không tồn tại.');
    }
  }
  const result = await calculateCartPricing(pool, { userId, voucherCode });
  const publicPreview = { ...result };
  delete publicPreview._meta;
  return publicPreview;
}

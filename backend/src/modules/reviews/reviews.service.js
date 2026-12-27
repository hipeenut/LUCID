import { pool } from '../../config/db.js';
import { AppError } from '../../utils/errors.js';
import { formatPaginated } from '../../utils/pagination.js';

export async function createReview(userId, { orderItemId, rating, content = null }) {
  const oiRes = await pool.query(
    `SELECT oi.order_item_id, pv.product_id, o.user_id
     FROM order_items oi
     JOIN orders o ON o.order_id = oi.order_id
     JOIN product_variants pv ON pv.variant_id = oi.variant_id
     WHERE oi.order_item_id = $1`,
    [orderItemId]
  );

  if (oiRes.rowCount === 0) {
    throw AppError.notFound(
      'ORDER_ITEM_NOT_FOUND',
      'Không tìm thấy chi tiết đơn hàng cần đánh giá.'
    );
  }
  if (oiRes.rows[0].user_id !== userId) {
    throw AppError.forbidden('FORBIDDEN', 'Bạn không có quyền đánh giá đơn hàng của người khác.');
  }

  // Trigger trg_validate_review & UNIQUE(order_item_id) tiếp tục bảo vệ ở tầng DB
  const res = await pool.query(
    `INSERT INTO reviews (order_item_id, product_id, user_id, rating, content, status)
     VALUES ($1, $2, $3, $4, $5, 'VISIBLE')
     RETURNING review_id, order_item_id, product_id, user_id, rating, content, status, created_at, updated_at`,
    [orderItemId, oiRes.rows[0].product_id, userId, rating, content]
  );
  return res.rows[0];
}

export async function updateReview(userId, reviewId, { rating, content }) {
  const existing = await pool.query(
    'SELECT review_id, user_id, status FROM reviews WHERE review_id = $1',
    [reviewId]
  );
  if (existing.rowCount === 0) {
    throw AppError.notFound('REVIEW_NOT_FOUND', 'Đánh giá không tồn tại.');
  }
  if (existing.rows[0].user_id !== userId) {
    throw AppError.forbidden('FORBIDDEN', 'Bạn chỉ có thể chỉnh sửa đánh giá của chính mình.');
  }
  if (existing.rows[0].status !== 'VISIBLE') {
    throw AppError.conflict(
      'REVIEW_HIDDEN',
      'Đánh giá đã bị ẩn bởi quản trị viên nên không thể chỉnh sửa.'
    );
  }

  const hasContent = content !== undefined;
  const normalizedContent = hasContent ? (content && content.trim() ? content.trim() : null) : null;

  const res = await pool.query(
    `UPDATE reviews
     SET rating = COALESCE($1, rating),
         content = CASE WHEN $2::boolean THEN $3 ELSE content END
     WHERE review_id = $4 AND user_id = $5 AND status = 'VISIBLE'
     RETURNING review_id, order_item_id, product_id, user_id, rating, content, status, created_at, updated_at`,
    [rating ?? null, hasContent, normalizedContent, reviewId, userId]
  );
  if (res.rowCount === 0) {
    throw AppError.conflict(
      'REVIEW_HIDDEN',
      'Đánh giá đã bị ẩn bởi quản trị viên nên không thể chỉnh sửa.'
    );
  }
  return res.rows[0];
}

export async function listMyReviews(userId) {
  const [reviewsRes, pendingRes] = await Promise.all([
    pool.query(
      `SELECT r.review_id, r.order_item_id, r.product_id,
              COALESCE(p.name, oi.product_name_snapshot, 'Sản phẩm đã xóa') AS product_name,
              p.slug AS product_slug,
              oi.sku_snapshot, oi.color_name_snapshot, oi.size_code_snapshot,
              r.rating, r.content, r.status, r.created_at, r.updated_at
       FROM reviews r
       LEFT JOIN products p ON p.product_id = r.product_id
       JOIN order_items oi ON oi.order_item_id = r.order_item_id
       WHERE r.user_id = $1
       ORDER BY r.review_id DESC
       LIMIT 200`,
      [userId]
    ),
    pool.query(
      `SELECT oi.order_item_id, o.order_id, o.order_code, o.delivered_at,
              pv.product_id, oi.product_name_snapshot, oi.sku_snapshot,
              oi.color_name_snapshot, oi.size_code_snapshot
       FROM order_items oi
       JOIN orders o ON o.order_id = oi.order_id
       JOIN product_variants pv ON pv.variant_id = oi.variant_id
       LEFT JOIN reviews r ON r.order_item_id = oi.order_item_id
       WHERE o.user_id = $1
         AND o.status IN ('DELIVERED', 'COMPLETED')
         AND oi.is_gift = FALSE
         AND r.review_id IS NULL
       ORDER BY o.delivered_at DESC, oi.order_item_id DESC
       LIMIT 200`,
      [userId]
    ),
  ]);

  return { reviews: reviewsRes.rows, pendingItems: pendingRes.rows };
}

export async function listAdminReviews({ status, rating, productId, page, limit, offset }) {
  const conditions = [];
  const params = [];
  let idx = 1;

  if (status) {
    conditions.push(`r.status = $${idx++}`);
    params.push(status);
  }
  if (rating) {
    conditions.push(`r.rating = $${idx++}`);
    params.push(Number(rating));
  }
  if (productId) {
    conditions.push(`r.product_id = $${idx++}`);
    params.push(productId);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRes, dataRes] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int AS total FROM reviews r ${where}`, params),
    pool.query(
      `SELECT r.review_id, r.order_item_id, r.product_id,
              COALESCE(p.name, oi.product_name_snapshot, 'Sản phẩm đã xóa') AS product_name,
              r.user_id, u.full_name AS author_name, u.email AS author_email,
              r.rating, r.content, r.status, r.hidden_reason, r.moderated_by, r.created_at, r.updated_at
       FROM reviews r
       LEFT JOIN products p ON p.product_id = r.product_id
       JOIN order_items oi ON oi.order_item_id = r.order_item_id
       JOIN users u ON u.user_id = r.user_id
       ${where}
       ORDER BY r.review_id DESC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, limit, offset]
    ),
  ]);

  return formatPaginated(dataRes.rows, countRes.rows[0].total, page, limit);
}

export async function moderateReview(reviewId, actorId, { status, hiddenReason = null }) {
  const res = await pool.query(
    `UPDATE reviews
     SET status = $1::varchar,
         hidden_reason = CASE WHEN $1::varchar = 'HIDDEN' THEN $2::text ELSE NULL END,
         moderated_by = $3
     WHERE review_id = $4
     RETURNING review_id, order_item_id, product_id, user_id, rating, content, status, hidden_reason, moderated_by, updated_at`,
    [status, hiddenReason, actorId, reviewId]
  );
  if (res.rowCount === 0) {
    throw AppError.notFound('REVIEW_NOT_FOUND', 'Đánh giá không tồn tại.');
  }
  return res.rows[0];
}

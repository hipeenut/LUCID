export class AppError extends Error {
  constructor(statusCode, code, message, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    if (details) this.details = details;
  }

  static badRequest(code, message, details) {
    return new AppError(400, code, message, details);
  }
  static unauthorized(code = 'UNAUTHORIZED', message = 'Vui lòng đăng nhập để tiếp tục.') {
    return new AppError(401, code, message);
  }
  static forbidden(code = 'FORBIDDEN', message = 'Bạn không có quyền thực hiện thao tác này.') {
    return new AppError(403, code, message);
  }
  static notFound(code = 'NOT_FOUND', message = 'Không tìm thấy dữ liệu yêu cầu.') {
    return new AppError(404, code, message);
  }
  static conflict(code, message, details) {
    return new AppError(409, code, message, details);
  }
  static unprocessable(code, message, details) {
    return new AppError(422, code, message, details);
  }
}

const CUSTOM_PG_CODE_STATUS = {
  // 404 Not Found
  ORDER_NOT_FOUND: 404,
  ORDER_ITEM_NOT_FOUND: 404,
  RECEIPT_NOT_FOUND: 404,
  ISSUE_NOT_FOUND: 404,
  STOCK_CHECK_NOT_FOUND: 404,
  RETURN_NOT_FOUND: 404,
  INVENTORY_NOT_FOUND: 404,
  PAYMENT_NOT_FOUND: 404,
  // 403 Forbidden
  FORBIDDEN: 403,
  DIRECT_INVENTORY_MUTATION_FORBIDDEN: 403,
  // 400 Bad Request
  INVALID_RETURN_ITEM: 400,
  INVALID_REFUND_AMOUNT: 400,
  INVALID_RECONCILE_ITEMS: 400,
  INVALID_MEMBERSHIP_POLICY: 400,
  RECOMMENDED_PRODUCT_INACTIVE: 400,
  HERO_BANNER_LANDSCAPE_REQUIRED: 400,
  EMPTY_RECEIPT: 400,
  EMPTY_ISSUE: 400,
  EMPTY_STOCK_CHECK: 400,
  EMPTY_ORDER: 400,
  EMPTY_RETURN: 400,
  UNINSPECTED_RETURN_ITEMS: 400,
  ISSUE_ITEMS_MISMATCH_ORDER: 400,
  // 422 Unprocessable Entity
  RETURN_WINDOW_EXPIRED: 422,
  REVIEW_NOT_ELIGIBLE: 422,
  GIFT_ITEM_NOT_REVIEWABLE: 422,
  // 409 Conflict
  INSUFFICIENT_STOCK: 409,
  INSUFFICIENT_AVAILABLE_STOCK: 409,
  GIFT_OUT_OF_STOCK: 409,
  PRODUCT_INACTIVE: 409,
  VOUCHER_LIMIT_EXCEEDED: 409,
  FLASH_SALE_QUOTA_EXCEEDED: 409,
  HERO_BANNERS_LIMIT_REACHED: 409,
  DUPLICATE_ACTIVE_FLASH_SALE: 409,
  ORDER_ALREADY_ISSUED: 409,
  ORDER_ALREADY_CANCELLED: 409,
  ORDER_ALREADY_INITIALIZED: 409,
  ORDER_VALUE_LIMIT_EXCEEDED: 409,
  PENDING_ORDER_LIMIT_EXCEEDED: 409,
  CART_SKU_LIMIT_REACHED: 409,
  CART_SKU_LIMIT_EXCEEDED: 409,
  CART_VALUE_LIMIT_REACHED: 409,
  CART_VALUE_LIMIT_EXCEEDED: 409,
  ORDER_ALREADY_RECONCILED: 409,
  ORDER_CANNOT_BE_CANCELLED: 409,
  REPLACEMENT_ORDER_CANCEL_STAFF_ONLY: 409,
  STOCK_NOT_ISSUED: 409,
  RETURN_NOT_RECONCILED: 409,
  ALREADY_RECONCILED: 409,
  MAX_DELIVERY_ATTEMPTS_EXCEEDED: 409,
  PAYMENT_ALREADY_COLLECTED: 409,
  PAYMENT_NOT_COLLECTED: 409,
  RECEIPT_ALREADY_POSTED: 409,
  RECEIPT_IMMUTABLE: 409,
  ISSUE_ALREADY_POSTED: 409,
  ISSUE_IMMUTABLE: 409,
  STOCK_CHECK_IMMUTABLE: 409,
  STALE_STOCK_COUNT: 409,
  ADJUSTMENT_BELOW_RESERVED: 409,
  INVALID_STATUS_TRANSITION: 409,
  RETURN_QUANTITY_EXCEEDED: 409,
  REFUND_EXCEEDS_PAID_AMOUNT: 409,
  REFUND_EXCEEDS_SHIPPING_FEE: 409,
  ALREADY_REFUNDED: 409,
  REVIEW_ALREADY_EXISTS: 409,
  INVENTORY_INTEGRITY_ERROR: 409,
  FINANCIAL_IDENTITY_IMMUTABLE: 409,
};

export function mapPgError(err) {
  if (!err || !err.code) return null;

  // Custom RAISE EXCEPTION 'CODE::Message' từ Procedures/Triggers LUCID
  if (err.code === 'P0001' && typeof err.message === 'string') {
    const parts = err.message.split('::');
    if (parts.length >= 2) {
      const code = parts[0].trim();
      const message = parts.slice(1).join('::').trim();
      const status = CUSTOM_PG_CODE_STATUS[code] || 409;
      if (code === 'ORDER_VALUE_LIMIT_EXCEEDED' && err.detail) {
        try {
          const { totalAmount, orderValueLimit } = JSON.parse(err.detail);
          return new AppError(status, code, message, { totalAmount, orderValueLimit });
        } catch {
          return new AppError(status, code, message);
        }
      }
      if (code === 'PENDING_ORDER_LIMIT_EXCEEDED' && err.detail) {
        try {
          const { pendingOrderCount, pendingOrderLimit } = JSON.parse(err.detail);
          return new AppError(status, code, message, { pendingOrderCount, pendingOrderLimit });
        } catch {
          return new AppError(status, code, message);
        }
      }
      if (
        (code === 'CART_VALUE_LIMIT_REACHED' || code === 'CART_SKU_LIMIT_REACHED') &&
        err.detail
      ) {
        try {
          return new AppError(status, code, message, JSON.parse(err.detail));
        } catch {
          return new AppError(status, code, message);
        }
      }
      return new AppError(status, code, message);
    }
    return new AppError(409, 'BUSINESS_RULE_VIOLATION', err.message);
  }

  if (err.code === '23505') {
    const constraint = err.constraint || '';
    if (constraint.includes('email')) {
      return AppError.conflict('EMAIL_ALREADY_EXISTS', 'Email đã được đăng ký.');
    }
    if (constraint.includes('sku')) {
      return AppError.conflict('DUPLICATE_SKU', 'Mã SKU đã tồn tại trong hệ thống.');
    }
    if (constraint.includes('product_variants_product_id_color_id_size_id')) {
      return AppError.conflict(
        'DUPLICATE_VARIANT',
        'Biến thể cùng sản phẩm, màu và kích cỡ đã tồn tại.'
      );
    }
    if (constraint.includes('vouchers_code')) {
      return AppError.conflict('DUPLICATE_VOUCHER_CODE', 'Mã voucher đã tồn tại.');
    }
    if (constraint.includes('reviews_order_item_id')) {
      return AppError.conflict('REVIEW_ALREADY_EXISTS', 'Sản phẩm trong đơn này đã được đánh giá.');
    }
    if (constraint.includes('stock_issues_order_posted')) {
      return AppError.conflict('ORDER_ALREADY_ISSUED', 'Đơn hàng này đã được xuất kho trước đó.');
    }
    if (
      constraint.includes('refunds_return') ||
      constraint.includes('refunds_cancelled_replacement')
    ) {
      return AppError.conflict('ALREADY_REFUNDED', 'Yêu cầu trả hàng này đã được hoàn tiền.');
    }
    return AppError.conflict('DUPLICATE_RESOURCE', 'Dữ liệu đã tồn tại (trùng khóa duy nhất).');
  }

  if (err.code === '40P01' || err.code === '40001') {
    return AppError.conflict(
      'CONCURRENT_MODIFICATION',
      'Hệ thống đang xử lý giao dịch đồng thời trên cùng dữ liệu. Vui lòng thử lại.'
    );
  }

  if (err.code === '23503') {
    return AppError.conflict(
      'FOREIGN_KEY_VIOLATION',
      'Dữ liệu tham chiếu không hợp lệ hoặc đang được sử dụng bởi giao dịch khác.'
    );
  }

  if (err.code === '23514') {
    const constraint = err.constraint || '';
    if (constraint.includes('reserved_le_on_hand') || constraint.includes('inventory')) {
      return AppError.conflict(
        'INSUFFICIENT_STOCK',
        'Tồn kho không đủ hoặc vi phạm ràng buộc 0 <= reserved <= on_hand.'
      );
    }
    return AppError.unprocessable('CONSTRAINT_VIOLATION', 'Dữ liệu vi phạm ràng buộc nghiệp vụ.');
  }

  if (err.code === '22001') {
    return AppError.badRequest(
      'VALUE_TOO_LONG',
      'Dữ liệu gửi lên vượt quá độ dài tối đa cho phép.'
    );
  }

  if (
    err.code === '22P02' ||
    err.code === '22007' ||
    err.code === '22008' ||
    err.code === '22003'
  ) {
    return AppError.badRequest('INVALID_INPUT', 'Tham số đầu vào không đúng định dạng hợp lệ.');
  }

  return null;
}

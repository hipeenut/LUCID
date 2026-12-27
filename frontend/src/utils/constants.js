import { formatVnd } from './format.js';

export const STAFF_ROLES = ['ADMIN', 'WAREHOUSE_STAFF', 'ORDER_STAFF', 'PROMOTION_STAFF'];

export const VOUCHER_REASON_LABELS = {
  VOUCHER_NOT_FOUND: 'Mã voucher không tồn tại',
  VOUCHER_INACTIVE: 'Mã voucher đang tạm ngưng',
  VOUCHER_EXPIRED: 'Mã voucher đã hết hạn hoặc chưa đến thời gian áp dụng',
  VOUCHER_LIMIT_EXCEEDED: 'Mã voucher đã hết lượt sử dụng',
  VOUCHER_USER_LIMIT_EXCEEDED: 'Bạn đã dùng hết lượt áp dụng cho mã này',
  VOUCHER_PER_USER_LIMIT_EXCEEDED: 'Bạn đã dùng hết lượt áp dụng cho mã này',
  VOUCHER_MIN_ORDER_NOT_MET: 'Đơn hàng chưa đạt giá trị tối thiểu để áp dụng mã',
};

export function formatVoucherReason(reason) {
  return VOUCHER_REASON_LABELS[reason] || reason || 'Không đủ điều kiện áp dụng';
}

export function formatVoucherBenefit(v) {
  if (!v) return '';
  if (v.discountType === 'PERCENT') {
    const base = `Giảm ${Number(v.discountValue)}%`;
    return v.maxDiscount ? `${base} (tối đa ${formatVnd(v.maxDiscount)})` : base;
  }
  if (v.discountType === 'FREE_SHIP' || v.discountType === 'FREE_SHIPPING') {
    return 'Miễn phí vận chuyển';
  }
  return `Giảm ${formatVnd(v.discountValue)}`;
}

export const RETURN_CONDITION_LABELS = {
  GOOD: 'Đạt yêu cầu (nhập lại kho)',
  DEFECTIVE_STORE: 'Lỗi từ cửa hàng (không nhập lại kho)',
  DAMAGED_BY_CUSTOMER: 'Hư hại từ phía khách (không nhập lại kho)',
};

export const RETURN_CONDITION_ADMIN_LABELS = {
  GOOD: 'Đạt chuẩn (Nhập kho)',
  DEFECTIVE_STORE: 'Lỗi sản phẩm',
  DAMAGED_BY_CUSTOMER: 'Hư hại do khách',
};

export function computeFlashSalePrice(item) {
  const original = Number(item?.sellingPrice ?? item?.selling_price ?? 0);
  const dType = item?.discountType || item?.discount_type || 'PERCENT';
  const dVal = Number(item?.discountValue ?? item?.discount_value ?? item?.discountPercent ?? 0);
  const maxCap = item?.maxDiscount ?? item?.max_discount;
  let discountAmount = dType === 'PERCENT' ? Math.round((original * dVal) / 100) : Math.round(dVal);
  if (maxCap != null) {
    discountAmount = Math.min(discountAmount, Math.round(Number(maxCap)));
  }
  discountAmount = Math.max(0, Math.min(discountAmount, original));
  return {
    original,
    final: Math.max(0, original - discountAmount),
    discountAmount,
    discountLabel: dType === 'PERCENT' ? `-${dVal}%` : `-${formatVnd(dVal)}`,
    isPercent: dType === 'PERCENT',
  };
}

export function isSafeInternalPath(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 255) return false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  return /^\/(?![/\\])/.test(trimmed);
}

export function isSafeExternalUrl(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

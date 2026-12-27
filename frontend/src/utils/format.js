const VND_FORMATTER = new Intl.NumberFormat('vi-VN');
const VND_EXACT_FORMATTER = new Intl.NumberFormat('vi-VN', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatVnd(amount) {
  if (amount == null || amount === '') return '0 ₫';
  const num = Number(amount);
  if (Number.isNaN(num)) return '0 ₫';
  return `${VND_FORMATTER.format(Math.round(num))} ₫`;
}

export function formatVndExact(amount) {
  if (amount == null || amount === '') return '0 ₫';
  const num = Number(amount);
  if (Number.isNaN(num)) return '0 ₫';
  return `${VND_EXACT_FORMATTER.format(num)} ₫`;
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return String(iso);
  }
}

export function formatDate(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return String(iso);
  }
}

export const ORDER_STATUS_META = {
  PENDING: { label: 'Chờ xác nhận', tone: 'amber' },
  CONFIRMED: { label: 'Đã xác nhận', tone: 'blue' },
  PACKING: { label: 'Đang đóng gói', tone: 'indigo' },
  SHIPPING: { label: 'Đang giao hàng', tone: 'sky' },
  DELIVERED: { label: 'Đã giao hàng', tone: 'emerald' },
  COMPLETED: { label: 'Hoàn thành', tone: 'green' },
  DELIVERY_FAILED: { label: 'Giao thất bại', tone: 'orange' },
  CANCELLED: { label: 'Đã hủy', tone: 'red' },
};

export const PAYMENT_STATUS_META = {
  PENDING: { label: 'Chờ thu COD', tone: 'amber' },
  COLLECTED: { label: 'Đã thu COD', tone: 'green' },
  PARTIALLY_REFUNDED: { label: 'Hoàn một phần', tone: 'orange' },
  REFUNDED: { label: 'Đã hoàn tiền', tone: 'neutral' },
  CANCELLED: { label: 'Đã hủy', tone: 'red' },
};

export const RETURN_STATUS_META = {
  REQUESTED: { label: 'Đã gửi yêu cầu', tone: 'amber' },
  APPROVED: { label: 'Đã duyệt', tone: 'blue' },
  REJECTED: { label: 'Từ chối', tone: 'red' },
  RECEIVED: { label: 'Kho đã nhận', tone: 'indigo' },
  INSPECTED: { label: 'Đã kiểm định', tone: 'sky' },
  RESOLVED: { label: 'Đã hoàn tất', tone: 'green' },
};

export const PROMO_TYPE_LABELS = {
  PERCENTAGE: 'Giảm theo %',
  FLASH_SALE: 'Flash Sale',
  BUY_X_GET_Y: 'Mua X tặng Y',
  VOUCHER: 'Mã Voucher',
  FREE_SHIPPING: 'Miễn phí vận chuyển',
};

export const ROLE_LABELS = {
  CUSTOMER: 'Khách hàng',
  ADMIN: 'Quản trị viên',
  WAREHOUSE_STAFF: 'Nhân viên Kho',
  ORDER_STAFF: 'Nhân viên Đơn hàng',
  PROMOTION_STAFF: 'Nhân viên Khuyến mãi',
};

export const GENDER_LABELS = {
  MEN: 'Nam',
  WOMEN: 'Nữ',
  UNISEX: 'Unisex',
  UNKNOWN: 'Chưa xác định',
};

export const STOCK_DOC_STATUS_META = {
  DRAFT: { label: 'Nháp', tone: 'amber' },
  POSTED: { label: 'Đã chốt', tone: 'green' },
  APPROVED: { label: 'Đã duyệt', tone: 'green' },
  CANCELLED: { label: 'Đã hủy', tone: 'red' },
  ACTIVE: { label: 'Đang hoạt động', tone: 'green' },
  INACTIVE: { label: 'Ngừng hoạt động', tone: 'neutral' },
  PAUSED: { label: 'Tạm dừng', tone: 'amber' },
  ENDED: { label: 'Đã kết thúc', tone: 'neutral' },
  EXPIRED: { label: 'Hết hạn', tone: 'red' },
  LOCKED: { label: 'Đã khóa', tone: 'red' },
  VISIBLE: { label: 'Hiển thị', tone: 'green' },
  HIDDEN: { label: 'Đã ẩn', tone: 'red' },
};

export function getStatusMeta(status, kind = 'auto') {
  if (kind === 'payment') {
    return PAYMENT_STATUS_META[status] || { label: status || '—', tone: 'neutral' };
  }
  if (kind === 'return') {
    return RETURN_STATUS_META[status] || { label: status || '—', tone: 'neutral' };
  }
  return (
    ORDER_STATUS_META[status] ||
    RETURN_STATUS_META[status] ||
    PAYMENT_STATUS_META[status] ||
    STOCK_DOC_STATUS_META[status] || { label: status || '—', tone: 'neutral' }
  );
}

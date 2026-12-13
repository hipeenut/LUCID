import { AlertTriangle } from 'lucide-react';
import { formatVnd } from '../../utils/format.js';

export function CartLimitNotice({
  atSkuLimit = false,
  overSkuLimit = false,
  skuLimit = null,
  cartCount = null,
  atValueLimit = false,
  overValueLimit = false,
  cartValue = null,
  orderValueLimit = null,
  remainingValue = null,
  productUnitPrice = null,
  // Legacy prop support
  exceeded = false,
  limit = null,
}) {
  const effectiveSkuLimit = skuLimit ?? limit;
  const showQtyNotice = atSkuLimit || (limit != null && !atValueLimit && productUnitPrice == null);
  const qtyExceeded = overSkuLimit || exceeded;
  const wouldExceedValue =
    !atValueLimit &&
    orderValueLimit != null &&
    remainingValue != null &&
    productUnitPrice != null &&
    productUnitPrice > remainingValue;
  const showValueNotice = atValueLimit || wouldExceedValue;

  if (!showQtyNotice && !showValueNotice) return null;

  const limitLabel = effectiveSkuLimit != null ? ` (${effectiveSkuLimit} sản phẩm)` : '';
  const countDetail =
    cartCount != null && effectiveSkuLimit != null ? ` (${cartCount}/${effectiveSkuLimit} sản phẩm)` : '';

  return (
    <div className="space-y-2.5" role="alert" aria-live="polite">
      {showQtyNotice && (
        <div className="flex items-start gap-2.5 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="font-semibold">
              {qtyExceeded
                ? 'Ngừng thêm sản phẩm — Giỏ hàng vượt giới hạn số lượng'
                : 'Ngừng thêm sản phẩm — Giỏ hàng đã đạt giới hạn số lượng'}
            </p>
            <p className="text-xs leading-relaxed text-red-800">
              {qtyExceeded
                ? `Giỏ hàng vượt giới hạn tối đa${limitLabel} của hạng thành viên hiện tại${countDetail}. Không thể thêm hoặc tăng số lượng; vui lòng giảm số lượng hoặc xóa bớt sản phẩm trước khi thanh toán.`
                : `Giỏ hàng đã đạt giới hạn tối đa${limitLabel} của hạng thành viên hiện tại${countDetail}. Hệ thống đã ngừng cho phép thêm hoặc tăng số lượng cho tới khi bạn bớt sản phẩm trong giỏ.`}
            </p>
          </div>
        </div>
      )}

      {showValueNotice && (
        <div className="flex items-start gap-2.5 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="font-semibold">
              {overValueLimit
                ? 'Ngừng thêm sản phẩm — Giỏ hàng vượt giới hạn giá trị'
                : atValueLimit
                  ? 'Ngừng thêm sản phẩm — Giỏ hàng đã đạt giới hạn giá trị'
                  : 'Ngừng thêm sản phẩm — Sẽ vượt giới hạn giá trị giỏ hàng'}
            </p>
            <p className="text-xs leading-relaxed text-red-800 tabular-nums">
              {overValueLimit
                ? `Giá trị giỏ hàng (${formatVnd(cartValue)}) đang vượt hạn mức tối đa (${formatVnd(orderValueLimit)}) của hạng thành viên hiện tại. Hệ thống đã ngừng cho phép thêm hoặc tăng số lượng; vui lòng giảm số lượng hoặc xóa bớt sản phẩm trong giỏ.`
                : atValueLimit
                  ? `Giá trị giỏ hàng (${formatVnd(cartValue)}) đã đạt giới hạn tối đa (${formatVnd(orderValueLimit)}) của hạng thành viên hiện tại. Hệ thống đã ngừng cho phép thêm hoặc tăng số lượng cho tới khi bạn bớt sản phẩm trong giỏ.`
                  : `Thêm sản phẩm này (${formatVnd(productUnitPrice)}) sẽ khiến tổng giá trị giỏ hàng vượt hạn mức tối đa (${formatVnd(orderValueLimit)}) của hạng thành viên hiện tại (hiện có ${formatVnd(cartValue)}, hạn mức còn lại ${formatVnd(remainingValue)}). Vui lòng giảm số lượng hoặc xóa bớt sản phẩm trong giỏ.`}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

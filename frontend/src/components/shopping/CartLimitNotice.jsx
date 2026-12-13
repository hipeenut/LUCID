export function CartLimitNotice({ exceeded, limit = null }) {
  const limitLabel = limit != null ? ` (${limit} sản phẩm)` : '';
  return (
    <p role="status" className="text-sm font-medium text-red-800">
      {exceeded
        ? `Giỏ hàng vượt giới hạn tối đa${limitLabel} của hạng thành viên hiện tại. Vui lòng giảm số lượng hoặc xóa bớt sản phẩm trước khi thanh toán.`
        : `Giỏ hàng đã đạt giới hạn tối đa${limitLabel} của hạng thành viên hiện tại. Không thể thêm hoặc tăng số lượng cho tới khi bạn bớt sản phẩm trong giỏ.`}
    </p>
  );
}

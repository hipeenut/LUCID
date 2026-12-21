# LUCID — Báo cáo Kiểm thử E2E Trình duyệt & UI Polish (T28)

- **Ngày thực hiện**: `2026-12-02`
- **Môi trường kiểm thử thật**: Chromium (Playwright) chạy trực tiếp với Frontend Vite (`http://localhost:5173`) + Backend Express (`http://localhost:4000`) + PostgreSQL 16.16 (`lucid_dev`, 118 SKU đã nhập kho qua `sp_receive_stock`, 5 loại khuyến mãi đang hiệu lực).
- **Kết quả tổng quan**: **PASS (Toàn bộ luồng Khách hàng + Admin + 11 kiểm tra responsive `1440px`/`768px`/`375px` đều ĐẠT, 0 lỗi mạng, 0 ảnh vỡ, 0 tràn ngang)**.

## 1. Kết quả luồng End-to-End (Storefront → Admin → Báo cáo)

| # | Kịch bản E2E thực thi trên trình duyệt thật | Bằng chứng thực tế | Kết quả |
|---|---|---|---|
| 1 | Tải Trang chủ (`/`), Danh mục (`/products`), Flash Sale (`/flash-sale`), Thương hiệu (`/brands`) | 24 sản phẩm, 9 danh mục, 6 thương hiệu, suất Flash Sale tải thật từ API; `0` ảnh vỡ | **PASS** |
| 2 | Đăng ký khách hàng mới (`/register`) & tự động đăng nhập bằng HttpOnly Cookie + CSRF | Tạo tài khoản `e2e-buyer-*@lucid.test`, redirect về `/`, hiện tên khách trên Header | **PASS** |
| 3 | Xem Chi tiết sản phẩm (`/products/tui-deo-cheo-da-lucid-mono`) & Thêm vào giỏ hàng | Hiển thị SKU `LUC-0117`, tồn khả dụng `29`, chọn biến thể, cập nhật badge giỏ hàng | **PASS** |
| 4 | Giỏ hàng (`/cart`) → Thanh toán COD (`/checkout`) + thêm địa chỉ + áp mã `LUCID10` | Server Preview tính đúng `5.450.000 − 300.000 (LUCID10) + 30.000 − 30.000 (Freeship) = 5.150.000 ₫` | **PASS** |
| 5 | Đặt đơn COD với `Idempotency-Key` & `expectedTotal` → Trang thành công & Chi tiết đơn | Tạo đơn thật `ORD-20261202-64715C`, hiển thị timeline `Chờ xác nhận` + `Chờ thu COD` | **PASS** |
| 6 | Đăng xuất khách → Đăng nhập Quản trị (`/login` → `/admin`) | Chuyển hướng thông minh theo vai trò về `/admin`, tải KPI tồn kho `4.407.595.200 ₫` & 3 SKU sắp hết | **PASS** |
| 7 | Vòng đời đơn hàng đầy đủ trên `/admin/orders` | `PENDING → CONFIRMED → PACKING → Xuất kho (snapshot giá vốn 2.616.000 ₫) → SHIPPING → DELIVERED → Xác nhận thu COD (COMPLETED)` | **PASS** |
| 8 | Sổ biến động tồn kho (`/admin/inventory` → tab Sổ biến động) | Hiển thị đầy đủ bản ghi audit `ORDER_RESERVE` và `ORDER_ISSUE`, giá trị kho giảm khớp về `4.404.979.200 ₫` (`3121 SP`) | **PASS** |
| 9 | Dashboard Recharts & Trung tâm Báo cáo (`/admin/reports`) | Doanh thu thuần `5.150.000 ₫`, COGS `2.616.000 ₫`, Lợi nhuận gộp `2.534.000 ₫` hiển thị chính xác theo ngày `02/12/2026` (`Asia/Ho_Chi_Minh`) | **PASS** |

## 2. Kiểm tra Responsive, Ảnh & Console (`1440px` / `768px` / `375px`)

| Màn hình | Breakpoint | `scrollWidth / innerWidth` | Tràn ngang | Ảnh vỡ (`naturalWidth=0`) |
|---|---|---|---|---|
| Trang chủ (`/`) | `1440×900` | `1440 / 1440` | Không | `0` |
| Trang chủ (`/`) | `768×1024` | `768 / 768` | Không | `0` |
| Trang chủ (`/`) | `375×812` | `375 / 375` | Không | `0` |
| Bộ sưu tập Trang 1 & 2 (`/products`) | `1440×900` | `1440 / 1440` | Không | `0` (24/24 ảnh tải đủ) |
| Flash Sale (`/flash-sale`) | `1440×900` | `1440 / 1440` | Không | `0` |
| Thương hiệu (`/brands`) | `1440×900` | `1440 / 1440` | Không | `0` |
| Admin Dashboard (`/admin`) | `375×812` | `375 / 375` | Không | `0` |
| Admin Orders (`/admin/orders`) | `375×812` | `375 / 375` | Không | `0` |
| Admin Reports (`/admin/reports`) | `375×812` | `375 / 375` | Không | `0` |

## 3. Các lỗi phát hiện từ kiểm thử trình duyệt thật & Đã sửa tận gốc
1. **Endpoint kiểm tra phiên (`404 /api/v1/auth/me` & `404 /favicon.ico`)**: Bổ sung `GET /api/v1/auth/session` (trả `200 OK` cho khách vãng lai không gây lỗi đỏ console) và inline SVG favicon `L` trong `frontend/index.html`.
2. **Lệch tên trường tồn kho trên PDP (`availableQuantity` vs `quantityAvailable`)**: Đồng bộ `ProductDetailPage.jsx` và `AccountPages.jsx` với DTO của `getPublicProductBySlug` (`availableQuantity`, `colorHex`, `ratingSummary`, `quotaRemaining`).
3. **Tuân thủ bản quyền hình ảnh (phát hiện qua ảnh chụp màn hình)**: Ảnh Unsplash cũ của `tui-deo-cheo-da-lucid-mono` (`1548036328-c9fa89d128fa`) có chi tiết logo GG → **đã thay thế ngay lập tức** trong `seed.js`, `lucid_dev`, `lucid_test` và chọn ảnh áo khoác trench coat không logo làm ảnh Hero trang chủ; kiểm duyệt toàn bộ 24 ảnh trên 2 trang Catalog xác nhận không còn logo bên thứ ba.
4. **Chuyển hướng sau đăng nhập khác vai trò**: `LoginPage` trước đây giữ lại `intended path` (`/account/orders/1`) khi nhân viên Admin đăng nhập sau khi khách đăng xuất → sửa kiểm tra `intendedAllowed` tương thích vai trò.
5. **Nhãn trạng thái thanh toán trùng nhãn đơn hàng (`PENDING`)**: Bổ sung `kind="payment"` cho `StatusBadge` để hiển thị tách biệt `Chờ xác nhận` (đơn hàng) và `Chờ thu COD` (thanh toán).
6. **Cảnh báo React key khi chuyển tab Báo cáo**: Xóa `reportData` về `null` khi chuyển tab và bổ sung `key={r.report_month || idx}` trong `AdminReportsPage`.

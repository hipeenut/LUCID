# LUCID — Kịch bản Trình diễn & Bảo vệ Đồ án (Demo Script 10 Phút — `v1.2.0`)

## Chuẩn bị trước khi trình diễn
1. Có thể trình diễn trực tiếp trên URL production HTTPS **`https://lucid-fashion-boutique.vercel.app`** (Vercel Full-Stack + Supabase PostgreSQL 17 + Cloudflare R2 `lucid01`) hoặc môi trường cục bộ (`localhost:5432` PostgreSQL 16/17, `localhost:4000` API, `localhost:5173` Frontend).
2. Kiểm tra nhanh trạng thái hệ thống tại `/system-status` (cả `/api/v1/health` và `/api/v1/ready` đều xanh `200 OK`).
3. Chuẩn bị sẵn các tài khoản mẫu 5 vai trò (mật khẩu cục bộ cấu hình trong `backend/.env` với `SEED_DEMO_PASSWORD`, không hiển thị mật khẩu production trong tài liệu công khai).

---

## Phần 1 — Trải nghiệm Storefront Khách hàng & Selective Checkout (3 phút)
1. **Trang chủ (`/`)**: Giới thiệu phong cách Luxury & Minimalism (`#111111`, `#F6F4EF`, `#B49B72`, serif `Cormorant Garamond`), Hero Banner ngang từ Cloudflare R2, dải **Flash Sale** thời gian thực, băng chuyền **Gợi ý cho bạn**, danh bạ **68 thương hiệu Maison A–Z** (`/brands`) và bộ sưu tập **641 sản phẩm / 2.342 SKU** thuộc **47 danh mục**.
2. **Bộ sưu tập (`/products`) & Chi tiết sản phẩm (`/products/:slug`)**: Lọc theo Giới tính / Danh mục / Thương hiệu / Màu / Size / Giá; mở sản phẩm nhiều ảnh (ví dụ `balo-the-thao-nike-hoops-elite-pro` có 13 ảnh WebP R2), đổi màu và kích cỡ để thấy SKU, giá và **số lượng tồn khả dụng thật** cập nhật tức thời.
3. **Giỏ hàng → Thanh toán theo lựa chọn (`/cart` → `/checkout`)**:
   - Thêm nhiều mặt hàng vào giỏ (giỏ không bị giới hạn số lượng/giá trị theo hạng), **tích chọn riêng một phần dòng giỏ** để thanh toán — giữ nguyên các sản phẩm chưa chọn trong giỏ.
   - Áp mã voucher **`LUCID10`** từ ví voucher để minh họa **Server Pricing Engine** tính đủ 5 bước (Giá gốc → Giảm trực tiếp / Flash Sale cộng dồn Voucher → Phí ship `30.000 ₫` → Miễn phí vận chuyển) và kiểm tra trần tiền hàng trước khuyến mãi theo hạng thành viên (`30/40/50/70` triệu đồng, tối đa `5` đơn `PENDING`).
   - Đặt đơn COD có khóa submit + `Idempotency-Key` → xem Trang thành công & Chi tiết đơn hàng lưu snapshot thương hiệu, ảnh và đơn giá lịch sử.

## Phần 2 — Phân tách 5 Vai trò, Chi tiết Phiếu kho & Thùng rác Khôi phục (5 phút)
1. **Nhân viên Đơn hàng (`ORDER_STAFF`)**:
   - Mở `/admin`: Sidebar tự động ẩn các phân hệ ngoài thẩm quyền; xử lý vòng đời đơn trên `/admin/orders` (`CONFIRMED → PACKING`) mà không thấy cột `unit_cost` (giá vốn).
2. **Nhân viên Kho (`WAREHOUSE_STAFF`)**:
   - Mở `/admin/orders` → **Xuất kho đơn hàng** (`sp_issue_stock`, giảm đồng thời `on_hand` và `reserved`, chụp snapshot giá vốn bình quân).
   - Mở `/admin/stock-receipts` → xem chi tiết phiếu nhập (ví dụ `PN-20261221-DRIVE01` gồm `1.922` dòng / `37.885` đơn vị) hiển thị đầy đủ giá vốn bình quân trước/sau nhập, lọc nhanh SKU và lịch sử `stock_movements`; trình bày quy tắc xóa phiếu `DRAFT` an toàn và khóa bất biến phiếu `POSTED`.
3. **Hoàn tất thu COD & Đổi trả 7 ngày**:
   - Chuyển đơn `PACKING → SHIPPING → DELIVERED → Xác nhận thu COD (COMPLETED)` → tự động cập nhật chi tiêu COD ròng & hạng thành viên (`fn_membership_spending` chuẩn 3NF).
4. **Quản trị viên (`ADMIN`) — Thùng rác & Khôi phục (`/admin/recycle-bin`)**:
   - Lưu trữ một sản phẩm/danh mục (xem trước phạm vi tác động, ghi `data_lifecycle_audit`), kiểm tra trong `/admin/recycle-bin` (lý do, thời điểm, người lưu trữ), khôi phục có kiểm tra điều kiện phụ thuộc và minh họa cơ chế **chặn xóa vĩnh viễn** đối với bản ghi đã có lịch sử giao dịch/tồn kho nhằm bảo toàn lịch sử mua hàng & ảnh trên R2.

## Phần 3 — Báo cáo Kinh doanh & Chứng minh Kiểm thử Tự động (2 phút)
1. **Dashboard & 9 Nhóm Báo cáo (`/admin`, `/admin/reports`)**:
   - Biểu đồ Recharts Doanh thu thuần – Giá vốn ròng – Lợi nhuận gộp (`Asia/Ho_Chi_Minh`), báo cáo hạng thành viên (`vw_membership_tier_summary`), báo cáo đơn chờ xác nhận (`vw_pending_orders_summary`) và phân quyền RBAC trên `/admin/staff`.
2. **Kiểm chứng Kỹ thuật (Terminal)**:
   - Trình diễn bộ kiểm thử tự động **`362 / 362` PASS** (`196` Backend Vitest + `25` Frontend Vitest + `47×3` Playwright Chromium/Firefox/WebKit) gồm các bài test concurrency đặt đơn đồng thời, Selective Checkout strict `400`, Thùng rác/Khôi phục và đối soát `16/16` bất biến PostgreSQL.

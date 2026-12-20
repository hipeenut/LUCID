# LUCID v1.2.0 — Advanced Data Management, Warehouse & Selective Checkout

Ứng viên phát hành từ `main` tại `1cf686d` trên nhánh `feature/v1.2.0`.

- Quản lý xóa và lưu trữ theo trạng thái nghiệp vụ, xem trước tác động, kiểm tra quyền và ghi audit.
- Xem chi tiết phiếu nhập, xuất và kiểm kê theo thông tin lịch sử có sẵn; hủy/xóa nháp theo điều kiện an toàn.
- Thanh toán COD theo các dòng khách chọn; giỏ không còn giới hạn theo hạng. Tiền hàng trước khuyến mãi của mỗi đơn chịu giới hạn theo hạng, tối đa 5 đơn PENDING.
- Migrations tiến `036`, `037`, `038`, `039`. Cần hoàn tất kiểm thử và phê duyệt phát hành trước khi áp dụng production.

- Migration `039` bổ sung thùng rác tập trung theo quyền (`recycle_bin` bật RLS), khôi phục theo đợt đúng thứ tự cây danh mục & 11 nhóm dữ liệu, chặn sửa bản ghi đang lưu trữ, chặn khôi phục voucher/khuyến mãi hết hạn và xóa vĩnh viễn có xác nhận. Giữ trạng thái tạm ngừng độc lập.
- Lưu ảnh và thương hiệu trên dòng đơn mới (`brand_name_snapshot`, `image_url_snapshot`). Bảo vệ ảnh lịch sử khi dọn R2 và tự động dọn R2 sau commit khi xóa vĩnh viễn. Mua lại chỉ khả dụng với mặt hàng đang bán.
- Hai API checkout (`POST /checkout/preview`, `POST /orders`) bắt buộc gửi `selectedCartItemIds`. Liên kết thiếu lựa chọn trở về giỏ hàng.
- Tối ưu giao diện quản trị & nhân viên: thanh bên thu gọn, trả focus drawer/modal, đồng nhất thanh lọc `.admin-toolbar`, bảng thích ứng màn hình nhỏ, giữ bộ lọc URL (Sản phẩm, Đơn hàng, Chứng từ kho, Thùng rác), debounce tìm kiếm và chuẩn hóa hiển thị dấu tiếng Việt trên font serif tiêu đề.

## Lịch sử v1.1.3 — Stability & Database Integrity Update

- **Ngày chuẩn bị**: 2026-12-18
- **Nhánh phát triển**: `fix/v1.1.3-stability` *(tách từ `main` @ `0ac09b3eeef5b61b7191368839ba3219d6c856d9`)*

---

## 1. Điểm nổi bật

1. **Khắc phục `9/9` vấn đề kỹ thuật** từ đợt kiểm toán ngày `15/12/2026` (`LUCID-04..LUCID-12`).
2. **Đồng bộ Schema & RLS PostgreSQL (`LUCID-07` — Migration `035`)**:
   - Hợp nhất 3 hàm & 3 trigger bất biến định danh tài chính (`orders.user_id`, `payments.order_id`, `refunds.payment_id` → `409 FINANCIAL_IDENTITY_IMMUTABLE`).
   - Bật RLS trên `49/49` bảng gốc; đồng nhất `88` policy chuẩn trên local (`91` policy trên bản phục hồi Supabase sau `035`, cộng đúng 3 policy có điều kiện `lucid_vercel_*_all`).
   - Thu hồi quyền `INSERT`/`UPDATE` dư trên `schema_migrations` và 3 bảng provenance khỏi `lucid_app`/`lucid_vercel`; vá quyền `SELECT` tối thiểu của `lucid_report_reader` để đọc được `vw_customer_statistics` dưới RLS mà vẫn chặn tuyệt đối `password_hash`.
   - Không chỉnh sửa bất kỳ migration đã áp dụng nào (`001–034`).
3. **Role Provisioning Nguyên tử Toàn Cluster (`LUCID-11`)**: `setupRoles.js` bọc trọn `CREATE ROLE`, `ALTER ROLE`, `GRANT CONNECT ON DATABASE` và `001_db_roles_and_grants.sql` trong một transaction với cluster advisory lock `(8411, 1)` & `(8411, 2)` và `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`.
4. **Tối ưu Bundle & CLS (`LUCID-08`)**:
   - Entry `index-*.js`: `463.24 kB → 76.08 kB` (`19.89 kB` gzip); tổng JS khởi động `/`: `361.90 kB` (`111.53 kB` gzip), `0` cảnh báo (giữ nguyên `chunkSizeWarningLimit`).
   - `AdminDashboardAndReportsPages-*.js`: `463.33 kB → 30.41 kB` (`5.93 kB` gzip, `-93.4%`); biểu đồ Recharts (`vendor-charts`, `433.10 kB`) chỉ tải khi ADMIN mở `/admin` có dữ liệu biểu đồ.
   - Giảm CLS trang `/brands` từ `0.48491` xuống `0.00305` (mọi tuyến đo đều `< 0.03`).
5. **Ổn định Đa trình duyệt & Khả năng truy cập (`LUCID-04/05/06/10/12`, `F43`)**:
   - Khôi phục focus Modal/Drawer khi nhấn `Escape` trên WebKit/Firefox/Chromium ở cả 4 viewport `375/768/1024/1440px`.
   - Tách `pg.Pool` độc lập cho từng file E2E (`createE2ePool()`), loại bỏ hoàn toàn lỗi `Cannot use a pool after calling end on the pool`.
   - Khắc phục crash Gecko khi chạy `AxeBuilder` + `getByRole('region')` trên Firefox `159.0` bằng cách tách sibling `Page` (giữ 100% assertion và rule WCAG 2.0/2.1 A/AA).
   - Bổ sung `touch-action: none` cho bộ crop banner thương hiệu (`BrandBannerCropper.jsx`).
6. **Đồng bộ Tài liệu CSDL & Phiên bản (`LUCID-09`)**: Cập nhật toàn bộ `ERD.md`, `DATA_DICTIONARY.md`, `NORMALIZATION.md`, `database/README.md`, `DECISIONS.md`, `README.md` theo đúng **49 bảng gốc / 30 migrations**, và đồng bộ phiên bản `1.1.3` trên `package.json`, `package-lock.json`, `shared/package.json` và `docs/openapi.yaml` (`116` paths / `148` ops).

---

## 2. Yêu cầu Chủ dự án Đã Cập nhật (Không tính là lỗi kỹ thuật)

- **`LUCID-01` — `REMOVED REQUIREMENT`**: Hồ sơ nguồn gốc/giấy phép sản phẩm & ảnh là tùy chọn (giữ nguyên 3 bảng provenance và ràng buộc; chủ dự án tự quản lý quyền sử dụng hình ảnh).
- **`LUCID-02` — `OWNER MANAGED`**: Mục tiêu `5.000+` bản ghi do chủ dự án tự bổ sung (production hiện có `2.498` dòng tổng / `2.425` theo bộ lọc audit; không seed giả).
- **`LUCID-03` — `ACCEPTED CHANGE`**: Giữ nguyên `37` danh mục mở rộng (`11` danh mục lá có sản phẩm).

---

## 3. Kiểm chứng

- 326/326 lượt kiểm thử đạt, gồm Vitest backend 173/173, frontend 24/24 và Playwright 43/43 trên mỗi engine Chromium, Firefox và WebKit.
- UAT sáu tác nhân đạt 8/8 hành trình. API loopback đạt 700/700 yêu cầu, không có deadlock khi đặt đồng thời 24 đơn đảo thứ tự SKU.
- PostgreSQL 17 thu hồi quyền `EXECUTE` mặc định của `PUBLIC` theo role tạo routine. Migration 035 và setupRoles đối chiếu đầy đủ định nghĩa policy và bảo đảm quyền đọc `user_saved_vouchers` cho role báo cáo.
- Đã kiểm tra ghi, thay thế, retry và dọn ảnh trên R2 staging riêng. GitHub Secret Scanning và Push Protection đã bật. Cắt ảnh cảm ứng đạt trên ba engine giả lập, chưa kiểm chứng bằng điện thoại vật lý.
- ESLint, production build và OpenAPI 1.1.3 đạt. Gitleaks và npm audit không có phát hiện trong phạm vi kiểm tra.

## 4. Nâng cấp

Sao lưu và thử phục hồi trước khi nâng cấp. Chạy migration 035 trước khi chuyển lưu lượng sang ứng dụng mới. Bản cũ và bản mới đều đã được kiểm tra trên bản phục hồi sau migration. Xem [hướng dẫn database](database/README.md) để biết cách xử lý khi có lỗi và bảo toàn giao dịch phát sinh.

# LUCID v1.1.3 — Stability & Database Integrity Update

- **Ngày chuẩn bị**: 2026-12-18
- **Nhánh phát triển**: `fix/v1.1.3-stability` *(tách từ `main` @ `0ac09b3eeef5b61b7191368839ba3219d6c856d9`)*
- **Trạng thái phát hành**: **Pre-release chờ xác nhận của chủ dự án** — **CHƯA** merge `main`, **CHƯA** áp migration `035` lên production, **CHƯA** deploy production, **CHƯA** tạo tag `v1.1.3` hay GitHub Release.

---

## 1. Điểm nổi bật

1. **Khắc phục `9/9` vấn đề kỹ thuật** từ đợt kiểm toán ngày `15/12/2026` (`LUCID-04..LUCID-12`).
2. **Đồng bộ Schema & RLS PostgreSQL (`LUCID-07` — Migration `035`)**:
   - Hợp nhất 3 hàm & 3 trigger bất biến định danh tài chính (`orders.user_id`, `payments.order_id`, `refunds.payment_id` → `409 FINANCIAL_IDENTITY_IMMUTABLE`).
   - Bật RLS trên `49/49` bảng gốc; đồng nhất `88` policy chuẩn trên local (`91` policy trên bản mô phỏng Supabase production sau `035`, cộng đúng 3 policy có điều kiện `lucid_vercel_*_all`).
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

## 3. Tóm tắt Kiểm chứng

- **ESLint**: PASS (`0` errors, `0` warnings) · **Vite Build**: PASS (`1.24s`, `0` warnings) · **OpenAPI 3.0.3**: PASS (`1.1.3`, `116` paths / `148` ops).
- **Backend Vitest**: `171/171` PASS (`23/23` tệp) · **Frontend Vitest**: `24/24` PASS (`5/5` tệp).
- **Playwright E2E**: Chromium `43/43`, Firefox `43/43`, WebKit `43/43` → **Tổng `324/324` PASS (`0` FAIL, `0` SKIP)** (trước sửa: `283/297`, `14` E2E FAIL).
- **UAT 6 tác nhân & Deadlock Stress**: `8/8` hành trình PASS (`24` đơn song song đối nghịch `[A,B]` vs `[B,A]`, `0` deadlock `40P01`).
- **Bảo mật**: `npm run security:scan` `0` secrets (`244` tệp + `53` commits), `npm audit` `0` lỗ hổng (backend & frontend).
- **Production nguyên vẹn**: `49/49` bảng (`2.498` dòng), `104/104` object R2 `lucid01`, `8/8` tài khoản đăng nhập chỉ đọc `200 OK`.

---

## 4. Điểm Blocker Hạ tầng/Quyền hạn Còn lại (Chờ Chủ dự án)

- **`F08` (`BLOCKED`)**: Ghi/xóa thực tế trên Cloudflare R2 chưa thể chạy do chỉ có duy nhất bucket production `lucid01`, R2 API token cấp quyền theo bucket (không theo prefix), và tài khoản môi trường thiếu quyền `r2:write` để tạo bucket staging.
- **`F40` (`BLOCKED`)**: Chưa thể xác minh/bật Native GitHub Secret Scanning & Push Protection do thiếu phiên xác thực maintainer GitHub.
- **`F43` (Lưu ý thiết bị vật lý)**: Đã kiểm thử bằng Playwright trên viewport cảm ứng giả lập `390×844` (`hasTouch: true`, `touch-action: none`); khuyến nghị chủ dự án vuốt thử thêm trên điện thoại vật lý.

---

## 5. Hướng dẫn Áp dụng Khi Chủ dự án Phê duyệt

1. Kiểm thử trực tiếp trên localhost với nhánh `fix/v1.1.3-stability` và DB cô lập `lucid_dev` (`127.0.0.1:55432`, đã seed `121` SP / `765` SKU).
2. Chụp backup toàn phần Supabase production (`pg_dump -Fc ... -f lucid-prod-pre-035.dump`).
3. Merge `fix/v1.1.3-stability` vào `main` (hoặc tạo PR), áp migration `035_reconcile_schema_drift_and_rls.sql` lên Supabase production và triển khai Vercel.
4. Gắn annotated tag `v1.1.3` và tạo GitHub Release (không force push, không ghi đè tag cũ).

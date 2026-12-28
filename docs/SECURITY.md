# LUCID — Báo cáo Kiểm tra Bảo mật (T29)

- **Ngày kiểm tra**: `2026-12-02`
- **Kết quả tổng quan**: **PASS (0 lỗ hổng Critical/High, 0 secret lộ trong Git, 0 lỗ hổng `npm audit --omit=dev`)**.

## 1. Quét Secret & Vệ sinh Git
| Hạng mục | Lệnh thực thi | Kết quả |
|---|---|---|
| Kiểm tra file `.env` tracked trong Git | `git ls-files \| Select-String "\.env"` (trừ `.env.example`) | **0 file** (**PASS**) |
| Quét chuỗi secret/connection string trong code & docs | `git grep -E "(postgresql://\|postgres://\|BEGIN RSA PRIVATE KEY\|...)"` | **0 khớp** (**PASS**) |
| Quét vi phạm sao chép logo/ảnh Gucci | `git grep -in "gucci" -- backend/src frontend/src` + kiểm tra trực quan 24 ảnh trên 2 trang Catalog | Chỉ 1 dòng comment quy tắc tại `seed.js:15`; **0 logo Gucci** (**PASS**) |
| Dependency audit Backend | `npm --prefix backend audit --omit=dev` | **0 vulnerabilities** (**PASS**) |
| Dependency audit Frontend | `npm --prefix frontend audit --omit=dev` | **0 vulnerabilities** (**PASS**) |

## 2. Kiểm tra OWASP Top 10 & Phòng thủ Đa tầng LUCID

| Nhóm bảo mật | Cơ chế đã cài đặt & Xác minh | Bằng chứng |
|---|---|---|
| **SQL Injection (A03)** | 100% truy vấn `pg` dùng tham số hóa `$1..$n`; whitelist cột `ORDER BY` cố định (`PUBLIC_SORT_WHITELIST`); không nối chuỗi input người dùng | Đã rà soát toàn bộ 10 module `backend/src/modules/*` |
| **Broken Access Control / IDOR (A01)** | Middleware `authenticate` + `requireRoles(...)` trên server cho đủ 5 vai trò (`CUSTOMER`, `ADMIN`, `WAREHOUSE_STAFF`, `ORDER_STAFF`, `PROMOTION_STAFF`); ownership check trên `addresses`, `orders`, `returns`, `reviews`; public register dùng Zod `.strict()` chống gán `roles` | Đã kiểm chứng tự động trong `auth_rbac_catalog.test.js`, `orders_concurrency_lifecycle.test.js`, `returns_reviews_reports.test.js` |
| **Authentication & Session (A07)** | Mật khẩu băm `bcrypt@6.0.0` (cost 12); Access/Refresh JWT lưu trong **HttpOnly Cookie** (`SameSite=Lax` dev / `SameSite=None; Secure` production); `token_version` thu hồi ngay phiên cũ khi đổi mật khẩu, đổi vai trò hoặc khóa tài khoản; rate limit 30 req/15p cho `/auth/*` | PASS `auth_rbac_catalog.test.js` |
| **CSRF Protection** | Double-Submit Cookie (`lucid_csrf_token` + header `X-CSRF-Token`) bắt buộc trên mọi `POST`/`PUT`/`PATCH`/`DELETE` dùng Cookie | PASS `auth_rbac_catalog.test.js` (403 `CSRF_TOKEN_INVALID` khi thiếu header) |
| **Data Exposure (A02)** | Không bao giờ trả `password_hash`, stack trace, `unit_cost`, `average_cost` cho `CUSTOMER` hay public API; `ORDER_STAFF` cũng không thấy `unit_cost`; `lucid_report_reader` bị chặn `SELECT` bảng `users` ở tầng PostgreSQL | PASS `seed_and_roles.test.js` & `orders_concurrency_lifecycle.test.js` |
| **File Upload Abuse** | `multer` giới hạn 5 MB, kiểm tra **magic bytes** thật (JPEG/PNG/WebP), sinh tên UUID mới, không thực thi file tĩnh | PASS `storage.service.js` & `auth_rbac_catalog.test.js` |
| **HTTP Headers & CORS (A05)** | `helmet` bật chuẩn bảo mật, `cors` chỉ cho phép danh sách `CORS_ORIGIN` rõ ràng với `credentials: true` | `backend/src/app.js` |
| **Least-Privilege DB Roles** | 3 role PostgreSQL tách biệt: `lucid_owner` (chỉ chạy migration), `lucid_app` (runtime API, bị chặn DDL & bị chặn `DELETE` bảng lịch sử/đơn hàng), `lucid_report_reader` (chỉ đọc 10 views & bảng phi nhạy cảm) | PASS `seed_and_roles.test.js` |
| **Business Logic Integrity** | Server Pricing Engine duy nhất (không tin giá FE), `decimal.js` `ROUND_HALF_UP`, khóa hàng `FOR UPDATE` theo thứ tự ID tăng dần, `Idempotency-Key`, trigger `trg_inventory_audit` cấm sửa tồn ngoài Procedure | PASS `TC-03` → `TC-22` |


---

## 3. Gia cố Bảo mật Bổ sung Phiên bản `v1.1.0` (`2026-12-13`, Migration `026`)

| Hạng mục | Thực hiện & Bằng chứng Xác minh | Trạng thái |
| --- | --- | :---: |
| **Thu hồi quyền Supabase API roles (`anon`, `authenticated`)** | Migration `026_v110_reporting_security_hardening.sql` thu hồi toàn bộ quyền trên bảng, view, sequence, function, procedure và `ALTER DEFAULT PRIVILEGES` (kể cả `REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`). Xác minh trực tiếp trên `lucid_restore_t10_provenance`: **`0` table grants, `0` routine grants** còn lại cho `anon`/`authenticated`. | **PASS** |
| **Thu hẹp quyền gọi trigger nội bộ** | Thu hồi `EXECUTE` của `fn_enforce_cart_sku_growth`, `fn_enforce_cart_reactivation_limit`, `fn_enforce_order_value_limit`, `fn_enforce_pending_order_limit` khỏi `PUBLIC`, `lucid_app`, `lucid_report_reader`, `lucid_vercel`, `anon`, `authenticated`, `service_role`. | **PASS** |
| **Cô lập `lucid_report_reader` & `security_invoker`** | `12/12` views bật `security_invoker = true`; `lucid_report_reader` đọc sạch 12 views (kể cả `vw_membership_tier_summary` & `vw_pending_orders_summary`) nhưng bị từ chối `SELECT password_hash FROM users` và từ chối ghi/gọi hàm nội bộ (`v110_reporting_security_audit.test.js` PASS). | **PASS** |
| **Chống giả mạo/vượt hạn mức ở tầng DB** | `trg_order_value_limit` mở rộng sang `BEFORE INSERT OR UPDATE OF user_id, total_amount, status` và chặn `p_total IS NULL`; `trg_cart_items_sku_limit` & `trg_order_pending_limit` bảo vệ cả ghi SQL trực tiếp lẫn stale Repeatable Read snapshot. | **PASS** |
| **Rate-limiting cho luồng ghi nặng & Upload** | Bổ sung `writeRateLimiter` (60 req/phút ngoài môi trường test) cho `POST /orders`, `POST /admin/products/:productId/images` và `PATCH /admin/images/:imageId`; giới hạn route `/api/v1/uploads/:key` chỉ bật với driver `local`/`netlify-blobs`/`supabase`. | **PASS** |
| **Bảo mật Git, Secret Scanning & Dependency Audit** | Bảo toàn `.gitignore`, `.gitleaks.toml`, `.githooks/`, `scripts/secret-scan.mjs`, `.github/workflows/secret-scan.yml`, `docs/GIT_SECURITY.md`. Kết quả `npm run security:scan`: **202 files + Gitleaks = 0 secrets**; `npm audit --omit=dev` (backend & frontend) = **0 vulnerabilities**. Lưu ý: GitHub Native Secret Scanning & Push Protection vẫn cần chủ sở hữu repository bật thủ công trong Settings. | **PASS** *(Native GitHub toggle chờ Owner)* |

---

## 4. Gia cố Bảo mật Phiên bản `v1.2.0` → `v1.3.0` (`2026-12-27`, Migrations `037–041`)

| Hạng mục | Thực hiện & Bằng chứng Xác minh | Trạng thái |
| --- | --- | :---: |
| **Refresh Token Rotation & Replay Detection (`041`)** | Bổ sung bảng `public.refresh_sessions` (bật RLS, 4 indexes, chỉ lưu SHA-256 `token_hash`), xoay vòng token mỗi lượt refresh, phát hiện replay theo `family_id` (thu hồi toàn chuỗi và trả `401 TOKEN_REVOKED`), hỗ trợ đăng xuất từng thiết bị phía server hoặc toàn bộ thiết bị (`allDevices: true`). Kiểm chứng bởi `backend/tests/v130_audit_hardening.test.js`. | **PASS** |
| **Khóa chặt `SECURITY DEFINER` & `search_path` (`041`)** | Thu hồi quyền `EXECUTE` trên `fn_purge_variant_internal`, `fn_purge_product_internal`, `fn_sku_purge_blocker`, `fn_lifecycle_sku_safe` và `fn_snapshot_*` khỏi `PUBLIC`/`lucid_app`/`lucid_vercel`/`lucid_report_reader`; bổ sung guard `lucid.purge_in_progress = 'true'`; cố định `SET search_path = pg_catalog, public, pg_temp` cho `fn_catalog_status_retirement` & `fn_delete_lifecycle`. Xác minh trực tiếp trên Supabase Production: `has_function_privilege = false`, **0 errors / 0 warnings** trên `Supabase Security Advisor`. | **PASS** |
| **RLS 100% Toàn Schema (`52/52`) & Cô lập Extension** | Bật RLS đủ **`52/52` bảng** (`91` policy chuẩn local / `96` policy trên Supabase Production gồm `5` policy `lucid_vercel_*`); tách extension `pg_trgm` sang schema riêng `extensions` (không đặt trong `public`). | **PASS** |
| **HTTP Security Headers, URL Validation & TLS Strict** | Bật `helmet({ frameguard: { action: 'deny' } })`, đồng bộ `X-Frame-Options: DENY`, `CSP`, `HSTS`, `nosniff`, `Permissions-Policy` trên toàn bộ route Vercel & `netlify.toml`; chặn URL nguy hiểm ở `hero_banners.linkUrl` (`isSafeInternalPath`) và link ngoài (`isSafeExternalUrl`); chặn tắt `DB_SSL_REJECT_UNAUTHORIZED=false` trên Production trừ khi có cờ break-glass; cô lập `storage.driver = 'local'` trong `NODE_ENV=test`. | **PASS** |
| **Rate-Limiting & CI Secret Hygiene** | Bổ sung `publicReadRateLimiter` và `writeRateLimiter` cho các mutation khách hàng; thêm `.github/workflows/ci.yml` sinh secret tạm thời khi chạy CI (không hardcode); `npm run security:scan` (`283` files + Gitleaks) = **`0` secrets**; `npm audit` Backend & Frontend = **`0` vulnerabilities**. | **PASS** |

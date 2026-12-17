# LUCID Database Directory (PostgreSQL 16/17 — SQL Thuần, Không Dùng ORM)

Thư mục lưu trữ toàn bộ mã nguồn SQL thuần PostgreSQL theo kiến trúc Modular Monolith:

## 1. Cấu trúc thực tế (Đã xác minh trực tiếp trên PostgreSQL 17.9 local & đối chiếu Supabase PostgreSQL 17.12 — `2026-12-18`, `v1.1.3`)
- `migrations/`: **30 file migration** (`001_init_users_catalog.sql` → `014_audit_final_hardening.sql` nền `v1.0.1`, `020_membership_cod_spending.sql` → `026_v110_reporting_security_hardening.sql` cho `v1.1.0`, `027`–`030` cho gợi ý/flash sale/hero/giới hạn tổng SL giỏ, `031` giới hạn giá trị giỏ tức thời, `032`–`033` crop banner thương hiệu & hero bảo toàn ảnh gốc, `034` dọn RLS trùng, và **`035_reconcile_schema_drift_and_rls.sql`** đồng bộ sai lệch schema & RLS cho `v1.1.3`), hỗ trợ chạy lặp lại qua `schema_migrations` và nâng cấp tiến an toàn trên cả DB sạch lẫn bản restore Supabase:
  - **49 bảng gốc thực tế** (`39` bảng nền `v1.0.1` + `7` bảng `020–026`: `membership_tiers`, `customer_memberships`, `membership_history`, `storage_cleanup_jobs`, `catalog_sources`, `product_provenance`, `image_provenance` + `3` bảng `027–029`: `recommended_products`, `flash_sales`, `hero_banners`; tổng **`444` cột bảng gốc**, **`335` cột `NOT NULL`**).
  - **12 Views** nghiệp vụ & báo cáo (`10` view nền `009`/`013` + `2` view `026`: `vw_membership_tier_summary` & `vw_pending_orders_summary`; `12/12` bật `security_invoker = true`; `vw_customer_statistics` đồng bộ công thức chi tiêu ròng với `fn_membership_spending`).
  - **44 Functions** (`prokind = 'f'`, `search_path` cố định `pg_catalog, pg_temp` hoặc `public, pg_temp`), bao gồm `fn_cart_value_limit` (`031`), `fn_validate_recommended_product` / `fn_cleanup_inactive_recommended_product` (`027`), `fn_enforce_hero_banners_max_10` (`029`), và 3 hàm bất biến định danh tài chính `fn_membership_financial_identity`, `fn_membership_payment_identity`, `fn_membership_refund_identity` được chuẩn hóa lại vào migration `035` (thu hồi `EXECUTE` khỏi mọi role không phải owner).
  - **9 Stored Procedures** nguyên tử (`007_sql_procedures.sql` + `sp_reconcile_failed_delivery` trong `013`).
  - **47 Triggers** (bao gồm `trg_cart_sku_growth`, `trg_cart_reactivation_limit`, `trg_order_value_limit`, `trg_order_pending_limit`, `trg_validate_recommended_product`, `trg_cleanup_inactive_recommended_product`, `trg_hero_banners_max_10`, `trg_flash_sales_updated_at`, `trg_hero_banners_updated_at`, và 3 trigger bất biến định danh `trg_membership_order_identity`, `trg_membership_payment_identity`, `trg_membership_refund_identity` chặn sửa `orders.user_id`, `payments.order_id`, `refunds.payment_id`).
  - **139 Indexes**, **339 Constraints** (`49` PK, `96` FK, `34` UNIQUE, `160` CHECK) & **38 Sequences**.
  - **49/49 bảng bật Row Level Security (RLS)** (`88` policy chuẩn trên DB cài mới local; `91` policy trên bản mô phỏng Supabase production sau migration `035` — khớp 88/88 policy chuẩn cộng đúng 3 policy có điều kiện `lucid_vercel_flash_sales_all`, `lucid_vercel_hero_banners_all`, `lucid_vercel_recommended_all` từ `027–029`).
- `permissions/001_db_roles_and_grants.sql` & `035_reconcile_schema_drift_and_rls.sql`: Cấp quyền tối thiểu đồng nhất giữa cài mới và nâng cấp tiến cho `lucid_owner`, `lucid_app` (không có DDL, thu hồi quyền `INSERT`/`UPDATE` dư trên `schema_migrations` và 3 bảng provenance), `lucid_report_reader` (chỉ đọc 12 views, bổ sung `SELECT` trên `roles`, `user_roles` và policy `lucid_report_read` trên `users` với quyền cột hẹp `(user_id, full_name, email, status)` để đọc được `vw_customer_statistics` dưới RLS), gỡ bỏ `9` policy chết trên bảng không có `GRANT` và gỡ policy trùng `lucid_app_catalog_read`, đồng thời **thu hồi hoàn toàn quyền khỏi `anon` & `authenticated`**.
- `backend/src/db/setupRoles.js` (`v1.1.3` — `LUCID-11`): Bọc **toàn bộ** `CREATE ROLE`, `ALTER ROLE`, `GRANT CONNECT ON DATABASE` và `001_db_roles_and_grants.sql` trong **một transaction `BEGIN ... COMMIT` duy nhất** (có `SET LOCAL lock_timeout = '30s'`, tường minh `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`), khóa tuần tự bằng PostgreSQL cluster-wide advisory lock `(8411, 1)` trên DB bảo trì `postgres` kết hợp `pg_advisory_xact_lock(8411, 2)` trên DB đích và cơ chế retry có giới hạn (`3` lần) cho lỗi tranh chấp DDL.
- **Cập nhật yêu cầu chủ dự án (`v1.1.3`)**: `catalog_sources`/`product_provenance`/`image_provenance` được giữ nguyên nhưng là **tùy chọn** (`LUCID-01: REMOVED REQUIREMENT`); mục tiêu 5.000+ bản ghi do chủ dự án tự quản lý (`LUCID-02: OWNER MANAGED`); cấu trúc 37 danh mục mở rộng là hợp lệ (`LUCID-03: ACCEPTED CHANGE`).
- **Quy trình nâng cấp & hoàn tác migration `035`**: Migration `035` là migration tiến idempotent (`001–034` giữ nguyên không chỉnh sửa). Trước khi chạy lên production, bắt buộc chụp `pg_dump -Fc` toàn bộ database; nếu cần hoàn tác, phục hồi bản dump đó (hoặc dùng kịch bản rollback trong `035` để gỡ 3 trigger/function định danh và khôi phục trạng thái RLS trước đó trên bản sao kiểm thử).
- `init/01-create-test-db.sql`: Script khởi tạo 2 DB tách biệt (`lucid_dev`, `lucid_test`) cho Docker Compose dự phòng (`DEC-21`).

## 2. Lệnh Khởi tạo & Migration từ Database Sạch
```powershell
# Chạy migration + thiết lập roles + seed dữ liệu chuẩn trên DB test tách biệt
npm run db:migrate:test
npm run db:roles:test
npm run db:seed:test
```
> Không chạy reset/test migration trên `lucid_dev` đang có dữ liệu hoặc cơ sở dữ liệu production.

## 3. Quy trình Sao lưu & Phục hồi (`Backup & Restore`)
Không bao giờ commit tệp `.dump`, `.sql.bak` hoặc `.backup` lên Git (đã chặn trong `.gitignore`).

```powershell
# 1. Sao lưu định dạng nén custom (-Fc) từ PostgreSQL 16/17 (ví dụ qua psql/pg_dump local hoặc Docker postgres:17.9)
$PG_BIN = "$env:LOCALAPPDATA\Programs\PostgreSQL\17\pgsql\bin"
& "$PG_BIN\pg_dump.exe" -h 127.0.0.1 -p 5432 -U postgres -Fc -f "C:\temp\lucid_backup.dump" lucid_test

# Hoặc dùng Docker PostgreSQL 17.9 (khớp major version 17 của Supabase production):
# docker exec lucid-v113-pg17 pg_dump -U postgres -Fc -f /tmp/lucid_backup.dump lucid_uat
# docker exec lucid-v113-pg17 pg_restore -U postgres --no-owner --exit-on-error -d lucid_restore /tmp/lucid_backup.dump

# 2. Tạo database sạch để diễn tập phục hồi
& "$PG_BIN\psql.exe" -h 127.0.0.1 -p 5432 -U postgres -d postgres -c "CREATE DATABASE lucid_restore_check;"

# 3. Phục hồi bằng pg_restore
& "$PG_BIN\pg_restore.exe" -h 127.0.0.1 -p 5432 -U postgres --no-owner -d lucid_restore_check "C:\temp\lucid_backup.dump"

# 4. Đối chiếu số lượng bảng, view, function, procedure, trigger, dữ liệu & bất biến tồn kho
& "$PG_BIN\psql.exe" -h 127.0.0.1 -p 5432 -U postgres -d lucid_restore_check -c "SELECT COUNT(*) AS tables FROM pg_tables WHERE schemaname='public';"
```

## 4. Diễn tập reset trên bản phục hồi

Đặt `LUCID_RESET_DB` thành database cục bộ có tên dạng `lucid_restore_*`. Đặt `LUCID_RESET_PORT`, `LUCID_RESET_USER` và `LUCID_RESET_PASSWORD` riêng cho cụm restore. Script luôn kết nối qua loopback và đối chiếu lại đích trước khi thực hiện.

```powershell
node backend/src/db/rehearseReset.js --dry-run
node backend/src/db/rehearseReset.js --simulate-failure
node backend/src/db/rehearseReset.js --apply
```

`--dry-run` kiểm kê phạm vi, số dòng và khóa ngoại trong transaction chỉ đọc. `--rollback` diễn tập reset rồi hoàn tác. `--simulate-failure` tạo lỗi PostgreSQL sau khi reset và kiểm tra dữ liệu được phục hồi. `--apply` commit dữ liệu rỗng trong các bảng nghiệp vụ trên bản phục hồi sau khi xác minh số dòng và nội dung của các bảng tài khoản, quyền, địa chỉ và ledger cần giữ.

## 5. Import catalog staging T10

Áp migration và cấp quyền cho database cục bộ sạch. T10 đọc kết nối `TEST_DB_*` ở chế độ `NODE_ENV=test`, yêu cầu loopback và tên DB dạng `lucid_test_t10_*`. Dùng một prefix riêng dạng `staging/t10/<id>` trong bucket `lucid01`.

```powershell
node backend/src/db/catalogImport.js <verified-feed.json> <catalog-import.ndjson>
```

Feed phiên bản 1 chứa dữ liệu đã kiểm định, SHA-256 ảnh gốc và WebP, thông tin nguồn cùng đường dẫn ảnh tương đối. Lệnh gắn SHA-256 của feed và prefix vào DB cục bộ. Khi gián đoạn, chạy lại cùng feed, DB và prefix. Khóa định danh của sản phẩm, SKU và ảnh giúp lượt chạy lại dùng đúng bản ghi. Hàng đợi dọn ảnh giữ ý định trước khi upload, sau đó hoàn tất cùng transaction ghi gallery.

Giá tham khảo, giá mô phỏng và nguồn ảnh lưu trong các trường riêng. Tồn kho mở đầu và bổ sung đi qua `sp_receive_stock`. Kịch bản bán thử chỉ dùng tài khoản miền `t10.lucid.test`. Phép đối soát đếm bảng nghiệp vụ, truy lại giá vốn từ phiếu nhập và xác minh tổng tồn, giữ hàng, thanh toán và hồ sơ ảnh.

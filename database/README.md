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
- `permissions/001_db_roles_and_grants.sql` và migration `035` đối chiếu từng policy do LUCID quản lý theo bảng, tên, role, lệnh, loại, `USING` và `WITH CHECK`. Các policy khác được giữ nguyên. Quyền trên bảng và RLS cùng quyết định khả năng đọc dữ liệu. Role `lucid_report_reader` có `SELECT` trên `user_saved_vouchers`, `roles`, `user_roles` và bốn cột `users(user_id, full_name, email, status)`. Kiểm tra quyền hiệu lực bằng `has_table_privilege`, `has_column_privilege` và `has_function_privilege` để tính cả quyền qua `PUBLIC` và quyền kế thừa, kể cả `lucid_vercel` kế thừa `lucid_app`.
- PostgreSQL 17 áp dụng quyền mặc định của role tạo routine. Cả hai đường cài đặt thu hồi `EXECUTE` mặc định của `PUBLIC` ở cấp database và dọn quyền cấp riêng trong schema `public` cho role triển khai, `lucid_owner` nếu có và các chủ sở hữu routine ứng dụng. Thay đổi mặc định cấp database ảnh hưởng routine tương lai của những role này trong mọi schema. Migration mới cần cấp `EXECUTE` tường minh theo nhu cầu. Nếu bổ sung role chạy DDL, cấu hình default ACL của role đó trước khi tạo routine. Xem [ALTER DEFAULT PRIVILEGES](https://www.postgresql.org/docs/17/sql-alterdefaultprivileges.html).
- `backend/src/db/setupRoles.js` (`v1.1.3` — `LUCID-11`): Bọc **toàn bộ** `CREATE ROLE`, `ALTER ROLE`, `GRANT CONNECT ON DATABASE` và `001_db_roles_and_grants.sql` trong **một transaction `BEGIN ... COMMIT` duy nhất** (có `SET LOCAL lock_timeout = '30s'`, tường minh `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`), khóa tuần tự bằng PostgreSQL cluster-wide advisory lock `(8411, 1)` trên DB bảo trì `postgres` kết hợp `pg_advisory_xact_lock(8411, 2)` trên DB đích và cơ chế retry có giới hạn (`3` lần) cho lỗi tranh chấp DDL.
- **Cập nhật yêu cầu chủ dự án (`v1.1.3`)**: `catalog_sources`/`product_provenance`/`image_provenance` được giữ nguyên nhưng là **tùy chọn** (`LUCID-01: REMOVED REQUIREMENT`); mục tiêu 5.000+ bản ghi do chủ dự án tự quản lý (`LUCID-02: OWNER MANAGED`); cấu trúc 37 danh mục mở rộng là hợp lệ (`LUCID-03: ACCEPTED CHANGE`).
- **Nâng cấp và hoàn tác 035**. Trước khi triển khai, sao lưu bằng `pg_dump -Fc`, thử phục hồi vào database riêng và kiểm tra checksum 001–034. Kiểm tra ứng dụng đang chạy với schema mới trên bản sao. Giữ phiên bản cũ phục vụ trong lúc áp dụng 035 qua migration runner, sau đó mới chuyển lưu lượng sang bản mới. Không chạy seed hoặc đổi mật khẩu role bằng setupRoles trên production. Nếu migration lỗi, transaction của runner hoàn tác cả DDL lẫn bản ghi phiên bản. Nếu ứng dụng lỗi sau commit, chuyển lại deployment cũ tương thích, giữ dữ liệu phát sinh và sửa schema bằng migration tiến khi cần. Không ghi đè database đang nhận giao dịch bằng bản sao lưu. Trên PostgreSQL chuẩn, nếu bản dump từ Supabase chứa thuộc tính cột riêng `pg_attver`, lọc riêng các lệnh đặt thuộc tính này khi diễn tập phục hồi trên bản sao và đối chiếu lại nội dung mọi bảng. Giữ nguyên archive gốc.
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
## 6. Schema `v1.2.0` Hiện hành (Production Supabase PG 17.12 & Local PG 16/17 — `2026-12-21`)

| Đối tượng PostgreSQL | `v1.1.3` (trước nâng cấp) | **`v1.2.0` (đang vận hành trên Production & Local)** |
| --- | ---: | ---: |
| Migrations (`001–014`, `020–039`) | 30 | **34** |
| Tables (`public`) | 49 | **51** (`+data_lifecycle_audit`, `+recycle_bin`) |
| RLS Tables | 49 | **51 / 51** |
| Views (`security_invoker = true`) | 12 | **12** |
| Functions | 44 | **58** |
| Procedures | 9 | **9** |
| Triggers | 47 | **72** |
| Indexes | 139 | **149** |
| Constraints | 339 | **355** |

- Migration `036` bỏ hai trigger giới hạn giỏ hàng theo hạng, giữ cột tương thích với giá trị `NULL` và chuyển kiểm tra hạn mức đơn sang `subtotal` trước khuyến mãi trên các dòng được chọn.
- Migration `037` mở rộng vòng đời xóa/lưu trữ dữ liệu danh mục và bảng nhật ký `data_lifecycle_audit`.
- Migration `038` bổ sung snapshot giá vốn bình quân trước/sau khi nhập kho và routine xóa chứng từ kho nháp an toàn.
- Migration `039` bổ sung bảng `recycle_bin` bật RLS, cơ chế khôi phục đúng thứ tự phụ thuộc, xóa vĩnh viễn có xác nhận và hai cột snapshot `brand_name_snapshot`, `image_url_snapshot` trên `order_items` (không suy diễn ngược cho đơn cũ).
- Toàn bộ migrations `001–035` được giữ nguyên không chỉnh sửa; Supabase Production (`pedlnlxjntiyilhfaium`) đã áp dụng đầy đủ `036–039` với `16/16` bất biến toàn vẹn = `0` vi phạm. Xem quy trình triển khai & hoàn tác tại [docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md).

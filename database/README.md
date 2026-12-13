# LUCID Database Directory (PostgreSQL 16/17 — SQL Thuần, Không Dùng ORM)

Thư mục lưu trữ toàn bộ mã nguồn SQL thuần PostgreSQL theo kiến trúc Modular Monolith:

## 1. Cấu trúc thực tế (Đã xác minh trực tiếp trên PostgreSQL 17.12 — `2026-12-13`, v1.1.0)
- `migrations/`: **21 file migration** (`001_init_users_catalog.sql` → `014_audit_final_hardening.sql` nền `v1.0.1`, và `020_membership_cod_spending.sql` → `026_v110_reporting_security_hardening.sql` cho `v1.1.0`), hỗ trợ chạy lặp lại qua `schema_migrations` và nâng cấp tiến an toàn trên cả DB sạch lẫn bản restore Supabase:
  - **46 bảng thực tế** (`39` bảng nền `v1.0.1` + `7` bảng mới `v1.1.0`: `membership_tiers`, `customer_memberships`, `membership_history`, `storage_cleanup_jobs`, `catalog_sources`, `product_provenance`, `image_provenance`; tổng `571` cột, `313` cột `NOT NULL`).
  - **12 Views** nghiệp vụ & báo cáo (`10` view nền `009`/`013` + `2` view mới `026`: `vw_membership_tier_summary` & `vw_pending_orders_summary`; `12/12` bật `security_invoker = true`; `vw_customer_statistics` đồng bộ công thức chi tiêu ròng với `fn_membership_spending`).
  - **37 Functions** (`search_path` cố định `pg_catalog, pg_temp` hoặc `public, pg_temp`, gồm các hàm nghiệp vụ & trigger kiểm soát hạng thành viên, giới hạn SKU giỏ hàng, hạn mức giá trị đơn và giới hạn 5 đơn `PENDING`).
  - **9 Stored Procedures** nguyên tử (`007_sql_procedures.sql` + `sp_reconcile_failed_delivery` trong `013`).
  - **39 Triggers** (bảo toàn 31 trigger nền `v1.0.1` + 8 trigger `v1.1.0`: bảo vệ cấu trúc hạng, tính hạng tự động theo COD/hoàn tiền, chặn tăng SKU khi giỏ đạt trần, chặn reactivate giỏ vượt trần, chặn vượt hạn mức giá trị đơn kể cả khi `UPDATE`, chặn vượt 5 đơn `PENDING`).
  - **130 Indexes** (gồm partial index `idx_orders_user_pending`, `idx_orders_completed_customer`, covering index `idx_product_images_product_primary_order (... INCLUDE (image_url))`, `idx_storage_cleanup_pending`, hash index `idx_product_images_storage_url`) & **316 Constraints** (`46` PK, `90` FK, `33` UNIQUE, `147` CHECK) & **36 Sequences**.
- `permissions/001_db_roles_and_grants.sql` & `026_v110_reporting_security_hardening.sql`: Cấp quyền tối thiểu cho `lucid_owner`, `lucid_app` (không có DDL, bị chặn gọi trực tiếp 4 trigger nội bộ), `lucid_report_reader` (chỉ đọc 12 views & cột phi nhạy cảm `users`), và **thu hồi hoàn toàn quyền bảng/view/sequence/routine khỏi `anon` & `authenticated`** (`0` table grants, `0` routine grants).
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
# 1. Sao lưu định dạng nén custom (-Fc) từ PostgreSQL (ví dụ lucid_test)
$PG_BIN = "$env:LOCALAPPDATA\Programs\PostgreSQL\16\pgsql\bin"
& "$PG_BIN\pg_dump.exe" -h 127.0.0.1 -p 5432 -U postgres -Fc -f "C:\temp\lucid_backup.dump" lucid_test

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

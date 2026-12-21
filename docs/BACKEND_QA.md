# LUCID — Báo cáo Kiểm thử & Nghiệm thu Backend (T17 / Gate 3)

- **Ngày xác minh**: `2026-12-02`
- **Cơ sở dữ liệu kiểm thử**: PostgreSQL 16.16 local tách biệt (`lucid_test`, kết nối bằng tài khoản giới hạn quyền `lucid_app` và kiểm tra tách biệt `lucid_report_reader`).
- **Kết quả tổng quan**: **PASS (24/24 test cases across 7 test suites, 0 lỗi ESLint, 0 cảnh báo `pg`)**.

## 1. Tổng hợp kết quả kiểm thử tự động (Vitest + Supertest)

| Suite | Phạm vi Task | Số test | Kết quả | Thời gian |
|---|---|---|---|---|
| `tests/health.test.js` | `T03`, `T06` (`/health`, `/ready`, headers, 404) | 4 | **PASS** | 58ms |
| `tests/schema.test.js` | `T04` (38 bảng, ràng buộc, migration idempotent) | 3 | **PASS** | 306ms |
| `tests/seed_and_roles.test.js` | `T05` (Seed idempotent + 3 DB roles giới hạn quyền) | 3 | **PASS** | 1,063ms |
| `tests/auth_rbac_catalog.test.js` | `T06`, `T07`, `T08` (`TC-01`, `TC-02`, `TC-15`, Cookie/CSRF, 5-role RBAC, IDOR, Catalog) | 4 | **PASS** | 2,528ms |
| `tests/inventory_promotions_pricing.test.js` | `T09`, `T10`, `T11`, `T12` (`TC-03`, `TC-08..11`, MAC, stale check, 5 loại KM) | 3 | **PASS** | 2,326ms |
| `tests/orders_concurrency_lifecycle.test.js` | `T13`, `T14` (`TC-04..07`, `TC-16`, `TC-19`, `TC-20`, `TC-22`, Concurrency, `DELIVERY_FAILED` reconcile) | 4 | **PASS** | 2,804ms |
| `tests/returns_reviews_reports.test.js` | `T15`, `T16`, `T17` (`TC-12..14`, `TC-17`, `TC-18`, `TC-21`, Exchange, Reviews, 10 Views, `EXPLAIN ANALYZE`) | 3 | **PASS** | 2,825ms |
| **Tổng cộng** | **`T03–T17`** | **24** | **100% PASS** | **16.83s** |

## 2. Xác minh 32 Đối tượng SQL Nâng cao (Migrations `006–009`)
- **8 Functions (`006_sql_functions.sql`)**: `fn_calculate_average_cost`, `fn_get_available_stock`, `fn_calculate_discount`, `fn_calculate_order_total`, `fn_validate_voucher`, `fn_check_return_eligibility`, `fn_check_review_eligibility`, `fn_calculate_refund` — toàn bộ chạy ổn định trong `lucid_dev` & `lucid_test`.
- **8 Stored Procedures (`007_sql_procedures.sql`)**: `sp_receive_stock`, `sp_issue_stock`, `sp_adjust_inventory`, `sp_create_order`, `sp_cancel_order`, `sp_confirm_delivery`, `sp_process_return`, `sp_process_refund` — không tự `COMMIT`/`ROLLBACK` trong transaction caller; khóa hàng theo thứ tự ID tăng dần chống deadlock.
- **6 Nhóm Trigger (`005` + `008_sql_triggers.sql`)**: `trg_update_timestamp`, `trg_inventory_audit` (chặn cập nhật trực tiếp tồn kho ngoài procedure), `trg_validate_order_transition`, `trg_order_status_history` (đầu mối duy nhất ghi lịch sử đơn hàng), `trg_validate_return` + `trg_validate_return_items`, `trg_validate_review`.
- **10 Views (`009_sql_views.sql`)**: `vw_product_catalog`, `vw_inventory_summary`, `vw_low_stock`, `vw_order_details`, `vw_daily_revenue`, `vw_monthly_revenue`, `vw_monthly_profit`, `vw_best_selling_products`, `vw_customer_statistics`, `vw_promotion_performance` — toàn bộ đọc được bởi `lucid_report_reader` trong khi `lucid_report_reader` vẫn bị từ chối đọc trực tiếp bảng `users` (`password_hash`).

## 3. Lỗi phát hiện trong quá trình kiểm thử & Đã sửa tận gốc
1. **Tên cột địa chỉ (`addresses.street_address`)**: Phát hiện `orders.service.js` và `seedDemoOps.js` tham chiếu nhầm `address_line` → sửa về `street_address` khớp Migration `001`.
2. **Suy luận kiểu tham số PostgreSQL trong `moderateReview`**: `CASE WHEN $1 = 'HIDDEN' THEN $2 ELSE NULL END` gây lỗi ép kiểu khi `$2` là `NULL` → ép kiểu tường minh `$1::varchar`, `$2::text`.
3. **Cảnh báo `pg@9` concurrent single-client query trong `calculateCartPricing`**: Chuyển 3 truy vấn đọc ưu đãi bên trong transaction sang `await` tuần tự trên cùng `pg.Client` → 0 cảnh báo.

## 4. Kết luận Gate 3
- Không còn lỗi mức Critical/High ở tầng Database và Backend API.
- Toàn bộ 22 kịch bản kiểm thử SRS (`TC-01` → `TC-22`) đã được chứng minh bằng kiểm thử tự động thực thi trên PostgreSQL thật.
- **Gate 3: ĐẠT (Chuyển sang giai đoạn phát triển Frontend T18–T27).**

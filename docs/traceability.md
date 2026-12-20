# traceability.md — LUCID | Ma Trận Truy Vết Yêu Cầu (`FR / BR / NFR / TC / T32–T41`)

> **Ngày lập**: 2026-12-02 | **Cập nhật lần cuối**: 2026-12-03 (Chốt **T41 Independent Final Audit** trên tập mã nguồn cuối sau sửa `H-01`, `M-01..M-03`, `L-01..L-05`).
> **Quy ước trạng thái bằng chứng**:
> - `VERIFIED`: Đã xác minh trực tiếp bằng kiểm thử thực tế (PostgreSQL thật `lucid_test`/`lucid_e2e`, Supertest, Vitest, Playwright Chromium, `pg_dump`/`pg_restore`, `EXPLAIN ANALYZE` hoặc kiểm toán mã nguồn độc lập) sau lần chỉnh sửa cuối.
> - `PARTIAL`: Phần cốt lõi đã xác minh trên môi trường cục bộ/test, còn hạng mục có điều kiện ghi rõ nguyên nhân (ví dụ chưa đẩy/triển khai các commit cục bộ `T32–T41` lên production theo đúng chỉ thị của Project Owner).
> - `FAILED` / `BLOCKED` / `NOT TESTED` / `NOT APPLICABLE`: Ghi rõ nguyên nhân nếu có (hiện tại: **0 `FAILED`**, **0 `BLOCKED`**).
> **Báo cáo chi tiết**: [TEST_REPORT.md](TEST_REPORT.md) · [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md) · [FINAL_REPORT.md](FINAL_REPORT.md).

---

## 1. Ma trận 8 Phân hệ Chức năng (`FR-01` → `FR-08`)

| Mã FR | Phân hệ | Vai trò chính | Bảng CSDL | Đối tượng SQL chính | Task triển khai | Bằng chứng kiểm thử | Trạng thái |
| --- | --- | --- | --- | --- | --- | --- | :---: |
| `FR-01` | Tài khoản, Phiên & Phân quyền (5 vai trò) | Tất cả 5 vai trò | `roles`, `users`, `user_roles`, `addresses` | `trg_update_timestamp`, `uq_users_email_lower` | `T04, T05, T07, T20, T23, T32` | `auth_rbac_catalog.test.js`, `auth_remediation.test.js` (15), `session.test.js` (4), `e2e/product.spec.js` (5 roles) | `VERIFIED` |
| `FR-02` | Sản phẩm, SKU & Gallery ảnh | `ADMIN`, `GUEST`, `CUSTOMER` | `categories`, `brands`, `products`, `colors`, `sizes`, `product_variants`, `product_images` | `vw_product_catalog`, `uq_product_images_one_primary` (`011`) | `T04, T05, T08, T19, T23, T33, T34, T35` | `auth_rbac_catalog.test.js`, `validation_upload_remediation.test.js`, `admin_remediation.test.js`, `gallery_pagination_remediation.test.js`, `e2e/{product,workflow}.spec.js` | `VERIFIED` |
| `FR-03` | Kho hàng, Giá vốn MAC & Kiểm kê | `WAREHOUSE_STAFF`, `ADMIN` | `suppliers`, `inventory`, `stock_receipts/_items`, `stock_issues/_items`, `stock_movements`, `stock_checks/_items` | `vw_inventory_summary`, `vw_low_stock`, `fn_calculate_average_cost`, `fn_get_available_stock`, `sp_receive_stock`, `sp_issue_stock`, `sp_adjust_inventory`, `trg_inventory_audit` | `T04, T05, T09, T10, T14, T15, T24, T34, T35, T38` | `inventory_promotions_pricing.test.js`, `gallery_pagination_remediation.test.js`, `e2e/workflow.spec.js`, `T38` 15 invariants | `VERIFIED` |
| `FR-04` | Mua sắm, Giỏ hàng, Ví Voucher & Pricing | `CUSTOMER` | `carts`, `cart_items`, `wishlists`, `user_saved_vouchers` (`010`) | `fn_get_available_stock`, `fn_validate_voucher`, `fn_calculate_discount`, `fn_calculate_order_total` | `T12, T13, T20, T21, 010` | `inventory_promotions_pricing.test.js`, `saved_vouchers_flashsale_search.test.js`, `auth_rbac_catalog.test.js` (giỏ trống khi đăng ký), `orders_concurrency_lifecycle.test.js` và `e2e/workflow.spec.js` (xóa toàn bộ giỏ) | `VERIFIED` |
| `FR-05` | Khuyến mãi (5 loại) & Voucher | `PROMOTION_STAFF`, `ADMIN` | `promotions`, `promotion_products`, `vouchers`, `promotion_gifts`, `promotion_usages`, `user_saved_vouchers` | `vw_promotion_performance`, `fn_validate_voucher`, `fn_calculate_discount` | `T11, T12, T13, T14, T25, T34, T35` | `inventory_promotions_pricing.test.js`, `admin_remediation.test.js`, `gallery_pagination_remediation.test.js`, `e2e/workflow.spec.js` | `VERIFIED` |
| `FR-06` | Đơn hàng & Vòng đời COD | `CUSTOMER`, `ORDER_STAFF`, `WAREHOUSE_STAFF`, `ADMIN` | `orders`, `order_items`, `order_status_history`, `payments` | `vw_order_details`, `sp_create_order`, `sp_cancel_order`, `sp_confirm_delivery`, `trg_order_status_history`, `trg_validate_order_transition` | `T13, T14, T21, T22, T26, T38` | `orders_concurrency_lifecycle.test.js` (5), `e2e/workflow.spec.js`, `T39` 8-user stock race | `VERIFIED` |
| `FR-07` | Đổi trả 7 ngày, Hoàn tiền & Đánh giá | `CUSTOMER`, `ORDER_STAFF`, `WAREHOUSE_STAFF`, `ADMIN` | `returns`, `return_items`, `return_status_history`, `refunds`, `reviews` | `fn_check_return_eligibility`, `fn_check_review_eligibility`, `fn_calculate_refund`, `sp_process_return`, `sp_process_refund`, `trg_validate_return`, `trg_validate_review` | `T15, T22, T26` | `returns_reviews_reports.test.js` (3), `e2e/workflow.spec.js` | `VERIFIED` |
| `FR-08` | Dashboard & 7 Nhóm Báo cáo | `ADMIN`, nhân viên theo phạm vi | Toàn bộ bảng giao dịch/kho/KM | `vw_daily_revenue`, `vw_monthly_revenue`, `vw_monthly_profit`, `vw_best_selling_products`, `vw_customer_statistics`, `vw_promotion_performance`, `vw_inventory_summary`, `vw_low_stock` | `T16, T27, T33` | `returns_reviews_reports.test.js`, `validation_upload_remediation.test.js` (15), `T39` load & `EXPLAIN ANALYZE` | `VERIFIED` |

---

## 2. Ma trận Đầy đủ 53 Quy tắc Nghiệp vụ (`BR-01` → `BR-53`)

### 2.1. Sản phẩm (`BR-01` – `BR-09`)

| Mã BR | Tóm tắt quy tắc | Quyết định | Cơ chế đảm bảo (DB / Backend) | Bằng chứng xác minh | Trạng thái |
| --- | --- | --- | --- | --- | :---: |
| `BR-01` | SP thuộc đúng 1 thương hiệu & 1 danh mục chính | `DEC-01` | FK `NOT NULL` `category_id`, `brand_id` | `schema.test.js`, `auth_rbac_catalog.test.js` | `VERIFIED` |
| `BR-02` | SP có nhiều ảnh & ít nhất 1 biến thể để bán | `DEC-01` | 1–N `product_images` (`uq_product_images_one_primary`), 1–N `product_variants` | `gallery_pagination_remediation.test.js`, `e2e/workflow.spec.js` | `VERIFIED` |
| `BR-03` | Mã `SKU` duy nhất toàn hệ thống | `DEC-03` | `UNIQUE(sku)` trên `product_variants` | `schema.test.js`, `auth_rbac_catalog.test.js` (`TC-02`) | `VERIFIED` |
| `BR-04` | Bộ ba `(product_id, color_id, size_id)` duy nhất | `DEC-01` | `UNIQUE(product_id, color_id, size_id)` | `schema.test.js`, `auth_rbac_catalog.test.js` (`TC-02`) | `VERIFIED` |
| `BR-05` | Giá bán riêng theo SKU; size S–XL / 36–45 / One Size | `DEC-01` | `product_variants.selling_price`, `sizes(size_type, size_code)` | `seed_and_roles.test.js`, `admin_remediation.test.js` | `VERIFIED` |
| `BR-06` | Giá bán và giá vốn không âm | `DEC-04` | `CHECK (selling_price >= 0)`, `CHECK (average_cost >= 0)`, `CHECK (unit_cost >= 0)` | `schema.test.js`, `admin_remediation.test.js` | `VERIFIED` |
| `BR-07` | Chỉ SP & biến thể `ACTIVE` được mua | `DEC-01` | Filter public API + check ở `cart`/`checkout`/`sp_create_order` | `auth_rbac_catalog.test.js`, `inventory_promotions_pricing.test.js` | `VERIFIED` |
| `BR-08` | Không xóa vật lý dữ liệu đã phát sinh giao dịch | `DEC-01` | `ON DELETE RESTRICT` + soft deactivate (`status`) | `schema.test.js`, `admin_remediation.test.js` | `VERIFIED` |
| `BR-09` | 9 danh mục thời trang & giới tính (Nam/Nữ/Unisex) | `DEC-01` | Seed 9 danh mục chuẩn + `CHECK (gender IN ...)` | `seed_and_roles.test.js`, `e2e/product.spec.js` | `VERIFIED` |

### 2.2. Kho hàng & Giá vốn (`BR-10` – `BR-19`)

| Mã BR | Tóm tắt quy tắc | Quyết định | Cơ chế đảm bảo (DB / Backend) | Bằng chứng xác minh | Trạng thái |
| --- | --- | --- | --- | --- | :---: |
| `BR-10` | Quản lý tồn 1–1 theo từng SKU | `DEC-03` | `inventory.variant_id` là `PK` kiêm `FK`; tạo cùng SKU trong tx | `schema.test.js`, `T38` invariant (`missingInventory: 0`) | `VERIFIED` |
| `BR-11` | `available = on_hand - reserved`; `0 <= reserved <= on_hand` | `DEC-03` | Cột sinh `GENERATED ALWAYS AS`, `CHECK` constraints | `schema.test.js`, `orders_concurrency_lifecycle.test.js`, `T38` (`0` violations) | `VERIFIED` |
| `BR-12` | Ngưỡng cảnh báo tồn thấp riêng từng SKU, mặc định 5 | `DEC-03` | `low_stock_threshold INTEGER NOT NULL DEFAULT 5 CHECK (>=0)`, `vw_low_stock` | `inventory_promotions_pricing.test.js` | `VERIFIED` |
| `BR-13` | Đặt đơn khóa tồn theo thứ tự SKU & tăng `reserved` ngay | `DEC-03` | `SELECT ... FOR UPDATE ORDER BY variant_id` trong `sp_create_order` | `orders_concurrency_lifecycle.test.js` (`TC-04`, `TC-05`), `T39` 8-user race | `VERIFIED` |
| `BR-14` | Hủy trước xuất giải phóng `reserved` đúng 1 lần | `DEC-03` | `sp_cancel_order` kiểm status + `FOR UPDATE` + idempotent | `orders_concurrency_lifecycle.test.js` (`TC-06`, `TC-20`, concurrent cancel), `e2e/workflow.spec.js` | `VERIFIED` |
| `BR-15` | Xuất kho giảm đồng thời `on_hand` & `reserved`, snapshot `unit_cost`, không trừ 2 lần | `DEC-03, DEC-04` | `sp_issue_stock` + partial unique `uq_stock_issues_order_posted` | `orders_concurrency_lifecycle.test.js` (`TC-07`, `TC-19`), `returns_reviews_reports.test.js` (`TC-17`) | `VERIFIED` |
| `BR-16` | Giao thất bại không tự cộng kho; chỉ hoàn sau khi nhận & kiểm tra | `DEC-18` | `return_reconciled_at` do `WAREHOUSE_STAFF` xác nhận trước khi hủy | `orders_concurrency_lifecycle.test.js`, `T38` invariant (`0` violations) | `VERIFIED` |
| `BR-17` | Mọi biến động ghi `stock_movements` (chứng từ, actor, thời gian, giá vốn) | `DEC-23` | 5 FK nguồn nullable + `actor_id` + `TIMESTAMPTZ` + audit thống nhất | `inventory_promotions_pricing.test.js`, `orders_concurrency_lifecycle.test.js`, `T38` | `VERIFIED` |
| `BR-18` | Phiếu `POSTED` bất biến; kiểm kê có lý do/duyệt & `on_hand >= reserved` | `DEC-03` | State check `DRAFT -> POSTED`, stale count guard, `sp_adjust_inventory` | `inventory_promotions_pricing.test.js` (`TC-03`) | `VERIFIED` |
| `BR-19` | Giá vốn bình quân gia quyền di động; restock theo giá vốn gốc; Transaction nguyên tử | `DEC-04, DEC-13` | `fn_calculate_average_cost`, `withTransaction(client)`, `ROLLBACK` khi lỗi | `inventory_promotions_pricing.test.js` (`TC-03`), `auth_rbac_catalog.test.js` (`TC-16`), `returns_reviews_reports.test.js` (`TC-17`) | `VERIFIED` |

### 2.3. Khuyến mãi & Voucher (`BR-20` – `BR-29`)

| Mã BR | Tóm tắt quy tắc | Quyết định | Cơ chế đảm bảo (DB / Backend) | Bằng chứng xác minh | Trạng thái |
| --- | --- | --- | --- | --- | :---: |
| `BR-20` | Đủ 5 loại KM: `PERCENTAGE`, `FLASH_SALE`, `BUY_X_GET_Y`, `VOUCHER`, `FREE_SHIPPING` | `DEC-09..12` | `CHECK (type IN ...)`, bảng cấu hình chuyên biệt + Pricing Engine | `inventory_promotions_pricing.test.js`, `admin_remediation.test.js` (5/5 loại) | `VERIFIED` |
| `BR-21` | Kiểm tra thời gian hiệu lực (`start_at < end_at`) & trạng thái `ACTIVE` | `DEC-07` | `CHECK (start_at < end_at)` + check `NOW()` tại server | `inventory_promotions_pricing.test.js` (`TC-08`, `TC-09`) | `VERIFIED` |
| `BR-22` | Kiểm soát `usage_limit`, `per_user_limit`, quota SKU Flash Sale đồng thời | `DEC-11` | `FOR UPDATE` trên `promotions`/`promotion_products`/`vouchers` + `CHECK` | `orders_concurrency_lifecycle.test.js` (`TC-22`), `T38` (`0` quota breaches) | `VERIFIED` |
| `BR-23` | Quà `BUY_X_GET_Y` đủ tồn khả dụng, giữ & xuất như hàng thường | `DEC-12` | Khóa tồn SKU quà cùng đơn, `order_items(is_gift=true)`, xuất kho & tính COGS | `inventory_promotions_pricing.test.js` (`TC-10`), `returns_reviews_reports.test.js` | `VERIFIED` |
| `BR-24` | Voucher unique code, `min_order_value`, `max_discount`, tổng/per-user limit | `DEC-10` | `UNIQUE(code)`, `fn_validate_voucher`, kiểm tra trong tx | `inventory_promotions_pricing.test.js`, `orders_concurrency_lifecycle.test.js` (`TC-22`) | `VERIFIED` |
| `BR-25` | `FREE_SHIPPING` miễn tối đa phí ship (`30.000 đ`) khi đạt ngưỡng | `DEC-10` | So sánh `merchandise_net_before_ship >= min_order_value`, cap bằng `shipping_fee` | `inventory_promotions_pricing.test.js` (`TC-11`) | `VERIFIED` |
| `BR-26` | 1 ưu đãi trực tiếp/SP + tối đa 1 Voucher + 1 Freeship/đơn | `DEC-09, DEC-10` | Thuật toán ưu tiên + tie-break tất định trong Pricing Engine | `inventory_promotions_pricing.test.js` (`TC-11`) | `VERIFIED` |
| `BR-27` | Thứ tự tính: Giá gốc → Trực tiếp/quà → Voucher → Ship → Freeship | `DEC-10, DEC-13` | `fn_calculate_order_total` + `decimal.js`, fixture `1m-200k-80k+30k-30k=720k` | `inventory_promotions_pricing.test.js` (`TC-11`) | `VERIFIED` |
| `BR-28` | Mức giảm không vượt giá trị hợp lệ; tổng thanh toán không âm | `DEC-13` | Clamp mức giảm + `CHECK (total_amount >= 0)` | `schema.test.js`, `inventory_promotions_pricing.test.js` | `VERIFIED` |
| `BR-29` | Snapshot giảm giá, `promotion_usages`; hủy giải phóng 1 lần; không sửa/xóa cấu trúc KM đã dùng | `DEC-13` | `direct_discount_amount`/`voucher_discount_amount`, `RELEASED` idempotent, `PROMOTION_HISTORY_LOCKED` | `orders_concurrency_lifecycle.test.js` (`TC-06`, `TC-20`), `admin_remediation.test.js` | `VERIFIED` |

### 2.4. Đơn hàng & COD (`BR-30` – `BR-39`)

| Mã BR | Tóm tắt quy tắc | Quyết định | Cơ chế đảm bảo (DB / Backend) | Bằng chứng xác minh | Trạng thái |
| --- | --- | --- | --- | --- | :---: |
| `BR-30` | Bắt buộc đăng nhập, giỏ hợp lệ & địa chỉ hợp lệ mới đặt đơn | `DEC-02` | `authenticate` + kiểm giỏ/SKU active + kiểm địa chỉ thuộc user | `orders_concurrency_lifecycle.test.js`, `e2e/workflow.spec.js` | `VERIFIED` |
| `BR-31` | Chỉ hỗ trợ COD; phí ship mặc định `30.000 VND` | `DEC-02` | `CHECK (method = 'COD')`, hằng số `SHIPPING_FEE = 30000` ở server | `schema.test.js`, `inventory_promotions_pricing.test.js` (`TC-11`) | `VERIFIED` |
| `BR-32` | Server tự tính lại giá/tồn/KM/tổng tiền, không tin Frontend | `DEC-06` | `POST /orders` đọc DB & tính lại trong transaction | `orders_concurrency_lifecycle.test.js`, `e2e/workflow.spec.js` | `VERIFIED` |
| `BR-33` | Lưu snapshot địa chỉ, SP/SKU/biến thể, đơn giá, giảm giá | `DEC-23` | Cột snapshot trên `orders` và `order_items` | `orders_concurrency_lifecycle.test.js`, `admin_remediation.test.js` | `VERIFIED` |
| `BR-34` | Chuỗi trạng thái chuẩn `PENDING→CONFIRMED→PACKING→SHIPPING→DELIVERED→COMPLETED` | `DEC-05` | State machine ở Service + `trg_validate_order_transition` | `orders_concurrency_lifecycle.test.js`, `e2e/workflow.spec.js` | `VERIFIED` |
| `BR-35` | Khách tự hủy ở `PENDING`/`CONFIRMED` (trước `PACKING`) | `DEC-05` | Kiểm ownership + status trong `sp_cancel_order` | `orders_concurrency_lifecycle.test.js` (`TC-06`), `e2e/workflow.spec.js` | `VERIFIED` |
| `BR-36` | Nhân viên hủy được tại `PENDING`/`CONFIRMED`/`PACKING` (trước xuất) có lý do | `DEC-05` | RBAC `ORDER_STAFF`/`ADMIN` + kiểm chưa có phiếu xuất `POSTED` + `reason` | `orders_concurrency_lifecycle.test.js` | `VERIFIED` |
| `BR-37` | `SHIPPING → DELIVERY_FAILED`, cho giao lại (`<= 3`), chỉ hủy sau kho đối soát | `DEC-18` | `delivery_attempt_count <= 3`, `return_reconciled_at IS NOT NULL` | `orders_concurrency_lifecycle.test.js`, `e2e/workflow.spec.js` (`T46`) | `VERIFIED` |
| `BR-38` | Mọi chuyển trạng thái ghi `order_status_history` (cũ/mới/actor/lý do/thời gian) | `DEC-23` | `trg_order_status_history` (1 đầu mối duy nhất) | `orders_concurrency_lifecycle.test.js`, `T38` | `VERIFIED` |
| `BR-39` | Ghi doanh thu khi `DELIVERED/COMPLETED` & COD `COLLECTED` (idempotent) | `DEC-19` | `sp_confirm_delivery` + `payments.status = 'COLLECTED'` + view báo cáo | `orders_concurrency_lifecycle.test.js`, `returns_reviews_reports.test.js` | `VERIFIED` |

### 2.5. Đổi trả & Hoàn tiền (`BR-40` – `BR-48`)

| Mã BR | Tóm tắt quy tắc | Quyết định | Cơ chế đảm bảo (DB / Backend) | Bằng chứng xác minh | Trạng thái |
| --- | --- | --- | --- | --- | :---: |
| `BR-40` | Gửi yêu cầu đổi/trả trong vòng 7 ngày từ `delivered_at`, có lý do | `DEC-05` | `fn_check_return_eligibility` + `trg_validate_return` | `returns_reviews_reports.test.js` (`TC-12`), `e2e/workflow.spec.js` | `VERIFIED` |
| `BR-41` | Tổng SL đang xử lý + đã duyệt không vượt SL đã mua của từng `order_item` | `DEC-05` | `FOR UPDATE` trên `order_items` + `trg_validate_return` | `returns_reviews_reports.test.js`, `T38` (`overReturnedItems: 0`) | `VERIFIED` |
| `BR-42` | Luồng chuẩn `REQUESTED → APPROVED/REJECTED → RECEIVED → INSPECTED → RESOLVED` | `DEC-05` | Validate transition đổi trả ở Service & Trigger + `return_status_history` | `returns_reviews_reports.test.js`, `e2e/workflow.spec.js` | `VERIFIED` |
| `BR-43` | `ORDER_STAFF` duyệt/từ chối/chốt hoàn; `WAREHOUSE_STAFF` nhận & kiểm định | `DEC-06` | RBAC tách rõ endpoint duyệt vs endpoint nhận/kiểm hàng | `returns_reviews_reports.test.js`, `e2e/workflow.spec.js` | `VERIFIED` |
| `BR-44` | Chỉ hàng đạt (`GOOD`, `restock_qty`) nhập lại tồn theo giá vốn gốc & tính lại BQ | `DEC-04, DEC-16` | `sp_process_return` + `fn_calculate_average_cost` + `stock_movements` | `returns_reviews_reports.test.js` (`TC-13`, `TC-18`), `e2e/workflow.spec.js` | `VERIFIED` |
| `BR-45` | Hàng không đạt (`DEFECTIVE_STORE`/`DAMAGED_BY_CUSTOMER`) không tăng tồn bán được | `DEC-16` | `restock_qty = 0` khi `condition <> 'GOOD'`, `CHECK` ràng buộc | `returns_reviews_reports.test.js` (`TC-13`), `T38` (`badConditionRestock: 0`) | `VERIFIED` |
| `BR-46` | Hoàn tiền mô phỏng lưu `refunds`, idempotent | `DEC-14, DEC-15` | `sp_process_refund` + `UNIQUE(refunds.return_id)` | `returns_reviews_reports.test.js` (`TC-18`, `TC-21`), `e2e/workflow.spec.js` | `VERIFIED` |
| `BR-47` | Tổng hoàn tiền không vượt số tiền COD đã thu | `DEC-14, DEC-15` | `fn_calculate_refund` + kiểm tổng `refunds.amount <= payments.amount` dưới khóa | `returns_reviews_reports.test.js`, `T38` (`refundExceedsPaidCod: 0`) | `VERIFIED` |
| `BR-48` | Đổi hàng bằng trả hàng + đơn thay thế liên kết, kiểm tồn, xử lý chênh lệch, không double count | `DEC-17` | `orders.replacement_for_order_id` + `exchange_credit_amount` + view báo cáo | `returns_reviews_reports.test.js`, `e2e/workflow.spec.js` (`T46`) | `VERIFIED` |

### 2.6. Đánh giá (`BR-49` – `BR-53`)

| Mã BR | Tóm tắt quy tắc | Quyết định | Cơ chế đảm bảo (DB / Backend) | Bằng chứng xác minh | Trạng thái |
| --- | --- | --- | --- | --- | :---: |
| `BR-49` | Chỉ người đã mua và đơn đã `DELIVERED`/`COMPLETED` được đánh giá | `DEC-05` | `fn_check_review_eligibility` + `trg_validate_review` | `returns_reviews_reports.test.js` (`TC-14`), `e2e/workflow.spec.js` | `VERIFIED` |
| `BR-50` | Điểm đánh giá từ `1` đến `5` | `DEC-05` | `CHECK (rating BETWEEN 1 AND 5)` + Zod | `returns_reviews_reports.test.js`, `e2e/workflow.spec.js` | `VERIFIED` |
| `BR-51` | Mỗi `order_item_id` tối đa 1 đánh giá | `DEC-05` | `UNIQUE(order_item_id)` trên `reviews` | `returns_reviews_reports.test.js`, `T38` (`0` duplicate reviews) | `VERIFIED` |
| `BR-52` | Khách chỉ được sửa đánh giá của chính mình | `DEC-06` | Ownership check `review.user_id === req.user.userId` | `returns_reviews_reports.test.js`, `e2e/workflow.spec.js` | `VERIFIED` |
| `BR-53` | Chỉ `ADMIN` được ẩn/hiện đánh giá vi phạm | `DEC-06` | `requireRoles('ADMIN')` cập nhật `reviews.status` | `returns_reviews_reports.test.js` | `VERIFIED` |

---

## 3. Ma trận 10 Yêu cầu Phi chức năng (`NFR-01` → `NFR-10`)

| Mã NFR | Mô tả tóm tắt | Bằng chứng kiểm chứng mới nhất | Trạng thái |
| --- | --- | --- | :---: |
| `NFR-01` | Bảo mật Auth (`lucid-sha256-bcrypt-v1:`, JWT/HttpOnly Cookie/CSRF constant-time, `token_version`, RBAC, rate limit IP + IP/email, khôi phục phiên single-flight) | `auth_rbac_catalog.test.js`, `auth_remediation.test.js` (17), `session.test.js` (4), `e2e/product.spec.js` (5 roles + real Chromium concurrent 401 refresh) | `VERIFIED` |
| `NFR-02` | SQL tham số hóa, Zod + real calendar date + `best-sellers` `limit` validation, Helmet, CORS allowlist, ẩn secret/stack/giá vốn, decode ảnh `sharp` khớp chặt format & chặn WebP động | `validation_upload_remediation.test.js` (16), `npm audit` = `0` vuln, secret scan `0` hits, OpenAPI `0` leaks | `VERIFIED` |
| `NFR-03` | 3 DB Roles tối thiểu (`lucid_owner`, `lucid_app`, `lucid_report_reader`) | `seed_and_roles.test.js` (3), `T38` (`lucid_app` DDL `42501`, `lucid_report_reader` write `42501`) | `VERIFIED` |
| `NFR-04` | ACID Transaction 1 client, khóa tăng dần, concurrency, idempotency, rollback toàn phần | `orders_concurrency_lifecycle.test.js` (5), `gallery_pagination_remediation.test.js`, `T38` (15 invariants = `0`), `T39` 8-user stock race (`0` oversell) | `VERIFIED` |
| `NFR-05` | `NUMERIC(15,2)`/`(15,4)` + `decimal.js`, `BIGINT` string, `TIMESTAMPTZ` + `Asia/Ho_Chi_Minh` | `inventory_promotions_pricing.test.js`, `returns_reviews_reports.test.js`, `validation_upload_remediation.test.js` | `VERIFIED` |
| `NFR-06` | Truy vấn/API phổ biến `< 2s` trên môi trường test; `EXPLAIN ANALYZE` cho index | [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md): 818 reqs, `0.00%` 5xx, P95 `20.60–108.95ms`, `EXPLAIN ANALYZE` `0.049–0.429ms` | `VERIFIED` |
| `NFR-07` | Responsive `375/768/1024/1440`, 4 trạng thái UI, Modal `<dialog>` circular focus trap, keyboard, WCAG 2.1 AA, Luxury Minimalism | `e2e/product.spec.js`: `0` tràn ngang ở 4 breakpoint, circular `Tab`/`Shift+Tab`/Esc/focus restore PASS, `axe-core` `0` violations | `VERIFIED` |
| `NFR-08` | Kiến trúc Modular Monolith sạch, 1 tầng transaction, không mock nghiệp vụ trong kiểm thử tích hợp/E2E | **85** Backend integration tests (`lucid_test`) + **22** Playwright E2E (`lucid_e2e`) chạy DB thật 100%; Independent Audit & Closure `PASS` | `VERIFIED` |
| `NFR-09` | `.env.example`, fresh migration (`001–011`), `pg_dump`/`pg_restore`, deploy config tests, phát hành & kiểm chứng HTTPS live, `README` Windows | `T38` fresh migration & `pg_dump/pg_restore` (`0` diff/39 bảng) + `T39` deploy config tests (13) + `T47` áp dụng `011_product_image_primary` trên Supabase (`0` security lints) + đẩy `main` (`2cf326e`) + Vercel Deploy `dpl_8p2kbmeY4xf8Nh3qWzeWX4gwGknH` `READY` (`0` runtime errors) + `21/21` live HTTPS & 10-route Chromium QA PASS | `VERIFIED` |
| `NFR-10` | Không sao chép tài sản Gucci, ảnh hợp pháp, dữ liệu demo minh bạch, không lộ secret | Kiểm tra ảnh/UI (`0` tài sản Gucci), `0` secret trong `230` tracked files, Independent Audit mục #15 `PASS` | `VERIFIED` |

---

## 4. Ma trận 22 Kịch bản Kiểm thử Cốt lõi SRS (`TC-01` → `TC-22`) & Hậu kiểm (`PA-01` → `PA-15`)

| Mã TC | Kịch bản kiểm thử | File xác minh thực tế | Trạng thái |
| --- | --- | --- | :---: |
| `TC-01` | Đăng ký email trùng (case-insensitive) bị từ chối `409`, chặn role escalation | `backend/tests/schema.test.js`, `backend/tests/auth_rbac_catalog.test.js` | `VERIFIED` |
| `TC-02` | Tạo biến thể trùng `SKU` hoặc trùng `(product, color, size)` bị từ chối | `backend/tests/schema.test.js`, `backend/tests/auth_rbac_catalog.test.js` | `VERIFIED` |
| `TC-03` | Phiếu nhập kho cập nhật `on_hand`, MAC `100×150k + 50×180k = 160k`, audit & bất biến sau `POSTED` | `backend/tests/inventory_promotions_pricing.test.js` | `VERIFIED` |
| `TC-04` | Đặt hàng vượt tồn khả dụng (`available`) bị từ chối `409` | `backend/tests/orders_concurrency_lifecycle.test.js` | `VERIFIED` |
| `TC-05` | Concurrency thật (`Promise.all`): 2 khách mua 4 khi tồn = 5 → đúng 1 thắng, `0` oversell | `backend/tests/orders_concurrency_lifecycle.test.js`, `T39` 8-user race | `VERIFIED` |
| `TC-06` | Khách hủy đơn trước `PACKING` giải phóng `reserved` & lượt KM | `backend/tests/orders_concurrency_lifecycle.test.js`, `frontend/e2e/workflow.spec.js` | `VERIFIED` |
| `TC-07` | Xuất kho đơn hàng giảm đồng thời `on_hand` và `reserved`, snapshot `unit_cost`, không trừ 2 lần | `backend/tests/orders_concurrency_lifecycle.test.js`, `frontend/e2e/workflow.spec.js` | `VERIFIED` |
| `TC-08` | Voucher hết hạn / chưa hiệu lực / không đạt `min_order_value` bị từ chối | `backend/tests/inventory_promotions_pricing.test.js` | `VERIFIED` |
| `TC-09` | Voucher vượt `usage_limit` hoặc `per_user_limit` bị từ chối | `backend/tests/inventory_promotions_pricing.test.js` | `VERIFIED` |
| `TC-10` | `BUY_X_GET_Y` khi hết tồn kho quà tặng không áp dụng (`GIFT_OUT_OF_STOCK`) | `backend/tests/inventory_promotions_pricing.test.js` | `VERIFIED` |
| `TC-11` | Thứ tự tính tiền chính xác `1.000.000 − 200.000 − 80.000 + 30.000 − 30.000 = 720.000 đ` | `backend/tests/inventory_promotions_pricing.test.js` | `VERIFIED` |
| `TC-12` | Yêu cầu đổi/trả quá 7 ngày từ `delivered_at` bị từ chối `422` | `backend/tests/returns_reviews_reports.test.js` | `VERIFIED` |
| `TC-13` | Hàng trả không đạt (`DEFECTIVE_STORE`/`DAMAGED_BY_CUSTOMER`) không tăng tồn bán được | `backend/tests/returns_reviews_reports.test.js` | `VERIFIED` |
| `TC-14` | Chặn đánh giá chưa mua / chưa nhận hàng, `UNIQUE(order_item_id)`, Admin ẩn đánh giá | `backend/tests/returns_reviews_reports.test.js`, `frontend/e2e/workflow.spec.js` | `VERIFIED` |
| `TC-15` | Sai vai trò / IDOR bị chặn `403`, thu hồi ngay JWT qua `token_version` | `backend/tests/auth_rbac_catalog.test.js`, `frontend/e2e/product.spec.js` | `VERIFIED` |
| `TC-16` | Tiêm lỗi giữa transaction làm `ROLLBACK` toàn bộ không để rác dữ liệu | `backend/tests/auth_rbac_catalog.test.js` | `VERIFIED` |
| `TC-17` | Nhập lô mới giá vốn khác không làm đổi lợi nhuận gộp đơn đã xuất trước đó | `backend/tests/returns_reviews_reports.test.js` | `VERIFIED` |
| `TC-18` | Hoàn tiền một phần cập nhật chính xác Doanh thu thuần & Lợi nhuận gộp khớp tính tay | `backend/tests/returns_reviews_reports.test.js` | `VERIFIED` |
| `TC-19` | Xuất kho lặp (idempotency) bị chặn `409`, không trừ tồn lần 2 | `backend/tests/orders_concurrency_lifecycle.test.js` | `VERIFIED` |
| `TC-20` | Hủy đơn lặp / đồng thời (`Promise.all` → `[200, 409]`) không giải phóng `reserved`/quota lần 2 | `backend/tests/orders_concurrency_lifecycle.test.js` (`T38`) | `VERIFIED` |
| `TC-21` | Hoàn tiền lặp / vượt COD đã thu bị chặn an toàn (`UNIQUE(return_id)`) | `backend/tests/returns_reviews_reports.test.js` | `VERIFIED` |
| `TC-22` | Concurrency thật (`Promise.all`): 2 khách tranh lượt cuối Voucher / Flash Sale → đúng 1 thắng | `backend/tests/orders_concurrency_lifecycle.test.js` | `VERIFIED` |
| `PA-01..03` | Khôi phục phiên single-flight, `lucid-sha256-bcrypt-v1:` (>72B UTF-8), CSRF + rate limit `/auth/refresh` | `backend/tests/auth_remediation.test.js` (15), `frontend/tests/session.test.js` (4), `frontend/e2e/product.spec.js` | `VERIFIED` |
| `PA-04..05` | Validation ngày lịch dương (7 báo cáo + `/admin/orders`, auth trước validate) & decode ảnh thực `sharp` | `backend/tests/validation_upload_remediation.test.js` (15) | `VERIFIED` |
| `PA-06..08` | Admin CRUD sửa đầy đủ (5 loại KM + khóa lịch sử + giá SKU), gallery transactional (`011`), phân trang & lọc chuẩn (`H-01` fixed) | `backend/tests/admin_remediation.test.js` (11), `backend/tests/gallery_pagination_remediation.test.js` (5), `frontend/e2e/{product,workflow}.spec.js` | `VERIFIED` |
| `PA-09..15` | Modal `<dialog>` circular focus trap + WCAG 2.1 AA, Playwright E2E tái lập (`npm run test:e2e`), `T38` DB/backup-restore, `T39` perf/deploy config, `T40` OpenAPI 121/121 & docs, `T41` Independent Audit (`PASS`) | `frontend/e2e/` (22), `frontend/tests/vercel.test.js` (9), `backend/tests/deployment_config.test.js` (4), `js-yaml` strict + route diff, Independent Auditor Sign-Off | `VERIFIED` |
| `PA-16..20` | Closure Audit `349bc64` (`T43–T48`): `NEW-M01..M02`, `NEW-L01..L04`, CSRF `timingSafeEqual`, IP+email login limiter, animated WebP rejection, Admin SRS UI (Colors/Sizes, Category `parentId`, Promo status, Voucher pagination), E2E (`EXCHANGE`, `DELIVERY_FAILED`, `Stock Check`, `BUY_X_GET_Y`, concurrent 401) & Live Production Release | `backend/tests/*_remediation.test.js` (85/85), `frontend/e2e/{product,workflow}.spec.js` (22/22), Supabase `011` (`0` lints), Vercel `dpl_8p2kbmeY4xf8Nh3qWzeWX4gwGknH` (`READY`, `21/21` HTTPS + 10-route Chromium PASS) | `VERIFIED` |

---

## 5. Ánh xạ Schema, OpenAPI & Giao diện Hiện hành

- **PostgreSQL Schema (`001–011`)**: **39 bảng** (`36` SRS core + `#37 schema_migrations` + `#38 return_status_history` + `#39 user_saved_vouchers`), **10 views**, **15 functions** (`8` domain + `7` trigger), **8 procedures**, **25 triggers**, **98 indexes** (gồm `uq_product_images_one_primary` đã áp dụng trên cả local và Supabase production), **258 constraints** ([ERD.md](ERD.md), [DATA_DICTIONARY.md](DATA_DICTIONARY.md), [NORMALIZATION.md](NORMALIZATION.md), [database/README.md](../database/README.md)).
- **Hợp đồng REST API `/api/v1`**: [openapi.yaml](openapi.yaml) — **97 paths**, **121 operations** khớp **121 / 121** Express routes (`js-yaml` strict parse `OK`, `289` `$ref`, `0` lỗi).
- **Giao diện (`34+` màn hình)**: 17 nhóm Storefront (`SF-01..17` + Ví Voucher `/account/vouchers` + `BrandBannerSlider`) & 17 nhóm Admin (`AD-01..17` + `/admin/profile` + full Edit Modals + Colors/Sizes Modals + Category `parentId` + Gallery Manager + Multi-page Pagination gồm Vouchers).


---

## Phụ lục Truy vết Yêu cầu `v1.1.0` (`V110-01..V110-30`, `2026-12-13`)

> Ma trận đầy đủ dạng CSV kèm bằng chứng chi tiết lưu tại `C:/ProjectGit/LUCID-V110-FINAL-AUDIT/REQUIREMENT_TRACEABILITY.csv`. Tóm tắt trạng thái nghiệm thu trung thực:

| Nhóm yêu cầu | Mã yêu cầu | Trạng thái Staging/Local | Trạng thái Production | Ghi chú bằng chứng |
| --- | --- | :---: | :---: | --- |
| Clean Rebuild & Bảo toàn v1.0.1 | `V110-01`, `V110-02`, `V110-04` | **PASS** | **PASS (chưa cutover)** | Branch sạch từ `3f64baf`, bảo toàn TLS CA + SAVEPOINT + 45 fix cũ; diễn tập reset giữ đủ `126` tài khoản trùng SHA-256. |
| Reset Supabase & Reset R2 cũ | `V110-03`, `V110-05` | **PASS (Diễn tập & Backup)** | **BLOCKED (Chờ xác nhận Owner)** | `rehearseReset.js` đạt `--dry-run`/`--rollback`/`--simulate-failure` trên `41` bảng; `2.000` ảnh R2 cũ đã backup SHA-256, chưa xóa production vì chờ duyệt cutover. |
| Dataset 5.000+ & Chất lượng ảnh CC BY 4.0 | `V110-06`..`V110-11` | **PASS** | Chờ Cutover | `6.968` dòng nghiệp vụ, `649` SP (9 danh mục: 8×73 + 65), `695` ảnh WebP CC BY 4.0 (Zenodo + ABO), `0` ảnh stock/giả mạo, đối soát R2 `695/695`. |
| Cloudflare R2 thay Vercel Blob | `V110-12` | **PASS** | Chờ Cutover | `STORAGE_DRIVER=r2` + `storage_cleanup_jobs` + `writeProductImage` ngoài TX; giữ phương án rollback Vercel Blob; `r2.dev` chờ chốt Custom Domain. |
| Membership 4 hạng & Quản trị | `V110-13`..`V110-17` | **PASS** | Chờ Cutover | Migration `020` + `026`, `membership.test.js` (`9/9`), `v110_reporting_security_audit.test.js` (`5/5`), `membership.spec.js` & `v110-audit-uat.spec.js` PASS. |
| Strict Cart Limit, Order Limit & 5 PENDING | `V110-18`..`V110-22` | **PASS** | Chờ Cutover | Migrations `021–023`, `026`; `cart_sku_limit.test.js` (`8/8`), `order_value_limit.test.js` (`8/8`), `pending_order_limit.test.js` (`5/5`) kèm concurrent & stale snapshot tests PASS. |
| PostgreSQL Integrity, Optimization & Reports | `V110-23`..`V110-25` | **PASS** | Chờ Cutover | `18/18` bất biến = `0` vi phạm; `Index Only Scan` (`0.004–0.005 ms`); API P50 `0.67–35.04 ms`, `0%` lỗi; `vw_membership_tier_summary` & `vw_pending_orders_summary`. |
| Bảo mật, UAT 6 tác nhân, Backup/Restore & Docs | `V110-26`..`V110-29` | **PASS** *(GitHub Native toggle chờ Owner)* | Chờ Cutover | `0` secrets, `0` npm vulns, `0` grants `anon`/`authenticated`, `152` Backend + `22` Frontend + Chromium/Firefox/WebKit E2E + 6-Actor UAT PASS. |
| Nghiệm thu triển khai thực tế | `V110-30` | **PASS (Staging)** | **BLOCKED (Chờ xác nhận Cutover)** | Production read-only smoke `6/6` `200 OK` (vẫn là `v1.0.1`); chưa triển khai `v1.1.0` & chưa tạo tag `v1.1.0` cho đến khi chủ dự án duyệt cutover. |
## Traceability v1.2.0

| Yêu cầu | Thiết kế / triển khai | Kiểm thử |
| --- | --- | --- |
| V120-02..06 xóa, lưu trữ, phân quyền | `037`, lifecycle router, LifecycleDelete, existing cancellation routine | `data_lifecycle.test.js`, `setup_roles_resilience.test.js` |
| V120-07 chi tiết kho, phiếu nháp | `038`, inventory service/router, AdminStockDocumentDetailPage | `inventory_promotions_pricing.test.js`, `v120-warehouse.spec.js` |
| V120-08..09 giới hạn đơn và selected checkout | `036`, shopping/order/pricing service, CartPage/CheckoutPage | `cart_sku_limit.test.js`, `order_value_limit.test.js`, `pending_order_limit.test.js` và E2E tương ứng |
| V120-10..11 toàn vẹn dữ liệu, ảnh R2 | Migration runner, role grants, storage cleanup | `schema.test.js`, `v113_financial_redelivery_and_r2.test.js`, diễn tập restore/R2 stage |
| V120-12..16 kiểm thử, Git, tài liệu, phát hành và bàn giao | Nhánh `feature/v1.2.0`, báo cáo nghiệm thu ngoài repository | Báo cáo nghiệm thu chứa kết quả thực tế và mục còn chờ |

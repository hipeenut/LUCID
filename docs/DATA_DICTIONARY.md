# DATA_DICTIONARY.md — LUCID | Từ Điển Dữ Liệu Vật Lý PostgreSQL (49 Bảng — 36 Bảng Nền + 13 Bảng Mở Rộng)

> **Ngày lập**: 2026-12-02 | **Cập nhật lần cuối**: 2026-12-18 (Đồng bộ `v1.1.3` — `LUCID-09` theo **30 migrations `001–014`, `020–035`**, **49 bảng gốc**, **444 cột**, **335 cột `NOT NULL`**, **139 indexes**, **339 constraints** [`49 PK / 96 FK / 34 UNIQUE / 160 CHECK`], **38 sequences**, **49/49 bảng bật RLS**).
> **Chuẩn toàn cục**:
> - Khóa chính tự tăng: `BIGINT GENERATED ALWAYS AS IDENTITY` (truyền ra API JSON dạng `string`).
> - Tiền tệ VND: `NUMERIC(15,2)` (làm tròn nguyên `ROUND_HALF_UP`, lưu `.00`).
> - Giá vốn: `NUMERIC(15,4)` (giữ 4 số thập phân tránh sai số tích lũy bình quân di động).
> - Số lượng: `INTEGER`. Thời gian: `TIMESTAMPTZ` (mặc định `NOW()`, báo cáo quy đổi `Asia/Ho_Chi_Minh`).
> - Quy tắc `ON DELETE`: Dùng `RESTRICT` trên mọi bảng cha đã phát sinh giao dịch (soft deactivate bằng `status`); chỉ dùng `CASCADE` cho bảng phụ thuộc nội bộ không mang giá trị kế toán độc lập (như `cart_items`, `wishlists`, `user_roles`, chi tiết phiếu `DRAFT` chưa post).

---

## Thứ tự tạo bảng theo phụ thuộc FK (30 Migrations `001–014`, `020–035`)

1. `schema_migrations` *(kỹ thuật — quản lý bởi `backend/src/db/migrate.js`)*
2. `001_init_users_catalog.sql`: `roles` → `users` → `user_roles` → `addresses` → `categories` → `brands` → `products` → `colors` → `sizes` → `product_variants` → `product_images` → `wishlists`
3. `002_inventory_base_and_promotions.sql`: `suppliers` → `inventory` → `promotions` → `promotion_products` → `vouchers` → `promotion_gifts`
4. `003_carts_orders_payments_usages.sql`: `carts` → `cart_items` → `orders` → `order_items` → `order_status_history` → `payments` → `promotion_usages`
5. `004_returns_refunds_reviews_and_stock_docs.sql`: `returns` → `return_items` → `refunds` → `reviews` → `return_status_history` + `ALTER TABLE orders ADD CONSTRAINT fk_orders_source_return` + `stock_receipts` → `stock_receipt_items` → `stock_issues` → `stock_issue_items` → `stock_checks` → `stock_check_items` → `stock_movements`
6. `005_indexes_and_timestamp_triggers.sql` → `009_sql_views.sql` (`006_sql_functions.sql`, `007_sql_procedures.sql`, `008_sql_triggers.sql`): 24 index ban đầu, 19 timestamp triggers, 8 domain functions, 8 stored procedures, 6 nhóm triggers nghiệp vụ, 10 views báo cáo & vận hành
7. `010_user_saved_vouchers.sql`: `#39 user_saved_vouchers` + `idx_user_saved_vouchers_voucher_id`
8. `011_product_image_primary.sql`: chuẩn hóa gallery hiện có + partial unique index `uq_product_images_one_primary` trên `product_images(product_id) WHERE is_primary`
9. `012_retire_cart_order_enhancements.sql`: dọn các đối tượng SQL thử nghiệm ngoài baseline `69d752f`
10. `013_audit_remediation.sql` & `014_audit_final_hardening.sql`: bổ sung `refunds.cancelled_replacement_order_id`, partial unique indexes (`uq_refunds_return_payment_normal`, `uq_refunds_cancelled_replacement_payment`, `uq_stock_issue_items_issue_order_item`), +8 FK indexes nóng, `fn_calculate_return_gift_deduction`, `sp_reconcile_failed_delivery`, 6 trigger bất biến chứng từ kho (`OLD` + `NEW`), `security_invoker = true` cho 10 views, `search_path` cho toàn bộ routine và siết quyền tối thiểu DB roles.
11. `020_membership_cod_spending.sql` → `026_v110_reporting_security_hardening.sql`: thêm `#40 membership_tiers` → `#41 customer_memberships` → `#42 membership_history`, `#43 storage_cleanup_jobs`, `#44 catalog_sources` → `#45 product_provenance`, `#46 image_provenance`; thêm `products.catalog_price_basis`; cưỡng chế giới hạn giỏ/đơn/5 đơn `PENDING`; thêm 2 view báo cáo (`vw_membership_tier_summary`, `vw_pending_orders_summary`) và thu hồi quyền `anon`/`authenticated`.
12. `027_recommended_products.sql` → `029_hero_banners.sql`: thêm `#47 recommended_products`, `#48 flash_sales` (+ `order_items.flash_sale_id`), `#49 hero_banners`.
13. `030_suggestions_and_cart_limit_fix.sql` → `034_cleanup_duplicate_rls_policies.sql`: mở rộng gợi ý 15 slot, cập nhật trần giỏ theo tổng số lượng & giá trị tức thời (`fn_cart_value_limit`), bổ sung cột crop ảnh không phá hủy cho `brands` (`032`) và `hero_banners` (`033`), dọn policy RLS trùng (`034`).
14. `035_reconcile_schema_drift_and_rls.sql`: hợp nhất 3 hàm & 3 trigger bất biến định danh tài chính (`orders.user_id`, `payments.order_id`, `refunds.payment_id`), bật RLS `49/49` bảng, đồng bộ `88` policy chuẩn (`+3` `lucid_vercel_*_all` có điều kiện) và rà soát quyền tối thiểu `lucid_app`/`lucid_report_reader`.

---

## Nhóm 1 — Tài khoản, Phân quyền & Sản phẩm (12 bảng: `#01`–`#12`)

### `#01` `roles`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `role_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `role_code` | `VARCHAR(30)` | `NOT NULL` | — | `UNIQUE`, `CHECK (role_code IN ('CUSTOMER','ADMIN','WAREHOUSE_STAFF','ORDER_STAFF','PROMOTION_STAFF'))` |
| `role_name` | `VARCHAR(100)` | `NOT NULL` | — | Tên hiển thị tiếng Việt của vai trò |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |

### `#02` `users`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `user_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `email` | `VARCHAR(255)` | `NOT NULL` | — | `UNIQUE`, kèm functional index `UNIQUE(LOWER(email))`, `CHECK (email = LOWER(TRIM(email)))` |
| `password_hash` | `TEXT` | `NOT NULL` | — | Hash có phiên bản `lucid-sha256-bcrypt-v1:<bcrypt(sha256-b64, cost=12)>` bảo toàn đầy đủ mật khẩu 8–128 ký tự UTF-8/Unicode không cắt 72 byte (`DEC-26`), vẫn tương thích hash bcrypt cũ `<= 72` byte UTF-8; **không bao giờ trả về API** |
| `full_name` | `VARCHAR(150)` | `NOT NULL` | — | Họ và tên |
| `phone` | `VARCHAR(20)` | `NULL` | — | Số điện thoại liên hệ |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'ACTIVE'` | `CHECK (status IN ('ACTIVE','LOCKED'))` |
| `token_version` | `INTEGER` | `NOT NULL` | `1` | *(Bổ sung `DEC-20`)* Tăng `+1` khi đổi MK/khóa/đổi role để vô hiệu JWT cũ; `CHECK (token_version >= 1)` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua `trg_update_timestamp` |

### `#03` `user_roles`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `user_id` | `BIGINT` | `NOT NULL` | — | `PK`, `FK → users(user_id) ON DELETE CASCADE` |
| `role_id` | `BIGINT` | `NOT NULL` | — | `PK`, `FK → roles(role_id) ON DELETE RESTRICT` |
| `assigned_by` | `BIGINT` | `NULL` | — | `FK → users(user_id) ON DELETE SET NULL` (Admin thực hiện gán) |
| `assigned_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm gán vai trò |

### `#04` `addresses`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `address_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `user_id` | `BIGINT` | `NOT NULL` | — | `FK → users(user_id) ON DELETE CASCADE` |
| `recipient_name` | `VARCHAR(150)` | `NOT NULL` | — | Tên người nhận hàng |
| `phone` | `VARCHAR(20)` | `NOT NULL` | — | SĐT người nhận |
| `province` | `VARCHAR(100)` | `NOT NULL` | — | Tỉnh / Thành phố |
| `district` | `VARCHAR(100)` | `NOT NULL` | — | Quận / Huyện |
| `ward` | `VARCHAR(100)` | `NOT NULL` | — | Phường / Xã |
| `street_address` | `VARCHAR(255)` | `NOT NULL` | — | Số nhà, tên đường |
| `is_default` | `BOOLEAN` | `NOT NULL` | `FALSE` | Partial Unique `UNIQUE(user_id) WHERE is_default = TRUE` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

### `#05` `categories`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `category_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `parent_id` | `BIGINT` | `NULL` | — | `FK → categories(category_id) ON DELETE RESTRICT`, `CHECK (parent_id <> category_id)` |
| `name` | `VARCHAR(120)` | `NOT NULL` | — | Tên danh mục (cây phân cấp mở rộng; xem `LUCID-03: ACCEPTED CHANGE` — không giới hạn cứng 9 danh mục) |
| `slug` | `VARCHAR(140)` | `NOT NULL` | — | `UNIQUE` |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'ACTIVE'` | `CHECK (status IN ('ACTIVE','INACTIVE'))` |
| `sort_order` | `INTEGER` | `NOT NULL` | `0` | Thứ tự hiển thị |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

### `#06` `brands`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `brand_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `name` | `VARCHAR(120)` | `NOT NULL` | — | `UNIQUE` |
| `slug` | `VARCHAR(140)` | `NOT NULL` | — | `UNIQUE` |
| `description` | `TEXT` | `NULL` | — | Mô tả thương hiệu |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'ACTIVE'` | `CHECK (status IN ('ACTIVE','INACTIVE'))` |
| `banner_image_url` | `TEXT` | `NULL` | — | *(Migration `032`)* URL ảnh banner thương hiệu 16:9 đã crop; ràng buộc cặp `chk_brands_banner_pair` |
| `banner_original_image_url` | `TEXT` | `NULL` | — | *(Migration `032`)* URL ảnh gốc bảo toàn để recrop không phá hủy |
| `banner_crop_config` | `JSONB` | `NULL` | — | *(Migration `032`)* Tọa độ chuẩn hóa `{x, y, width, height}`; `chk_brands_banner_crop_valid` (`x,y >= 0`, `width,height > 0`, `x+width <= 1.001`, `y+height <= 1.001`) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

### `#07` `products`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `product_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `category_id` | `BIGINT` | `NOT NULL` | — | `FK → categories(category_id) ON DELETE RESTRICT` (`BR-01`) |
| `brand_id` | `BIGINT` | `NOT NULL` | — | `FK → brands(brand_id) ON DELETE RESTRICT` (`BR-01`) |
| `name` | `VARCHAR(200)` | `NOT NULL` | — | Tên sản phẩm |
| `slug` | `VARCHAR(220)` | `NOT NULL` | — | `UNIQUE` |
| `description` | `TEXT` | `NULL` | — | Mô tả chi tiết chất liệu/kiểu dáng |
| `gender` | `VARCHAR(15)` | `NOT NULL` | `'UNISEX'` | `CHECK (gender IN ('MEN','WOMEN','UNISEX'))` (`BR-09`) |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'ACTIVE'` | `CHECK (status IN ('ACTIVE','INACTIVE'))` (`BR-07`, `BR-08`) |
| `catalog_price_basis` | `VARCHAR` | `NULL` | — | *(Migration `025`)* Cơ sở giá niêm yết; `CHECK (catalog_price_basis IN ('SIMULATED_VND','VERIFIED_VND'))` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

### `#08` `colors`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `color_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `name` | `VARCHAR(60)` | `NOT NULL` | — | `UNIQUE` (ví dụ: Đen, Kem, Nâu đồng...) |
| `hex_code` | `VARCHAR(7)` | `NULL` | — | `CHECK (hex_code IS NULL OR hex_code ~ '^#[0-9A-Fa-f]{6}$')` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |

### `#09` `sizes`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `size_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `size_code` | `VARCHAR(20)` | `NOT NULL` | — | Mã size (`S`, `M`, `L`, `XL`, `36`..`45`, `ONE_SIZE`) |
| `size_type` | `VARCHAR(20)` | `NOT NULL` | — | `CHECK (size_type IN ('CLOTHING','SHOE','ONE_SIZE'))`; `UNIQUE(size_type, size_code)` (`BR-05`) |
| `sort_order` | `INTEGER` | `NOT NULL` | `0` | Thứ tự sắp xếp hiển thị |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |

### `#10` `product_variants`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `variant_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK`, kèm `UNIQUE(product_id, variant_id)` để bảo đảm FK nhất quán với `product_images` |
| `product_id` | `BIGINT` | `NOT NULL` | — | `FK → products(product_id) ON DELETE RESTRICT` |
| `color_id` | `BIGINT` | `NOT NULL` | — | `FK → colors(color_id) ON DELETE RESTRICT` |
| `size_id` | `BIGINT` | `NOT NULL` | — | `FK → sizes(size_id) ON DELETE RESTRICT`; `UNIQUE(product_id, color_id, size_id)` (`BR-04`, `TC-02`) |
| `sku` | `VARCHAR(64)` | `NOT NULL` | — | `UNIQUE`, `CHECK (sku = UPPER(TRIM(sku)))` (`BR-03`, `TC-02`) |
| `selling_price` | `NUMERIC(15,2)` | `NOT NULL` | — | `CHECK (selling_price >= 0)` (`BR-05`, `BR-06`) |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'ACTIVE'` | `CHECK (status IN ('ACTIVE','INACTIVE'))` (`BR-07`, `BR-08`) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

### `#11` `product_images`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `image_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `product_id` | `BIGINT` | `NOT NULL` | — | `FK → products(product_id) ON DELETE CASCADE` |
| `variant_id` | `BIGINT` | `NULL` | — | Composite `FK (product_id, variant_id) → product_variants(product_id, variant_id) ON DELETE SET NULL` *(đảm bảo ảnh gắn biến thể luôn thuộc đúng sản phẩm!)* |
| `image_url` | `TEXT` | `NOT NULL` | — | URL/path từ `StorageAdapter` (local `/uploads/...`, Vercel Blob HTTPS URL trực tiếp, Netlify Blobs qua `/api/v1/uploads/:key`, Supabase Storage/Cloudinary HTTPS hoặc ảnh catalog hợp lệ); mọi ảnh upload đều được decode & tái mã hóa tĩnh qua `sharp` (`T33`) |
| `alt_text` | `VARCHAR(255)` | `NULL` | — | Văn bản thay thế cho accessibility |
| `sort_order` | `INTEGER` | `NOT NULL` | `0` | Thứ tự gallery |
| `is_primary` | `BOOLEAN` | `NOT NULL` | `FALSE` | Ảnh đại diện chính của sản phẩm; bảo vệ ở tầng DB bằng Partial Unique Index `uq_product_images_one_primary ON product_images(product_id) WHERE is_primary` (`011_product_image_primary.sql`) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tải lên |

### `#12` `wishlists`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `user_id` | `BIGINT` | `NOT NULL` | — | `PK`, `FK → users(user_id) ON DELETE CASCADE` |
| `product_id` | `BIGINT` | `NOT NULL` | — | `PK`, `FK → products(product_id) ON DELETE CASCADE` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm lưu yêu thích |

---

## Nhóm 2 — Kho hàng (9 bảng: `#13`–`#21`)

### `#13` `suppliers`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `supplier_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `name` | `VARCHAR(180)` | `NOT NULL` | — | Tên nhà cung cấp |
| `phone` | `VARCHAR(20)` | `NULL` | — | SĐT nhà cung cấp |
| `email` | `VARCHAR(255)` | `NULL` | — | Email nhà cung cấp |
| `address` | `TEXT` | `NULL` | — | Địa chỉ nhà cung cấp |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'ACTIVE'` | `CHECK (status IN ('ACTIVE','INACTIVE'))` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

### `#14` `inventory` *(1–1 với `product_variants`)*
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `variant_id` | `BIGINT` | `NOT NULL` | — | `PK`, `FK → product_variants(variant_id) ON DELETE RESTRICT` (`BR-10`) |
| `quantity_on_hand` | `INTEGER` | `NOT NULL` | `0` | `CHECK (quantity_on_hand >= 0)` |
| `quantity_reserved` | `INTEGER` | `NOT NULL` | `0` | `CHECK (quantity_reserved >= 0 AND quantity_reserved <= quantity_on_hand)` (`BR-11`) |
| `quantity_available` | `INTEGER GENERATED ALWAYS AS (quantity_on_hand - quantity_reserved) STORED` | `NOT NULL` | — | Cột sinh tự động (`BR-11`), luôn `>= 0` |
| `average_cost` | `NUMERIC(15,4)` | `NOT NULL` | `0.0000` | Giá vốn bình quân gia quyền di động (`CHECK (average_cost >= 0)`, `BR-06`, `BR-19`) |
| `low_stock_threshold` | `INTEGER` | `NOT NULL` | `5` | Ngưỡng cảnh báo tồn thấp riêng từng SKU (`CHECK (low_stock_threshold >= 0)`, `BR-12`) |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

### `#15` `stock_receipts`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `receipt_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `supplier_id` | `BIGINT` | `NOT NULL` | — | `FK → suppliers(supplier_id) ON DELETE RESTRICT` |
| `created_by` | `BIGINT` | `NOT NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `posted_by` | `BIGINT` | `NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `receipt_code` | `VARCHAR(40)` | `NOT NULL` | — | `UNIQUE` (vd `PN-20261202-0001`) |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'DRAFT'` | `CHECK (status IN ('DRAFT','POSTED','CANCELLED'))` |
| `note` | `TEXT` | `NULL` | — | Ghi chú nhập kho |
| `posted_at` | `TIMESTAMPTZ` | `NULL` | — | `CHECK ((status = 'POSTED' AND posted_at IS NOT NULL) OR status <> 'POSTED')` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm lập phiếu |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

### `#16` `stock_receipt_items`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `receipt_item_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `receipt_id` | `BIGINT` | `NOT NULL` | — | `FK → stock_receipts(receipt_id) ON DELETE RESTRICT` |
| `variant_id` | `BIGINT` | `NOT NULL` | — | `FK → product_variants(variant_id) ON DELETE RESTRICT`; `UNIQUE(receipt_id, variant_id)` |
| `quantity` | `INTEGER` | `NOT NULL` | — | `CHECK (quantity > 0)` |
| `unit_cost` | `NUMERIC(15,4)` | `NOT NULL` | — | `CHECK (unit_cost >= 0)` (`BR-06`) |

### `#17` `stock_issues`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `issue_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `order_id` | `BIGINT` | `NULL` | — | `FK → orders(order_id) ON DELETE RESTRICT`; Partial Unique `UNIQUE(order_id) WHERE order_id IS NOT NULL AND status = 'POSTED'` (`TC-07`, `TC-19`) |
| `created_by` | `BIGINT` | `NOT NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `posted_by` | `BIGINT` | `NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `issue_code` | `VARCHAR(40)` | `NOT NULL` | — | `UNIQUE` (vd `PX-20261202-0001`) |
| `issue_type` | `VARCHAR(25)` | `NOT NULL` | — | `CHECK (issue_type IN ('ORDER_FULFILLMENT','MANUAL_OUT'))` + `CHECK ((issue_type = 'ORDER_FULFILLMENT' AND order_id IS NOT NULL) OR (issue_type = 'MANUAL_OUT' AND order_id IS NULL))` |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'DRAFT'` | `CHECK (status IN ('DRAFT','POSTED','CANCELLED'))` |
| `reason` | `TEXT` | `NULL` | — | Bắt buộc khi `issue_type = 'MANUAL_OUT'` |
| `posted_at` | `TIMESTAMPTZ` | `NULL` | — | `CHECK ((status = 'POSTED' AND posted_at IS NOT NULL) OR status <> 'POSTED')` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm lập phiếu |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

### `#18` `stock_issue_items`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `issue_item_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `issue_id` | `BIGINT` | `NOT NULL` | — | `FK → stock_issues(issue_id) ON DELETE RESTRICT` |
| `variant_id` | `BIGINT` | `NOT NULL` | — | `FK → product_variants(variant_id) ON DELETE RESTRICT` |
| `order_item_id` | `BIGINT` | `NULL` | — | `FK → order_items(order_item_id) ON DELETE RESTRICT` (liên kết dòng đơn hàng khi `ORDER_FULFILLMENT`) |
| `quantity` | `INTEGER` | `NOT NULL` | — | `CHECK (quantity > 0)` |
| `unit_cost` | `NUMERIC(15,4)` | `NOT NULL` | — | Snapshot `inventory.average_cost` lúc xuất (`CHECK (unit_cost >= 0)`) |

### `#19` `stock_movements` *(Sổ cái biến động kho — bổ sung 5 FK nguồn cụ thể theo SRS §7.3)*
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `movement_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `variant_id` | `BIGINT` | `NOT NULL` | — | `FK → product_variants(variant_id) ON DELETE RESTRICT` |
| `movement_type` | `VARCHAR(30)` | `NOT NULL` | — | `CHECK (movement_type IN ('RECEIPT','ORDER_RESERVE','ORDER_RELEASE','ORDER_ISSUE','MANUAL_ISSUE','STOCK_ADJUST','RETURN_RESTOCK','DELIVERY_FAILED_RESTOCK'))` |
| `delta_on_hand` | `INTEGER` | `NOT NULL` | `0` | Thay đổi tồn thực tế (`+` nhập / `-` xuất) |
| `delta_reserved` | `INTEGER` | `NOT NULL` | `0` | Thay đổi tồn giữ (`+` giữ / `-` giải phóng hoặc xuất đơn); `CHECK (delta_on_hand <> 0 OR delta_reserved <> 0)` |
| `balance_on_hand_after` | `INTEGER` | `NOT NULL` | — | Số dư `on_hand` sau giao dịch (`CHECK (>= 0)`) |
| `balance_reserved_after` | `INTEGER` | `NOT NULL` | — | Số dư `reserved` sau giao dịch (`CHECK (0 <= balance_reserved_after AND balance_reserved_after <= balance_on_hand_after)`) |
| `unit_cost` | `NUMERIC(15,4)` | `NOT NULL` | `0.0000` | Giá vốn áp dụng cho giao dịch (`CHECK (unit_cost >= 0)`) |
| `source_type` | `VARCHAR(25)` | `NOT NULL` | — | `CHECK (source_type IN ('STOCK_RECEIPT','STOCK_ISSUE','STOCK_CHECK','ORDER','RETURN'))` |
| `receipt_id` | `BIGINT` | `NULL` | — | `FK → stock_receipts(receipt_id) ON DELETE RESTRICT` |
| `issue_id` | `BIGINT` | `NULL` | — | `FK → stock_issues(issue_id) ON DELETE RESTRICT` |
| `check_id` | `BIGINT` | `NULL` | — | `FK → stock_checks(check_id) ON DELETE RESTRICT` |
| `order_id` | `BIGINT` | `NULL` | — | `FK → orders(order_id) ON DELETE RESTRICT` |
| `return_id` | `BIGINT` | `NULL` | — | `FK → returns(return_id) ON DELETE RESTRICT` |
| `actor_id` | `BIGINT` | `NOT NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `note` | `TEXT` | `NULL` | — | Diễn giải ngắn gọn |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm phát sinh biến động |
- **Ràng buộc bảng toàn vẹn FK nguồn**:
  `CHECK ((source_type = 'STOCK_RECEIPT' AND receipt_id IS NOT NULL AND issue_id IS NULL AND check_id IS NULL AND order_id IS NULL AND return_id IS NULL) OR (source_type = 'STOCK_ISSUE' AND issue_id IS NOT NULL AND ...) OR (source_type = 'STOCK_CHECK' AND check_id IS NOT NULL AND ...) OR (source_type = 'ORDER' AND order_id IS NOT NULL AND ...) OR (source_type = 'RETURN' AND return_id IS NOT NULL AND ...))`

### `#20` `stock_checks`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `check_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `check_code` | `VARCHAR(40)` | `NOT NULL` | — | `UNIQUE` (vd `KK-20261202-0001`) |
| `created_by` | `BIGINT` | `NOT NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `approved_by` | `BIGINT` | `NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'DRAFT'` | `CHECK (status IN ('DRAFT','APPROVED','CANCELLED'))` |
| `reason` | `TEXT` | `NOT NULL` | — | Lý do kiểm kê / điều chỉnh (`BR-18`) |
| `checked_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm thực đếm |
| `approved_at` | `TIMESTAMPTZ` | `NULL` | — | Thời điểm duyệt điều chỉnh |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

### `#21` `stock_check_items`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `check_item_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `check_id` | `BIGINT` | `NOT NULL` | — | `FK → stock_checks(check_id) ON DELETE RESTRICT` |
| `variant_id` | `BIGINT` | `NOT NULL` | — | `FK → product_variants(variant_id) ON DELETE RESTRICT`; `UNIQUE(check_id, variant_id)` |
| `expected_qty` | `INTEGER` | `NOT NULL` | — | Tồn sổ sách chụp lúc mở phiếu (`CHECK (expected_qty >= 0)`) |
| `counted_qty` | `INTEGER` | `NOT NULL` | — | Số lượng thực đếm (`CHECK (counted_qty >= 0)`) |
| `adjustment_qty` | `INTEGER GENERATED ALWAYS AS (counted_qty - expected_qty) STORED` | `NOT NULL` | — | Chênh lệch thực tế |
| `note` | `TEXT` | `NULL` | — | Ghi chú từng dòng kiểm kê |

---

## Nhóm 3 — Giỏ hàng & Đơn hàng (6 bảng: `#22`–`#27`)

### `#22` `carts`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `cart_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `user_id` | `BIGINT` | `NOT NULL` | — | `FK → users(user_id) ON DELETE CASCADE`; Partial Unique `UNIQUE(user_id) WHERE status = 'ACTIVE'` |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'ACTIVE'` | `CHECK (status IN ('ACTIVE','CONVERTED','ABANDONED'))` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

### `#23` `cart_items`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `cart_item_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `cart_id` | `BIGINT` | `NOT NULL` | — | `FK → carts(cart_id) ON DELETE CASCADE` |
| `variant_id` | `BIGINT` | `NOT NULL` | — | `FK → product_variants(variant_id) ON DELETE RESTRICT`; `UNIQUE(cart_id, variant_id)` |
| `quantity` | `INTEGER` | `NOT NULL` | — | `CHECK (quantity > 0)` |
| `added_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm thêm |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

### `#24` `orders`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `order_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `order_code` | `VARCHAR(40)` | `NOT NULL` | — | `UNIQUE` (vd `LUC-20261202-0001`) |
| `user_id` | `BIGINT` | `NOT NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `idempotency_key` | `VARCHAR(100)` | `NULL` | — | *(Bổ sung)* Partial Unique `UNIQUE(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL` chống đặt đúp |
| `replacement_for_order_id` | `BIGINT` | `NULL` | — | `FK → orders(order_id) ON DELETE RESTRICT`, `CHECK (replacement_for_order_id <> order_id)` (`BR-48`) |
| `source_return_id` | `BIGINT` | `NULL` | — | *(Bổ sung)* `FK → returns(return_id) ON DELETE RESTRICT`, `UNIQUE` partial khi khác `NULL` (truy vết 1–1 đơn thay thế từ phiếu đổi) |
| `recipient_name` | `VARCHAR(150)` | `NOT NULL` | — | Snapshot người nhận (`BR-33`) |
| `recipient_phone` | `VARCHAR(20)` | `NOT NULL` | — | Snapshot SĐT người nhận (`BR-33`) |
| `shipping_address_snapshot` | `TEXT` | `NOT NULL` | — | Snapshot địa chỉ đầy đủ lúc đặt hàng (`BR-33`) |
| `subtotal` | `NUMERIC(15,2)` | `NOT NULL` | — | Tổng tiền hàng bán gốc (`CHECK (subtotal >= 0)`) |
| `direct_discount_amount` | `NUMERIC(15,2)` | `NOT NULL` | `0.00` | Tổng ưu đãi trực tiếp SP (`CHECK (>= 0)`) |
| `voucher_discount_amount` | `NUMERIC(15,2)` | `NOT NULL` | `0.00` | Tổng giảm giá Voucher (`CHECK (>= 0)`) |
| `discount_amount` | `NUMERIC(15,2) GENERATED ALWAYS AS (direct_discount_amount + voucher_discount_amount) STORED` | `NOT NULL` | — | Tổng giảm giá tiền hàng (`CHECK (discount_amount <= subtotal)`) |
| `shipping_fee` | `NUMERIC(15,2)` | `NOT NULL` | `30000.00` | Phí vận chuyển (`CHECK (shipping_fee >= 0)`) |
| `shipping_discount` | `NUMERIC(15,2)` | `NOT NULL` | `0.00` | Giảm phí ship (`CHECK (0 <= shipping_discount AND shipping_discount <= shipping_fee)`) |
| `exchange_credit_amount` | `NUMERIC(15,2)` | `NOT NULL` | `0.00` | *(Bổ sung `DEC-17`)* Giá trị đối trừ hàng đổi để chống double count doanh thu (`CHECK (>= 0)`) |
| `total_amount` | `NUMERIC(15,2)` | `NOT NULL` | — | Số tiền COD cần thu (`CHECK (total_amount >= 0)`) |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'PENDING'` | `CHECK (status IN ('PENDING','CONFIRMED','PACKING','SHIPPING','DELIVERY_FAILED','DELIVERED','COMPLETED','CANCELLED'))` |
| `delivery_attempt_count` | `INTEGER` | `NOT NULL` | `0` | *(Bổ sung `DEC-18`)* `CHECK (delivery_attempt_count BETWEEN 0 AND 3)` |
| `delivered_at` | `TIMESTAMPTZ` | `NULL` | — | Mốc giao thành công (bắt đầu tính 7 ngày đổi trả) |
| `return_reconciled_at` | `TIMESTAMPTZ` | `NULL` | — | *(Bổ sung `DEC-18`)* Mốc kho đã nhận & đối soát hàng hoàn giao thất bại |
| `cancelled_at` | `TIMESTAMPTZ` | `NULL` | — | Mốc hủy đơn |
| `cancel_reason` | `TEXT` | `NULL` | — | Lý do hủy đơn |
| `completed_at` | `TIMESTAMPTZ` | `NULL` | — | Mốc hoàn thành đơn sau thu COD |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm đặt hàng |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

### `#25` `order_items`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `order_item_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `order_id` | `BIGINT` | `NOT NULL` | — | `FK → orders(order_id) ON DELETE RESTRICT` |
| `variant_id` | `BIGINT` | `NOT NULL` | — | `FK → product_variants(variant_id) ON DELETE RESTRICT` |
| `product_name_snapshot` | `VARCHAR(200)` | `NOT NULL` | — | Snapshot tên sản phẩm (`BR-33`) |
| `sku_snapshot` | `VARCHAR(64)` | `NOT NULL` | — | Snapshot mã SKU |
| `color_name_snapshot` | `VARCHAR(60)` | `NOT NULL` | — | Snapshot tên màu |
| `size_code_snapshot` | `VARCHAR(20)` | `NOT NULL` | — | Snapshot mã size |
| `quantity` | `INTEGER` | `NOT NULL` | — | `CHECK (quantity > 0)` |
| `unit_price` | `NUMERIC(15,2)` | `NOT NULL` | — | Giá bán lúc đặt (`0` nếu `is_gift = TRUE`; `CHECK (>= 0)`) |
| `unit_cost` | `NUMERIC(15,4)` | `NULL` | — | **Snapshot giá vốn tại thời điểm xuất kho** (`CHECK (unit_cost IS NULL OR unit_cost >= 0)`, `TC-17`) |
| `direct_discount_amount` | `NUMERIC(15,2)` | `NOT NULL` | `0.00` | *(Bổ sung `DEC-13`)* Giảm giá trực tiếp của dòng (`CHECK (>= 0)`) |
| `voucher_discount_amount` | `NUMERIC(15,2)` | `NOT NULL` | `0.00` | *(Bổ sung `DEC-13`)* Phần voucher phân bổ bằng Largest Remainder (`CHECK (>= 0)`) |
| `discount_amount` | `NUMERIC(15,2) GENERATED ALWAYS AS (direct_discount_amount + voucher_discount_amount) STORED` | `NOT NULL` | — | Tổng giảm giá dòng hàng |
| `line_total` | `NUMERIC(15,2)` | `NOT NULL` | — | Thành tiền thực trả của dòng (`CHECK (line_total >= 0)`) |
| `is_gift` | `BOOLEAN` | `NOT NULL` | `FALSE` | `TRUE` nếu là quà tặng `BUY_X_GET_Y` |
| `gift_reference_price` | `NUMERIC(15,2)` | `NOT NULL` | `0.00` | *(Bổ sung `DEC-15`)* Snapshot giá bán quà để khấu trừ nếu trả hàng không trả quà |
| `source_promotion_id` | `BIGINT` | `NULL` | — | `FK → promotions(promotion_id) ON DELETE RESTRICT` (chương trình KM trực tiếp/quà áp dụng cho dòng) |
| `flash_sale_id` | `BIGINT` | `NULL` | — | *(Migration `028`)* `FK → flash_sales(flash_sale_id) ON DELETE SET NULL` (truy vết đợt Flash Sale áp dụng để hoàn quota khi hủy đơn) |
- **Ràng buộc bảng**: `CHECK ((is_gift = TRUE AND unit_price = 0 AND direct_discount_amount = 0 AND voucher_discount_amount = 0 AND line_total = 0) OR (is_gift = FALSE AND line_total = (unit_price * quantity) - direct_discount_amount - voucher_discount_amount))`

### `#26` `order_status_history`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `history_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `order_id` | `BIGINT` | `NOT NULL` | — | `FK → orders(order_id) ON DELETE RESTRICT` |
| `old_status` | `VARCHAR(20)` | `NULL` | — | `NULL` khi tạo đơn mới (`PENDING`) |
| `new_status` | `VARCHAR(20)` | `NOT NULL` | — | Trạng thái sau khi chuyển |
| `actor_id` | `BIGINT` | `NOT NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `reason` | `TEXT` | `NULL` | — | Ghi chú / lý do chuyển trạng thái |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm chuyển |

### `#27` `payments`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `payment_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `order_id` | `BIGINT` | `NOT NULL` | — | `UNIQUE`, `FK → orders(order_id) ON DELETE RESTRICT` (1–1 với đơn hàng) |
| `method` | `VARCHAR(20)` | `NOT NULL` | `'COD'` | `CHECK (method = 'COD')` (`BR-31`) |
| `amount` | `NUMERIC(15,2)` | `NOT NULL` | — | Số tiền COD của đơn (`CHECK (amount >= 0)`) |
| `status` | `VARCHAR(25)` | `NOT NULL` | `'PENDING'` | `CHECK (status IN ('PENDING','COLLECTED','PARTIALLY_REFUNDED','REFUNDED','CANCELLED'))` |
| `collected_at` | `TIMESTAMPTZ` | `NULL` | — | Mốc xác nhận đã thu COD (căn cứ ngày ghi nhận doanh thu `DEC-19`) |
| `confirmed_by` | `BIGINT` | `NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

---

## Nhóm 4 — Khuyến mãi & Voucher (5 bảng: `#28`–`#32`)

### `#28` `promotions`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `promotion_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `name` | `VARCHAR(180)` | `NOT NULL` | — | Tên chương trình khuyến mãi |
| `description` | `TEXT` | `NULL` | — | Mô tả điều kiện áp dụng |
| `type` | `VARCHAR(20)` | `NOT NULL` | — | `CHECK (type IN ('PERCENTAGE','FLASH_SALE','BUY_X_GET_Y','VOUCHER','FREE_SHIPPING'))` |
| `discount_type` | `VARCHAR(20)` | `NOT NULL` | — | `CHECK (discount_type IN ('PERCENT','FIXED_AMOUNT','GIFT','FREE_SHIP'))` |
| `discount_value` | `NUMERIC(15,2)` | `NOT NULL` | `0.00` | `CHECK (discount_value >= 0)`, và `<= 100` nếu `discount_type = 'PERCENT'` |
| `min_order_value` | `NUMERIC(15,2)` | `NOT NULL` | `0.00` | Ngưỡng tối thiểu (`DEC-10`; `CHECK (>= 0)`) |
| `max_discount` | `NUMERIC(15,2)` | `NULL` | — | Trần giảm tối đa (`CHECK (max_discount IS NULL OR max_discount >= 0)`) |
| `start_at` | `TIMESTAMPTZ` | `NOT NULL` | — | Thời điểm bắt đầu |
| `end_at` | `TIMESTAMPTZ` | `NOT NULL` | — | `CHECK (start_at < end_at)` (`BR-21`) |
| `usage_limit` | `INTEGER` | `NULL` | — | Tổng lượt đơn tối đa (`CHECK (usage_limit IS NULL OR usage_limit > 0)`) |
| `usage_count` | `INTEGER` | `NOT NULL` | `0` | Lượt đã dùng (`CHECK (usage_count >= 0 AND (usage_limit IS NULL OR usage_count <= usage_limit))`) |
| `per_user_limit` | `INTEGER` | `NULL` | — | Giới hạn mỗi khách (`CHECK (per_user_limit IS NULL OR per_user_limit > 0)`) |
| `priority` | `INTEGER` | `NOT NULL` | `100` | Số nhỏ ưu tiên cao hơn (`DEC-09`; `CHECK (priority >= 0)`) |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'DRAFT'` | `CHECK (status IN ('DRAFT','ACTIVE','PAUSED','ENDED'))` |
| `created_by` | `BIGINT` | `NOT NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

### `#29` `promotion_products`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `promotion_id` | `BIGINT` | `NOT NULL` | — | `PK`, `FK → promotions(promotion_id) ON DELETE RESTRICT` |
| `variant_id` | `BIGINT` | `NOT NULL` | — | `PK`, `FK → product_variants(variant_id) ON DELETE RESTRICT` |
| `quantity_limit` | `INTEGER` | `NULL` | — | *(Bổ sung `DEC-11`)* Quota số lượng bán Flash Sale cho từng SKU (`CHECK (quantity_limit IS NULL OR quantity_limit > 0)`) |
| `quantity_used` | `INTEGER` | `NOT NULL` | `0` | *(Bổ sung `DEC-11`)* Đã tiêu thụ (`CHECK (quantity_used >= 0 AND (quantity_limit IS NULL OR quantity_used <= quantity_limit))`) |

### `#30` `vouchers`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `voucher_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `promotion_id` | `BIGINT` | `NOT NULL` | — | `FK → promotions(promotion_id) ON DELETE RESTRICT` |
| `code` | `VARCHAR(50)` | `NOT NULL` | — | `UNIQUE`, `CHECK (code = UPPER(TRIM(code)))` (`BR-24`) |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'ACTIVE'` | `CHECK (status IN ('ACTIVE','PAUSED','EXPIRED'))` |
| `usage_limit` | `INTEGER` | `NULL` | — | Giới hạn riêng mã voucher (`CHECK (usage_limit IS NULL OR usage_limit > 0)`) |
| `usage_count` | `INTEGER` | `NOT NULL` | `0` | `CHECK (usage_count >= 0 AND (usage_limit IS NULL OR usage_count <= usage_limit))` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

### `#31` `promotion_gifts`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `gift_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `promotion_id` | `BIGINT` | `NOT NULL` | — | `FK → promotions(promotion_id) ON DELETE RESTRICT` |
| `buy_variant_id` | `BIGINT` | `NOT NULL` | — | `FK → product_variants(variant_id) ON DELETE RESTRICT` |
| `gift_variant_id` | `BIGINT` | `NOT NULL` | — | `FK → product_variants(variant_id) ON DELETE RESTRICT`; `UNIQUE(promotion_id, buy_variant_id, gift_variant_id)` |
| `buy_qty` | `INTEGER` | `NOT NULL` | — | Số lượng phải mua (`CHECK (buy_qty > 0)`) |
| `gift_qty` | `INTEGER` | `NOT NULL` | — | Số lượng quà tặng tương ứng (`CHECK (gift_qty > 0)`) |
| `max_gift_per_order` | `INTEGER` | `NULL` | — | Trần số quà tối đa/đơn (`CHECK (max_gift_per_order IS NULL OR max_gift_per_order > 0)`) |

### `#32` `promotion_usages`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `usage_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `promotion_id` | `BIGINT` | `NOT NULL` | — | `FK → promotions(promotion_id) ON DELETE RESTRICT` |
| `order_id` | `BIGINT` | `NOT NULL` | — | `FK → orders(order_id) ON DELETE RESTRICT`; `UNIQUE(promotion_id, order_id)` |
| `user_id` | `BIGINT` | `NOT NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `voucher_id` | `BIGINT` | `NULL` | — | `FK → vouchers(voucher_id) ON DELETE RESTRICT` |
| `discount_amount` | `NUMERIC(15,2)` | `NOT NULL` | `0.00` | Snapshot số tiền giảm của chương trình trên đơn (`CHECK (>= 0)`) |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'APPLIED'` | `CHECK (status IN ('APPLIED','RELEASED'))` |
| `used_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm áp dụng |
| `released_at` | `TIMESTAMPTZ` | `NULL` | — | Thời điểm giải phóng khi hủy đơn |

---

## Nhóm 5 — Đổi trả, Hoàn tiền & Đánh giá (4 bảng nền `#33`–`#36`)

### `#33` `returns`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `return_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `return_code` | `VARCHAR(40)` | `NOT NULL` | — | `UNIQUE` (vd `RT-20261202-0001`) |
| `order_id` | `BIGINT` | `NOT NULL` | — | `FK → orders(order_id) ON DELETE RESTRICT` |
| `requested_by` | `BIGINT` | `NOT NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `approved_by` | `BIGINT` | `NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `inspected_by` | `BIGINT` | `NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `resolved_by` | `BIGINT` | `NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `type` | `VARCHAR(20)` | `NOT NULL` | — | `CHECK (type IN ('RETURN','EXCHANGE'))` |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'REQUESTED'` | `CHECK (status IN ('REQUESTED','APPROVED','REJECTED','RECEIVED','INSPECTED','RESOLVED'))` |
| `reason` | `TEXT` | `NOT NULL` | — | Lý do đổi/trả từ khách (`BR-40`) |
| `rejection_reason` | `TEXT` | `NULL` | — | Lý do từ chối nếu `REJECTED` |
| `is_store_fault` | `BOOLEAN` | `NOT NULL` | `FALSE` | *(Bổ sung `DEC-14`/`DEC-17`)* Nhân viên xác nhận lỗi từ cửa hàng |
| `requested_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Mốc gửi yêu cầu (kiểm `<= orders.delivered_at + 7 days`) |
| `approved_at` | `TIMESTAMPTZ` | `NULL` | — | Mốc duyệt |
| `received_at` | `TIMESTAMPTZ` | `NULL` | — | Mốc kho nhận hàng trả |
| `inspected_at` | `TIMESTAMPTZ` | `NULL` | — | Mốc kho kiểm tra chất lượng & restock (căn cứ ngày đảo COGS `DEC-19`) |
| `resolved_at` | `TIMESTAMPTZ` | `NULL` | — | Mốc hoàn tất xử lý |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

### `#34` `return_items`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `return_item_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `return_id` | `BIGINT` | `NOT NULL` | — | `FK → returns(return_id) ON DELETE RESTRICT` |
| `order_item_id` | `BIGINT` | `NOT NULL` | — | `FK → order_items(order_item_id) ON DELETE RESTRICT`; `UNIQUE(return_id, order_item_id)` |
| `quantity` | `INTEGER` | `NOT NULL` | — | SL khách yêu cầu trả (`CHECK (quantity > 0)`) |
| `accepted_qty` | `INTEGER` | `NOT NULL` | `0` | SL chấp nhận hoàn/đổi (`CHECK (0 <= accepted_qty AND accepted_qty <= quantity)`) |
| `restock_qty` | `INTEGER` | `NOT NULL` | `0` | SL đạt chuẩn nhập lại kho (`CHECK (0 <= restock_qty AND restock_qty <= accepted_qty)`) |
| `condition` | `VARCHAR(30)` | `NULL` | — | `CHECK (condition IN ('GOOD','DEFECTIVE_STORE','DAMAGED_BY_CUSTOMER'))` + `CHECK (condition IS NULL OR condition = 'GOOD' OR restock_qty = 0)` + `CHECK (condition IS NULL OR condition <> 'DAMAGED_BY_CUSTOMER' OR accepted_qty = 0)` (`DEC-16`, `TC-13`) |
| `exchange_variant_id` | `BIGINT` | `NULL` | — | *(Bổ sung `DEC-17`)* `FK → product_variants(variant_id) ON DELETE RESTRICT` (biến thể muốn đổi sang) |
| `gift_deduction_amount` | `NUMERIC(15,2)` | `NOT NULL` | `0.00` | *(Bổ sung `DEC-15`)* Tiền khấu trừ khi trả hàng thiếu quà (`CHECK (>= 0)`) |
| `refund_amount` | `NUMERIC(15,2)` | `NOT NULL` | `0.00` | Số tiền hoàn/đối trừ của dòng (`CHECK (>= 0)`) |
| `inspection_note` | `TEXT` | `NULL` | — | Ghi chú kiểm định của kho |

### `#35` `refunds`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `refund_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `return_id` | `BIGINT` | `NULL` | — | `FK → returns(return_id) ON DELETE RESTRICT`; unique theo `(return_id, payment_id)` qua `uq_refunds_return_payment_normal` (hỗ trợ phân bổ chuỗi thanh toán đổi hàng `C-03`, chống hoàn đúp `TC-21`) |
| `cancelled_replacement_order_id` | `BIGINT` | `NULL` | — | *(Bổ sung `013` / `C-03`)* `FK → orders(order_id) ON DELETE RESTRICT`; lưu hoàn tiền tín dụng đổi hàng tự động khi hủy đơn thay thế (`CHECK` bắt buộc có `return_id` hoặc `cancelled_replacement_order_id`) |
| `payment_id` | `BIGINT` | `NOT NULL` | — | `FK → payments(payment_id) ON DELETE RESTRICT` |
| `merchandise_amount` | `NUMERIC(15,2)` | `NOT NULL` | `0.00` | *(Bổ sung `DEC-14`)* Tiền hoàn hàng hóa (`CHECK (>= 0)`) |
| `shipping_amount` | `NUMERIC(15,2)` | `NOT NULL` | `0.00` | *(Bổ sung `DEC-14`)* Tiền hoàn phí vận chuyển (chỉ > 0 khi lỗi cửa hàng trả toàn đơn; `CHECK (>= 0)`) |
| `amount` | `NUMERIC(15,2) GENERATED ALWAYS AS (merchandise_amount + shipping_amount) STORED` | `NOT NULL` | — | Tổng hoàn tiền mô phỏng (`CHECK (merchandise_amount + shipping_amount > 0)`) |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'COMPLETED'` | `CHECK (status IN ('PENDING','COMPLETED'))` |
| `processed_by` | `BIGINT` | `NOT NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `note` | `TEXT` | `NULL` | — | Ghi chú hoàn tiền mô phỏng |
| `refunded_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Ngày ghi nhận hoàn tiền trên báo cáo (`DEC-19`) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |

### `#36` `reviews`
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `review_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `order_item_id` | `BIGINT` | `NOT NULL` | — | `UNIQUE`, `FK → order_items(order_item_id) ON DELETE RESTRICT` (`BR-51`) |
| `product_id` | `BIGINT` | `NOT NULL` | — | `FK → products(product_id) ON DELETE RESTRICT` (kiểm khớp `order_items.variant_id` tại `trg_validate_review`) |
| `user_id` | `BIGINT` | `NOT NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `rating` | `SMALLINT` | `NOT NULL` | — | `CHECK (rating BETWEEN 1 AND 5)` (`BR-50`) |
| `content` | `TEXT` | `NULL` | — | Nội dung nhận xét |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'VISIBLE'` | `CHECK (status IN ('VISIBLE','HIDDEN'))` (`BR-53`) |
| `hidden_reason` | `TEXT` | `NULL` | — | Lý do Admin ẩn đánh giá vi phạm |
| `moderated_by` | `BIGINT` | `NULL` | — | `FK → users(user_id) ON DELETE SET NULL` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm đánh giá |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua trigger |

---

## Bảng Mở rộng Đã Áp dụng (`#37`–`#39`)

### `#37` `schema_migrations` *(Bảng kỹ thuật — `migrate.js`)*
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `version` | `VARCHAR(120)` | `NOT NULL` | — | `PK` (vd `013_audit_remediation`, mở rộng tại `013`) |
| `filename` | `VARCHAR(255)` | `NOT NULL` | — | `UNIQUE` |
| `checksum` | `VARCHAR(64)` | `NOT NULL` | — | SHA-256 kiểm tra file migration không bị sửa ngầm sau khi đã áp dụng |
| `applied_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm chạy migration thành công |

### `#38` `return_status_history` *(Bảng lịch sử đổi trả — `004_returns_refunds_reviews_and_stock_docs.sql`, đã duyệt tại Gate 2)*
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `history_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `return_id` | `BIGINT` | `NOT NULL` | — | `FK → returns(return_id) ON DELETE RESTRICT` |
| `old_status` | `VARCHAR(20)` | `NULL` | — | `NULL` khi mới gửi `REQUESTED` |
| `new_status` | `VARCHAR(20)` | `NOT NULL` | — | Trạng thái đổi trả mới |
| `actor_id` | `BIGINT` | `NOT NULL` | — | `FK → users(user_id) ON DELETE RESTRICT` |
| `reason` | `TEXT` | `NULL` | — | Lý do / ghi chú bước xử lý |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm chuyển trạng thái |

### `#39` `user_saved_vouchers` *(Ví voucher đã lưu của khách hàng — `010_user_saved_vouchers.sql`)*
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `user_id` | `BIGINT` | `NOT NULL` | — | `PK`, `FK → users(user_id) ON DELETE CASCADE` |
| `voucher_id` | `BIGINT` | `NOT NULL` | — | `PK`, `FK → vouchers(voucher_id) ON DELETE CASCADE`, index `idx_user_saved_vouchers_voucher_id` |
| `saved_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm khách lưu voucher vào ví để chọn trong combobox thanh toán |


---

## Nhóm 5 — Thành viên, Dọn dẹp R2 & Truy vết Nguồn Catalog `v1.1.0` (7 bảng: `#40`–`#46`)

> **Cập nhật 2026-12-13 (`Migrations 020–026`)**: Tổng schema mở rộng lên **46 bảng** (`571` cột, `313` cột `NOT NULL`, `316` constraints, `130` indexes). Ngoài 7 bảng mới dưới đây, bảng `#07 products` bổ sung `catalog_price_basis VARCHAR(20) CHECK (catalog_price_basis IN ('SIMULATED_VND','VERIFIED_VND'))` và mở rộng `gender CHECK (gender IN ('MEN','WOMEN','UNISEX','UNKNOWN'))` (`025`).

### `#40` `membership_tiers` *(Migration `020`)*
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `tier_id` | `SMALLINT` | `NOT NULL` | — | `PK`, `CHECK (tier_id BETWEEN 1 AND 4)` |
| `code` | `VARCHAR(20)` | `NOT NULL` | — | `UNIQUE` (`MEMBER`, `SILVER`, `GOLD`, `DIAMOND`) |
| `name` | `VARCHAR(50)` | `NOT NULL` | — | Tên hiển thị (`Thành viên`, `Bạc`, `Vàng`, `Kim cương`) |
| `minimum_spend` | `NUMERIC(15,2)` | `NOT NULL` | — | `UNIQUE DEFERRABLE`, `CHECK (>= 0)`, `tier_id = 1` bắt buộc `0` |
| `cart_sku_limit` | `INTEGER` | NULL | — | Cột tương thích đã bỏ hiệu lực từ migration `036`, `CHECK (cart_sku_limit IS NULL)` |
| `order_value_limit` | `NUMERIC(15,2)` | `NOT NULL` | — | `CHECK (> 0)` (`30M / 40M / 50M / 70M`) |
| `pending_order_limit` | `INTEGER` | `NOT NULL` | `5` | `CHECK (pending_order_limit = 5)` |

### `#41` `customer_memberships` *(Migration `020`)*
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `user_id` | `BIGINT` | `NOT NULL` | — | `PK`, `FK → users(user_id) ON DELETE CASCADE` |
| `tier_id` | `SMALLINT` | `NOT NULL` | `1` | `FK → membership_tiers(tier_id)` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm đồng bộ hạng gần nhất |

### `#42` `membership_history` *(Migration `020`)*
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `history_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `user_id` | `BIGINT` | `NOT NULL` | — | `FK → users(user_id) ON DELETE CASCADE` |
| `old_tier_id` | `SMALLINT` | `NULL` | — | `FK → membership_tiers(tier_id)` (`NULL` lúc khởi tạo) |
| `new_tier_id` | `SMALLINT` | `NOT NULL` | — | `FK → membership_tiers(tier_id)` |
| `spending` | `NUMERIC(15,2)` | `NOT NULL` | — | Snapshot chi tiêu COD ròng tại thời điểm chuyển hạng |
| `reason` | `VARCHAR(100)` | `NOT NULL` | — | Lý do (`INITIAL`, `ORDER_COMPLETED`, `REFUND_COMPLETED`, `POLICY_UPDATED`, ...) |
| `actor_id` | `BIGINT` | `NULL` | — | `FK → users(user_id) ON DELETE SET NULL` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm ghi lịch sử |

### `#43` `storage_cleanup_jobs` *(Migration `024`)*
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `cleanup_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `image_url` | `TEXT` | `NOT NULL` | — | `UNIQUE` — URL đối tượng R2 thuộc phạm vi dọn dẹp bù trừ |
| `attempts` | `INTEGER` | `NOT NULL` | `0` | `CHECK (attempts >= 0)` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm xếp hàng đợi |
| `last_attempt_at` | `TIMESTAMPTZ` | `NULL` | — | Thời điểm thử xóa gần nhất |
| `next_attempt_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW() + '1h'` | Mốc thử lại kế tiếp (partial index `idx_storage_cleanup_pending`) |
| `completed_at` | `TIMESTAMPTZ` | `NULL` | — | Khác `NULL` khi đã xóa hoặc xác nhận đang được `product_images` tham chiếu |

### `#44` `catalog_sources` *(Migration `025`)*
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `source_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `website_url` | `TEXT` | `NOT NULL` | — | `UNIQUE`, `CHECK (website_url ~ '^https://')` |
| `terms_url` | `TEXT` | `NOT NULL` | — | `CHECK (terms_url ~ '^https://')` — URL giấy phép (CC BY 4.0) |
| `rights_status` | `VARCHAR(20)` | `NOT NULL` | `'NEEDS_REVIEW'` | `CHECK (IN ('VERIFIED','NEEDS_REVIEW','REJECTED'))` |
| `rights_evidence` | `TEXT` | `NULL` | — | Bắt buộc khác rỗng khi `rights_status = 'VERIFIED'` |
| `checked_at` | `TIMESTAMPTZ` | `NULL` | — | Bắt buộc khác `NULL` khi `rights_status = 'VERIFIED'` |

### `#45` `product_provenance` *(Migration `025`)*
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `product_id` | `BIGINT` | `NOT NULL` | — | `PK`, `FK → products(product_id) ON DELETE CASCADE` |
| `source_id` | `BIGINT` | `NOT NULL` | — | `FK → catalog_sources(source_id) ON DELETE RESTRICT` |
| `source_product_id` | `TEXT` | `NOT NULL` | — | `UNIQUE (source_id, source_product_id)` |
| `source_product_url` | `TEXT` | `NOT NULL` | — | `UNIQUE`, `CHECK (~ '^https://')` |
| `model` | `TEXT` | `NULL` | — | Mã mẫu / kiểu sản phẩm từ nguồn |
| `collected_at` | `TIMESTAMPTZ` | `NOT NULL` | — | Thời điểm thu thập bản ghi |
| `reference_price` / `reference_currency` / `reference_price_band` | `NUMERIC(15,2)` / `VARCHAR(3)` / `TEXT` | `NULL` | — | Giá hoặc dải giá tham khảo gốc từ nguồn |
| `verification_status` / `verification_evidence` | `VARCHAR(20)` / `TEXT` | `NOT NULL` / `NULL` | `'NEEDS_REVIEW'` | Chặn đánh dấu `VERIFIED` nếu thiếu bằng chứng kiểm định |
| `source_record` / `source_attributes` / `attribution` | `TEXT` / `JSONB` / `TEXT` | `NULL` | — | Hồ sơ nguồn, thuộc tính JSONB gốc (`jsonb_typeof = 'object'`) và chuỗi ghi công CC BY 4.0 |

### `#46` `image_provenance` *(Migration `025`)*
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `image_id` | `BIGINT` | `NOT NULL` | — | `PK`, `FK → product_images(image_id) ON DELETE CASCADE` |
| `original_image_url` / `source_product_url` | `TEXT` | `NOT NULL` | — | `CHECK (~ '^https://')` |
| `r2_object_key` | `TEXT` | `NOT NULL` | — | `UNIQUE`, `CHECK` khóa chuẩn định dạng key `products/...` hoặc `staging/...` |
| `sha256` / `processed_sha256` | `CHAR(64)` | `NOT NULL` / `NULL` | — | Băm SHA-256 ảnh gốc và ảnh WebP sau xử lý (`^[a-f0-9]{64}$`) |
| `perceptual_hash` | `VARCHAR(64)` | `NULL` | — | Perceptual hash phát hiện gần trùng |
| `mime_type` / `width` / `height` | `VARCHAR(20)` / `INTEGER` | `NOT NULL` | — | Chỉ `image/jpeg`, `image/png`, `image/webp`; `<= 8192px`, tổng `<= 16MP` |
| `verification_status` / `rights_status` | `VARCHAR(20)` | `NOT NULL` | `'NEEDS_REVIEW'` | Bắt buộc có `verification_evidence` & `rights_evidence` khi `VERIFIED` |
| `source_image_locator` / `attribution` / `transformations` / `uploaded_at` | `TEXT` / `TIMESTAMPTZ` | `NULL` / `NOT NULL` | — | Vị trí tệp trong archive gốc, ghi công CC BY 4.0, mô tả chuyển đổi WebP và thời điểm tải lên R2 |

> **Lưu ý `v1.1.3` (`LUCID-01: REMOVED REQUIREMENT`)**: Ba bảng `#44 catalog_sources`, `#45 product_provenance`, `#46 image_provenance` được giữ nguyên cấu trúc và dữ liệu/ràng buộc, nhưng hồ sơ nguồn gốc là **tùy chọn** (không còn điều kiện bắt buộc nghiệm thu).

---

## Nhóm 6 — Tuyển chọn, Flash Sale & Hero Banner `v1.1.0–v1.1.3` (3 bảng: `#47`–`#49`)

> **Cập nhật 2026-12-18 (`Migrations 027–035`)**: Tổng schema đạt đúng **49 bảng gốc** (`444` cột bảng gốc, `335` cột `NOT NULL`, `339` constraints: `49 PK / 96 FK / 34 UNIQUE / 160 CHECK`, `139` indexes, `38` sequences, `49/49` bảng bật RLS).

### `#47` `recommended_products` *(Migrations `027`, `030`)*
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `slot` | `SMALLINT` | `NOT NULL` | — | `PK`, `chk_recommended_products_slot`: `CHECK (slot >= 1 AND slot <= 15)` |
| `product_id` | `BIGINT` | `NOT NULL` | — | `UNIQUE`, `FK → products(product_id) ON DELETE CASCADE` |
| `updated_by` | `BIGINT` | `NULL` | — | `FK → users(user_id) ON DELETE SET NULL` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm cập nhật slot |
- **Trigger**: `trg_validate_recommended_product` (chặn gắn sản phẩm không `ACTIVE`), `trg_cleanup_inactive_recommended_product` trên `products` (tự gỡ khi sản phẩm rời `ACTIVE`).

### `#48` `flash_sales` *(Migration `028`)*
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `flash_sale_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `product_id` | `BIGINT` | `NOT NULL` | — | `FK → products(product_id) ON DELETE CASCADE`; partial unique `uq_flash_sales_active_product (product_id) WHERE status = 'ACTIVE'` |
| `title` | `VARCHAR(180)` | `NOT NULL` | `'Flash Sale'` | Tiêu đề đợt Flash Sale |
| `discount_percent` | `NUMERIC(5,2)` | `NOT NULL` | — | `CHECK (discount_percent > 0 AND discount_percent <= 95)` |
| `quantity_limit` | `INTEGER` | `NOT NULL` | — | `CHECK (quantity_limit > 0)` |
| `quantity_used` | `INTEGER` | `NOT NULL` | `0` | `CHECK (quantity_used >= 0 AND quantity_used <= quantity_limit)` |
| `start_at` | `TIMESTAMPTZ` | `NOT NULL` | — | Thời điểm bắt đầu |
| `end_at` | `TIMESTAMPTZ` | `NOT NULL` | — | `CHECK (end_at > start_at)` |
| `status` | `VARCHAR(20)` | `NOT NULL` | `'ACTIVE'` | `CHECK (status IN ('DRAFT','ACTIVE','PAUSED','ENDED'))` |
| `created_by` | `BIGINT` | `NULL` | — | `FK → users(user_id) ON DELETE SET NULL` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua `trg_flash_sales_updated_at` |

### `#49` `hero_banners` *(Migrations `029`, `033`)*
| Cột | Kiểu PostgreSQL | Null | Default | Ràng buộc / Mô tả |
| --- | --- | :---: | --- | --- |
| `banner_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `NOT NULL` | — | `PK` |
| `image_url` | `TEXT` | `NOT NULL` | — | URL ảnh banner hiển thị (đã crop nếu có `crop_config`) |
| `title` | `VARCHAR(180)` | `NULL` | — | Tiêu đề tùy chọn |
| `subtitle` | `VARCHAR(300)` | `NULL` | — | Phụ đề tùy chọn |
| `link_url` | `VARCHAR(255)` | `NULL` | — | Đường dẫn điều hướng tùy chọn |
| `width` | `INTEGER` | `NOT NULL` | — | `CHECK (width > 0)`, `chk_hero_banners_landscape`: `CHECK (width > height)` |
| `height` | `INTEGER` | `NOT NULL` | — | `CHECK (height > 0)` |
| `sort_order` | `SMALLINT` | `NOT NULL` | `1` | `CHECK (sort_order >= 1 AND sort_order <= 10)` |
| `is_active` | `BOOLEAN` | `NOT NULL` | `TRUE` | Cờ bật/tắt hiển thị; index `idx_hero_banners_active_sort (is_active, sort_order, banner_id)` |
| `created_by` | `BIGINT` | `NULL` | — | `FK → users(user_id) ON DELETE SET NULL` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Thời điểm tạo |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Tự cập nhật qua `trg_hero_banners_updated_at` |
| `original_image_url` | `TEXT` | `NULL` | — | *(Migration `033`)* URL ảnh gốc bảo toàn để recrop không phá hủy |
| `crop_config` | `JSONB` | `NULL` | — | *(Migration `033`)* Tọa độ chuẩn hóa `{x, y, width, height}`; `chk_hero_banners_crop_valid` |
- **Trigger**: `trg_hero_banners_max_10` (chặn vượt quá `10` bản ghi hero banner).
## Bổ sung v1.2.0 (036–038)

| Bảng / cột | Kiểu | Ràng buộc / ý nghĩa |
| --- | --- | --- |
| `colors.status`, `sizes.status` | VARCHAR(20) NOT NULL | DEFAULT ACTIVE; CHECK ACTIVE/INACTIVE |
| `stock_receipt_items.average_cost_before`, `average_cost_after` | NUMERIC(15,4) NULL | CHECK >= 0; dữ liệu lịch sử trước/sau nhập ghi từ procedure mới |
| `data_lifecycle_audit.audit_id` | BIGINT IDENTITY | PK |
| `data_lifecycle_audit.actor_id` | BIGINT NOT NULL | FK users ON DELETE RESTRICT |
| `data_lifecycle_audit.entity_kind`, `entity_id` | TEXT, BIGINT NOT NULL | Định danh nghiệp vụ lịch sử |
| `data_lifecycle_audit.action` | TEXT NOT NULL | CHECK deleted/archived/restored/staff_review |
| `data_lifecycle_audit.reason` | TEXT NOT NULL | CHECK lý do có nội dung |
| `data_lifecycle_audit.created_at` | TIMESTAMPTZ NOT NULL | DEFAULT now() |

Giỏ hàng dùng `cart_items.cart_item_id` làm định danh lựa chọn; `orders.subtotal` lưu tổng giá bán trước giảm giá. Khuyến mãi và giao dịch cũ tiếp tục giữ các định danh lịch sử hiện hành.

### Migration 039

| Trường | Kiểu | Ý nghĩa |
| --- | --- | --- |
| recycle_bin.kind, id | TEXT, BIGINT | Khóa chính ghép theo loại và bản ghi |
| recycle_bin.label, previous_status | TEXT NOT NULL | Tên và trạng thái trước thao tác |
| recycle_bin.audit_id | BIGINT UNIQUE NOT NULL | FK đến dòng audit lưu trữ |
| recycle_bin.batch_id | BIGINT NOT NULL | FK đến dòng audit gốc, dùng khi chọn khôi phục con |
| order_items.brand_name_snapshot, image_url_snapshot | TEXT NULL | Ghi khi INSERT, để trống khi lịch sử chưa có dữ liệu |

`idx_recycle_batch` phục vụ khôi phục theo đợt. `idx_order_image` tra ảnh còn tham chiếu trước khi xử lý outbox. Bảng lịch sử audit độc lập với vòng đời bản ghi nguồn.

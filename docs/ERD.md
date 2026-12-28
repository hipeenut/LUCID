# ERD.md — LUCID | Thiết Kế ERD Vật Lý (52 Bảng), Index, Locking & Ma Trận SQL

> **Ngày lập**: 2026-12-02 | **Cập nhật lần cuối**: 2026-12-28 (Đồng bộ `v1.3.0` sau `041_v130_security_indexes_perf.sql` theo schema PostgreSQL 17.12 thực tế trên Supabase Production & local: **52 bảng gốc** [`490` cột, `347` cột `NOT NULL`], **36 migrations `001–014`, `020–041`**, **12 views** [`security_invoker = true`], **68 functions** [`search_path` cố định], **9 procedures**, **79 triggers**, **207 indexes** [phủ 100% khóa ngoại — `0` unindexed FK, gồm 43 FK indexes + 4 partial covering `INCLUDE` + 5 GIN trigram tiếng Việt], **355 constraints** [`52 PK / 101 FK / 36 UNIQUE / 166 CHECK`], **39 sequences**, **52/52 bảng bật RLS** [`91` policy chuẩn trên local / `96` policy trên Supabase sau `041`, gồm `5` policy `lucid_vercel_*`]).
> **Nguồn sự thật**: [SRS.md](SRS.md) §6–§8, [DECISIONS.md](DECISIONS.md) (`DEC-01..DEC-28`), [state-machines.md](state-machines.md), [ACCESS_MATRIX.md](ACCESS_MATRIX.md).
> **Tài liệu đi kèm**: [DATA_DICTIONARY.md](DATA_DICTIONARY.md) · [NORMALIZATION.md](NORMALIZATION.md) · [openapi.yaml](openapi.yaml) · [database/README.md](../database/README.md).

---

## 1. Tóm tắt Kiến trúc CSDL & Hiện trạng Schema Thực tế (`001–041`)

- **Hệ quản trị**: PostgreSQL 17 (PostgreSQL 16/17 local & PostgreSQL 17.12 Supabase production), driver `node-postgres (pg)` (SQL tham số hóa trực tiếp, không ORM), kèm extension `pg_trgm` tách biệt trong schema `extensions`.
- **Tổng số bảng thực tế (`52 bảng`)**:
  - **36 bảng nghiệp vụ nền** giữ nguyên tên 100% theo `docs/SRS.md` §6–§7 (`#01`–`#36`).
  - **3 bảng mở rộng `v1.0.1`** (`#37–#39`):
    1. `#37 schema_migrations` *(Bảng kỹ thuật — quản lý bởi `backend/src/db/migrate.js`)*: Theo dõi phiên bản & checksum SHA-256 để chạy migration idempotent.
    2. `#38 return_status_history` *(Bảng lịch sử đổi trả — `004_returns_refunds_reviews_and_stock_docs.sql`, duyệt tại Gate 2)*: Lưu lịch sử mọi bước chuyển trạng thái đổi trả (`REQUESTED → APPROVED/REJECTED → RECEIVED → INSPECTED → RESOLVED`), tương xứng `order_status_history` theo gợi ý SRS §7.3.
    3. `#39 user_saved_vouchers` *(Ví voucher đã lưu của khách hàng — `010_user_saved_vouchers.sql`)*: Lưu danh sách voucher khách hàng đã lưu (`PRIMARY KEY (user_id, voucher_id)`, `saved_at`) để chọn trực tiếp từ combobox khi thanh toán.
  - **7 bảng mở rộng `v1.1.0` (`020–026`, `#40–#46`)**: `membership_tiers`, `customer_memberships`, `membership_history`, `storage_cleanup_jobs`, `catalog_sources`, `product_provenance`, `image_provenance` (xem chi tiết tại §7; 3 bảng provenance là **tùy chọn** theo `LUCID-01`).
  - **3 bảng mở rộng `v1.1.0–v1.1.3` (`027–035`, `#47–#49`)**: `recommended_products`, `flash_sales`, `hero_banners` (xem chi tiết tại §8).
  - **2 bảng vòng đời dữ liệu & thùng rác `v1.2.0` (`037`, `039`, `#50–#51`)**: `data_lifecycle_audit` (nhật ký lưu trữ/khôi phục/xóa vĩnh viễn) và `recycle_bin` (thùng rác tập trung cho 11 nhóm dữ liệu danh mục, bật RLS — xem chi tiết tại §9–§10).
  - **1 bảng phiên đăng nhập `v1.3.0` (`041`, `#52`)**: `refresh_sessions` (lưu hash SHA-256 refresh token phục vụ Refresh Token Rotation, phát hiện tái sử dụng theo `family_id` và đăng xuất từng thiết bị phía server — xem chi tiết tại §11).
- **Số liệu kiểm chứng thực tế trên PostgreSQL 17.12 Production (`041_v130_security_indexes_perf.sql` — `2026-12-28`)**: **52 bảng gốc** (`490` cột, `347` `NOT NULL`), **12 views** (`security_invoker = true`), **68 functions** (`search_path` cố định), **9 procedures**, **79 triggers**, **207 indexes** (`0` unindexed foreign keys), **355 constraints** (`52 PK / 101 FK / 36 UNIQUE / 166 CHECK`), **39 sequences**, **52/52 bảng bật RLS** (`91` policy chuẩn trên local / `96` policy trên Supabase production sau `041`), **36 migration files (`001–014`, `020–041`)**.
- **Bổ sung cột thiết yếu trong 36 bảng nền** (chi tiết từng cột tại [DATA_DICTIONARY.md](DATA_DICTIONARY.md)):
  - `users.token_version` (`DEC-20`: thu hồi JWT tức thì khi khóa/đổi mật khẩu/đổi vai trò); `colors.status` & `sizes.status` (`037`).
  - `stock_movements` bổ sung 5 FK nguồn cụ thể nullable (`receipt_id`, `issue_id`, `check_id`, `order_id`, `return_id`) + `CHECK` khớp `source_type` (kể cả `LIFECYCLE` / `LIFECYCLE_PURGE` ở `040`) và `sku_snapshot`, `product_name_snapshot` (`040`).
  - `orders` bổ sung `idempotency_key`, `direct_discount_amount`, `voucher_discount_amount`, `exchange_credit_amount` (`DEC-17`), `delivery_attempt_count` & `return_reconciled_at` (`DEC-18`), `source_return_id`.
  - `order_items` bổ sung `direct_discount_amount`, `voucher_discount_amount` (`DEC-13`), `gift_reference_price` (`DEC-15`), `source_promotion_id`, `flash_sale_id` (`028`), `brand_name_snapshot`, `image_url_snapshot` (`039`).
  - `stock_receipt_items` bổ sung `average_cost_before`, `average_cost_after` (`038`); toàn bộ dòng chứng từ kho (`stock_receipts`, `stock_receipt_items`, `stock_issue_items`, `stock_check_items`), `promotion_usages` và `return_items` bổ sung cột snapshot lịch sử kèm khóa ngoại `ON DELETE SET NULL` (`040`) để cho phép xóa vĩnh viễn từ Thùng rác mà vẫn bảo toàn 100% sổ cái lịch sử.
  - `promotion_products` bổ sung `quantity_limit` & `quantity_used` (`DEC-11` quota Flash Sale).
  - `returns` bổ sung `return_code`, `is_store_fault` (`DEC-14`/`DEC-17`); `return_items` bổ sung `exchange_variant_id`, `gift_deduction_amount`, `exchange_sku_snapshot`, `exchange_product_name_snapshot` (`040`); `refunds` tách `merchandise_amount` & `shipping_amount` (`DEC-14`).

---

## 2. Sơ đồ ERD Vật lý bằng Mermaid (`erDiagram`)

### 2.1. Nhóm 1 — Tài khoản, Phân quyền & Sản phẩm (12 bảng: `#01`–`#12`)

```mermaid
erDiagram
  roles {
    BIGINT role_id PK
    VARCHAR role_code UK
    VARCHAR role_name
    TIMESTAMPTZ created_at
  }

  users {
    BIGINT user_id PK
    VARCHAR email UK
    TEXT password_hash
    VARCHAR full_name
    VARCHAR phone
    VARCHAR status
    INTEGER token_version
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  user_roles {
    BIGINT user_id PK,FK
    BIGINT role_id PK,FK
    BIGINT assigned_by FK
    TIMESTAMPTZ assigned_at
  }

  addresses {
    BIGINT address_id PK
    BIGINT user_id FK
    VARCHAR recipient_name
    VARCHAR phone
    VARCHAR province
    VARCHAR district
    VARCHAR ward
    VARCHAR street_address
    BOOLEAN is_default
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  categories {
    BIGINT category_id PK
    BIGINT parent_id FK
    VARCHAR name
    VARCHAR slug UK
    VARCHAR status
    INTEGER sort_order
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  brands {
    BIGINT brand_id PK
    VARCHAR name UK
    VARCHAR slug UK
    TEXT description
    VARCHAR status
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  products {
    BIGINT product_id PK
    BIGINT category_id FK
    BIGINT brand_id FK
    VARCHAR name
    VARCHAR slug UK
    TEXT description
    VARCHAR gender
    VARCHAR status
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  colors {
    BIGINT color_id PK
    VARCHAR name UK
    VARCHAR hex_code
    TIMESTAMPTZ created_at
  }

  sizes {
    BIGINT size_id PK
    VARCHAR size_code
    VARCHAR size_type
    INTEGER sort_order
    TIMESTAMPTZ created_at
  }

  product_variants {
    BIGINT variant_id PK
    BIGINT product_id FK
    BIGINT color_id FK
    BIGINT size_id FK
    VARCHAR sku UK
    NUMERIC selling_price
    VARCHAR status
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  product_images {
    BIGINT image_id PK
    BIGINT product_id FK
    BIGINT variant_id FK
    TEXT image_url
    VARCHAR alt_text
    INTEGER sort_order
    BOOLEAN is_primary
    TIMESTAMPTZ created_at
  }

  wishlists {
    BIGINT user_id PK,FK
    BIGINT product_id PK,FK
    TIMESTAMPTZ created_at
  }

  users ||--o{ user_roles : "has"
  roles ||--o{ user_roles : "assigned_to"
  users ||--o{ addresses : "owns"
  users ||--o{ wishlists : "saves"
  products ||--o{ wishlists : "saved_in"
  categories |o--o{ categories : "parent_of"
  categories ||--o{ products : "classifies"
  brands ||--o{ products : "owns"
  products ||--|{ product_variants : "has_sku"
  colors ||--o{ product_variants : "colors"
  sizes ||--o{ product_variants : "sizes"
  products ||--o{ product_images : "shows"
  product_variants |o--o{ product_images : "variant_media"
```

### 2.2. Nhóm 2 — Kho hàng, Chứng từ & Lịch sử Biến động (9 bảng: `#13`–`#21`)

```mermaid
erDiagram
  product_variants {
    BIGINT variant_id PK
    VARCHAR sku UK
  }

  users {
    BIGINT user_id PK
  }

  orders {
    BIGINT order_id PK
    VARCHAR order_code UK
  }

  returns {
    BIGINT return_id PK
    VARCHAR return_code UK
  }

  suppliers {
    BIGINT supplier_id PK
    VARCHAR name
    VARCHAR phone
    VARCHAR email
    TEXT address
    VARCHAR status
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  inventory {
    BIGINT variant_id PK,FK
    INTEGER quantity_on_hand
    INTEGER quantity_reserved
    INTEGER quantity_available
    NUMERIC average_cost
    INTEGER low_stock_threshold
    TIMESTAMPTZ updated_at
  }

  stock_receipts {
    BIGINT receipt_id PK
    BIGINT supplier_id FK
    BIGINT created_by FK
    BIGINT posted_by FK
    VARCHAR receipt_code UK
    VARCHAR status
    TEXT note
    TIMESTAMPTZ posted_at
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  stock_receipt_items {
    BIGINT receipt_item_id PK
    BIGINT receipt_id FK
    BIGINT variant_id FK
    INTEGER quantity
    NUMERIC unit_cost
  }

  stock_issues {
    BIGINT issue_id PK
    BIGINT order_id FK
    BIGINT created_by FK
    BIGINT posted_by FK
    VARCHAR issue_code UK
    VARCHAR issue_type
    VARCHAR status
    TEXT reason
    TIMESTAMPTZ posted_at
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  stock_issue_items {
    BIGINT issue_item_id PK
    BIGINT issue_id FK
    BIGINT variant_id FK
    BIGINT order_item_id FK
    INTEGER quantity
    NUMERIC unit_cost
  }

  stock_checks {
    BIGINT check_id PK
    BIGINT created_by FK
    BIGINT approved_by FK
    VARCHAR check_code UK
    VARCHAR status
    TEXT reason
    TIMESTAMPTZ checked_at
    TIMESTAMPTZ approved_at
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  stock_check_items {
    BIGINT check_item_id PK
    BIGINT check_id FK
    BIGINT variant_id FK
    INTEGER expected_qty
    INTEGER counted_qty
    INTEGER adjustment_qty
    TEXT note
  }

  stock_movements {
    BIGINT movement_id PK
    BIGINT variant_id FK
    VARCHAR movement_type
    INTEGER delta_on_hand
    INTEGER delta_reserved
    INTEGER balance_on_hand_after
    INTEGER balance_reserved_after
    NUMERIC unit_cost
    VARCHAR source_type
    BIGINT receipt_id FK
    BIGINT issue_id FK
    BIGINT check_id FK
    BIGINT order_id FK
    BIGINT return_id FK
    BIGINT actor_id FK
    TEXT note
    TIMESTAMPTZ created_at
  }

  product_variants ||--|| inventory : "tracks_1_to_1"
  suppliers ||--o{ stock_receipts : "supplies"
  users ||--o{ stock_receipts : "creates_posts"
  stock_receipts ||--|{ stock_receipt_items : "contains"
  product_variants ||--o{ stock_receipt_items : "received_as"
  orders |o--o{ stock_issues : "fulfilled_by"
  users ||--o{ stock_issues : "creates_posts"
  stock_issues ||--|{ stock_issue_items : "contains"
  product_variants ||--o{ stock_issue_items : "issued_as"
  users ||--o{ stock_checks : "checks_approves"
  stock_checks ||--|{ stock_check_items : "contains"
  product_variants ||--o{ stock_check_items : "counted_as"
  product_variants ||--o{ stock_movements : "audited_by"
  stock_receipts |o--o{ stock_movements : "source_receipt"
  stock_issues |o--o{ stock_movements : "source_issue"
  stock_checks |o--o{ stock_movements : "source_check"
  orders |o--o{ stock_movements : "source_order"
  returns |o--o{ stock_movements : "source_return"
  users ||--o{ stock_movements : "performed_by"
```

### 2.3. Nhóm 3 — Giỏ hàng, Đơn hàng COD & Thanh toán (6 bảng: `#22`–`#27`)

```mermaid
erDiagram
  users {
    BIGINT user_id PK
  }

  product_variants {
    BIGINT variant_id PK
  }

  promotions {
    BIGINT promotion_id PK
  }

  carts {
    BIGINT cart_id PK
    BIGINT user_id FK
    VARCHAR status
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  cart_items {
    BIGINT cart_item_id PK
    BIGINT cart_id FK
    BIGINT variant_id FK
    INTEGER quantity
    TIMESTAMPTZ added_at
    TIMESTAMPTZ updated_at
  }

  orders {
    BIGINT order_id PK
    VARCHAR order_code UK
    BIGINT user_id FK
    VARCHAR idempotency_key
    BIGINT replacement_for_order_id FK
    BIGINT source_return_id FK
    VARCHAR recipient_name
    VARCHAR recipient_phone
    TEXT shipping_address_snapshot
    NUMERIC subtotal
    NUMERIC direct_discount_amount
    NUMERIC voucher_discount_amount
    NUMERIC discount_amount
    NUMERIC shipping_fee
    NUMERIC shipping_discount
    NUMERIC exchange_credit_amount
    NUMERIC total_amount
    VARCHAR status
    INTEGER delivery_attempt_count
    TIMESTAMPTZ delivered_at
    TIMESTAMPTZ return_reconciled_at
    TIMESTAMPTZ cancelled_at
    TEXT cancel_reason
    TIMESTAMPTZ completed_at
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  order_items {
    BIGINT order_item_id PK
    BIGINT order_id FK
    BIGINT variant_id FK
    VARCHAR product_name_snapshot
    VARCHAR sku_snapshot
    VARCHAR color_name_snapshot
    VARCHAR size_code_snapshot
    INTEGER quantity
    NUMERIC unit_price
    NUMERIC unit_cost
    NUMERIC direct_discount_amount
    NUMERIC voucher_discount_amount
    NUMERIC discount_amount
    NUMERIC line_total
    BOOLEAN is_gift
    NUMERIC gift_reference_price
    BIGINT source_promotion_id FK
  }

  order_status_history {
    BIGINT history_id PK
    BIGINT order_id FK
    VARCHAR old_status
    VARCHAR new_status
    BIGINT actor_id FK
    TEXT reason
    TIMESTAMPTZ created_at
  }

  payments {
    BIGINT payment_id PK
    BIGINT order_id UK,FK
    VARCHAR method
    NUMERIC amount
    VARCHAR status
    TIMESTAMPTZ collected_at
    BIGINT confirmed_by FK
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  users ||--o{ carts : "owns_1_active"
  carts ||--o{ cart_items : "contains"
  product_variants ||--o{ cart_items : "in_cart"
  users ||--o{ orders : "places"
  orders |o--o{ orders : "replaced_by"
  orders ||--|{ order_items : "contains"
  product_variants ||--o{ order_items : "ordered_as"
  promotions |o--o{ order_items : "direct_promo"
  orders ||--o{ order_status_history : "logs"
  users ||--o{ order_status_history : "changes"
  orders ||--|| payments : "paid_via_cod"
  users |o--o{ payments : "confirms"
```

### 2.4. Nhóm 4 — Khuyến mãi & Voucher (5 bảng nền `#28`–`#32` + `#39 user_saved_vouchers`)

```mermaid
erDiagram
  users {
    BIGINT user_id PK
  }

  product_variants {
    BIGINT variant_id PK
  }

  orders {
    BIGINT order_id PK
  }

  promotions {
    BIGINT promotion_id PK
    VARCHAR name
    TEXT description
    VARCHAR type
    VARCHAR discount_type
    NUMERIC discount_value
    NUMERIC min_order_value
    NUMERIC max_discount
    TIMESTAMPTZ start_at
    TIMESTAMPTZ end_at
    INTEGER usage_limit
    INTEGER usage_count
    INTEGER per_user_limit
    INTEGER priority
    VARCHAR status
    BIGINT created_by FK
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  promotion_products {
    BIGINT promotion_id PK,FK
    BIGINT variant_id PK,FK
    INTEGER quantity_limit
    INTEGER quantity_used
  }

  vouchers {
    BIGINT voucher_id PK
    BIGINT promotion_id FK
    VARCHAR code UK
    VARCHAR status
    INTEGER usage_limit
    INTEGER usage_count
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  promotion_gifts {
    BIGINT gift_id PK
    BIGINT promotion_id FK
    BIGINT buy_variant_id FK
    BIGINT gift_variant_id FK
    INTEGER buy_qty
    INTEGER gift_qty
    INTEGER max_gift_per_order
  }

  promotion_usages {
    BIGINT usage_id PK
    BIGINT promotion_id FK
    BIGINT order_id FK
    BIGINT user_id FK
    BIGINT voucher_id FK
    NUMERIC discount_amount
    VARCHAR status
    TIMESTAMPTZ used_at
    TIMESTAMPTZ released_at
  }

  user_saved_vouchers {
    BIGINT user_id PK,FK
    BIGINT voucher_id PK,FK
    TIMESTAMPTZ saved_at
  }

  users ||--o{ promotions : "creates"
  promotions ||--o{ promotion_products : "targets_sku"
  product_variants ||--o{ promotion_products : "in_promo"
  promotions ||--o{ vouchers : "issues"
  promotions ||--o{ promotion_gifts : "defines_gift"
  product_variants ||--o{ promotion_gifts : "buy_or_gift_sku"
  promotions ||--o{ promotion_usages : "used_in"
  orders ||--o{ promotion_usages : "applies"
  users ||--o{ promotion_usages : "redeems"
  vouchers |o--o{ promotion_usages : "redeemed_with"
  users ||--o{ user_saved_vouchers : "saves_voucher"
  vouchers ||--o{ user_saved_vouchers : "saved_by"
```

### 2.5. Nhóm 5 — Đổi trả, Hoàn tiền & Đánh giá (4 bảng nền `#33`–`#36` + `#38 return_status_history`)

```mermaid
erDiagram
  users {
    BIGINT user_id PK
  }

  orders {
    BIGINT order_id PK
  }

  order_items {
    BIGINT order_item_id PK
  }

  payments {
    BIGINT payment_id PK
  }

  products {
    BIGINT product_id PK
  }

  product_variants {
    BIGINT variant_id PK
  }

  returns {
    BIGINT return_id PK
    VARCHAR return_code UK
    BIGINT order_id FK
    BIGINT requested_by FK
    BIGINT approved_by FK
    BIGINT inspected_by FK
    BIGINT resolved_by FK
    VARCHAR type
    VARCHAR status
    TEXT reason
    TEXT rejection_reason
    BOOLEAN is_store_fault
    TIMESTAMPTZ requested_at
    TIMESTAMPTZ approved_at
    TIMESTAMPTZ received_at
    TIMESTAMPTZ inspected_at
    TIMESTAMPTZ resolved_at
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  return_items {
    BIGINT return_item_id PK
    BIGINT return_id FK
    BIGINT order_item_id FK
    INTEGER quantity
    INTEGER accepted_qty
    INTEGER restock_qty
    VARCHAR condition
    BIGINT exchange_variant_id FK
    NUMERIC gift_deduction_amount
    NUMERIC refund_amount
    TEXT inspection_note
  }

  refunds {
    BIGINT refund_id PK
    BIGINT return_id FK
    BIGINT cancelled_replacement_order_id FK
    BIGINT payment_id FK
    NUMERIC merchandise_amount
    NUMERIC shipping_amount
    NUMERIC amount
    VARCHAR status
    BIGINT processed_by FK
    TEXT note
    TIMESTAMPTZ refunded_at
    TIMESTAMPTZ created_at
  }

  reviews {
    BIGINT review_id PK
    BIGINT order_item_id UK,FK
    BIGINT product_id FK
    BIGINT user_id FK
    SMALLINT rating
    TEXT content
    VARCHAR status
    TEXT hidden_reason
    BIGINT moderated_by FK
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  return_status_history {
    BIGINT history_id PK
    BIGINT return_id FK
    VARCHAR old_status
    VARCHAR new_status
    BIGINT actor_id FK
    TEXT reason
    TIMESTAMPTZ created_at
  }

  orders ||--o{ returns : "has_return"
  users ||--o{ returns : "requests_handles"
  returns ||--|{ return_items : "contains"
  order_items ||--o{ return_items : "returned_line"
  product_variants |o--o{ return_items : "exchange_target"
  returns |o--o{ refunds : "refunded_by_chain"
  payments ||--o{ refunds : "refunded_from"
  users ||--o{ refunds : "processed_by"
  order_items |o--o| reviews : "reviewed_once"
  products ||--o{ reviews : "receives"
  users ||--o{ reviews : "writes_moderates"
  returns ||--o{ return_status_history : "logs_proposed"
  users ||--o{ return_status_history : "changes_proposed"
```

---

## 3. Tổng hợp Quan hệ Bội số (1–1, 1–N, N–N)

| Loại quan hệ | Cặp thực thể | Ý nghĩa nghiệp vụ & Ràng buộc thực thi |
| --- | --- | --- |
| **1–1** | `product_variants` ↔ `inventory` | Mỗi SKU có đúng 1 dòng tồn kho (`inventory.variant_id` vừa là `PK` vừa là `FK`); tạo tự động trong cùng transaction khi thêm biến thể. |
| **1–1** | `orders` ↔ `payments` | Mỗi đơn hàng COD có đúng 1 bản ghi thanh toán COD (`payments.order_id UNIQUE`). |
| **1–0..1** | `order_items` ↔ `reviews` | Mỗi chi tiết đơn hàng chỉ được đánh giá tối đa 1 lần (`reviews.order_item_id UNIQUE`). |
| **1–0..1** | `returns` ↔ `refunds` | Mỗi phiếu trả hàng tạo tối đa 1 phiếu hoàn tiền hoàn tất (`refunds.return_id UNIQUE`, chống hoàn đúp `TC-21`). |
| **1–0..1** *(Partial)* | `users` ↔ `carts` (`status = 'ACTIVE'`) | Mỗi khách hàng có tối đa 1 giỏ hàng đang hoạt động (`UNIQUE(user_id) WHERE status = 'ACTIVE'`). |
| **1–0..1** *(Partial)* | `orders` ↔ `stock_issues` (`status = 'POSTED'`) | Mỗi đơn hàng chỉ được chốt xuất kho tối đa 1 lần (`UNIQUE(order_id) WHERE order_id IS NOT NULL AND status = 'POSTED'`). |
| **1–N** | `categories` → `categories` (tự tham chiếu) | Hỗ trợ danh mục cha – con (`parent_id`), chặn tự tham chiếu `parent_id <> category_id`. |
| **1–N** | `categories`, `brands` → `products` → `product_variants` → `product_images` | Phân loại sản phẩm, biến thể màu/size/SKU và hình ảnh. |
| **1–N** | `suppliers` → `stock_receipts` → `stock_receipt_items` | Chứng từ nhập kho theo nhà cung cấp và chi tiết SKU. |
| **1–N** | `stock_issues` → `stock_issue_items`; `stock_checks` → `stock_check_items` | Chi tiết xuất kho và kiểm kê theo SKU. |
| **1–N** | `product_variants` → `stock_movements` (+ 5 FK nguồn) | Lịch sử kiểm toán mọi biến động tồn kho gắn chứng từ cụ thể. |
| **1–N** | `users` → `addresses`, `orders`; `orders` → `order_items`, `order_status_history`, `returns`, `promotion_usages` | Giao dịch đơn hàng và theo dõi vòng đời của khách. |
| **1–N** | `orders` → `orders` (`replacement_for_order_id`) | Liên kết đơn thay thế từ quy trình đổi hàng về đơn gốc (chống double count). |
| **1–N** | `returns` → `return_items`, `return_status_history`; `payments` → `refunds` | Chi tiết hàng đổi/trả (toàn phần/một phần) và hoàn tiền từng phần nhiều lần. |
| **N–N** | `users` ↔ `roles` (qua `user_roles`) | Một tài khoản có thể có nhiều vai trò RBAC trong 5 vai trò chuẩn. |
| **N–N** | `users` ↔ `products` (qua `wishlists`) | Khách hàng lưu nhiều sản phẩm yêu thích. |
| **N–N** | `users` ↔ `vouchers` (qua `user_saved_vouchers`) | Khách hàng lưu mã voucher vào ví cá nhân để chọn nhanh khi thanh toán (`010_user_saved_vouchers.sql`). |
| **N–N** | `promotions` ↔ `product_variants` (qua `promotion_products`, `promotion_gifts`) | Áp dụng khuyến mãi/quota Flash Sale theo SKU và cấu hình quà mua X tặng Y. |
| **1–N** | `users` → `data_lifecycle_audit` (`actor_id`) | Ghi nhận toàn bộ thao tác vòng đời (`archived`, `restored`, `deleted`, `staff_review`) kèm lý do bắt buộc (`037`). |
| **1–0..1 / 1–N** | `data_lifecycle_audit` → `recycle_bin` (`audit_id UNIQUE`, `batch_id`) | Mỗi bản ghi trong thùng rác gắn duy nhất 1 dòng audit lưu trữ (`audit_id`) và 1 dòng audit gốc theo đợt (`batch_id`) để hỗ trợ khôi phục con theo đợt (`039`). |
| **1–N** | `users` → `refresh_sessions` (`user_id`); `refresh_sessions` → `refresh_sessions` (`replaced_by`) | Lưu phiên Refresh Token theo chuỗi xoay vòng (`family_id` + tự tham chiếu `replaced_by`) phục vụ Rotation, phát hiện tái sử dụng và đăng xuất từng thiết bị (`041`). |

---

## 4. Chiến lược Index (Dựa trên Query Pattern & Kiểm chứng `EXPLAIN ANALYZE` ở `T16`/`T29`)

> **Cập nhật `v1.3.0` (`041_v130_security_indexes_perf.sql`)**: Bảng dưới đây là tập chỉ mục nền từ `005`–`014`. Đến `v1.3.0`, tổng số chỉ mục trên PostgreSQL 17 đạt **`207` indexes** (bao gồm **43 FK covering indexes** triệt tiêu `100%` cảnh báo `unindexed_foreign_keys`, **4 partial covering `INCLUDE` indexes** cho báo cáo, **5 GIN trigram indexes** tìm kiếm tiếng Việt không dấu qua `fn_vi_search_norm` & `extensions.pg_trgm`, và **4 indexes** cho `refresh_sessions` — xem chi tiết tại §11).

| Bảng | Tên Index đề xuất | Cột / Biểu thức | Loại | Mục đích & Truy vấn phục vụ |
| --- | --- | --- | --- | --- |
| `users` | `uq_users_email_lower` | `(LOWER(email))` | Functional Unique | Chống trùng email hoa/thường (`TC-01`), tăng tốc đăng nhập. |
| `addresses` | `uq_addresses_user_default` | `(user_id) WHERE is_default = TRUE` | Partial Unique | Bảo đảm mỗi user tối đa 1 địa chỉ mặc định. |
| `addresses` | `idx_addresses_user_id` | `(user_id)` | B-Tree | `GET /addresses` của khách hàng. |
| `products` | `idx_products_category_status` | `(category_id, status)` | Composite | Lọc danh mục trên Storefront chỉ lấy `ACTIVE`. |
| `products` | `idx_products_brand_status` | `(brand_id, status)` | Composite | Lọc theo thương hiệu `ACTIVE`. |
| `products` | `idx_products_gender_status` | `(gender, status)` | Composite | Trang Nam / Nữ / Unisex. |
| `products` | `idx_products_created_at` | `(created_at DESC) WHERE status = 'ACTIVE'` | Partial B-Tree | Sắp xếp sản phẩm mới nhất trên Storefront. |
| `product_variants` | `idx_variants_product_status` | `(product_id, status)` | Composite | Tải nhanh biến thể active ở trang chi tiết SP. |
| `product_variants` | `idx_variants_price` | `(selling_price) WHERE status = 'ACTIVE'` | Partial B-Tree | Lọc & sắp xếp theo khoảng giá. |
| `product_images` | `idx_product_images_product_sort` | `(product_id, sort_order)` | Composite | Tải gallery ảnh theo thứ tự hiển thị. |
| `product_images` | `uq_product_images_one_primary` | `(product_id) WHERE is_primary` | Partial Unique (`011`) | Đảm bảo mỗi sản phẩm chỉ có tối đa 1 ảnh đại diện chính (`T35`). |
| `user_saved_vouchers` | `idx_user_saved_vouchers_voucher_id` | `(voucher_id)` | B-Tree (`010`) | Tăng tốc JOIN/cascade khi kiểm tra lượt lưu theo voucher. |
| `inventory` | `idx_inventory_low_stock` | `(quantity_available) WHERE quantity_available <= low_stock_threshold` *(hoặc B-Tree trên `quantity_available`)* | B-Tree | Cảnh báo tồn thấp (`vw_low_stock`) & sắp xếp tồn kho Admin. *(Lưu ý: Postgres không cho cột khác trong predicate partial index, nên dùng B-Tree `(quantity_available, low_stock_threshold)` cho `vw_low_stock`!)* |
| `stock_issues` | `uq_stock_issues_order_posted` | `(order_id) WHERE order_id IS NOT NULL AND status = 'POSTED'` | Partial Unique | Chống xuất kho 2 lần cho cùng 1 đơn hàng (`TC-07`, `TC-19`). |
| `stock_movements` | `idx_stock_movements_variant_time` | `(variant_id, created_at DESC)` | Composite | Xem lịch sử biến động tồn kho theo SKU. |
| `stock_movements` | `idx_stock_movements_source` | `(source_type, created_at DESC)` | Composite | Tra cứu biến động theo loại chứng từ. |
| `carts` | `uq_carts_user_active` | `(user_id) WHERE status = 'ACTIVE'` | Partial Unique | Đảm bảo 1 giỏ hàng hoạt động duy nhất cho mỗi khách. |
| `orders` | `uq_orders_user_idempotency` | `(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL` | Partial Unique | Chống tạo đơn trùng khi retry / double click (`T13`, `T21`). |
| `orders` | `idx_orders_user_created` | `(user_id, created_at DESC)` | Composite | Lịch sử đơn hàng của khách hàng (`SF-14`). |
| `orders` | `idx_orders_status_created` | `(status, created_at DESC)` | Composite | Bảng quản lý đơn Admin & báo cáo trạng thái đơn. |
| `orders` | `idx_orders_replacement` | `(replacement_for_order_id) WHERE replacement_for_order_id IS NOT NULL` | Partial B-Tree | Truy vết đơn thay thế khi đổi hàng. |
| `order_items` | `idx_order_items_order_id` | `(order_id)` | B-Tree | JOIN chi tiết đơn hàng & tính COGS báo cáo. |
| `order_items` | `idx_order_items_variant_id` | `(variant_id)` | B-Tree | Báo cáo sản phẩm bán chạy (`vw_best_selling_products`). |
| `order_status_history` | `idx_order_history_order_time` | `(order_id, created_at ASC)` | Composite | Hiển thị timeline đơn hàng. |
| `payments` | `idx_payments_collected_at` | `(collected_at) WHERE status IN ('COLLECTED','PARTIALLY_REFUNDED','REFUNDED')` | Partial B-Tree | Báo cáo doanh thu theo ngày thu COD (`DEC-19`). |
| `promotions` | `idx_promotions_active_window` | `(status, type, start_at, end_at)` | Composite | Pricing Engine lọc nhanh chương trình đang hiệu lực. |
| `promotion_usages` | `idx_promo_usages_promo_user` | `(promotion_id, user_id, status)` | Composite | Kiểm tra nhanh `per_user_limit` & báo cáo hiệu quả KM. |
| `returns` | `idx_returns_order_status` | `(order_id, status)` | Composite | Kiểm tra nhanh yêu cầu đổi trả theo đơn. |
| `return_items` | `idx_return_items_order_item` | `(order_item_id)` | B-Tree | Tổng hợp SL đã yêu cầu/chấp nhận trả chống vượt SL mua (`BR-41`). |
| `refunds` | `idx_refunds_refunded_at` | `(refunded_at) WHERE status = 'COMPLETED'` | Partial B-Tree | Trừ hoàn tiền theo ngày hoàn trong báo cáo doanh thu (`DEC-19`). |
| `reviews` | `idx_reviews_product_visible` | `(product_id, created_at DESC) WHERE status = 'VISIBLE'` | Partial Composite | Tải nhanh đánh giá công khai trên trang chi tiết SP. |

---

## 5. Thiết kế Transaction, Khóa Dòng & Chống Bán Vượt Tồn

### 5.1. Quy tắc Transaction Ownership (Một tầng quản lý duy nhất)
1. **Backend Service Layer** là tầng duy nhất mở và kết thúc giao dịch qua helper `withTransaction(async (client) => { ... })` dùng **cùng một `pg.PoolClient`** cho toàn bộ các bước đọc/khóa/gọi Procedure/ghi.
2. **PostgreSQL Stored Procedures** được gọi bên trong transaction của caller (`CALL sp_...(...)`) **tuyệt đối KHÔNG tự chạy `COMMIT` hoặc `ROLLBACK`** (chỉ `RAISE EXCEPTION` khi vi phạm nghiệp vụ để caller `ROLLBACK` trọn vẹn cả giao dịch — bảo đảm `TC-16`).
3. Mức cô lập mặc định: `READ COMMITTED` kết hợp khóa bi quan `SELECT ... FOR UPDATE` trên đúng các bản ghi tranh chấp (`inventory`, `promotions`, `promotion_products`, `vouchers`, `orders`, `order_items`, `payments`).

### 5.2. Thứ tự Khóa Cố định Chống Deadlock (Global Lock Ordering)
Mọi Service/Procedure có khóa từ 2 bản ghi trở lên **bắt buộc** tuân theo thứ tự toàn cục sau:
1. `inventory` — khóa theo **`variant_id ASC`** (bao gồm cả SKU mua và SKU quà tặng `BUY_X_GET_Y`).
2. `promotions` — khóa theo **`promotion_id ASC`**.
3. `promotion_products` — khóa theo **`(promotion_id ASC, variant_id ASC)`**.
4. `vouchers` — khóa theo **`voucher_id ASC`**.
5. `orders` — khóa theo **`order_id ASC`**.
6. `order_items` — khóa theo **`order_item_id ASC`**.
7. `payments` — khóa theo **`payment_id ASC`**.
8. `returns` — khóa theo **`return_id ASC`**.

---

## 6. Ma trận Phân chia Trách nhiệm: Function, Procedure, Trigger & Backend Service (Chống Double Write)

> **Quy tắc bất di bất dịch chống trừ kho hai lần (`TC-07`)**:
> - **DUY NHẤT Stored Procedure** (được Backend Service gọi trong `withTransaction(client)`) được phép thay đổi `inventory.quantity_on_hand`, `inventory.quantity_reserved`, `inventory.average_cost` và ghi `stock_movements`.
> - **Triggers CHỈ làm nhiệm vụ**: (a) tự cập nhật `updated_at`, (b) kiểm tra tính hợp lệ (`VALIDATE` trước khi ghi) hoặc (c) ghi nhật ký `order_status_history` / đối chiếu audit `inventory` — **tuyệt đối KHÔNG chạy lệnh `UPDATE inventory` thứ hai hoặc ghi đúp dòng `stock_movements`**.

### 6.1. Ma trận 9 Procedures & Backend Service

| Procedure (SRS §8.3) | Backend Service gọi | Trách nhiệm chính bên trong Transaction caller | Bảng ghi chính | Cơ chế Idempotency / Guard |
| --- | --- | --- | --- | --- |
| `sp_receive_stock` | `stockReceiptService.postReceipt` (`T09`) | Khóa `stock_receipts` (`DRAFT`), khóa `inventory ASC`, gọi `fn_calculate_average_cost`, tăng `on_hand`, cập nhật `average_cost`, ghi `stock_movements`, chuyển `POSTED` | `inventory`, `stock_receipts`, `stock_movements` | Kiểm `status = 'DRAFT'`; sau `POSTED` cấm sửa/post lặp |
| `sp_issue_stock` | `stockIssueService.postIssue` (`T10`) & `orderService.issueOrderStock` (`T14`) | Mode `ORDER_FULFILLMENT`: giảm đồng thời `on_hand` & `reserved`, snapshot `order_items.unit_cost`; Mode `MANUAL_OUT`: chỉ giảm `on_hand` từ `available`; ghi `stock_movements`, chuyển `POSTED` | `inventory`, `stock_issues`, `order_items`, `stock_movements` | Partial unique `order_id WHERE POSTED`; kiểm `status = 'DRAFT'` (`TC-07`, `TC-19`) |
| `sp_create_order` | `orderService.createOrder` (`T13`) | Khóa `inventory ASC` + quota KM/voucher, tăng `reserved`, tạo `orders`/`order_items`/`payments`/`promotion_usages`, ghi `stock_movements`, dọn giỏ | `inventory`, `orders`, `order_items`, `payments`, `promotions`, `promotion_products`, `vouchers`, `promotion_usages`, `stock_movements`, `carts`/`cart_items` | `UNIQUE(user_id, idempotency_key)` + kiểm `available` & quota dưới khóa (`TC-05`, `TC-22`) |
| `sp_cancel_order` | `orderService.cancelOrder` (`T14`) | Kiểm trạng thái cho phép (`PENDING`/`CONFIRMED`/`PACKING` chưa xuất hoặc `DELIVERY_FAILED` đã `return_reconciled_at`), giải phóng `reserved` (nếu chưa xuất), giải phóng `promotion_usages` (`APPLIED → RELEASED`) & hoàn quota, hủy `payments`, chuyển `CANCELLED` | `orders`, `inventory`, `promotions`, `promotion_products`, `vouchers`, `promotion_usages`, `payments`, `stock_movements` | Chỉ xử lý khi `status <> 'CANCELLED'`; chỉ hoàn quota cho các dòng đổi `APPLIED → RELEASED` (`TC-06`, `TC-20`) |
| `sp_confirm_delivery` | `orderService.confirmCodCollection` (`T14`) | Khóa `orders` (`DELIVERED`) & `payments` (`PENDING`), cập nhật `payments = COLLECTED` (`collected_at`, `confirmed_by`) và `orders = COMPLETED` | `payments`, `orders` | Idempotent nếu đã `COLLECTED`/`COMPLETED` |
| `sp_process_return` | `returnService.inspectReturn` (`T15`) | Khóa `returns` (`RECEIVED`), lưu `condition`/`accepted_qty`/`restock_qty`; với hàng `GOOD` nhập lại `on_hand += restock_qty` theo `order_items.unit_cost` gốc, gọi `fn_calculate_average_cost`, ghi `stock_movements`, chuyển `INSPECTED` | `returns`, `return_items`, `inventory`, `stock_movements` | Chỉ xử lý khi `returns.status = 'RECEIVED'`; `restock_qty = 0` nếu không phải `GOOD` (`TC-13`) |
| `sp_process_refund` | `returnService.resolveRefund` (`T15`, `013`) | Khóa `returns` (`INSPECTED`) & chuỗi `payments` (đơn thay thế + đơn gốc), kiểm tổng hoàn `<=` tổng đã thu còn lại, phân bổ tạo 1 hoặc nhiều dòng `refunds (COMPLETED)` tách `merchandise_amount`/`shipping_amount`, cập nhật `payments.status`, chuyển `returns = RESOLVED` | `refunds`, `payments`, `returns` | Partial unique `uq_refunds_return_payment_normal` + kiểm `status = 'INSPECTED'` (`TC-18`, `TC-21`, `C-03`) |
| `sp_reconcile_failed_delivery` | `orderService.reconcileFailedDeliveryReturn` (`013`) | Khóa `orders` (`DELIVERY_FAILED`, `return_reconciled_at IS NULL`) & `inventory ASC`, xác thực đủ `order_items` (`restockQty + damagedQty = quantity`), chỉ nhập kho `restockQty` theo `unit_cost` gốc qua `fn_calculate_average_cost`, ghi `stock_movements` và đánh dấu `return_reconciled_at` | `orders`, `inventory`, `stock_movements` | Chỉ chạy 1 lần khi `return_reconciled_at IS NULL` (`H-05`, `H-12`) |
| `sp_adjust_inventory` | `stockCheckService.approveCheck` (`T10`) | Khóa `stock_checks` (`DRAFT`) & `inventory ASC`, kiểm stale count (`on_hand = expected_qty`) & `counted_qty >= reserved`, cập nhật `on_hand = counted_qty`, ghi `stock_movements`, chuyển `APPROVED` | `stock_checks`, `inventory`, `stock_movements` | Kiểm `status = 'DRAFT'` + stale count guard |

### 6.2. Ma trận 9 Domain Functions (Thuần tính toán / kiểm tra — Read-Only, không thay đổi bảng)

| Function (SRS §8.3) | Tham số & Đầu ra chính | Tầng sử dụng |
| --- | --- | --- |
| `fn_calculate_average_cost(p_old_qty, p_old_cost, p_in_qty, p_in_cost)` | Trả `NUMERIC(15,4)` theo công thức bình quân gia quyền di động (`(old_qty*old_cost + in_qty*in_cost)/(old_qty+in_qty)`, bằng `p_in_cost` nếu mẫu = 0) | `sp_receive_stock`, `sp_process_return`, đối soát giao thất bại |
| `fn_get_available_stock(p_variant_id)` | Trả `INTEGER` (`quantity_available`) | `cartService`, `pricingService`, `sp_create_order` |
| `fn_validate_voucher(p_code, p_user_id, p_eligible_subtotal, p_now)` | Trả bảng `(is_valid, error_code, promotion_id, voucher_id, discount_type, discount_value, max_discount)` | `pricingService` (`POST /checkout/preview`), `orderService` |
| `fn_calculate_discount(p_base_amount, p_discount_type, p_discount_value, p_max_discount)` | Trả `NUMERIC(15,2)` đã làm tròn nguyên VND `ROUND_HALF_UP` và giới hạn `<= p_base_amount` | `pricingService`, `fn_calculate_order_total` |
| `fn_calculate_order_total(p_subtotal, p_direct_discount, p_voucher_discount, p_shipping_fee, p_shipping_discount)` | Trả `NUMERIC(15,2)` theo đúng thứ tự SRS (`>= 0`) | `pricingService`, `orderService` |
| `fn_check_return_eligibility(p_order_id, p_user_id, p_now)` | Trả `(is_eligible, error_code, deadline_at)` kiểm ownership, `DELIVERED`/`COMPLETED` và `<= delivered_at + 7 days` (`TC-12`) | `returnService`, `trg_validate_return` |
| `fn_check_review_eligibility(p_order_item_id, p_user_id)` | Trả `(is_eligible, error_code)` kiểm ownership, đơn đã `DELIVERED`/`COMPLETED`, `is_gift = FALSE`, chưa đánh giá (`TC-14`) | `reviewService`, `trg_validate_review` |
| `fn_calculate_return_gift_deduction(p_return_id)` | Trả `NUMERIC(15,2)` khấu trừ tự động giá trị tham chiếu quà `BUY_X_GET_Y` bị mất quyền hưởng theo `DEC-15` (tính lũy kế trừ các đợt trả trước) | `fn_calculate_refund`, `returnService` (`013`) |
| `fn_calculate_refund(p_return_id)` | Trả `(merchandise_refund, shipping_refund, gift_deduction, total_refund)` theo `DEC-13`, `DEC-14`, `DEC-15` | `returnService`, `sp_process_refund` |

### 6.3. Ma trận 6 Nhóm Triggers (Chỉ Validate / Audit / Timestamp — Cấm nghiệp vụ trùng)

| Nhóm Trigger (SRS §8.3) | Bảng áp dụng & Thời điểm | Trách nhiệm duy nhất | Cam kết tránh Double Write |
| --- | --- | --- | --- |
| `trg_update_timestamp` | `BEFORE UPDATE` trên các bảng có `updated_at` | Tự gán `NEW.updated_at = NOW()` | Không tác động bảng khác |
| `trg_inventory_audit` | `BEFORE UPDATE` trên `inventory` *(hoặc `AFTER UPDATE` kiểm tra đối soát)* | Kiểm tra bất biến `0 <= NEW.quantity_reserved <= NEW.quantity_on_hand` và chặn thay đổi tồn kho trực tiếp không đi qua ngữ cảnh transaction/procedure đã cấp phép (dùng `current_setting('lucid.inventory_mutation_allowed', true)`) | **Không tự insert `stock_movements`** để tránh trùng với Procedure đã ghi chi tiết chứng từ nguồn (hoặc ghi log an toàn khi phát hiện mutate trái phép) |
| `trg_validate_order_transition` | `BEFORE UPDATE OF status` trên `orders` | Kiểm tra ma trận chuyển trạng thái trong `state-machines.md`, kiểm `return_reconciled_at` khi hủy `DELIVERY_FAILED`, chặn sửa trạng thái cuối (`COMPLETED`/`CANCELLED`) | Chỉ `RAISE EXCEPTION` khi sai luật, không sửa tồn/tiền |
| `trg_order_status_history` | `AFTER INSERT OR UPDATE OF status` trên `orders` | Tự ghi đúng 1 dòng vào `order_status_history` lấy `actor_id` & `reason` từ biến phiên transaction `SET LOCAL lucid.actor_id` / `lucid.status_reason` | Backend Service **không insert thủ công** vào `order_status_history` → bảo đảm luôn ghi đúng 1 lần! |
| `trg_validate_return` | `BEFORE INSERT OR UPDATE` trên `returns` & `return_items` | Kiểm `order_item_id` thuộc đúng `returns.order_id`, kiểm hạn 7 ngày khi tạo, kiểm tổng `return_items.quantity` (không bị `REJECTED`) `<= order_items.quantity`, kiểm transition trạng thái `returns` | Chỉ validate, không cập nhật tồn hay tạo refund |
| `trg_validate_review` | `BEFORE INSERT` trên `reviews` | Gọi kiểm tra đơn đã `DELIVERED`/`COMPLETED`, đúng `user_id`, `is_gift = FALSE` và `product_id` khớp `order_items.variant_id` | Chỉ validate trước khi insert |

### 6.4. Ma trận 12 Views (Chỉ đọc — Cấp `SELECT` cho `lucid_app` và `lucid_report_reader`, `12/12` `security_invoker = true`)

| # | Tên View (SRS §8.3 + `026`) | Nguồn chính & Nguyên tắc chống Double Count (`DEC-19`) |
| --- | --- | --- |
| 01 | `vw_product_catalog` | `products` + `categories` + `brands` + tổng hợp min/max `selling_price`, tổng `available` từ CTE `product_variants`/`inventory` (chỉ `ACTIVE`, không lộ giá vốn) |
| 02 | `vw_inventory_summary` | `inventory` + `product_variants` + `products` + `colors` + `sizes`, tính `inventory_value = quantity_on_hand * average_cost` |
| 03 | `vw_low_stock` | Lọc từ `vw_inventory_summary` các SKU `ACTIVE` có `quantity_available <= low_stock_threshold` |
| 04 | `vw_order_details` | `orders` + `payments` + thông tin số dòng hàng, tổng SL, trạng thái xuất kho (gom nhóm CTE trước JOIN) |
| 05 | `vw_daily_revenue` | Gom nhóm theo `DATE(collected_at AT TIME ZONE 'Asia/Ho_Chi_Minh')` (đơn `DELIVERED`/`COMPLETED` + `payments` đã thu) tách CTE hoàn tiền theo `DATE(refunded_at AT TIME ZONE 'Asia/Ho_Chi_Minh')`; trừ `exchange_credit_amount`; tách cột phí ship |
| 06 | `vw_monthly_revenue` | Tổng hợp theo tháng (`Asia/Ho_Chi_Minh`) từ cùng chuẩn CTE của `vw_daily_revenue` |
| 07 | `vw_monthly_profit` | Doanh thu hàng hóa thuần − Net COGS; tối ưu ở `041` với `recognized_orders AS MATERIALIZED` quét 1 lượt trên 4 partial covering indexes (`29,63 ms`, `Heap Fetches: 0` trên Production) |
| 08 | `vw_best_selling_products` | Tổng hợp theo `product_id`/`variant_id` từ đơn đã ghi nhận doanh thu: tách `net_sold_qty` & `gift_qty`; cập nhật ở `040` dùng `LEFT JOIN` + `COALESCE(p.name, oi.product_name_snapshot)` / `COALESCE(pv.sku, oi.sku_snapshot)` bảo toàn báo cáo sau khi xóa vĩnh viễn SKU |
| 09 | `vw_customer_statistics` | Thống kê theo `user_id`: số đơn thành công, tổng chi tiêu hàng hóa ròng đồng bộ `fn_membership_spending` (đã trừ hoàn tiền & `exchange_credit`), ngày mua gần nhất |
| 10 | `vw_promotion_performance` | Tổng hợp từ `promotion_usages` (`status = 'APPLIED'`) + `orders` hợp lệ: số lượt dùng, tổng tiền giảm, số đơn, doanh thu hàng hóa liên quan |
| 11 | `vw_membership_tier_summary` | *(Migration `026`)* Tổng hợp số khách, số đơn hoàn thành, tổng/TB chi tiêu ròng và số đơn `PENDING` theo 4 hạng thành viên |
| 12 | `vw_pending_orders_summary` | *(Migration `026`)* Theo dõi từng khách có đơn `PENDING`, số slot còn lại, tổng giá trị COD chờ và cờ `is_at_limit` (`5/5`) |


---

## 7. Mở rộng Schema, ERD & Đối tượng SQL `v1.1.0` (`Migrations 020–026` — **46 Bảng**, `2026-12-13`)

### 7.1. Kiểm kê Tổng thể Đối tượng PostgreSQL `v1.1.0` (Đã xác minh trực tiếp trên `lucid_test_t10_stage` & `lucid_restore_t10_provenance`)
- **46 bảng** (`571` cột, `313` cột `NOT NULL`): 39 bảng nền `v1.0.1` + 7 bảng mới (`#40 membership_tiers`, `#41 customer_memberships`, `#42 membership_history`, `#43 storage_cleanup_jobs`, `#44 catalog_sources`, `#45 product_provenance`, `#46 image_provenance`).
- **316 Constraints**: `46` Primary Keys, `90` Foreign Keys, `33` UNIQUE, `147` CHECK.
- **12 Views** (`12/12` bật `security_invoker = true`): 10 view nền (`009`/`013`) + 2 view mới (`026`: `vw_membership_tier_summary`, `vw_pending_orders_summary`).
- **37 Functions** (`005`–`013` + `020`–`026`), **9 Stored Procedures** (`007` + `013`), **39 Triggers**, **130 Indexes**, **36 Sequences**, **21 Migrations** (`001–014`, `020–026`).

### 7.2. Sơ đồ ERD Phân hệ Mở rộng `v1.1.0` (7 Bảng `#40–#46`)

```mermaid
erDiagram
  users ||--o| customer_memberships : "has tier"
  membership_tiers ||--o{ customer_memberships : "governs limits"
  users ||--o{ membership_history : "tier audit"
  membership_tiers ||--o{ membership_history : "old/new tier"
  catalog_sources ||--o{ product_provenance : "licenses"
  products ||--o| product_provenance : "source record"
  product_images ||--o| image_provenance : "R2 & SHA-256 proof"

  membership_tiers {
    SMALLINT tier_id PK
    VARCHAR code UK
    VARCHAR name
    NUMERIC minimum_spend UK
    INTEGER cart_sku_limit
    NUMERIC order_value_limit
    INTEGER pending_order_limit
  }

  customer_memberships {
    BIGINT user_id PK,FK
    SMALLINT tier_id FK
    TIMESTAMPTZ updated_at
  }

  membership_history {
    BIGINT history_id PK
    BIGINT user_id FK
    SMALLINT old_tier_id FK
    SMALLINT new_tier_id FK
    NUMERIC spending
    VARCHAR reason
    BIGINT actor_id FK
    TIMESTAMPTZ created_at
  }

  storage_cleanup_jobs {
    BIGINT cleanup_id PK
    TEXT image_url UK
    INTEGER attempts
    TIMESTAMPTZ created_at
    TIMESTAMPTZ last_attempt_at
    TIMESTAMPTZ next_attempt_at
    TIMESTAMPTZ completed_at
  }

  catalog_sources {
    BIGINT source_id PK
    TEXT website_url UK
    TEXT terms_url
    VARCHAR rights_status
    TEXT rights_evidence
    TIMESTAMPTZ checked_at
  }

  product_provenance {
    BIGINT product_id PK,FK
    BIGINT source_id FK
    TEXT source_product_id
    TEXT source_product_url UK
    TEXT model
    TIMESTAMPTZ collected_at
    NUMERIC reference_price
    VARCHAR reference_currency
    TEXT reference_price_band
    VARCHAR verification_status
    TEXT verification_evidence
    TEXT attribution
  }

  image_provenance {
    BIGINT image_id PK,FK
    TEXT original_image_url
    TEXT source_product_url
    TEXT r2_object_key UK
    CHAR sha256
    CHAR processed_sha256
    VARCHAR perceptual_hash
    VARCHAR mime_type
    INTEGER width
    INTEGER height
    VARCHAR verification_status
    VARCHAR rights_status
    TEXT attribution
    TIMESTAMPTZ uploaded_at
  }
```

### 7.3. Ma trận Đối tượng SQL Mới `v1.1.0` (`020–026`)

| Đối tượng SQL | Loại | Migration | Chức năng & Cơ chế Transaction / Concurrency |
| --- | --- | :---: | --- |
| `fn_membership_spending(BIGINT)` | Function (`STABLE`) | `020` | Tính chi tiêu COD ròng (`COMPLETED` + `COD` + `collected_at IS NOT NULL`, trừ `refunds.merchandise_amount` đã hoàn, trừ `exchange_credit_amount`, sàn `0.00`). |
| `fn_refresh_customer_membership(...)` | Function | `020` | Khóa dòng `users` (`FOR UPDATE`), so ngưỡng `membership_tiers`, thăng/giảm hạng tự động và ghi 1 dòng `membership_history` nếu đổi hạng. |
| `fn_update_membership_policy(...)` | Function | `020` | Khóa `membership_tiers`, xác thực tính tăng nghiêm ngặt của ngưỡng/hạn mức, cập nhật chính sách và đồng bộ lại hạng cho toàn bộ khách hàng bị ảnh hưởng. |
| `fn_cart_sku_limit(BIGINT)` & `trg_cart_items_sku_limit` | Function + Trigger | `021` | Khóa `carts FOR UPDATE` + đếm `COUNT(DISTINCT variant_id)`; chặn **mọi** `INSERT`/`UPDATE` tăng số lượng khi giỏ đã đạt hoặc vượt trần `30/40/50/60` SKU (kể cả trong Repeatable Read stale snapshot & concurrent tabs). |
| `trg_carts_reactivate_sku_limit` | Trigger | `021` | Chặn kích hoạt lại giỏ vượt giới hạn SKU của hạng hiện tại. |
| `fn_assert_order_value_limit(...)` & `trg_order_value_limit` | Function + Trigger | `022`, `026` | Khóa ngưỡng theo hạng, chặn `p_total IS NULL` hoặc `p_total > order_value_limit` (`30/40/50/70M` VND) trên cả `INSERT` lẫn `UPDATE OF user_id, total_amount, status` (bao gồm đơn thay thế đổi hàng). |
| `fn_pending_order_capacity(BIGINT)` & `trg_order_pending_limit` | Function + Trigger | `023` | Khóa `users FOR UPDATE`, dùng partial index `idx_orders_user_pending`, cưỡng chế tối đa `5` đơn `PENDING` bất kể concurrent checkout hay đơn thay thế đổi hàng. |
| `vw_membership_tier_summary` | View (`security_invoker`) | `026` | Tổng hợp số khách, số đơn hoàn thành, tổng/TB chi tiêu ròng và tổng đơn `PENDING` theo đủ 4 hạng. |
| `vw_pending_orders_summary` | View (`security_invoker`) | `026` | Theo dõi từng khách có đơn `PENDING`, số slot còn lại, tổng giá trị COD chờ và cờ `is_at_limit` (`5/5`). |
| `idx_orders_completed_customer` | Partial Index | `026` | `ON orders (user_id) WHERE status = 'COMPLETED'` — đạt `Index Only Scan` (`0.004 ms`). |
| `idx_product_images_product_primary_order` | Covering Index | `026` | `ON product_images (product_id, is_primary DESC, sort_order ASC, image_id ASC) INCLUDE (image_url)` — đạt `Index Only Scan` (`0.005 ms`) cho truy vấn ảnh chính catalog. |

### 7.4. Thứ tự Khóa Chống Deadlock Toàn cục (`v1.1.0`)
Mọi luồng đặt đơn (`orders.service.js`) và đổi hàng (`returns.service.js`) tuân thủ nghiêm ngặt thứ tự khóa thống nhất:
1. `inventory` (khóa `FOR UPDATE` theo `variant_id ASC`)
2. `promotions` / `promotion_products` / `vouchers` (khóa `FOR UPDATE` theo `promotion_id ASC`)
3. `users` (khóa `FOR UPDATE` theo `user_id` khi kiểm tra giới hạn 5 đơn `PENDING` và đồng bộ `customer_memberships`)
4. `carts` → `orders` → `payments` / `refunds`

---

## 8. Mở rộng Schema, ERD & Đối tượng SQL `v1.1.1–v1.1.3` (`Migrations 027–035` — **49 Bảng**, `2026-12-18`)

### 8.1. Sơ đồ ERD Phân hệ Tuyển chọn, Flash Sale & Hero Banner (3 Bảng `#47–#49` + Cột Crop `032–033`)

```mermaid
erDiagram
  users ||--o{ recommended_products : "curates"
  products ||--o| recommended_products : "featured_in_slot"
  users ||--o{ flash_sales : "creates"
  products ||--o{ flash_sales : "runs_flash_sale"
  flash_sales |o--o{ order_items : "applied_on_line"
  users ||--o{ hero_banners : "uploads"

  recommended_products {
    SMALLINT slot PK
    BIGINT product_id UK,FK
    BIGINT updated_by FK
    TIMESTAMPTZ updated_at
  }

  flash_sales {
    BIGINT flash_sale_id PK
    BIGINT product_id FK
    VARCHAR title
    NUMERIC discount_percent
    INTEGER quantity_limit
    INTEGER quantity_used
    TIMESTAMPTZ start_at
    TIMESTAMPTZ end_at
    VARCHAR status
    BIGINT created_by FK
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  hero_banners {
    BIGINT banner_id PK
    TEXT image_url
    TEXT original_image_url
    JSONB crop_config
    VARCHAR title
    VARCHAR subtitle
    VARCHAR link_url
    INTEGER width
    INTEGER height
    SMALLINT sort_order
    BOOLEAN is_active
    BIGINT created_by FK
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }
```

### 8.2. Ma trận Đối tượng SQL & Migration Mới (`027–035`)

| Migration | Đối tượng / Thay đổi chính | Chức năng & Cơ chế Concurrency / Bảo mật |
| :---: | --- | --- |
| `027` | `#47 recommended_products`, `fn_validate_recommended_product`, `trg_validate_recommended_product`, `fn_cleanup_inactive_recommended_product`, `trg_cleanup_inactive_recommended_product` | Giữ danh sách sản phẩm gợi ý theo vị trí `slot`; chặn gắn sản phẩm không `ACTIVE` và tự xóa khỏi danh sách khi sản phẩm ngừng kinh doanh. |
| `028` | `#48 flash_sales`, `order_items.flash_sale_id`, `uq_flash_sales_active_product`, `idx_flash_sales_active_window`, `idx_flash_sales_product_id`, `trg_flash_sales_updated_at` | Tách Flash Sale theo sản phẩm (cộng dồn voucher); tối đa 1 đợt `ACTIVE` mỗi sản phẩm; khóa `FOR UPDATE` + `CHECK (quantity_used <= quantity_limit)`; hoàn quota trong `sp_cancel_order`. |
| `029` | `#49 hero_banners`, `fn_enforce_hero_banners_max_10`, `trg_hero_banners_max_10`, `idx_hero_banners_active_sort`, `trg_hero_banners_updated_at` | Tối đa `10` hero banner; `CHECK (width > height)` bắt buộc ảnh ngang; `sort_order BETWEEN 1 AND 10`. |
| `030` | Cập nhật `chk_recommended_products_slot` (`1..15`) & `fn_enforce_cart_sku_growth` / `fn_enforce_cart_reactivation_limit` | Mở rộng danh sách gợi ý lên 15 vị trí; cập nhật giới hạn giỏ kiểm soát **tổng số lượng (`SUM(quantity)`) lẫn số SKU phân biệt** theo hạng thành viên. |
| `031` | `fn_cart_value_limit(BIGINT)` + cập nhật trigger giỏ | Cưỡng chế trần giá trị giỏ hàng tức thời ngay khi thêm/tăng (`409 CART_VALUE_LIMIT_REACHED`) theo `membership_tiers.order_value_limit`. |
| `032` | `brands.banner_image_url`, `brands.banner_original_image_url`, `brands.banner_crop_config`, `chk_brands_banner_crop_valid`, `chk_brands_banner_pair` | Hỗ trợ crop banner thương hiệu 16:9 không phá hủy (bảo toàn ảnh gốc khi recrop); cặp URL bắt buộc đồng thời `NULL` hoặc đồng thời `NOT NULL`. |
| `033` | `hero_banners.original_image_url`, `hero_banners.crop_config`, `chk_hero_banners_crop_valid` | Hỗ trợ crop Hero Banner không phá hủy (bảo toàn ảnh gốc khi recrop). |
| `034` | Dọn policy RLS trùng lặp | Loại bỏ policy dư thừa trước khi đồng bộ chuẩn ở `035`. |
| `035` | `fn_membership_financial_identity`, `fn_membership_payment_identity`, `fn_membership_refund_identity`, `trg_membership_{order,payment,refund}_identity`, RLS `49/49` bảng & `88` policy chuẩn (`+3` `lucid_vercel_*_all` có điều kiện) | Khắc phục `LUCID-07`: hợp nhất 3 trigger bất biến định danh tài chính (`FINANCIAL_IDENTITY_IMMUTABLE` → HTTP `409`), thu hồi `EXECUTE` khỏi non-owner, bật RLS `49/49`, gỡ `lucid_app_catalog_read` trùng và `9` policy chết trên bảng không có `GRANT`, thu hồi quyền `INSERT`/`UPDATE` dư trên `schema_migrations` và 3 bảng provenance của `lucid_app`/`lucid_vercel`, đồng bộ `lucid_report_reader` (`roles`, `user_roles`, `user_saved_vouchers`, policy `lucid_report_read` trên `users` với quyền cột hẹp). |

### 8.3. Khóa Provisioning DDL Toàn Cluster (`setupRoles.js` — `LUCID-11`)
- `backend/src/db/setupRoles.js` mở kết nối tới database bảo trì `postgres` để giữ **PostgreSQL cluster-wide advisory lock `(8411, 1)`** (bảo vệ `pg_authid` dùng chung giữa mọi DB trên cùng cluster), sau đó mở **một transaction `BEGIN ... COMMIT` duy nhất** trên DB đích với `pg_advisory_xact_lock(8411, 2)` và `SET LOCAL lock_timeout = '30s'`, bọc trọn `CREATE ROLE`, `ALTER ROLE`, `GRANT CONNECT ON DATABASE` và `database/permissions/001_db_roles_and_grants.sql`. Mọi thất bại giữa chừng đều rollback nguyên tử, không để lại role hoặc quyền cấp dở dang.
---

## 9. Mở rộng Schema, ERD & Đối tượng SQL `v1.2.0` (`Migrations 036–040` — **51 Bảng**, `2026-12-20 – 12-26`)

### 9.1. Sơ đồ ERD Vòng đời Dữ liệu, Thùng rác & Snapshot Lịch sử (`#50 data_lifecycle_audit`, `#51 recycle_bin`)

```mermaid
erDiagram
  users ||--o{ data_lifecycle_audit : "acts_on_lifecycle"
  data_lifecycle_audit ||--o| recycle_bin : "audit_id"
  data_lifecycle_audit ||--o{ recycle_bin : "batch_id"
  orders ||--|{ order_items : "contains_snapshots"
  product_variants |o--o{ order_items : "on_delete_set_null"
  suppliers |o--o{ stock_receipts : "on_delete_set_null"
  stock_receipts ||--|{ stock_receipt_items : "mac_and_sku_snapshots"
  product_variants |o--o{ stock_receipt_items : "on_delete_set_null"
  product_variants |o--o{ stock_issue_items : "on_delete_set_null"
  product_variants |o--o{ stock_check_items : "on_delete_set_null"
  product_variants |o--o{ stock_movements : "on_delete_set_null"
  promotions |o--o{ promotion_usages : "on_delete_set_null"
  vouchers |o--o{ promotion_usages : "on_delete_set_null"
  products |o--o{ reviews : "on_delete_set_null"

  data_lifecycle_audit {
    BIGINT audit_id PK
    BIGINT actor_id FK
    TEXT entity_kind
    BIGINT entity_id
    TEXT action
    TEXT reason
    TIMESTAMPTZ created_at
  }

  recycle_bin {
    TEXT kind PK
    BIGINT id PK
    TEXT label
    TEXT previous_status
    BIGINT audit_id UK,FK
    BIGINT batch_id FK
  }

  order_items {
    BIGINT order_item_id PK
    BIGINT variant_id FK
    TEXT brand_name_snapshot
    TEXT image_url_snapshot
  }

  stock_receipt_items {
    BIGINT receipt_item_id PK
    BIGINT variant_id FK
    NUMERIC average_cost_before
    NUMERIC average_cost_after
    TEXT sku_snapshot
    TEXT product_name_snapshot
    TEXT color_name_snapshot
    TEXT size_code_snapshot
  }
```

### 9.2. Ma trận Migration `036–040`

| Migration | Đối tượng / Thay đổi chính | Chức năng & Cơ chế Toàn vẹn / Concurrency |
| :---: | --- | --- |
| `036` | Gỡ 2 trigger giới hạn giỏ hàng (`cart_sku_limit` → `NULL`), chuyển kiểm tra hạn mức đơn sang `subtotal` trước khuyến mãi trên dòng chọn mua | Phục vụ Selective Checkout bắt buộc `selectedCartItemIds`; giữ trần `30/40/50/70` triệu VND theo hạng & tối đa `5` đơn `PENDING`. |
| `037` | `#50 data_lifecycle_audit` (RLS), `colors.status`, `sizes.status`, `fn_lifecycle_products`, `fn_lifecycle_variants`, `fn_lifecycle_preview`, `fn_lifecycle_sku_safe`, `fn_retire_variants`, `fn_delete_lifecycle`, `trg_catalog_lifecycle_lock` (`pg_advisory_xact_lock(120037)`), `trg_catalog_status_retirement` | Chuẩn hóa quy trình ngừng bán/lưu trữ dữ liệu danh mục có nhật ký audit và xem trước phạm vi tác động; chống xung đột checkout khi đổi trạng thái catalog. |
| `038` | `stock_receipt_items.average_cost_before`, `stock_receipt_items.average_cost_after`, `fn_delete_warehouse_entity` | Ghi snapshot giá vốn bình quân trước/sau khi chốt phiếu nhập; cho phép xóa phiếu kho nháp (`DRAFT`) & nhà cung cấp an toàn có kiểm soát. |
| `039` | `#51 recycle_bin` (RLS, `PK (kind, id)`, `idx_recycle_batch`), `order_items.brand_name_snapshot`, `order_items.image_url_snapshot` (`idx_order_image`), `fn_snapshot_order_catalog`, `trg_snapshot_order_catalog`, `fn_guard_archive`, `trg_guard_archive` (11 bảng), `fn_recycle`, `fn_recycle_reason` | Tách biệt rõ Thùng rác lưu trữ (11 nhóm đối tượng) khỏi trạng thái `INACTIVE`/`PAUSED`; khóa chỉnh sửa trực tiếp bản ghi trong thùng rác; bảo toàn tên thương hiệu và ảnh sản phẩm trên lịch sử đơn hàng & chống xóa nhầm ảnh R2. |
| `040` | `17` cột snapshot trên `stock_receipts`, `stock_receipt_items`, `stock_issue_items`, `stock_check_items`, `stock_movements`, `promotion_usages`, `return_items` + `6` `BEFORE INSERT` snapshot triggers; chuyển `12` FK lịch sử sang `ON DELETE SET NULL`; mở rộng `stock_movements` thêm `LIFECYCLE_PURGE` / `LIFECYCLE`; `fn_sku_purge_blocker`, `fn_recycle_purge_impact`, `fn_purge_variant_internal`, `fn_purge_product_internal`; cập nhật `vw_best_selling_products` | Cho phép xóa vĩnh viễn 1 chạm (cascade) từ Thùng rác cho mọi đối tượng không còn giao dịch đang mở (`PENDING..DELIVERED`, đổi trả chưa xong, phiếu kho `DRAFT`, tồn `reserved > 0`) trong khi bảo toàn **100%** lịch sử đơn hàng, thanh toán, hoàn tiền, phiếu kho đã chốt, `stock_movements`, đánh giá và báo cáo bán chạy. |

---

## 10. Mở rộng Schema, ERD & Tối ưu Hiệu năng/Bảo mật `v1.3.0` (`Migration 041` — **52 Bảng**, `2026-12-27`)

### 10.1. Sơ đồ ERD Phiên Làm mới (`#52 refresh_sessions`)

```mermaid
erDiagram
  users ||--o{ refresh_sessions : "owns_sessions"
  refresh_sessions |o--o| refresh_sessions : "replaced_by_rotation"

  users {
    BIGINT user_id PK
    VARCHAR email UK
    INTEGER token_version
    VARCHAR status
  }

  refresh_sessions {
    UUID session_id PK
    BIGINT user_id FK
    UUID family_id
    CHAR token_hash UK
    TIMESTAMPTZ expires_at
    TIMESTAMPTZ revoked_at
    UUID replaced_by FK
    TIMESTAMPTZ created_at
  }
```

### 10.2. Chi tiết Migration `041_v130_security_indexes_perf.sql`

| Hạng mục `041` | Đối tượng SQL cụ thể | Mục tiêu & Kết quả kiểm chứng trên Production (`PG 17.12`) |
| --- | --- | --- |
| **Bảng `#52 refresh_sessions`** | `public.refresh_sessions` (bật RLS, policy `lucid_app_access`, `GRANT SELECT,INSERT,UPDATE,DELETE` cho `lucid_app`, thu hồi khỏi `lucid_report_reader`) + 4 chỉ mục (`idx_refresh_sessions_user_active`, `idx_refresh_sessions_family`, `idx_refresh_sessions_replaced_by`, `idx_refresh_sessions_expires_at`) | Triển khai Refresh Token Rotation lưu hash SHA-256 (`CHAR(64)`), phát hiện replay token cũ theo `family_id` (thu hồi toàn bộ chuỗi phiên và trả `401 TOKEN_REVOKED`), hỗ trợ đăng xuất từng thiết bị hoặc toàn bộ thiết bị (`allDevices: true`). |
| **Gia cố `SECURITY DEFINER`** | `REVOKE EXECUTE` trên `fn_purge_variant_internal`, `fn_purge_product_internal`, `fn_sku_purge_blocker`, `fn_lifecycle_sku_safe` & các hàm `fn_snapshot_*` khỏi `PUBLIC`/`lucid_app`/`lucid_vercel`/`lucid_report_reader`; thêm guard `lucid.purge_in_progress = 'true'` bên trong `fn_purge_*_internal`; cố định `SET search_path = pg_catalog, public, pg_temp` cho `fn_catalog_status_retirement` và `fn_delete_lifecycle` | Chặn tuyệt đối gọi trực tiếp hàm xóa vĩnh viễn nội bộ ngoài `fn_recycle` (`has_function_privilege = false` trên Production); **0** cảnh báo `Supabase Security Advisor`. |
| **Bao phủ 100% Khóa ngoại (`+43` FK Indexes)** | 43 B-Tree indexes trên toàn bộ FK giao dịch, catalog, kho, khuyến mãi và audit (`cart_items.variant_id`, `categories.parent_id`, `product_images(product_id, variant_id)`, `stock_movements.{order_id,return_id,actor_id}`, `promotion_usages.{user_id,voucher_id}`, `data_lifecycle_audit.actor_id`, ...) | Đưa `unindexed_foreign_keys` trên Supabase Performance Advisor từ **43 → 0**. |
| **Partial Covering Indexes & Báo cáo (`+4` `INCLUDE` Indexes)** | `idx_orders_recognized_covering`, `idx_payments_collected_covering`, `idx_order_items_order_agg`, `idx_refunds_completed_payment`; tối ưu `vw_monthly_profit` (`recognized_orders AS MATERIALIZED`, `security_invoker = true`) và `fn_update_membership_policy` (set-based CTE thay vòng lặp `FOR`) | `EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM vw_monthly_profit` đạt **`29,63 ms`** với **4 `Index Only Scan` (`Heap Fetches: 0`)**. |
| **Tìm kiếm Tiếng Việt không dấu (`pg_trgm` + `5` GIN Indexes)** | `public.fn_vi_search_norm(text)` (`IMMUTABLE STRICT PARALLEL SAFE`), extension `pg_trgm` đặt tại schema `extensions`, `5` GIN trigram indexes (`idx_products_name_vi_trgm`, `idx_brands_name_vi_trgm`, `idx_variants_sku_trgm`, `idx_orders_code_trgm`, `idx_users_email_trgm`) | `EXPLAIN ANALYZE` tìm `fn_vi_search_norm(name) LIKE '%ao thun%'` dùng `Bitmap Index Scan` đạt **`1,467 ms`**; không còn cảnh báo extension đặt trong `public`. |

### 10.3. Bảng Tiến hóa Kiểm kê Đối tượng PostgreSQL (`v1.1.3` → `v1.2.0` → `v1.3.0`)

| Đối tượng PostgreSQL (`public`) | `v1.1.3` (`001–035`) | `v1.2.0` (`001–039`) | **`v1.3.0` (`001–041`, Hiện hành)** |
| --- | ---: | ---: | ---: |
| Migrations | 30 | 34 | **36** |
| Tables (`public`) | 49 | 51 | **52** (`490` cột, `347` `NOT NULL`) |
| RLS Tables | 49 / 49 | 51 / 51 | **52 / 52** (`91` local / `96` Supabase) |
| Views (`security_invoker = true`) | 12 | 12 | **12** |
| Functions (`prokind = 'f'`) | 44 | 58 | **68** |
| Procedures (`prokind = 'p'`) | 9 | 9 | **9** |
| Triggers (non-internal) | 47 | 72 | **79** |
| Indexes | 139 | 149 | **207** (`0` unindexed FK) |
| Constraints (`PK/FK/UQ/CK`) | 339 (`49/96/34/160`) | 355 | **355** (`52/101/36/166`) |
| Sequences | 38 | 39 | **39** |

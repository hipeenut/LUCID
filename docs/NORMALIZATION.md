# NORMALIZATION.md — LUCID | Chứng Minh Chuẩn Hóa 3NF & Giải Trình Snapshot Có Chủ Đích

> **Ngày lập**: 2026-12-02 | **Cập nhật lần cuối**: 2026-12-28 (Đồng bộ `v1.3.0` theo schema PostgreSQL 17.12 thực tế **52 bảng** [`490` cột, `347` `NOT NULL`] — **36 migrations `001–014`, `020–041`**, toàn bộ **52/52 bảng bật RLS**: `49` bảng đến `035` + `#50 data_lifecycle_audit` (`037`) + `#51 recycle_bin` (`039`) + `#52 refresh_sessions` (`041`)).
> **Nguồn sự thật**: [SRS.md](SRS.md) §1.1 & §8.2, [ERD.md](ERD.md), [DATA_DICTIONARY.md](DATA_DICTIONARY.md).

---

## 1. Phương pháp Luận Chuẩn hóa (1NF → 2NF → 3NF)

Mục tiêu học thuật cốt lõi của LUCID là **toàn bộ các quan hệ thực thể và danh mục nghiệp vụ đạt chuẩn 3NF** nhằm triệt tiêu 3 dị thường dữ liệu (*Insert Anomaly*, *Update Anomaly*, *Delete Anomaly*), đồng thời **áp dụng Snapshot giao dịch có chủ đích (Controlled Historical Snapshot)** ở các bảng chứng từ/đơn hàng để bảo toàn lịch sử tài chính theo chuẩn kế toán thương mại điện tử.

---

## 2. Kiểm chứng Dạng chuẩn 1 (`1NF` — First Normal Form)

**Tiêu chuẩn 1NF**: Mọi cột chỉ chứa giá trị nguyên tử (atomic), không có mảng/danh sách phẩy, không có nhóm cột lặp (`image_1, image_2...`, `size_1, size_2...`), mỗi bảng có khóa chính định danh duy nhất.

| Vấn đề tiềm ẩn nếu thiết kế thô (Vi phạm 1NF) | Cách LUCID chuẩn hóa đạt 1NF |
| --- | --- |
| Lưu nhiều vai trò trong 1 cột `users.roles = 'ADMIN,ORDER_STAFF'` | Tách thành bảng quan hệ N–N `roles` + `user_roles(user_id, role_id)` |
| Lưu nhiều ảnh trong `products.images = 'url1,url2,url3'` | Tách thành bảng `product_images(image_id, product_id, variant_id, image_url, sort_order)` |
| Lưu nhiều size/màu trong 1 dòng sản phẩm `products.sizes = 'S,M,L'` | Tách thành `colors`, `sizes` và `product_variants(variant_id, product_id, color_id, size_id, sku, selling_price)` |
| Lưu nhiều địa chỉ của khách trong `users.address_1, address_2` | Tách thành bảng `addresses(address_id, user_id, ..., is_default)` với từng thành phần địa chỉ nguyên tử (`province`, `district`, `ward`, `street_address`) |
| Lưu danh sách sản phẩm trong đơn / phiếu nhập / phiếu kiểm kê dạng JSON | Tách thành các bảng chi tiết dòng riêng biệt: `order_items`, `stock_receipt_items`, `stock_issue_items`, `stock_check_items`, `return_items`, `cart_items` |
| Lưu nhiều mã voucher / nhiều SKU trong 1 chuỗi của `promotions` | Tách thành `promotion_products`, `vouchers`, `promotion_gifts`, `promotion_usages` |

**Kết luận 1NF (nền tảng `#01`–`#39`, mở rộng `#40`–`#52` tại §7–§9)**: 100% các bảng nền và mở rộng chỉ chứa thuộc tính nguyên tử (ghi nhận trung thực 3 cột `JSONB` bán cấu trúc/hình học có `CHECK` khóa chặt tại §7–§8) và đều có khóa chính xác định rõ.

---

## 3. Kiểm chứng Dạng chuẩn 2 (`2NF` — Second Normal Form)

**Tiêu chuẩn 2NF**: Đạt 1NF và mọi thuộc tính không khóa phải phụ thuộc hàm **đầy đủ** vào **toàn bộ khóa chính** (không có phụ thuộc bộ phận).

- **Nhóm bảng có khóa chính đơn (`BIGINT` identity, `UUID`, `SMALLINT`, `VARCHAR` version hoặc `variant_id`)** — gồm **47/52 bảng** (35 bảng nền `#01`–`#39` + 10 bảng `#40`–`#49` + `#50 data_lifecycle_audit` + `#52 refresh_sessions`): Vì khóa chính chỉ có 1 thuộc tính, tự động không thể tồn tại phụ thuộc bộ phận → **đạt 2NF**.
- **Nhóm 5 bảng có khóa chính ghép (Composite PK)** — kiểm tra trực tiếp từng thuộc tính không khóa:
  1. `user_roles(user_id, role_id)` → thuộc tính không khóa: `assigned_by`, `assigned_at`. Cả hai mô tả *việc gán đúng vai trò `role_id` cho đúng người dùng `user_id`*, không phụ thuộc riêng `user_id` hay riêng `role_id` → **đạt 2NF**.
  2. `wishlists(user_id, product_id)` → thuộc tính không khóa: `created_at` (thời điểm đúng user đó lưu đúng sản phẩm đó) → phụ thuộc đầy đủ cả cặp khóa → **đạt 2NF**.
  3. `promotion_products(promotion_id, variant_id)` → thuộc tính không khóa: `quantity_limit`, `quantity_used` (hạn mức & số lượng đã dùng của đúng SKU đó trong đúng chương trình Flash Sale đó) → phụ thuộc đầy đủ cả cặp `(promotion_id, variant_id)` → **đạt 2NF**.
  4. `user_saved_vouchers(user_id, voucher_id)` *(migration `010`)* → thuộc tính không khóa: `saved_at` (thời điểm đúng khách hàng `user_id` lưu đúng mã `voucher_id` vào ví cá nhân) → phụ thuộc đầy đủ cả cặp `(user_id, voucher_id)` → **đạt 2NF**.
  5. `recycle_bin(kind, id)` *(migration `039`)* → thuộc tính không khóa: `label`, `previous_status`, `audit_id`, `batch_id` (nhãn hiển thị, trạng thái trước lưu trữ và liên kết đợt audit của đúng thực thể `(kind, id)` đang trong thùng rác) → phụ thuộc đầy đủ cả cặp `(kind, id)` → **đạt 2NF**.

**Kết luận 2NF**: Toàn bộ **52 bảng** (47 bảng khóa chính đơn + 5 bảng khóa chính ghép) đều đạt 2NF.

---

## 4. Kiểm chứng Dạng chuẩn 3 (`3NF` — Third Normal Form)

**Tiêu chuẩn 3NF**: Đạt 2NF và không tồn tại thuộc tính không khóa nào phụ thuộc bắc cầu vào khóa chính thông qua một thuộc tính không khóa khác ($PK \to A \to B$).

### Phân tích từng nhóm quan hệ nghiệp vụ

1. **Nhóm Tài khoản & Địa chỉ (`roles`, `users`, `user_roles`, `addresses`)**:
   - `roles`: `role_id → {role_code, role_name}` (không lưu `role_name` trong `user_roles` nên đổi tên hiển thị vai trò chỉ sửa 1 dòng).
   - `users`: `user_id → {email, password_hash, full_name, phone, status, token_version, created_at, updated_at}`. Không có phụ thuộc bắc cầu giữa các cột không khóa.
   - `addresses`: tách khỏi `users`, mỗi thuộc tính phụ thuộc trực tiếp `address_id`.
2. **Nhóm Catalog (`categories`, `brands`, `products`, `colors`, `sizes`, `product_variants`, `product_images`, `wishlists`)**:
   - Đã loại bỏ phụ thuộc bắc cầu `product_id → category_id → category_name/slug` và `product_id → brand_id → brand_name/description` bằng cách tách `categories` và `brands`.
   - Đã loại bỏ phụ thuộc bắc cầu `variant_id → color_id → color_name/hex_code` và `variant_id → size_id → size_code/size_type` bằng cách tách `colors` và `sizes`.
   - `product_variants` chỉ giữ FK (`product_id`, `color_id`, `size_id`) cùng thuộc tính riêng của biến thể (`sku`, `selling_price`, `status`).
3. **Nhóm Kho hàng (`suppliers`, `inventory`, `stock_receipts/_items`, `stock_issues/_items`, `stock_checks/_items`, `stock_movements`)**:
   - Tách `suppliers` ra khỏi `stock_receipts` để loại bỏ phụ thuộc `receipt_id → supplier_id → supplier_name/phone/address`.
   - Tách `inventory` (1–1 với `product_variants`) giúp tách rõ dữ liệu danh mục tĩnh (`product_variants`) khỏi dữ liệu biến động cao bị khóa dòng thường xuyên (`inventory`) — vừa sạch chuẩn 3NF vừa tối ưu hiệu năng khóa hàng trên PostgreSQL.
   - `stock_movements` tham chiếu chứng từ gốc qua 5 FK nguồn tường minh (`receipt_id`, `issue_id`, `check_id`, `order_id`, `return_id`), không lặp lại thông tin nhà cung cấp hay mã đơn trong bảng audit.
4. **Nhóm Khuyến mãi (`promotions`, `promotion_products`, `vouchers`, `promotion_gifts`, `promotion_usages`, `user_saved_vouchers`)**:
   - Tách quy tắc chung của chương trình (`promotions`) khỏi mã phát hành (`vouchers`), quy tắc quà (`promotion_gifts`) và ví voucher đã lưu của khách (`user_saved_vouchers`) → tránh lặp lại `start_at`, `end_at`, `min_order_value`, `max_discount` hay `code` khi khách lưu nhiều voucher hoặc khi 1 chương trình phát hành nhiều mã/cặp quà.
   - `promotion_usages` chỉ lưu liên kết (`promotion_id`, `order_id`, `user_id`, `voucher_id`) và snapshot số tiền giảm thực tế tại thời điểm áp dụng.
5. **Nhóm Đơn hàng, Đổi trả & Đánh giá (`carts/_items`, `orders/_items`, `order_status_history`, `payments`, `returns/_items`, `refunds`, `reviews`)**:
   - Tách riêng `payments` (1–1 với `orders`), `order_status_history` (1–N), `returns` + `return_items`, `refunds` và `reviews` giúp không có cột NULL tràn lan trên bảng `orders` và loại bỏ phụ thuộc bắc cầu giữa thanh toán, đổi trả và đánh giá.
   - Đảm bảo tính nhất quán liên bảng (`return_items.order_item_id` thuộc đúng `returns.order_id`) bằng `trg_validate_return` thay vì phải sao chép thừa `order_id` vào `return_items`.

---

## 5. Giải trình Phi chuẩn hóa / Snapshot Có Chủ Đích (Controlled Denormalization)

Trong hệ thống thương mại điện tử và kế toán kho thực tế, một số cột **bắt buộc** phải lưu bản chụp (snapshot) hoặc giá trị dẫn xuất được DB kiểm soát để đảm bảo **bất biến lịch sử** và **hiệu năng đồng thời**. Dưới đây là toàn bộ các ngoại lệ có chủ đích trong LUCID cùng cơ chế bảo vệ chống sai lệch:

| # | Bảng & Cột | Loại ngoại lệ | Lý do nghiệp vụ bắt buộc | Cơ chế chống Update Anomaly |
| --- | --- | --- | --- | --- |
| 1 | `orders`: `recipient_name`, `recipient_phone`, `shipping_address_snapshot` | **Historical Snapshot** (`BR-33`) | Nếu khách sửa hoặc xóa địa chỉ trong `addresses` sau khi đặt hàng, đơn hàng cũ vẫn phải giữ nguyên địa chỉ giao thực tế. | Bất biến sau khi `sp_create_order` tạo đơn (không nối trực tiếp để sửa theo `addresses`). |
| 2 | `order_items`: `product_name_snapshot`, `sku_snapshot`, `color_name_snapshot`, `size_code_snapshot`, `unit_price`, `gift_reference_price` | **Historical Snapshot** (`BR-33`, `DEC-15`) | Khi Admin đổi tên sản phẩm hoặc tăng giá bán trong catalog, hóa đơn lịch sử và số tiền hoàn trả của đơn cũ tuyệt đối không được thay đổi. | Chụp 1 lần duy nhất lúc đặt đơn trong `sp_create_order`, bất biến về sau. |
| 3 | `order_items.unit_cost` & `stock_issue_items.unit_cost` | **Point-in-Time Cost Snapshot** (`BR-15`, `TC-17`) | Nhập thêm hàng giá mới làm thay đổi `inventory.average_cost`; báo cáo lợi nhuận gộp (`vw_monthly_profit`) bắt buộc dùng giá vốn đúng lúc xuất đơn cũ để không bóp méo lợi nhuận lịch sử. | Chụp 1 lần duy nhất tại `sp_issue_stock`, bất biến sau khi phiếu xuất `POSTED`. |
| 4 | `orders.subtotal`, `direct_discount_amount`, `voucher_discount_amount`, `total_amount` & `order_items.line_total` | **Financial Document Snapshot** | Lưu kết quả tính toán bằng `decimal.js` & Largest Remainder (`DEC-13`) tại thời điểm giao dịch để xuất hóa đơn, đối chiếu COD và kiểm toán nhanh không bị lệch nếu quy tắc khuyến mãi đổi sau này. | Bảo vệ bằng `CHECK` ràng buộc toán học giữa `unit_price`, `quantity`, `discount_amount` và `line_total`. |
| 5 | `inventory.quantity_available`, `stock_check_items.adjustment_qty`, `orders.discount_amount`, `order_items.discount_amount`, `refunds.amount` | **Generated Stored Columns** | Tăng tốc truy vấn lọc (`WHERE quantity_available >= ...`) và tránh công thức tính rải rác ở nhiều truy vấn. | PostgreSQL **`GENERATED ALWAYS AS (...) STORED`** tự tính toán ở tầng động cơ DB → **0% nguy cơ bất nhất dữ liệu**. |
| 6 | `promotions.usage_count`, `promotion_products.quantity_used`, `vouchers.usage_count` | **Concurrency Counter Cache** (`DEC-11`, `TC-22`) | Đếm `COUNT(*)` trên `promotion_usages` không thể dùng `CHECK (used <= limit)` và dễ gây race condition khi 2 giao dịch tranh lượt cuối. | Luôn khóa `FOR UPDATE` + tăng/giảm đồng bộ trong cùng transaction với `promotion_usages` tại `sp_create_order` & `sp_cancel_order` + ràng buộc `CHECK (used <= limit)`. |
| 7 | `stock_movements.balance_on_hand_after`, `balance_reserved_after` | **Audit Running Balance** | Cho phép xem ngay tồn kho sau từng chứng từ mà không cần cộng dồn lại hàng chục nghìn dòng lịch sử. | Chỉ ghi thêm (`append-only`) bởi Stored Procedure trong cùng transaction ngay sau khi cập nhật `inventory`. |
| 8 | `reviews.product_id` | **Read-Optimized FK** | Truy vấn hiển thị danh sách đánh giá theo sản phẩm (`SF-03`) cực nhanh qua index `(product_id, created_at DESC)` mà không phải JOIN qua `order_items → product_variants`. | `trg_validate_review` bắt buộc kiểm tra `reviews.product_id = (SELECT product_id FROM product_variants JOIN order_items ...)` trước khi `INSERT`. |

---

## 6. Kết luận Thẩm định 3NF cho Bảo vệ Đồ án

- Toàn bộ nhóm **39 bảng nền `v1.0.1`** (36 bảng nghiệp vụ nền + `#37 schema_migrations`, `#38 return_status_history`, `#39 user_saved_vouchers`) đều **đạt chuẩn 3NF** trên các quan hệ danh mục & cấu trúc thực thể cốt lõi. Xem thẩm định 10 bảng mở rộng (`#40`–`#49`) và tổng kết **49 bảng `v1.1.3`** tại §7 và §8.
- Toàn bộ 8 điểm phi chuẩn hóa/snapshot đều là **quyết định kiến trúc có chủ đích**, được chứng minh cần thiết bởi các yêu cầu bắt buộc trong SRS (`BR-15`, `BR-33`, `TC-05`, `TC-17`, `TC-22`) và được khóa chặt bằng `GENERATED ALWAYS AS`, `CHECK`, `FOR UPDATE` hoặc `TRIGGER` nên không sinh dị thường cập nhật.


---

## 7. Mở rộng Phân tích Phụ thuộc Hàm & Chuẩn Hóa 3NF cho 7 Bảng Mới `v1.1.0` (`#40–#46`, Migrations `020–026`)

> **Cập nhật 2026-12-13**: Schema thực tế `v1.1.0` có **46 bảng** (`39` bảng nền `v1.0.1` + `7` bảng mới `#40–#46`). Toàn bộ 7 bảng mới được thiết kế và thẩm định phụ thuộc hàm (FD), khóa ứng viên (Candidate Keys) và chuẩn 1NF/2NF/3NF như sau:

| # | Bảng | Khóa chính (PK) & Khóa ứng viên (CK) | Phụ thuộc hàm chính (FDs) | 1NF / 2NF / 3NF | Giải trình Thiết kế & Ngoại lệ Snapshot |
| :---: | --- | --- | --- | :---: | --- |
| `#40` | `membership_tiers` | PK: `tier_id`; CK: `code`, `minimum_spend` | `tier_id → {code, name, minimum_spend, order_value_limit, pending_order_limit}` | **3NF** | Bảng chính sách trung tâm (4 dòng). Cột tương thích `cart_sku_limit` có giá trị NULL. Các ngưỡng được kiểm tra bằng `UNIQUE`, `CHECK` và `fn_update_membership_policy`. |
| `#41` | `customer_memberships` | PK: `user_id` (1–1 với `users`) | `user_id → {tier_id, updated_at}` | **3NF** | **Cố ý KHÔNG lưu cột `total_spending` dư thừa** trong bảng trạng thái — chi tiêu tích lũy được tính tất định từ nguồn giao dịch qua `fn_membership_spending(user_id)`. Triệt tiêu hoàn toàn dị thường cập nhật (*Update Anomaly*) khi có hoàn tiền hoặc đổi hàng. |
| `#42` | `membership_history` | PK: `history_id` | `history_id → {user_id, old_tier_id, new_tier_id, spending, reason, actor_id, created_at}` | **3NF + Controlled Audit Snapshot** | Cột `spending` là **Historical Point-in-Time Snapshot** ghi lại đúng chi tiêu ròng tại thời điểm khách thăng/giảm hạng (tương tự `stock_movements.balance_*_after`), không tạo dị thường cập nhật vì bảng chỉ ghi thêm (*append-only*). |
| `#43` | `storage_cleanup_jobs` | PK: `cleanup_id`; CK: `image_url` | `cleanup_id → {image_url, attempts, created_at, last_attempt_at, next_attempt_at, completed_at}` | **3NF** | Outbox bù trừ nhất quán giữa PostgreSQL và Cloudflare R2 (`024`). Mỗi cột phụ thuộc trực tiếp vào `cleanup_id`. |
| `#44` | `catalog_sources` | PK: `source_id`; CK: `website_url` | `source_id → {website_url, terms_url, rights_status, rights_evidence, checked_at}` | **3NF** | Tách thông tin nguồn & giấy phép (CC BY 4.0) ra khỏi từng sản phẩm để tránh lặp lại `terms_url`/`rights_evidence` trên 649 dòng `product_provenance` (loại bỏ phụ thuộc bắc cầu `product_id → source_id → terms_url`). |
| `#45` | `product_provenance` | PK: `product_id` (1–1 với `products`); CK: `source_product_url`, `(source_id, source_product_id)` | `product_id → {source_id, source_product_id, source_product_url, model, collected_at, reference_price, reference_currency, reference_price_band, verification_status, verification_evidence, source_record, source_attributes, attribution}` | **3NF** *(cột `source_attributes` JSONB là metadata gốc bán cấu trúc từ nguồn)* | Lưu truy vết nguồn tách biệt hoàn toàn với bảng nghiệp vụ bán hàng `products`. Ghi nhận trung thực: `source_attributes JSONB` lưu nguyên trạng trường phụ trợ không đồng nhất từ dataset gốc (không dùng cho nghiệp vụ giao dịch/truy vấn quan hệ lõi). |
| `#46` | `image_provenance` | PK: `image_id` (1–1 với `product_images`); CK: `r2_object_key` | `image_id → {original_image_url, source_product_url, r2_object_key, sha256, processed_sha256, perceptual_hash, mime_type, width, height, verification_status, rights_status, verification_evidence, rights_evidence, source_image_locator, attribution, transformations, uploaded_at}` | **3NF** *(ghi nhận `source_product_url` là snapshot chứng từ tải ảnh)* | Tách toàn bộ chứng từ kỹ thuật/bản quyền ảnh (SHA-256 gốc & WebP, pHash, kích thước, ghi công CC BY 4.0) khỏi bảng hiển thị storefront `product_images`. |

### Tổng kết Thẩm định Chuẩn hóa `v1.1.0` (**46 Bảng**)
- **46/46 bảng** đạt **1NF** (trừ `product_provenance.source_attributes JSONB` là trường lưu trữ metadata nguồn bán cấu trúc có kiểm soát `CHECK (jsonb_typeof(source_attributes) = 'object')`, không tham gia khóa hay nghiệp vụ cốt lõi) và **2NF**.
- Toàn bộ các quan hệ nghiệp vụ lõi và 7 bảng mở rộng `#40–#46` đạt **3NF**, kết hợp **9 điểm Controlled Snapshot / Counter Cache** (8 điểm nền `v1.0.1` + `#9 membership_history.spending`) đều có ràng buộc `CHECK`, `TRIGGER`, `GENERATED ALWAYS AS` hoặc `FOR UPDATE` khóa chặt chống dị thường dữ liệu.

---

## 8. Mở rộng Chuẩn Hóa 3NF cho 3 Bảng Mới & Cột Mở Rộng `v1.1.1–v1.1.3` (`#47–#49`, Migrations `027–035`)

> **Cập nhật 2026-12-18 (`v1.1.3` — `LUCID-09`)**: Schema thực tế trên cả PostgreSQL 17.9 local (`lucid_fresh`) và Supabase PostgreSQL 17.12 (`pedlnlxjntiyilhfaium`) gồm đúng **49 bảng gốc** (`444` cột, `335` cột `NOT NULL`), **339 ràng buộc** (`49 PK`, `96 FK`, `34 UNIQUE`, `160 CHECK`), **12 views**, **44 functions**, **9 procedures**, **47 triggers**, **139 indexes**, **38 sequences**, **49/49 bảng bật RLS** (`88` policy chuẩn trên local; `91` policy trên Supabase sau migration `035`, cộng thêm 3 policy có điều kiện cho role `lucid_vercel`) và **30 migrations** (`001–014`, `020–035`).

### 8.1. Thẩm định Phụ thuộc Hàm 3 Bảng `#47–#49`

| # | Bảng | Migration | Khóa chính (PK) & Khóa ứng viên (CK) | Phụ thuộc hàm chính (FDs) | 1NF / 2NF / 3NF | Giải trình Thiết kế & Ràng buộc Toàn vẹn |
| :---: | --- | :---: | --- | --- | :---: | --- |
| `#47` | `recommended_products` | `027`, `030` | PK: `slot` (`1..15`); CK: `product_id` (`UNIQUE`) | `slot → {product_id, updated_by, updated_at}`; `product_id → {slot, updated_by, updated_at}` | **3NF / BCNF** | Bảng tuyển chọn vị trí "Gợi ý cho bạn" tách khỏi `products` để tránh thêm cột nullable `recommended_slot` trên hàng trăm sản phẩm. Mỗi vị trí và mỗi sản phẩm chỉ xuất hiện 1 lần; trigger `trg_validate_recommended_product` yêu cầu sản phẩm `ACTIVE` và `trg_cleanup_inactive_recommended_product` tự gỡ khi sản phẩm chuyển khỏi `ACTIVE`. |
| `#48` | `flash_sales` | `028` | PK: `flash_sale_id` | `flash_sale_id → {product_id, title, discount_percent, quantity_limit, quantity_used, start_at, end_at, status, created_by, created_at, updated_at}` | **3NF + Controlled Counter Cache** | Bảng Flash Sale độc lập theo sản phẩm (cộng dồn với voucher khi checkout). Partial unique index `uq_flash_sales_active_product (product_id) WHERE status = 'ACTIVE'` chặn trùng 2 đợt Flash Sale đang chạy cùng sản phẩm. Cột `quantity_used` là Counter Cache được khóa `FOR UPDATE` và ràng buộc `CHECK (quantity_used >= 0 AND quantity_used <= quantity_limit)`. |
| `#49` | `hero_banners` | `029`, `033` | PK: `banner_id` | `banner_id → {image_url, title, subtitle, link_url, width, height, sort_order, is_active, created_by, created_at, updated_at, original_image_url, crop_config}` | **3NF** *(cột `crop_config` JSONB có `CHECK` cấu trúc)* | Lưu tối đa 10 banner trang chủ (cưỡng chế bằng trigger `trg_hero_banners_max_10`), bắt buộc tỷ lệ ngang `CHECK (width > height)`, `sort_order BETWEEN 1 AND 10`. |

### 8.2. Giải trình 2 Cột `JSONB` Metadata Cắt Ảnh (`032`, `033`) & Cột Mở Rộng

| Bảng & Cột | Migration | Kiểu | Giải trình Chuẩn 1NF/3NF & Ràng buộc |
| --- | :---: | --- | --- |
| `brands.banner_image_url`, `brands.banner_original_image_url`, `brands.banner_crop_config` | `032` | `TEXT`, `TEXT`, `JSONB` | Bảo toàn ảnh gốc khi recrop không phá hủy. `banner_crop_config` là **giá trị hình học tổng hợp (normalized rectangle `{x, y, width, height}`)** chỉ đọc/ghi trọn vẹn cùng khung cắt, được khóa bằng `chk_brands_banner_crop_valid` (`jsonb_typeof = 'object'`, đủ 4 khóa, `x >= 0`, `y >= 0`, `width > 0`, `height > 0`, `x + width <= 1.001`, `y + height <= 1.001`) và `chk_brands_banner_pair` (cặp URL ảnh hiển thị & ảnh gốc phải cùng `NULL` hoặc cùng `NOT NULL`). Không tham gia khóa hay phép JOIN quan hệ. |
| `hero_banners.original_image_url`, `hero_banners.crop_config` | `033` | `TEXT`, `JSONB` | Tương tự `brands.banner_crop_config`, khóa bằng `chk_hero_banners_crop_valid`. |
| `products.catalog_price_basis` | `025` | `VARCHAR` | Ghi nhận cơ sở giá (`CHECK IN ('SIMULATED_VND', 'VERIFIED_VND')`), phụ thuộc trực tiếp `product_id`. |
| `order_items.flash_sale_id` | `028` | `BIGINT` | `FK → flash_sales(flash_sale_id) ON DELETE SET NULL`, cho phép hoàn trả `flash_sales.quantity_used` khi hủy đơn mà không suy diễn từ text. |

### 8.3. Ghi nhận Cập nhật Yêu cầu Chủ dự án (`LUCID-01`, `LUCID-02`, `LUCID-03`)
- **`LUCID-01` (`REMOVED REQUIREMENT`)**: Bảng `#44 catalog_sources`, `#45 product_provenance`, `#46 image_provenance` được **giữ nguyên cấu trúc 3NF và ràng buộc** trong schema để phục vụ tùy chọn truy vết/ghi công, nhưng **không còn là điều kiện bắt buộc** để sản phẩm/ảnh được coi là hợp lệ nghiệm thu (chủ dự án tự quản lý quyền sử dụng hình ảnh).
- **`LUCID-02` (`OWNER MANAGED`)**: Mục tiêu quy mô 5.000+ bản ghi do chủ dự án tự bổ sung; schema không phụ thuộc vào số lượng dòng để đảm bảo 3NF.
- **`LUCID-03` (`ACCEPTED CHANGE`)**: Cây danh mục `categories(parent_id → category_id)` là thay đổi hợp lệ (37 danh mục tổng, 11 danh mục lá có sản phẩm trên production); không giới hạn cứng ở 9 danh mục.

### 8.4. Tổng kết Thẩm định Chuẩn hóa `v1.1.3` (**49 Bảng**)
- **49/49 bảng** đạt **1NF** (ghi nhận trung thực 3 cột `JSONB` bán cấu trúc/hình học có `CHECK` khóa chặt: `product_provenance.source_attributes`, `brands.banner_crop_config`, `hero_banners.crop_config` — đều không tham gia khóa, chỉ số lọc hay phép tính kế toán) và **2NF** (45 PK đơn + 4 PK ghép).
- **49/49 bảng** đạt **3NF** trên toàn bộ quan hệ thực thể cốt lõi, kết hợp **10 điểm Controlled Snapshot / Counter Cache** (8 điểm `v1.0.1` + `#9 membership_history.spending` + `#10 flash_sales.quantity_used`), cùng 3 trigger bất biến định danh tài chính (`trg_membership_order_identity`, `trg_membership_payment_identity`, `trg_membership_refund_identity`) được hợp nhất vào migration `035_reconcile_schema_drift_and_rls.sql`.
---

## 9. Thẩm định 3NF cho 3 Bảng mở rộng `v1.2.0` & `v1.3.0` (`#50`–`#52`, Migrations `036–041`)

- **`#50 public.data_lifecycle_audit`** *(Migration `037`)*: Khóa chính đơn `audit_id` xác định duy nhất sự kiện vòng đời (`audit_id → {actor_id, entity_kind, entity_id, action, reason, created_at}`). Cặp `(entity_kind, entity_id)` là định danh sự kiện lịch sử độc lập vòng đời bản ghi gốc → **đạt 3NF**.
- **`#51 public.recycle_bin`** *(Migration `039`)*: Khóa chính ghép `(kind, id)` và khóa ứng viên `audit_id (UNIQUE)` xác định duy nhất bản ghi đang lưu trữ trong thùng rác (`(kind, id) → {label, previous_status, audit_id, batch_id}`). Thông tin người thao tác, lý do và thời điểm lưu trữ được chuẩn hóa tại `data_lifecycle_audit` qua `audit_id` (không lặp lại `actor_id`/`reason`/`created_at` trong `recycle_bin`) → **đạt 3NF** (bật RLS, chỉ ghi qua `fn_recycle`).
- **`#52 public.refresh_sessions`** *(Migration `041`)*: Khóa chính đơn `session_id (UUID)` và khóa ứng viên `token_hash (CHAR(64) UNIQUE)` xác định toàn bộ thuộc tính phiên làm mới (`session_id → {user_id, family_id, token_hash, expires_at, revoked_at, replaced_by, created_at}`). Tham chiếu `user_id → users(user_id)` và tự tham chiếu chuỗi xoay vòng `replaced_by → refresh_sessions(session_id)` đều có B-tree index đầy đủ, bật RLS và cấp quyền tối thiểu riêng cho `lucid_app` → **đạt 3NF**.
- **Giải trình Historical Snapshot có chủ đích (`038`–`040`)**:
  - `stock_receipt_items.{average_cost_before, average_cost_after}` (`038`), `order_items.{brand_name_snapshot, image_url_snapshot}` (`039`) và `17` cột snapshot trên `stock_receipts`, `stock_receipt_items`, `stock_issue_items`, `stock_check_items`, `stock_movements`, `promotion_usages`, `return_items` (`040`) đều là **Point-in-Time Historical Snapshots** được tự động chụp 1 lần bởi `BEFORE INSERT` triggers (`trg_snapshot_*`) và khóa bất biến cùng chứng từ, kết hợp `ON DELETE SET NULL` giúp xóa vĩnh viễn bản ghi trong Thùng rác mà không làm mất lịch sử đơn hàng, sổ cái kho hay báo cáo.
- **Tổng kết schema `v1.3.0`**: **52/52 bảng** (`47` PK đơn + `5` PK ghép) đạt chuẩn **3NF** (kèm các Historical Snapshot & Counter Cache có chủ đích được khóa bằng `GENERATED`, `CHECK`, `TRIGGER` và `FOR UPDATE`), **36 migrations** (`001–014`, `020–041`), **52/52 bảng bật RLS** (`91` policy local / `96` Supabase), **207 indexes** và **0 khóa ngoại thiếu chỉ mục**.

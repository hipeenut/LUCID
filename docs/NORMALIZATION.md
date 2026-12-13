# NORMALIZATION.md — LUCID | Chứng Minh Chuẩn Hóa 3NF & Giải Trình Snapshot Có Chủ Đích

> **Ngày lập**: 2026-12-02 | **Cập nhật lần cuối**: 2026-12-03 (Đồng bộ `T40` theo schema thực tế **39 bảng**: 36 bảng nền SRS + `#37 schema_migrations`, `#38 return_status_history`, `#39 user_saved_vouchers`)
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

**Kết luận 1NF**: 100% các bảng (`#01`–`#39`) chỉ chứa thuộc tính nguyên tử và có khóa chính xác định rõ.

---

## 3. Kiểm chứng Dạng chuẩn 2 (`2NF` — Second Normal Form)

**Tiêu chuẩn 2NF**: Đạt 1NF và mọi thuộc tính không khóa phải phụ thuộc hàm **đầy đủ** vào **toàn bộ khóa chính** (không có phụ thuộc bộ phận).

- **Nhóm bảng có khóa chính đơn (`BIGINT` identity, `VARCHAR` version hoặc `variant_id`)** — gồm 35/39 bảng (33/36 bảng nghiệp vụ nền + `schema_migrations`, `return_status_history`): Vì khóa chính chỉ có 1 thuộc tính, tự động không thể tồn tại phụ thuộc bộ phận → **đạt 2NF**.
- **Nhóm 4 bảng có khóa chính ghép (Composite PK)** — kiểm tra trực tiếp từng thuộc tính không khóa:
  1. `user_roles(user_id, role_id)` → thuộc tính không khóa: `assigned_by`, `assigned_at`. Cả hai mô tả *việc gán đúng vai trò `role_id` cho đúng người dùng `user_id`*, không phụ thuộc riêng `user_id` hay riêng `role_id` → **đạt 2NF**.
  2. `wishlists(user_id, product_id)` → thuộc tính không khóa: `created_at` (thời điểm đúng user đó lưu đúng sản phẩm đó) → phụ thuộc đầy đủ cả cặp khóa → **đạt 2NF**.
  3. `promotion_products(promotion_id, variant_id)` → thuộc tính không khóa: `quantity_limit`, `quantity_used` (hạn mức & số lượng đã dùng của đúng SKU đó trong đúng chương trình Flash Sale đó) → phụ thuộc đầy đủ cả cặp `(promotion_id, variant_id)` → **đạt 2NF**.
  4. `user_saved_vouchers(user_id, voucher_id)` *(migration `010`)* → thuộc tính không khóa: `saved_at` (thời điểm đúng khách hàng `user_id` lưu đúng mã `voucher_id` vào ví cá nhân) → phụ thuộc đầy đủ cả cặp `(user_id, voucher_id)` → **đạt 2NF**.

**Kết luận 2NF**: Toàn bộ **39 bảng** (36 bảng nền + `#37 schema_migrations`, `#38 return_status_history`, `#39 user_saved_vouchers`) đạt 2NF.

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

- Toàn bộ **39 bảng thực tế** (36 bảng nghiệp vụ nền + `#37 schema_migrations`, `#38 return_status_history`, `#39 user_saved_vouchers`) đều **đạt chuẩn 3NF** trên các quan hệ danh mục & cấu trúc thực thể cốt lõi.
- Toàn bộ 8 điểm phi chuẩn hóa/snapshot đều là **quyết định kiến trúc có chủ đích**, được chứng minh cần thiết bởi các yêu cầu bắt buộc trong SRS (`BR-15`, `BR-33`, `TC-05`, `TC-17`, `TC-22`) và được khóa chặt bằng `GENERATED ALWAYS AS`, `CHECK`, `FOR UPDATE` hoặc `TRIGGER` nên không sinh dị thường cập nhật.


---

## 7. Mở rộng Phân tích Phụ thuộc Hàm & Chuẩn Hóa 3NF cho 7 Bảng Mới `v1.1.0` (`#40–#46`, Migrations `020–026`)

> **Cập nhật 2026-12-13**: Schema thực tế `v1.1.0` có **46 bảng** (`39` bảng nền `v1.0.1` + `7` bảng mới `#40–#46`). Toàn bộ 7 bảng mới được thiết kế và thẩm định phụ thuộc hàm (FD), khóa ứng viên (Candidate Keys) và chuẩn 1NF/2NF/3NF như sau:

| # | Bảng | Khóa chính (PK) & Khóa ứng viên (CK) | Phụ thuộc hàm chính (FDs) | 1NF / 2NF / 3NF | Giải trình Thiết kế & Ngoại lệ Snapshot |
| :---: | --- | --- | --- | :---: | --- |
| `#40` | `membership_tiers` | PK: `tier_id`; CK: `code`, `minimum_spend` | `tier_id → {code, name, minimum_spend, cart_sku_limit, order_value_limit, pending_order_limit}` | **3NF** | Bảng chính sách trung tâm (4 dòng). Không có phụ thuộc bắc cầu giữa thuộc tính không khóa; mọi ngưỡng được khóa bằng `UNIQUE`, `CHECK` và `fn_update_membership_policy`. |
| `#41` | `customer_memberships` | PK: `user_id` (1–1 với `users`) | `user_id → {tier_id, updated_at}` | **3NF** | **Cố ý KHÔNG lưu cột `total_spending` dư thừa** trong bảng trạng thái — chi tiêu tích lũy được tính tất định từ nguồn giao dịch qua `fn_membership_spending(user_id)`. Triệt tiêu hoàn toàn dị thường cập nhật (*Update Anomaly*) khi có hoàn tiền hoặc đổi hàng. |
| `#42` | `membership_history` | PK: `history_id` | `history_id → {user_id, old_tier_id, new_tier_id, spending, reason, actor_id, created_at}` | **3NF + Controlled Audit Snapshot** | Cột `spending` là **Historical Point-in-Time Snapshot** ghi lại đúng chi tiêu ròng tại thời điểm khách thăng/giảm hạng (tương tự `stock_movements.balance_*_after`), không tạo dị thường cập nhật vì bảng chỉ ghi thêm (*append-only*). |
| `#43` | `storage_cleanup_jobs` | PK: `cleanup_id`; CK: `image_url` | `cleanup_id → {image_url, attempts, created_at, last_attempt_at, next_attempt_at, completed_at}` | **3NF** | Outbox bù trừ nhất quán giữa PostgreSQL và Cloudflare R2 (`024`). Mỗi cột phụ thuộc trực tiếp vào `cleanup_id`. |
| `#44` | `catalog_sources` | PK: `source_id`; CK: `website_url` | `source_id → {website_url, terms_url, rights_status, rights_evidence, checked_at}` | **3NF** | Tách thông tin nguồn & giấy phép (CC BY 4.0) ra khỏi từng sản phẩm để tránh lặp lại `terms_url`/`rights_evidence` trên 649 dòng `product_provenance` (loại bỏ phụ thuộc bắc cầu `product_id → source_id → terms_url`). |
| `#45` | `product_provenance` | PK: `product_id` (1–1 với `products`); CK: `source_product_url`, `(source_id, source_product_id)` | `product_id → {source_id, source_product_id, source_product_url, model, collected_at, reference_price, reference_currency, reference_price_band, verification_status, verification_evidence, source_record, source_attributes, attribution}` | **3NF** *(cột `source_attributes` JSONB là metadata gốc bán cấu trúc từ nguồn)* | Lưu truy vết nguồn tách biệt hoàn toàn với bảng nghiệp vụ bán hàng `products`. Ghi nhận trung thực: `source_attributes JSONB` lưu nguyên trạng trường phụ trợ không đồng nhất từ dataset gốc (không dùng cho nghiệp vụ giao dịch/truy vấn quan hệ lõi). |
| `#46` | `image_provenance` | PK: `image_id` (1–1 với `product_images`); CK: `r2_object_key` | `image_id → {original_image_url, source_product_url, r2_object_key, sha256, processed_sha256, perceptual_hash, mime_type, width, height, verification_status, rights_status, verification_evidence, rights_evidence, source_image_locator, attribution, transformations, uploaded_at}` | **3NF** *(ghi nhận `source_product_url` là snapshot chứng từ tải ảnh)* | Tách toàn bộ chứng từ kỹ thuật/bản quyền ảnh (SHA-256 gốc & WebP, pHash, kích thước, ghi công CC BY 4.0) khỏi bảng hiển thị storefront `product_images`. |

### Tổng kết Thẩm định Chuẩn hóa `v1.1.0` (**46 Bảng**)
- **46/46 bảng** đạt **1NF** (trừ `product_provenance.source_attributes JSONB` là trường lưu trữ metadata nguồn bán cấu trúc có kiểm soát `CHECK (jsonb_typeof(source_attributes) = 'object')`, không tham gia khóa hay nghiệp vụ cốt lõi) và **2NF**.
- Toàn bộ các quan hệ nghiệp vụ lõi và 7 bảng mở rộng `#40–#46` đạt **3NF**, kết hợp **9 điểm Controlled Snapshot / Counter Cache** (8 điểm nền `v1.0.1` + `#9 membership_history.spending`) đều có ràng buộc `CHECK`, `TRIGGER`, `GENERATED ALWAYS AS` hoặc `FOR UPDATE` khóa chặt chống dị thường dữ liệu.

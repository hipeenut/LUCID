# use-cases.md — LUCID | Đặc Tả Use Case Toàn Hệ Thống (`UC-01` → `UC-28`)

> **Ngày lập**: 2026-12-02 | **Task nguồn**: `T01`
> **Nguồn sự thật**: [SRS.md](SRS.md), [DECISIONS.md](DECISIONS.md) (Gate 1 đã phê duyệt), [PLAN.md](PLAN.md).
> **Liên kết chéo**: [ACCESS_MATRIX.md](ACCESS_MATRIX.md) · [dfd.md](dfd.md) · [state-machines.md](state-machines.md) · [UI_SPEC.md](UI_SPEC.md).

---

## 1. Sơ đồ Tổng quan Actor & Nhóm Use Case

```mermaid
flowchart LR
  GUEST["Khách vãng lai (GUEST)"]
  CUST["Khách hàng (CUSTOMER)"]
  ADMIN["Quản trị viên (ADMIN)"]
  WH["Nhân viên Kho (WAREHOUSE_STAFF)"]
  ORD["Nhân viên Đơn hàng (ORDER_STAFF)"]
  PRO["Nhân viên Khuyến mãi (PROMOTION_STAFF)"]

  subgraph SF["Phân hệ Storefront"]
    UC01["UC-01: Duyệt, tìm kiếm, lọc, xem chi tiết SP"]
    UC02["UC-02: Đăng ký & Đăng nhập"]
    UC03["UC-03..05: Hồ sơ, Địa chỉ, Yêu thích"]
    UC06["UC-06..08: Giỏ hàng, Preview & Đặt đơn COD"]
    UC09["UC-09..11: Theo dõi/Hủy đơn, Đổi trả, Đánh giá"]
  end

  subgraph AD["Phân hệ Admin Backoffice"]
    UC12["UC-12..15: Catalog, SKU, Nhân sự/RBAC, Kiểm duyệt Review"]
    UC17["UC-17..21: NCC, Nhập/Xuất kho, Kiểm kê, Nhận & Kiểm tra hàng hoàn/trả"]
    UC22["UC-22..26: Xử lý đơn, Giao hàng, Thu COD, Hủy, Duyệt đổi trả & Hoàn tiền"]
    UC27["UC-27..28: Quản lý 5 loại KM, Voucher & Báo cáo KM"]
    UC16["UC-16: Dashboard KPI & 7 Báo cáo tổng hợp"]
  end

  GUEST --> UC01
  GUEST --> UC02
  CUST --> UC01
  CUST --> UC03
  CUST --> UC06
  CUST --> UC09

  ADMIN --> UC12
  ADMIN --> UC16
  ADMIN -. "Giám sát / toàn quyền quản trị" .-> UC17
  ADMIN -. "Giám sát / toàn quyền quản trị" .-> UC22
  ADMIN -. "Giám sát / toàn quyền quản trị" .-> UC27

  WH --> UC17
  ORD --> UC22
  PRO --> UC27
```

---

## 2. Nhóm 1 — Khách vãng lai (`GUEST`)

### `UC-01` — Xem trang chủ, duyệt danh mục/thương hiệu/Flash Sale và xem chi tiết sản phẩm
- **Actor**: `GUEST` (và mọi người dùng đã đăng nhập).
- **Màn hình liên quan**: `SF-01`, `SF-02`, `SF-03`, `SF-04`, `SF-05`.
- **Tiền điều kiện**: Có ít nhất 1 sản phẩm và biến thể ở trạng thái `ACTIVE`.
- **Luồng chính (Happy Path)**:
  1. Người dùng truy cập trang chủ (`SF-01`), trang sản phẩm (`SF-02`), thương hiệu (`SF-04`) hoặc Flash Sale (`SF-05`).
  2. Hệ thống truy vấn API công khai (`/api/v1/products`, `/categories`, `/brands`, `/flash-sales`), chỉ trả các sản phẩm & biến thể `ACTIVE`, tuyệt đối không trả `average_cost`/`unit_cost`.
  3. Người dùng tìm kiếm theo từ khóa, lọc theo 9 danh mục, giới tính (`MEN`/`WOMEN`/`UNISEX`), thương hiệu, màu sắc, size, khoảng giá; sắp xếp và phân trang.
  4. Người dùng mở trang chi tiết (`SF-03`) theo `slug`; hệ thống hiển thị bộ ảnh, mô tả, khuyến mãi trực tiếp đang hiệu lực (nếu có), danh sách màu/size/SKU và đánh giá công khai (`VISIBLE`).
  5. Khi người dùng chọn tổ hợp màu + size, hệ thống đổi mã `SKU`, giá bán riêng của biến thể và trạng thái tồn khả dụng (`available > 0` hay hết hàng).
- **Ngoại lệ & Lỗi**:
  - `404 NOT_FOUND`: `slug` không tồn tại hoặc sản phẩm bị `INACTIVE` → hiển thị trang không tìm thấy & gợi ý quay về catalog.
  - `400 VALIDATION_ERROR`: tham số lọc/phân trang sai định dạng (`minPrice > maxPrice`, `sort` ngoài whitelist) → trả lỗi rõ ràng.
  - Danh sách trống → hiển thị `EmptyState` + nút xóa bộ lọc.
- **Hậu điều kiện**: Dữ liệu chỉ đọc, không thay đổi trạng thái DB.
- **Quy tắc liên quan**: `FR-02`, `BR-01`–`BR-09`.

### `UC-02` — Đăng ký tài khoản & Đăng nhập
- **Actor**: `GUEST`.
- **Màn hình liên quan**: `SF-10`, `SF-11`.
- **Tiền điều kiện**: Người dùng chưa có phiên đăng nhập hợp lệ.
- **Luồng chính (Đăng ký)**:
  1. Người dùng nhập email, mật khẩu, họ tên, số điện thoại tại `SF-11`.
  2. Backend validate bằng Zod, chuẩn hóa `email = trim(lowercase(email))`, kiểm tra chưa tồn tại email trùng (`UNIQUE`).
  3. Hệ thống băm mật khẩu bằng `bcrypt` (`saltRounds = 12`), tạo `users` (`status = 'ACTIVE'`, `token_version = 1`) và **hardcode gán duy nhất vai trò `CUSTOMER`** trong cùng transaction.
  4. Cấp `Access Token` (30 phút) + `Refresh Token` (7 ngày) qua HttpOnly Cookie + `CSRF Token` (`DEC-20`), chuyển hướng về trang trước đó (`intended path`).
- **Luồng chính (Đăng nhập)**:
  1. Người dùng nhập email và mật khẩu tại `SF-10`.
  2. Hệ thống kiểm tra rate limit, tìm user theo email chuẩn hóa, kiểm `status === 'ACTIVE'` và đối chiếu `bcrypt.compare`.
  3. Cấp cặp HttpOnly Cookie + CSRF token và trả thông tin hồ sơ + danh sách vai trò (không trả `password_hash`).
- **Ngoại lệ & Lỗi**:
  - `409 CONFLICT` (`EMAIL_ALREADY_EXISTS`): email đã tồn tại (`TC-01`).
  - `401 UNAUTHORIZED`: sai email hoặc mật khẩu (trả thông báo chung, không tiết lộ email nào tồn tại).
  - `403 FORBIDDEN` (`ACCOUNT_LOCKED`): tài khoản đang bị khóa (`LOCKED`/`INACTIVE`).
  - `429 TOO_MANY_REQUESTS`: vượt ngưỡng rate limit đăng nhập/đăng ký.
  - Client cố gửi `role: "ADMIN"` trong payload đăng ký → bị schema từ chối hoặc bỏ qua hoàn toàn.
- **Hậu điều kiện**: Tài khoản mới có vai trò `CUSTOMER`; phiên đăng nhập hợp lệ được thiết lập.
- **Quy tắc liên quan**: `FR-01`, `NFR-01`, `DEC-20`, `TC-01`.

---

## 3. Nhóm 2 — Khách hàng (`CUSTOMER`)

### `UC-03` — Quản lý hồ sơ cá nhân, đổi mật khẩu & đăng xuất
- **Actor**: `CUSTOMER` (và các nhân viên cho hồ sơ cá nhân của chính họ).
- **Màn hình liên quan**: `SF-12`.
- **Tiền điều kiện**: Đã đăng nhập (`ACTIVE`).
- **Luồng chính**:
  1. Xem/cập nhật họ tên, số điện thoại của chính mình (`PATCH /users/me`).
  2. Đổi mật khẩu (`POST /auth/change-password`): nhập mật khẩu hiện tại + mật khẩu mới → kiểm `bcrypt.compare`, cập nhật `password_hash`, tăng `token_version = token_version + 1` để vô hiệu mọi phiên cũ, cấp lại cookie mới cho phiên hiện tại.
  3. Đăng xuất (`POST /auth/logout`): tăng `token_version` (nếu đăng xuất tất cả) và xóa HttpOnly Cookie.
- **Ngoại lệ & Lỗi**: `401` khi hết phiên/sai mật khẩu cũ; `400` khi mật khẩu mới không đạt chuẩn.
- **Quy tắc liên quan**: `FR-01`, `DEC-20`.

### `UC-04` — Quản lý sổ địa chỉ giao hàng
- **Actor**: `CUSTOMER`.
- **Màn hình liên quan**: `SF-13`, `SF-08`.
- **Tiền điều kiện**: Đã đăng nhập vai trò `CUSTOMER`.
- **Luồng chính**:
  1. Xem danh sách địa chỉ cá nhân (`GET /addresses`).
  2. Thêm/sửa/xóa địa chỉ (`recipient_name`, `phone`, địa chỉ chi tiết, `is_default`).
  3. Nếu đặt `is_default = true`, trong cùng transaction bỏ cờ `is_default` ở các địa chỉ khác của cùng user.
- **Ngoại lệ & Lỗi**: `403/404` nếu truy cập/sửa/xóa `address_id` thuộc user khác (IDOR check).
- **Quy tắc liên quan**: `FR-01`, `BR-30`, `TC-15`.

### `UC-05` — Quản lý danh sách yêu thích (`wishlists`)
- **Actor**: `CUSTOMER`.
- **Màn hình liên quan**: `SF-03`, `SF-06`.
- **Luồng chính**: Thêm (`POST /wishlists`), xem (`GET /wishlists`) hoặc gỡ (`DELETE /wishlists/:productId`) sản phẩm yêu thích. Thêm trùng `(user_id, product_id)` được xử lý idempotent.
- **Ngoại lệ & Lỗi**: `401` nếu chưa đăng nhập; `404` nếu sản phẩm không tồn tại hoặc không `ACTIVE`.
- **Quy tắc liên quan**: `FR-04`.

### `UC-06` — Quản lý giỏ hàng
- **Actor**: `CUSTOMER`.
- **Màn hình liên quan**: `SF-03`, `SF-07`.
- **Tiền điều kiện**: Đã đăng nhập vai trò `CUSTOMER`.
- **Luồng chính**:
  1. Khi thêm SKU lần đầu, hệ thống tự đảm bảo user có đúng 1 giỏ trạng thái `ACTIVE` (`partial unique index`).
  2. Thêm SKU (`POST /cart/items`), tăng/giảm số lượng (`PATCH /cart/items/:id`), xóa dòng (`DELETE /cart/items/:id`).
  3. Server kiểm tra sản phẩm & biến thể `ACTIVE` và `quantity <= inventory.quantity_available`.
- **Ngoại lệ & Lỗi**:
  - `409 CONFLICT` (`INSUFFICIENT_STOCK`): số lượng yêu cầu vượt tồn khả dụng (`TC-04`).
  - `400` / `422`: số lượng `<= 0` hoặc sản phẩm/SKU đã ngừng kinh doanh (`BR-07`).
  - `403/404`: thao tác trên `cart_item_id` của khách khác.
- **Quy tắc liên quan**: `FR-04`, `BR-07`, `BR-11`, `BR-30`.

### `UC-07` — Xem trước thanh toán (`Checkout Preview`)
- **Actor**: `CUSTOMER`.
- **Màn hình liên quan**: `SF-08`.
- **Tiền điều kiện**: Giỏ hàng đang có ít nhất 1 SKU hợp lệ.
- **Luồng chính**:
  1. Khách vào trang Checkout (`SF-08`), chọn địa chỉ nhận hàng và (tùy chọn) nhập mã `voucher_code`.
  2. Frontend gọi `POST /api/v1/checkout/preview` (không gửi tổng tiền quyết định từ client).
  3. Pricing Engine phía server đọc DB thực (không tạo khóa ghi, không giữ tồn, không tiêu quota):
     - Kiểm tra từng SKU `ACTIVE` & đủ `available`.
     - Chọn tối đa **1 ưu đãi trực tiếp** cho mỗi dòng (`PERCENTAGE` / `FLASH_SALE` / `BUY_X_GET_Y`) theo quy tắc ưu tiên `DEC-09` (`priority` nhỏ hơn → tiết kiệm lớn nhất → `promotion_id` nhỏ hơn).
     - Kiểm tra quota Flash Sale (`DEC-11`) và tồn khả dụng quà tặng (`DEC-12`). Nếu hết quà, bỏ `BUY_X_GET_Y` và trả cảnh báo rõ (`GIFT_OUT_OF_STOCK`).
     - Nếu có `voucher_code`: xác thực hiệu lực, `min_order_value` trên tiền hàng sau KM trực tiếp (`DEC-10`), `usage_limit`, `per_user_limit`, `max_discount`; phân bổ `voucher_discount` xuống từng dòng bằng **Largest Remainder** (`DEC-13`).
     - Cộng phí vận chuyển mặc định `30.000 VND`; kiểm tra tự động `FREE_SHIPPING` trên tiền hàng sau KM trực tiếp và voucher (`DEC-10`).
  4. Trả về bảng phân rã đầy đủ: `subtotal`, `direct_discount`, `voucher_discount`, `gifts[]`, `shipping_fee`, `shipping_discount`, `total_amount`, `warnings[]`, `pricing_snapshot_hash`.
- **Ngoại lệ & Lỗi**:
  - Voucher hết hạn / không đủ điều kiện / hết lượt (`TC-08`, `TC-09`) → trả mã lỗi cụ thể trong `voucher_status` để UI hiển thị lý do bằng tiếng Việt mà vẫn hiển thị phần tính tiền không voucher.
  - Có dòng hết tồn hoặc vượt quota Flash Sale → trả danh sách lỗi chi tiết từng SKU để khách điều chỉnh giỏ.
- **Hậu điều kiện**: **Chỉ đọc** — không thay đổi `inventory.quantity_reserved` hay `promotion_usages`.
- **Quy tắc liên quan**: `FR-04`, `FR-05`, `BR-20`–`BR-32`, `DEC-09`–`DEC-13`, `TC-08`–`TC-11`.

### `UC-08` — Đặt hàng COD (`Create Order`)
- **Actor**: `CUSTOMER`.
- **Màn hình liên quan**: `SF-08`, `SF-09`.
- **Tiền điều kiện**: Đã đăng nhập, giỏ hợp lệ, đã chọn địa chỉ thuộc user, có `Idempotency-Key` header.
- **Luồng chính**:
  1. Khách xác nhận đặt đơn COD (`POST /api/v1/orders` kèm `Idempotency-Key`, `address_id`, `voucher_code` tùy chọn, `expected_total` tùy chọn).
  2. Backend kiểm tra `idempotency_key` của user: nếu đã tạo đơn thành công trước đó với cùng key → trả lại đúng đơn cũ (`200/201` idempotent, không tạo đơn thứ 2).
  3. Mở **1 PostgreSQL Transaction** dùng duy nhất 1 `pg` client:
     - Đọc lại giỏ, địa chỉ (kiểm ownership) và tính lại toàn bộ giá/ưu đãi/quà tặng từ DB (`BR-32`).
     - Nếu `expected_total` khác `total_amount` mới tính → `ROLLBACK` và trả `409 CONFLICT` (`PRICE_CHANGED`) để khách xác nhận lại.
     - **Khóa dòng theo thứ tự cố định tăng dần**: `inventory` (gồm cả SKU mua & SKU quà theo `variant_id ASC`) → `promotions` (`promotion_id ASC`) → `promotion_products` → `vouchers`.
     - Kiểm tra lại `available >= required_qty` (cả hàng mua & quà), kiểm tra quota Flash Sale & lượt Voucher cuối.
     - Gọi `sp_create_order`: tăng `inventory.quantity_reserved`, ghi `stock_movements` (reserve), tạo `orders` (snapshot địa chỉ + tiền, status `PENDING`), tạo `order_items` (snapshot tên/SKU/màu/size/giá/`direct_discount`/`voucher_discount`/`is_gift`/`gift_reference_price`), tạo `payments` (`method = 'COD'`, `status = 'PENDING'`), tạo `promotion_usages` và tăng bộ đếm quota, ghi `order_status_history` (`NULL → PENDING`), dọn `cart_items` / đánh dấu giỏ đã chuyển đổi.
  4. `COMMIT` và chuyển sang màn hình đặt hàng thành công (`SF-09`) đọc dữ liệu đơn thật.
- **Ngoại lệ & Lỗi**:
  - `409 CONFLICT` (`INSUFFICIENT_STOCK` / `GIFT_OUT_OF_STOCK` / `VOUCHER_LIMIT_EXCEEDED` / `FLASH_SALE_QUOTA_EXCEEDED` / `PRICE_CHANGED`) → `ROLLBACK` 100%, không đổi tồn/giỏ/quota (`TC-04`, `TC-05`, `TC-10`, `TC-22`).
  - Lỗi hệ thống giữa chừng → `ROLLBACK` toàn phần (`TC-16`).
- **Hậu điều kiện**: Đơn `PENDING` được tạo, `quantity_reserved` tăng, `quantity_on_hand` chưa đổi, payment COD ở `PENDING`.
- **Quy tắc liên quan**: `FR-04`, `FR-06`, `BR-13`, `BR-22`, `BR-23`, `BR-30`–`BR-33`, `TC-04`, `TC-05`, `TC-10`, `TC-16`, `TC-22`.

### `UC-09` — Theo dõi đơn hàng & Tự hủy đơn trước khi đóng gói
- **Actor**: `CUSTOMER`.
- **Màn hình liên quan**: `SF-14`, `SF-15`.
- **Luồng chính**:
  1. Khách xem danh sách đơn của mình (`SF-14`, lọc theo trạng thái) và chi tiết đơn (`SF-15`) gồm dữ liệu snapshot & timeline `order_status_history`.
  2. Nếu đơn ở `PENDING` hoặc `CONFIRMED`, khách chọn hủy đơn và nhập lý do (`POST /api/v1/orders/:id/cancel`).
  3. Trong 1 Transaction, khóa `orders`, `inventory` (`variant_id ASC`), `promotions`/`promotion_products`/`vouchers`: gọi `sp_cancel_order` chuyển `→ CANCELLED`, giải phóng `quantity_reserved`, ghi `stock_movements`, đánh dấu `promotion_usages` là `RELEASED` & hoàn quota 1 lần, cập nhật `payments.status = 'CANCELLED'`, ghi `order_status_history`.
- **Ngoại lệ & Lỗi**:
  - `403/404`: đơn thuộc khách khác (`TC-15`).
  - `409 CONFLICT` (`ORDER_CANNOT_BE_CANCELLED`): đơn đã từ `PACKING` trở đi (`BR-35`).
  - Gọi hủy lặp khi đơn đã `CANCELLED` → idempotent / trả `409` mà **không giải phóng `reserved` hay quota lần 2** (`TC-20`).
- **Quy tắc liên quan**: `FR-06`, `BR-14`, `BR-29`, `BR-35`, `BR-38`, `TC-06`, `TC-20`.

### `UC-10` — Gửi yêu cầu Đổi/Trả hàng trong 7 ngày & Theo dõi hoàn tiền
- **Actor**: `CUSTOMER`.
- **Màn hình liên quan**: `SF-15`, `SF-16`.
- **Tiền điều kiện**: Đơn ở `DELIVERED` hoặc `COMPLETED`, `NOW() <= delivered_at + INTERVAL '7 days'`, sở hữu bởi khách.
- **Luồng chính**:
  1. Khách mở form đổi/trả (`SF-16`), chọn loại (`RETURN` hoàn tiền hoặc `EXCHANGE` đổi hàng + biến thể mong muốn), chọn từng `order_item_id`, số lượng trả và nhập lý do.
  2. Server mở transaction, khóa dòng `order_items` liên quan:
     - Gọi `fn_check_return_eligibility` kiểm mốc 7 ngày (`BR-40`).
     - Kiểm tổng số lượng đang xử lý + đã chấp nhận trên từng dòng không vượt số lượng đã mua (`BR-41`).
     - Kiểm tra điều kiện quà tặng `BUY_X_GET_Y` (`DEC-15`): cảnh báo rõ số quà cần gửi trả kèm hoặc số tiền sẽ khấu trừ nếu thiếu quà.
     - Nếu `EXCHANGE`: kiểm tra biến thể muốn đổi đang `ACTIVE` và cảnh báo nếu hết tồn.
  3. Tạo `returns` (`status = 'REQUESTED'`) và `return_items`; khách theo dõi tiến độ (`APPROVED`/`REJECTED`/`RECEIVED`/`INSPECTED`/`RESOLVED`) và chi tiết `refunds` / đơn thay thế liên kết trên `SF-16`.
- **Ngoại lệ & Lỗi**:
  - `422` / `409` (`RETURN_WINDOW_EXPIRED`): quá 7 ngày từ `delivered_at` (`TC-12`).
  - `409` (`RETURN_QUANTITY_EXCEEDED`): tổng SL yêu cầu vượt SL mua còn lại (`BR-41`).
  - `403/404`: đơn không thuộc khách.
- **Quy tắc liên quan**: `FR-07`, `BR-40`–`BR-42`, `DEC-14`–`DEC-17`, `TC-12`.

### `UC-11` — Tạo và chỉnh sửa đánh giá sản phẩm
- **Actor**: `CUSTOMER`.
- **Màn hình liên quan**: `SF-15`, `SF-17`, `SF-03`.
- **Tiền điều kiện**: Đơn đã `DELIVERED` hoặc `COMPLETED`, dòng `order_item` thuộc khách và là hàng mua (`is_gift = false`).
- **Luồng chính**:
  1. Khách chọn sản phẩm trong đơn đã nhận (`SF-17`), chọn điểm `1–5` sao và viết nội dung (`POST /api/v1/reviews`).
  2. Server kiểm `fn_check_review_eligibility` + trigger `trg_validate_review` + `UNIQUE(order_item_id)` → lưu `reviews` (`status = 'VISIBLE'`).
  3. Khách có thể chỉnh sửa đánh giá của chính mình (`PATCH /api/v1/reviews/:id`) khi đánh giá chưa bị `ADMIN` khóa/ẩn vi phạm.
- **Ngoại lệ & Lỗi**:
  - `403` / `422` (`REVIEW_NOT_ELIGIBLE`): chưa mua hoặc đơn chưa `DELIVERED`/`COMPLETED` (`TC-14`).
  - `409` (`REVIEW_ALREADY_EXISTS`): `order_item_id` đã có đánh giá (`BR-51`).
  - `400`: điểm ngoài `1..5` (`BR-50`).
  - `403`: sửa đánh giá của người khác (`BR-52`, `TC-15`).
- **Quy tắc liên quan**: `FR-07`, `BR-49`–`BR-52`, `TC-14`.

---

## 4. Nhóm 3 — Quản trị viên (`ADMIN`)

### `UC-12` — Quản lý Danh mục, Thương hiệu, Màu sắc & Kích cỡ
- **Actor**: `ADMIN`.
- **Màn hình liên quan**: `AD-03`, `AD-04`, `AD-05`.
- **Luồng chính**: CRUD 9 danh mục gốc (hỗ trợ `parent_id`), thương hiệu, màu sắc (`name`, `hex_code`), kích cỡ (`size_type`: `CLOTHING`/`SHOE`/`ONE_SIZE`, `size_code`). Không xóa vật lý nếu đã có sản phẩm/biến thể liên kết — dùng ẩn/ngưng hoạt động (`BR-08`).
- **Ngoại lệ & Lỗi**: `409` trùng `slug` hoặc `(size_type, size_code)` hoặc đang được tham chiếu (`ON DELETE RESTRICT`); `403` nếu vai trò khác gọi.

### `UC-13` — Quản lý Sản phẩm, Biến thể SKU & Hình ảnh
- **Actor**: `ADMIN`.
- **Màn hình liên quan**: `AD-02`, `AD-05`.
- **Luồng chính**:
  1. Tạo/sửa sản phẩm (`category_id`, `brand_id`, `name`, `slug`, `description`, `gender`, `status`).
  2. Tạo/sửa biến thể (`color_id`, `size_id`, `sku`, `selling_price >= 0`, `status`): khi tạo biến thể mới, **trong cùng transaction tự động tạo bản ghi `inventory` 1–1** (`on_hand = 0`, `reserved = 0`, `average_cost = 0`, `low_stock_threshold = 5`).
  3. Upload/sắp xếp/xóa ảnh sản phẩm hoặc ảnh gắn biến thể qua `StorageAdapter` (kiểm MIME thực `jpeg/png/webp`, `<= 5 MB`, đổi tên UUID).
  4. Ẩn/hiện sản phẩm hoặc biến thể (chặn xóa vật lý khi đã có tồn/nhập/xuất/đơn/KM).
- **Ngoại lệ & Lỗi**: `409` trùng `sku`, trùng `slug`, trùng `(product_id, color_id, size_id)` (`TC-02`); `400/415` file sai MIME hoặc > 5 MB; `409` khi xóa vật lý dữ liệu có giao dịch.
- **Quy tắc liên quan**: `FR-02`, `BR-01`–`BR-10`, `DEC-21`, `TC-02`.

### `UC-14` — Quản lý Khách hàng, Nhân viên, Phân quyền & Khóa tài khoản
- **Actor**: `ADMIN`.
- **Màn hình liên quan**: `AD-15`, `AD-16`.
- **Luồng chính**:
  1. Xem danh sách khách hàng (`AD-15`) và chi tiết lịch sử mua hàng.
  2. Tạo tài khoản nhân viên (`AD-16`), gán/gỡ các vai trò trong 5 vai trò RBAC (`user_roles`).
  3. Khóa/mở khóa tài khoản (`status = 'LOCKED' | 'ACTIVE'`): khi khóa hoặc thay đổi vai trò, **tăng `token_version = token_version + 1`** để thu hồi ngay mọi JWT cũ (`DEC-20`).
- **Ngoại lệ & Lỗi**: Chặn `ADMIN` tự khóa chính mình hoặc gỡ vai trò `ADMIN` cuối cùng của hệ thống (`409`); `403` với mọi vai trò không phải `ADMIN`.
- **Quy tắc liên quan**: `FR-01`, `DEC-06`, `DEC-20`, `TC-15`.

### `UC-15` — Kiểm duyệt Đánh giá sản phẩm
- **Actor**: `ADMIN`.
- **Màn hình liên quan**: `AD-02` / mục Quản lý đánh giá.
- **Luồng chính**: Lọc danh sách đánh giá, ẩn đánh giá vi phạm (`status = 'HIDDEN'`, ghi lý do) hoặc khôi phục (`VISIBLE`); không xóa vật lý để giữ kiểm toán (`BR-53`).
- **Ngoại lệ & Lỗi**: `403` nếu vai trò khác `ADMIN`.

### `UC-16` — Xem Dashboard KPI & Toàn bộ 7 nhóm Báo cáo tổng hợp
- **Actor**: `ADMIN` (và nhân viên chỉ xem nhóm báo cáo thuộc phạm vi quyền trong `ACCESS_MATRIX.md`).
- **Màn hình liên quan**: `AD-01`, `AD-17`.
- **Luồng chính**:
  1. Lọc khoảng thời gian theo ngày/tháng/năm chuẩn múi giờ `Asia/Ho_Chi_Minh`.
  2. Backend truy vấn các View báo cáo (`vw_daily_revenue`, `vw_monthly_revenue`, `vw_monthly_profit`, `vw_best_selling_products`, `vw_inventory_summary`, `vw_low_stock`, `vw_customer_statistics`, `vw_promotion_performance`, thống kê trạng thái đơn) với quy tắc `DEC-19` (chỉ tính đơn `DELIVERED`/`COMPLETED` + COD `COLLECTED`, tách ship, trừ hoàn tiền theo ngày hoàn, COGS tính cả quà & chỉ đảo hàng restock, trừ `exchange_credit`).
- **Ngoại lệ & Lỗi**: `400` khoảng ngày không hợp lệ (`from > to`); `403` nếu nhân viên truy cập báo cáo ngoài phạm vi.
- **Quy tắc liên quan**: `FR-08`, `DEC-19`, `TC-17`, `TC-18`.

---

## 5. Nhóm 4 — Nhân viên Kho (`WAREHOUSE_STAFF`)

### `UC-17` — Quản lý Nhà cung cấp
- **Actor**: `WAREHOUSE_STAFF`, `ADMIN`.
- **Màn hình liên quan**: `AD-10`.
- **Luồng chính**: CRUD nhà cung cấp (`name`, `phone`, `email`, `address`, `status`); ngưng hoạt động (soft deactivate) nếu đã có phiếu nhập kho liên kết.

### `UC-18` — Lập và Chốt phiếu Nhập kho (`Stock Receipt`)
- **Actor**: `WAREHOUSE_STAFF`, `ADMIN`.
- **Màn hình liên quan**: `AD-07`.
- **Luồng chính**:
  1. Tạo phiếu nhập nháp (`DRAFT`) chọn nhà cung cấp và danh sách dòng `(variant_id, quantity > 0, unit_cost >= 0)`. Có thể sửa/hủy khi còn ở `DRAFT`.
  2. Chốt phiếu (`POST /api/v1/stock-receipts/:id/post`): trong 1 Transaction, khóa `stock_receipts` (kiểm `status = 'DRAFT'`), khóa các dòng `inventory` theo `variant_id ASC`, gọi `sp_receive_stock`:
     - Tính giá vốn mới bằng `fn_calculate_average_cost`: `(old_on_hand * old_avg + qty * unit_cost) / (old_on_hand + qty)` (`NUMERIC(15,4)`).
     - Tăng `inventory.quantity_on_hand += qty`, cập nhật `average_cost`.
     - Ghi `stock_movements` (tham chiếu `receipt_id`, `actor_id`, `unit_cost`).
     - Chuyển phiếu sang `POSTED`, ghi `posted_at`.
- **Ngoại lệ & Lỗi**:
  - `409 CONFLICT` (`RECEIPT_ALREADY_POSTED`): chốt lặp hoặc cố sửa/xóa phiếu đã `POSTED` (`BR-18`).
  - Lỗi 1 dòng bất kỳ (vd `variant_id` không tồn tại) → `ROLLBACK` toàn phiếu (`BR-19`).
- **Quy tắc liên quan**: `FR-03`, `BR-17`–`BR-19`, `TC-03`.

### `UC-19` — Lập và Chốt phiếu Xuất kho (`Stock Issue`: Theo đơn hàng & Ngoài đơn)
- **Actor**: `WAREHOUSE_STAFF`, `ADMIN`.
- **Màn hình liên quan**: `AD-08`, `AD-11`.
- **Luồng chính — Nhánh A (Xuất kho theo đơn hàng đang ở `PACKING`)**:
  1. Đơn hàng đang ở `PACKING` và chưa có phiếu xuất `POSTED`.
  2. `WAREHOUSE_STAFF` thực hiện chốt xuất kho cho đơn hàng: khóa `orders` + `inventory` (`variant_id ASC`), gọi `sp_issue_stock` (chế độ `ORDER_FULFILLMENT`):
     - Kiểm tra `quantity_reserved >= qty` và `quantity_on_hand >= qty` cho cả hàng bán và quà tặng (`is_gift = true`).
     - Giảm đồng thời `quantity_on_hand -= qty` và `quantity_reserved -= qty` (**không trừ 2 lần** `TC-07`).
     - Lưu **snapshot `order_items.unit_cost = inventory.average_cost`** tại thời điểm xuất (`BR-15`).
     - Tạo/chốt `stock_issues` (`order_id`, `POSTED`) & `stock_issue_items`, ghi `stock_movements`.
- **Luồng chính — Nhánh B (Xuất kho ngoài đơn — hư hỏng, mẫu chụp ảnh, trả NCC)**:
  1. Tạo phiếu xuất `DRAFT` (không gắn `order_id`, bắt buộc ghi lý do) → Chốt `POSTED`:
  2. Chỉ cho phép xuất từ tồn khả dụng (`quantity_available >= qty`), giảm `quantity_on_hand -= qty`, **giữ nguyên `quantity_reserved`**, ghi `stock_movements`.
- **Ngoại lệ & Lỗi**:
  - `409` (`ORDER_ALREADY_ISSUED` / `ISSUE_ALREADY_POSTED`): chống xuất lặp 2 lần (`TC-07`, `TC-19`).
  - `409` (`INSUFFICIENT_AVAILABLE_STOCK`): xuất ngoài đơn vượt `available` (không xâm phạm hàng đang giữ cho khách).
- **Quy tắc liên quan**: `FR-03`, `BR-11`, `BR-15`, `BR-17`, `BR-18`, `TC-07`, `TC-17`, `TC-19`.

### `UC-20` — Kiểm kê, Điều chỉnh tồn kho & Cảnh báo tồn thấp
- **Actor**: `WAREHOUSE_STAFF`, `ADMIN`.
- **Màn hình liên quan**: `AD-06`, `AD-09`.
- **Luồng chính**:
  1. Xem bảng tồn `on_hand`/`reserved`/`available`/`average_cost`, chỉnh `low_stock_threshold` từng SKU, xem danh sách cảnh báo tồn thấp (`vw_low_stock`) và lịch sử `stock_movements`.
  2. Tạo phiếu kiểm kê (`DRAFT`): hệ thống chụp `expected_qty = inventory.quantity_on_hand` lúc mở phiếu; nhân viên nhập `counted_qty` thực đếm và lý do chênh lệch.
  3. Duyệt & chốt điều chỉnh (`POST /stock-checks/:id/approve`): khóa `inventory` (`variant_id ASC`), kiểm tra **chống stale count** (`inventory.quantity_on_hand === expected_qty` hoặc báo lỗi nếu phát sinh giao dịch mới kể từ lúc mở phiếu), kiểm tra cứng `counted_qty >= inventory.quantity_reserved`, gọi `sp_adjust_inventory` cập nhật `on_hand = counted_qty`, ghi `stock_movements` (tham chiếu `check_id`, lý do, người duyệt).
- **Ngoại lệ & Lỗi**:
  - `409` (`STALE_STOCK_COUNT`): tồn kho đã thay đổi từ lúc đếm.
  - `409` (`ADJUSTMENT_BELOW_RESERVED`): số thực đếm nhỏ hơn `quantity_reserved` (`BR-18`).
- **Quy tắc liên quan**: `FR-03`, `BR-11`, `BR-12`, `BR-17`, `BR-18`.

### `UC-21` — Nhận & Kiểm tra hàng trả (`RETURN`/`EXCHANGE`) và hàng hoàn giao thất bại
- **Actor**: `WAREHOUSE_STAFF`, `ADMIN`.
- **Màn hình liên quan**: `AD-12`, `AD-11`.
- **Luồng chính — Hàng đổi/trả (`returns`)**:
  1. Khi phiếu đổi trả ở `APPROVED`, kho xác nhận đã nhận hàng (`RECEIVED`).
  2. Kho kiểm tra chất lượng từng dòng (`INSPECTED`), phân loại theo `DEC-16`:
     - `GOOD`: đặt `accepted_qty`, `restock_qty = accepted_qty` → trong transaction gọi `sp_process_return` nhập lại `inventory.quantity_on_hand += restock_qty` theo **đúng `order_items.unit_cost` gốc lúc xuất**, tính lại `average_cost` bình quân, ghi `stock_movements` (tham chiếu `return_id`).
     - `DEFECTIVE_STORE`: `accepted_qty > 0`, **`restock_qty = 0`** (không tăng tồn bán được, ghi nhận hàng hỏng để `ORDER_STAFF` vẫn hoàn tiền).
     - `DAMAGED_BY_CUSTOMER`: `accepted_qty = 0`, `restock_qty = 0` (không tăng tồn, không hoàn tiền).
- **Luồng chính — Hàng hoàn do Giao thất bại (`DELIVERY_FAILED`)**:
  1. Khi đơn ở `DELIVERY_FAILED`, `WAREHOUSE_STAFF` xác nhận nhận & đối soát hàng hoàn về (`POST /admin/orders/:id/reconcile-return`): nhập lại số lượng hàng còn nguyên vẹn (`restock_qty`) theo `unit_cost` gốc, ghi `stock_movements` (`order_id`), cập nhật `orders.return_reconciled_at = NOW()`.
  2. Chỉ sau bước này `ORDER_STAFF` mới được hủy đơn `DELIVERY_FAILED → CANCELLED` (`DEC-18`).
- **Ngoại lệ & Lỗi**: `409` sai trạng thái hoặc nhập lại lặp; `403` nếu `ORDER_STAFF` tự thao tác kho.
- **Quy tắc liên quan**: `FR-03`, `FR-07`, `BR-16`, `BR-43`–`BR-45`, `DEC-16`, `DEC-18`, `TC-13`.

---

## 6. Nhóm 5 — Nhân viên Đơn hàng (`ORDER_STAFF`)

### `UC-22` — Điều phối vòng đời đơn hàng & Giao hàng mô phỏng
- **Actor**: `ORDER_STAFF`, `ADMIN`.
- **Màn hình liên quan**: `AD-11`.
- **Luồng chính**:
  1. Xác nhận đơn (`PENDING → CONFIRMED`).
  2. Chuyển đóng gói (`CONFIRMED → PACKING`) — từ mốc này khách không còn tự hủy được (`BR-35`).
  3. Sau khi `WAREHOUSE_STAFF` đã chốt phiếu xuất kho cho đơn (`stock_issues.status = 'POSTED'`), chuyển sang Đang giao (`PACKING → SHIPPING`, tăng `delivery_attempt_count += 1`).
  4. Mô phỏng kết quả giao:
     - Thành công: `SHIPPING → DELIVERED` (ghi `delivered_at` — mốc bắt đầu tính 7 ngày đổi trả).
     - Thất bại: `SHIPPING → DELIVERY_FAILED` (ghi lý do, **không cộng tồn kho**). Nếu `delivery_attempt_count < 3`, có thể giao lại (`DELIVERY_FAILED → SHIPPING`).
- **Ngoại lệ & Lỗi**:
  - `409` (`STOCK_NOT_ISSUED`): cố chuyển `PACKING → SHIPPING` khi kho chưa chốt phiếu xuất.
  - `409` (`MAX_DELIVERY_ATTEMPTS_EXCEEDED`): đã quá 3 lần giao (`DEC-18`).
  - `409` (`INVALID_STATUS_TRANSITION`): nhảy cóc trạng thái (bị chặn bởi cả Service và `trg_validate_order_transition`).
- **Quy tắc liên quan**: `FR-06`, `BR-34`, `BR-37`, `BR-38`, `DEC-18`.

### `UC-23` — Xác nhận thu tiền COD & Hoàn thành đơn
- **Actor**: `ORDER_STAFF`, `ADMIN`.
- **Màn hình liên quan**: `AD-11`.
- **Tiền điều kiện**: Đơn ở trạng thái `DELIVERED`, bản ghi `payments` đang ở `PENDING`.
- **Luồng chính**:
  1. Gọi `sp_confirm_delivery` (hoặc endpoint xác nhận COD) trong 1 Transaction: khóa `orders` & `payments`.
  2. Cập nhật `payments.status = 'COLLECTED'`, `collected_at = NOW()`, `confirmed_by = actor_id`.
  3. Chuyển `orders.status` từ `DELIVERED → COMPLETED`, ghi `order_status_history`.
- **Ngoại lệ & Lỗi**: Gọi lặp khi COD đã `COLLECTED` → idempotent / từ chối nhẹ mà không ghi đè `collected_at` hay ghi trùng lịch sử; chặn thu COD khi đơn chưa `DELIVERED`.
- **Quy tắc liên quan**: `FR-06`, `BR-39`, `DEC-19`.

### `UC-24` — Hủy đơn theo nghiệp vụ nhân viên
- **Actor**: `ORDER_STAFF`, `ADMIN`.
- **Màn hình liên quan**: `AD-11`.
- **Luồng chính**:
  1. **Nhánh hủy trước xuất** (`PENDING`/`CONFIRMED`/`PACKING` khi chưa có phiếu xuất `POSTED`): bắt buộc nhập lý do; gọi `sp_cancel_order` giải phóng `reserved`, giải phóng lượt KM 1 lần, hủy payment COD.
  2. **Nhánh hủy sau giao thất bại** (`DELIVERY_FAILED`): kiểm tra bắt buộc `orders.return_reconciled_at IS NOT NULL` (kho đã nhận & kiểm tra hàng hoàn ở `UC-21`), sau đó chuyển `→ CANCELLED`, giải phóng lượt KM 1 lần (`DEC-18`), hủy payment COD.
- **Ngoại lệ & Lỗi**:
  - `409` (`ORDER_ALREADY_ISSUED`): đơn ở `PACKING` nhưng kho đã xuất → không cho hủy theo nhánh trước xuất.
  - `409` (`RETURN_NOT_RECONCILED`): cố hủy `DELIVERY_FAILED` khi kho chưa xác nhận nhận & đối soát hàng hoàn (`BR-16`, `DEC-18`).
  - `400`: thiếu lý do hủy.

### `UC-25` — Duyệt đổi trả, Hoàn tiền mô phỏng & Tạo đơn thay thế (`EXCHANGE`)
- **Actor**: `ORDER_STAFF`, `ADMIN`.
- **Màn hình liên quan**: `AD-12`.
- **Luồng chính**:
  1. Xem yêu cầu `REQUESTED`: chọn `APPROVED` (xác nhận cờ `is_store_fault` nếu là lỗi cửa hàng) hoặc `REJECTED` (bắt buộc nhập lý do).
  2. Sau khi `WAREHOUSE_STAFF` hoàn tất `RECEIVED → INSPECTED` (`UC-21`):
     - **Với `RETURN` (Hoàn tiền)**: gọi `fn_calculate_refund` tính `merchandise_refund_amount` (theo `line_total` đã phân bổ voucher, trừ khấu trừ quà nếu thiếu theo `DEC-15`) + `shipping_refund_amount` (chỉ khi trả toàn đơn lỗi cửa hàng theo `DEC-14`), gọi `sp_process_refund` tạo `refunds` (`status = 'COMPLETED'`, kiểm tổng hoàn `<= payments.amount`, idempotent) và chuyển `returns.status = 'RESOLVED'`.
     - **Với `EXCHANGE` (Đổi hàng)**: tạo đơn thay thế liên kết (`orders.replacement_for_order_id = original_order_id`, `exchange_credit_amount = credit_amount`) trong 1 transaction: khóa SKU mới & giữ `reserved`, tính chênh lệch COD hoặc tạo `refunds` hoàn dư theo `DEC-17`, chuyển `returns.status = 'RESOLVED'`.
- **Ngoại lệ & Lỗi**:
  - `409` (`REFUND_EXCEEDS_PAID_AMOUNT` / `ALREADY_REFUNDED`): hoàn vượt COD đã thu hoặc gọi hoàn tiền lần 2 (`TC-21`).
  - `409` (`INSUFFICIENT_STOCK`): SKU muốn đổi mới hết tồn khả dụng (`BR-48`).
- **Quy tắc liên quan**: `FR-07`, `BR-42`–`BR-48`, `DEC-14`–`DEC-17`, `TC-13`, `TC-18`, `TC-21`.

### `UC-26` — Xem báo cáo trạng thái đơn hàng
- **Actor**: `ORDER_STAFF`, `ADMIN`.
- **Màn hình liên quan**: `AD-17` (tab Trạng thái đơn hàng).
- **Luồng chính**: Xem số lượng đơn hàng theo từng trạng thái trong khoảng thời gian chọn (múi giờ `Asia/Ho_Chi_Minh`). Không thấy giá vốn hay lợi nhuận gộp.

---

## 7. Nhóm 6 — Nhân viên Khuyến mãi (`PROMOTION_STAFF`)

### `UC-27` — Quản lý 5 loại Khuyến mãi & Voucher
- **Actor**: `PROMOTION_STAFF`, `ADMIN`.
- **Màn hình liên quan**: `AD-13`, `AD-14`.
- **Luồng chính**:
  1. Tạo/chỉnh sửa cấu hình cho 5 loại: `PERCENTAGE`, `FLASH_SALE`, `BUY_X_GET_Y`, `VOUCHER`, `FREE_SHIPPING`.
  2. Chọn phạm vi SKU (`promotion_products`, gồm `quantity_limit` cho Flash Sale), cấu hình quà (`promotion_gifts`: `buy_variant_id`, `buy_qty`, `gift_variant_id`, `gift_qty`), mã `vouchers` (`code` chuẩn hóa uppercase `UNIQUE`), thiết lập `start_at < end_at`, `min_order_value`, `max_discount`, `usage_limit`, `per_user_limit`, `priority`.
  3. Kích hoạt / tạm dừng (`ACTIVE`/`PAUSED`/`ENDED`). Không cho xóa vật lý hoặc sửa làm sai lệch lịch sử đơn khi chương trình đã phát sinh `promotion_usages` (`BR-29`).
- **Ngoại lệ & Lỗi**: `400` (`start_at >= end_at`, phần trăm ngoài `(0, 100]`, thiếu quà cho `BUY_X_GET_Y`); `409` trùng mã voucher hoặc cố xóa chương trình đã có usage; `403` nếu vai trò khác gọi.

### `UC-28` — Xem thống kê lượt dùng & Báo cáo hiệu quả khuyến mãi
- **Actor**: `PROMOTION_STAFF`, `ADMIN`.
- **Màn hình liên quan**: `AD-13`, `AD-14`, `AD-17` (tab Khuyến mãi).
- **Luồng chính**: Truy vấn `vw_promotion_performance` hiển thị lượt dùng hợp lệ, tổng số tiền giảm, số đơn liên quan và doanh thu liên quan (chỉ báo cáo số liệu mô tả, **không suy diễn nhân quả** theo SRS §5.3). Không thấy giá vốn hay lợi nhuận gộp.


---

## Phụ lục v1.1.0 — Use Cases Mở rộng (`UC-43..UC-48`, `2026-12-13`)

- **UC-43 (Customer — Xem hạng thành viên & tiến độ thăng hạng)**: Khách đăng nhập xem hạng hiện tại (`MEMBER`/`SILVER`/`GOLD`/`DIAMOND`), chi tiêu COD ròng (`fn_membership_spending`), hạn mức `30/40/50/60` SKU, `30/40/50/70M` VND, `5` đơn `PENDING`, thanh tiến độ và lịch sử thay đổi hạng (`membership_history`).
- **UC-44 (Admin — Quản lý chính sách hạng & tra cứu khách theo hạng)**: Admin xem/sửa `minimum_spend`, `cart_sku_limit`, `order_value_limit` qua `fn_update_membership_policy` (tự động đồng bộ lại hạng toàn bộ khách bị ảnh hưởng), lọc/tìm kiếm khách theo hạng và xem lịch sử hạng.
- **UC-45 (Customer — Kiểm soát Strict Cart SKU Limit)**: Khi giỏ đạt trần `cart_sku_limit`, mọi thao tác thêm SKU mới, thêm cùng SKU hoặc tăng số lượng bị chặn ở cả UI, Backend và PostgreSQL trigger (`409 CART_SKU_LIMIT_REACHED`); giảm số lượng/xóa SKU luôn được phép; nếu giảm hạng khiến giỏ vượt trần, giữ nguyên giỏ và yêu cầu khách điều chỉnh trước khi đặt hàng.
- **UC-46 (Customer & Order Staff — Kiểm soát Hạn mức Giá trị Đơn hàng)**: Kiểm tra `orders.total_amount <= order_value_limit` tại checkout preview, tạo đơn và đơn thay thế đổi hàng (sau tín dụng đổi hàng + phí ship), cưỡng chế cả `INSERT` và `UPDATE` qua `trg_order_value_limit` (`409 ORDER_VALUE_LIMIT_EXCEEDED`).
- **UC-47 (Customer & Order Staff — Kiểm soát Tối đa 5 Đơn `PENDING`)**: Hiển thị bộ đếm `X/5` trên checkout & danh sách đơn; chặn đơn thứ 6 (kể cả concurrent checkout hay đơn thay thế đổi hàng) bằng `users FOR UPDATE` + `idx_orders_user_pending` + `trg_order_pending_limit`, đảm bảo rollback 100% tồn kho/quota/voucher khi bị từ chối và replay idempotent an toàn.
- **UC-48 (Admin & Order Staff — Báo cáo Hạng thành viên & Hàng đợi `PENDING`)**: Theo dõi `vw_membership_tier_summary`, `vw_pending_orders_summary` và `vw_customer_statistics` (lọc `?tier=`) trên Dashboard & Trung tâm Báo cáo 9 tab.

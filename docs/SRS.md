# LUCID — SRS v1.0 (chuyển từ tài liệu Word đã cung cấp)

Nội dung chữ và bảng được giữ theo thứ tự tài liệu gốc. Bản này không thay thế các quyết định nghiệp vụ cần phê duyệt.

> **Ghi chú đồng bộ `v1.3.0` (`2026-12-28`)**: Schema thực tế đã mở rộng lên **52 bảng** (**36 migrations `001–014`, `020–041`**, gồm 49 bảng đến `v1.1.3` + `#50 data_lifecycle_audit` [`037`] + `#51 recycle_bin` [`039`] + `#52 refresh_sessions` [`041`], **52/52 bảng bật RLS**); xem chi tiết tại [ERD.md](ERD.md), [DATA_DICTIONARY.md](DATA_DICTIONARY.md), [NORMALIZATION.md](NORMALIZATION.md), [ACCESS_MATRIX.md](ACCESS_MATRIX.md) và [DECISIONS.md](DECISIONS.md) (`DEC-37..DEC-41`). Theo quyết định chủ dự án: `LUCID-01` (provenance/giấy phép) là **`REMOVED REQUIREMENT`** (tùy chọn, không xóa bảng); `LUCID-02` (mục tiêu 5.000+ bản ghi) là **`OWNER MANAGED`**; `LUCID-03` (cây danh mục mở rộng, không giới hạn 9 danh mục) là **`ACCEPTED CHANGE`**.

L U C I D

LUXURY  /  MINIMALISM

## TÀI LIỆU MÔ TẢ TOÀN BỘ DỰ ÁN

Đặc tả yêu cầu hệ thống (SRS) và định hướng thiết kế kỹ thuật

XÂY DỰNG WEBSITE THƯƠNG MẠI ĐIỆN TỬ TÍCH HỢP QUẢN LÝ KHO, KHUYẾN MÃI VÀ XỬ LÝ ĐƠN HÀNG SỬ DỤNG POSTGRESQL VÀ NODE.JS

| Thông tin | Nội dung |
| --- | --- |
| Môn học | Cơ sở dữ liệu |
| Hình thức | Đồ án cá nhân |
| Phiên bản | 1.0 – cơ sở thiết kế, chưa triển khai |
| Ngày lập | 02/12/2026 |
| Công nghệ chính | PostgreSQL · Node.js · React · Tailwind CSS |

Tài liệu tổng hợp hai lần khảo sát và bản đặc tả đã trao đổi. Dùng làm tài liệu tham chiếu khi thiết kế ERD, triển khai, kiểm thử và viết báo cáo đồ án.

LUCID  /  ĐẶC TẢ HỆ THỐNG  /  01

## Tổng quan và phạm vi

### 1.1. Bối cảnh và mục tiêu

LUCID là website thương mại điện tử thời trang dành cho nam và nữ, theo mô hình một cửa hàng trực tuyến bán sản phẩm của LUCID và nhiều thương hiệu khác. Hệ thống kết nối hoạt động mua sắm với quản lý hàng hóa, khuyến mãi, đơn hàng và báo cáo kinh doanh.

Mục tiêu trọng tâm của đồ án là thiết kế cơ sở dữ liệu quan hệ chuẩn hóa đến 3NF cho các quan hệ nghiệp vụ, đảm bảo toàn vẹn dữ liệu, xử lý đồng thời và khai thác SQL nâng cao. Sản phẩm hướng tới mô phỏng thực tế và triển khai online, phù hợp với người mới lập trình.

### 1.2. Phạm vi đã xác nhận

| Trong phạm vi | Ngoài phạm vi |
| --- | --- |
| Một cửa hàng, một kho; nhiều thương hiệu | Marketplace, nhiều người bán, nhiều kho/chi nhánh |
| 9 danh mục: áo thun, áo sơ mi, áo khoác, quần dài, quần short, phụ kiện, váy và đầm, giày dép, túi xách | Điều chuyển liên kho, kế toán doanh nghiệp |
| Khách bắt buộc đăng nhập để đặt hàng; COD; phí ship 30.000 đ/đơn | Thanh toán điện tử, tích hợp ngân hàng |
| Giao hàng mô phỏng; đổi trả 7 ngày; đánh giá sau khi nhận hàng | Tích hợp hãng vận chuyển thật, cấp độ thành viên |
| Giao diện responsive, phong cách Luxury & Minimalism, tham khảo Gucci | Sao chép nhận diện, nội dung hoặc tài sản của Gucci |

### 1.3. Mục lục tài liệu

| Phần | Trang |
| --- | --- |
| Tổng quan và phạm vi | 2 |
| Người dùng và yêu cầu chức năng | 3 |
| Quy tắc sản phẩm và kho | 4 |
| Quy tắc khuyến mãi và đơn hàng | 5 |
| Đổi trả, đánh giá và báo cáo | 6 |
| Cơ sở dữ liệu – danh mục bảng (1/2) | 7 |
| Cơ sở dữ liệu – danh mục bảng (2/2) | 8 |
| Mô hình dữ liệu và PostgreSQL nâng cao | 9 |
| Kiến trúc, API và bảo mật | 10 |
| Giao diện và kế hoạch triển khai | 11 |
| Kiểm thử và tiêu chí nghiệm thu | 12 |

LUCID  /  ĐẶC TẢ HỆ THỐNG  /  02

## Người dùng và chức năng

### 2.1. Tác nhân và phân quyền (RBAC)

| Vai trò | Quyền và trách nhiệm |
| --- | --- |
| CUSTOMER | Đăng ký, đăng nhập, quản lý hồ sơ/địa chỉ, mua hàng, theo dõi và hủy đơn hợp lệ, yêu cầu đổi trả, đánh giá. |
| ADMIN | Toàn quyền quản trị nghiệp vụ; quản lý sản phẩm, tài khoản nhân viên, phân quyền và báo cáo tổng hợp. |
| WAREHOUSE_STAFF | Nhà cung cấp, nhập/xuất, kiểm kê, kiểm tra hàng trả, báo cáo kho. |
| ORDER_STAFF | Xác nhận, đóng gói, giao hàng mô phỏng, hủy đơn, xử lý đổi trả và xác nhận COD/hoàn tiền. |
| PROMOTION_STAFF | Tạo, chỉnh sửa, kích hoạt hoặc dừng chương trình; xem báo cáo khuyến mãi. |

Khách chưa đăng nhập được xem và tìm kiếm sản phẩm; khách chỉ truy cập dữ liệu cá nhân của mình. Backend phải kiểm tra vai trò và quyền sở hữu dữ liệu trên mọi API có bảo vệ.

### 2.2. Tám phân hệ yêu cầu chức năng

| Mã / phân hệ | Chức năng cần triển khai |
| --- | --- |
| FR-01 · Tài khoản | Đăng ký, đăng nhập, đăng xuất, đổi mật khẩu, hồ sơ, địa chỉ, tài khoản nhân viên, phân quyền, khóa/mở khóa. |
| FR-02 · Sản phẩm | CRUD danh mục, thương hiệu, sản phẩm, màu, size, SKU, hình ảnh, giá biến thể; tìm kiếm, lọc, sắp xếp, ẩn/hiện. |
| FR-03 · Kho | Nhà cung cấp, phiếu nhập/xuất, tồn SKU, giá vốn, ngưỡng cảnh báo, kiểm kê, điều chỉnh, lịch sử. |
| FR-04 · Mua sắm | Giỏ hàng, cập nhật số lượng, xóa, yêu thích, kiểm tra tồn, voucher, phí ship, checkout COD. |
| FR-05 · Khuyến mãi | Giảm %, Flash Sale, mua X tặng Y, voucher, freeship; phạm vi, điều kiện, thời hạn, giới hạn, thống kê. |
| FR-06 · Đơn hàng | Tiếp nhận, xác nhận, đóng gói, xuất kho, giao hàng, COD, hủy, lịch sử trạng thái và theo dõi cá nhân. |
| FR-07 · Đổi trả/đánh giá | Yêu cầu, duyệt/từ chối, nhận và kiểm tra hàng, nhập lại kho, hoàn tiền, đổi hàng, đánh giá và kiểm duyệt. |
| FR-08 · Báo cáo | Doanh thu, lợi nhuận gộp, bán chạy, tồn kho, khách hàng, hiệu quả khuyến mãi, trạng thái đơn. |

LUCID  /  ĐẶC TẢ HỆ THỐNG  /  03

## Quy tắc sản phẩm và kho

### 3.1. Sản phẩm (BR-01–09)

Mỗi sản phẩm thuộc một thương hiệu và một danh mục chính, có nhiều hình ảnh và ít nhất một biến thể. Mỗi biến thể có SKU duy nhất, giá bán riêng, màu và size phù hợp; size có thể là S–XL, 36–45 hoặc One Size. Giá bán và giá vốn không âm. Chỉ sản phẩm và biến thể đang hoạt động được đặt mua; không xóa vật lý dữ liệu đã phát sinh giao dịch.

### 3.2. Tồn kho (BR-10–19)

Quản lý tồn theo SKU, với tồn thực tế (on_hand), tồn đang giữ (reserved) và tồn khả dụng (available = on_hand − reserved). Ràng buộc 0 ≤ reserved ≤ on_hand. Mỗi SKU có ngưỡng cảnh báo riêng; mặc định đề xuất 5.

| Sự kiện | Thực tế | Giữ | Khả dụng |
| --- | --- | --- | --- |
| Ban đầu | 100 | 0 | 100 |
| Khách đặt 10 | 100 | 10 | 90 |
| Xuất kho 10 | 90 | 0 | 90 |
| Nhận lại 2 hàng đạt | 92 | 0 | 92 |

Đặt đơn: khóa dòng tồn và giữ hàng ngay. Hủy trước xuất: giải phóng hàng giữ. Xuất kho: giảm tồn thực tế và tồn giữ cùng lúc, không trừ hai lần. Giao thất bại: chỉ cộng lại tồn sau khi nhận và kiểm tra hàng. Mọi biến động phải có lịch sử, tham chiếu chứng từ, người thực hiện và thời gian.

Phiếu nhập/xuất đã hoàn tất không được sửa/xóa tùy tiện. Kiểm kê ghi số thực đếm và chênh lệch, yêu cầu lý do, người duyệt; không điều chỉnh khiến tồn thực tế nhỏ hơn tồn đang giữ. Chỉ hàng trả đạt yêu cầu mới trở lại tồn bán được.

### 3.3. Giá vốn bình quân gia quyền di động

Giá vốn mới = (Tồn thực tế cũ × Giá vốn cũ + SL nhập × Đơn giá nhập) / (Tồn thực tế cũ + SL nhập).

Ví dụ: tồn 100 áo giá vốn 150.000 đ; nhập 50 áo giá 180.000 đ. Giá vốn mới = 160.000 đ/áo. Lưu giá vốn của từng dòng đơn tại thời điểm xuất; hàng trả đạt yêu cầu được nhập lại theo giá vốn gốc đã xuất và tính lại bình quân. Đây là quy ước thiết kế đề xuất cho đồ án.

### 3.4. Toàn vẹn giao dịch

Đặt hàng, nhập/xuất kho, hủy đơn, kiểm kê và đổi trả phải thực hiện nguyên tử trong Transaction. Khóa tồn kho theo thứ tự SKU nhất quán để giảm deadlock; khóa/kiểm soát giới hạn chương trình và voucher đồng thời. Nếu thiếu hàng hoặc lỗi, ROLLBACK toàn bộ; chống thao tác lặp bằng khóa nghiệp vụ duy nhất và kiểm tra trạng thái.

LUCID  /  ĐẶC TẢ HỆ THỐNG  /  04

## Khuyến mãi và đơn hàng

### 4.1. Khuyến mãi (BR-20–29)

| Loại | Điều kiện và cách áp dụng |
| --- | --- |
| PERCENTAGE | Giảm phần trăm theo sản phẩm/SKU đủ điều kiện. |
| FLASH_SALE | Giảm giá trong khoảng thời gian nhất định; có thể giới hạn số lượng/lượt dùng. |
| BUY_X_GET_Y | Mua đủ X, tặng Y theo SKU quy định; quà phải đủ tồn và được giữ/xuất như hàng thường. |
| VOUCHER | Mã giảm giá, giới hạn tổng lượt và mỗi khách, giá trị đơn tối thiểu, mức giảm tối đa. |
| FREE_SHIPPING | Miễn phí vận chuyển khi đạt điều kiện. |

Quy tắc kết hợp đề xuất: chỉ một ưu đãi trực tiếp (giảm %, Flash Sale hoặc mua X tặng Y) trên cùng sản phẩm tham gia; tối đa một voucher và một freeship mỗi đơn. Có thể kết hợp voucher/freeship với ưu đãi sản phẩm. Kiểm tra hiệu lực và giới hạn, giá trị giảm không vượt giá trị hợp lệ. Lưu snapshot số tiền giảm; hủy hợp lệ giải phóng lượt dùng một lần.

Thứ tự tính: giá gốc → ưu đãi sản phẩm/quà → voucher → phí ship → freeship. Ví dụ: 1.000.000 − 200.000 − 80.000 + 30.000 − 30.000 = 720.000 đ COD. Căn cứ ngưỡng freeship và cách xử lý ưu đãi trùng nhau cần chốt trước khi lập trình.

### 4.2. Trạng thái đơn (BR-30–39)

PENDING (chờ xác nhận) → CONFIRMED (đã xác nhận) → PACKING (đóng gói) → SHIPPING (đang giao) → DELIVERED (đã giao) → COMPLETED (hoàn thành).

| Ngoại lệ | Quy tắc |
| --- | --- |
| PENDING/CONFIRMED → CANCELLED | Khách được tự hủy trước đóng gói; giải phóng tồn giữ và lượt KM. |
| PACKING → CANCELLED | Nhân viên có quyền hủy trước xuất; ghi lý do. |
| SHIPPING → DELIVERY_FAILED | Cho phép giao lại; chỉ hủy sau khi hàng được hoàn về và kiểm tra. |
| DELIVERED → COMPLETED | Xác nhận COD đã thu; điều kiện đóng đơn đề xuất: sau khi xác nhận giao và thu tiền. |

Đặt hàng yêu cầu đăng nhập, giỏ hợp lệ, địa chỉ nhận, kiểm tra giá/tồn/KM tại server; chỉ COD, phí ship mặc định 30.000 đ. Lưu snapshot tên, SKU, biến thể, giá, địa chỉ và giảm giá. Mỗi chuyển trạng thái có người thực hiện, thời gian; ghi doanh thu khi giao thành công và xác nhận thu COD.

LUCID  /  ĐẶC TẢ HỆ THỐNG  /  05

## Đổi trả, đánh giá và báo cáo

### 5.1. Đổi trả và hoàn tiền (BR-40–48)

Khách gửi yêu cầu trong vòng 7 ngày kể từ lúc nhận hàng, toàn bộ hoặc một phần đơn, có lý do. Tổng số lượng yêu cầu đang xử lý/đã chấp nhận không vượt số lượng đã mua còn đủ điều kiện. Nhân viên duyệt/từ chối; kho nhận hàng và kiểm tra chất lượng; chỉ nhập lại hàng đạt yêu cầu. Hàng không đạt không tăng tồn bán được.

Luồng đề xuất: REQUESTED → APPROVED hoặc REJECTED → RECEIVED → INSPECTED → RESOLVED. Hoàn tiền mô phỏng, lưu số tiền, người xử lý và thời gian; không hoàn quá số tiền COD đã thu tương ứng. Đổi hàng bằng trả hàng và đơn thay thế liên kết; phải kiểm tra tồn, xử lý chênh lệch và không ghi doanh thu hai lần.

Các chính sách chưa được xác nhận: hoàn phí ship, xử lý quà tặng khi trả một phần, phân bổ voucher xuống dòng hàng, điều kiện hoàn tiền hàng lỗi và chênh lệch đổi hàng. Cần ghi thành quy tắc rõ ràng trước khi xây dựng module.

### 5.2. Đánh giá (BR-49–53)

Chỉ người đã mua và nhận hàng được đánh giá; điểm từ 1 đến 5. Mỗi chi tiết đơn hàng tối đa một đánh giá; khách được sửa đánh giá của mình; Admin được ẩn đánh giá vi phạm. Backend kiểm tra quyền sở hữu và trạng thái đơn.

### 5.3. Báo cáo và định nghĩa chỉ tiêu

| Báo cáo | Dữ liệu/định nghĩa đề xuất |
| --- | --- |
| Doanh thu ngày/tháng/năm | Doanh thu hàng hóa sau giảm giá, trừ hoàn tiền hàng hóa; chỉ ghi nhận đơn giao thành công và đã thu COD. Phí ship tách riêng. |
| Lợi nhuận gộp | Doanh thu hàng hóa thuần − giá vốn hàng bán ròng; tính cả giá vốn quà tặng, đảo giá vốn khi hàng trả nhập lại kho theo giá vốn gốc. |
| Sản phẩm bán chạy | Số lượng hàng bán ròng theo SKU/sản phẩm; tách quà tặng. |
| Tồn kho | Tồn thực tế/giữ/khả dụng; giá trị tồn và SKU dưới ngưỡng. |
| Khách hàng | Số khách, số đơn, giá trị mua ròng theo khách. |
| Khuyến mãi | Lượt dùng, tổng giảm, đơn hợp lệ, doanh thu liên quan; không diễn giải thành hiệu quả nhân quả. |
| Trạng thái đơn hàng | Số đơn theo trạng thái và khoảng thời gian. |

Báo cáo dùng múi giờ Asia/Ho_Chi_Minh; lưu thời gian bằng TIMESTAMPTZ. Doanh thu hoàn tiền ghi nhận theo ngày hoàn để bảo toàn lịch sử; báo cáo theo đơn gốc có thể bổ sung.

LUCID  /  ĐẶC TẢ HỆ THỐNG  /  06

## Cơ sở dữ liệu: danh mục bảng (1/2)

Thiết kế nền gồm 36 bảng thuộc 6 nhóm. PK: khóa chính; FK: khóa ngoại; UQ: duy nhất. Danh mục dưới đây mô tả các thuộc tính chính, chưa phải DDL hoàn chỉnh.

### 6.1. Tài khoản và sản phẩm (12 bảng)

| # / Bảng | Thuộc tính và liên kết chính |
| --- | --- |
| 01 roles | role_id PK, role_code UQ, role_name. |
| 02 users | user_id PK, email UQ, password_hash, full_name, phone, status, created_at. |
| 03 user_roles | user_id FK, role_id FK; PK ghép (user_id, role_id). |
| 04 addresses | address_id PK, user_id FK, recipient_name, phone, address, is_default. |
| 05 categories | category_id PK, name, slug UQ, parent_id FK tự tham chiếu (tùy chọn). |
| 06 brands | brand_id PK, name, slug UQ, description, status. |
| 07 products | product_id PK, category_id FK, brand_id FK, name, slug UQ, description, gender, status. |
| 08 colors | color_id PK, name, hex_code (tùy chọn). |
| 09 sizes | size_id PK, size_code, size_type; UQ theo loại và mã size. |
| 10 product_variants | variant_id PK, product_id/color_id/size_id FK, sku UQ, selling_price, status; UQ bộ ba biến thể. |
| 11 product_images | image_id PK, product_id FK, variant_id FK tùy chọn, image_url, alt_text, sort_order. |
| 12 wishlists | user_id FK, product_id FK; PK ghép; created_at. |

### 6.2. Kho hàng (9 bảng)

| # / Bảng | Thuộc tính và liên kết chính |
| --- | --- |
| 13 suppliers | supplier_id PK, name, phone, email, address, status. |
| 14 inventory | variant_id PK/FK, quantity_on_hand, quantity_reserved, quantity_available (generated), average_cost, low_stock_threshold. |
| 15 stock_receipts | receipt_id PK, supplier_id FK, created_by FK, receipt_code UQ, status, posted_at. |
| 16 stock_receipt_items | receipt_item_id PK, receipt_id/variant_id FK, quantity, unit_cost. |
| 17 stock_issues | issue_id PK, order_id FK tùy chọn, created_by FK, issue_code UQ, status, reason, posted_at. |
| 18 stock_issue_items | issue_item_id PK, issue_id/variant_id FK, order_item_id FK tùy chọn, quantity, unit_cost. |
| 19 stock_movements | movement_id PK, variant_id FK, delta_on_hand, delta_reserved, cost, source, actor_id FK, created_at. |
| 20 stock_checks | check_id PK, created_by FK, status, checked_at, reason. |
| 21 stock_check_items | check_item_id PK, check_id/variant_id FK, expected_qty, counted_qty, adjustment_qty. |

LUCID  /  ĐẶC TẢ HỆ THỐNG  /  07

## Cơ sở dữ liệu: danh mục bảng (2/2)

### 7.1. Giỏ hàng và đơn hàng (6 bảng)

| # / Bảng | Thuộc tính và liên kết chính |
| --- | --- |
| 22 carts | cart_id PK, user_id FK, status, updated_at; một giỏ hoạt động mỗi khách. |
| 23 cart_items | cart_item_id PK, cart_id/variant_id FK, quantity; UQ (cart_id, variant_id). |
| 24 orders | order_id PK, order_code UQ, user_id FK, replacement_for_order_id FK tùy chọn, snapshot địa chỉ, subtotal, discount_amount, shipping_fee, shipping_discount, total_amount, status, timestamps. |
| 25 order_items | order_item_id PK, order_id/variant_id FK, tên/SKU/biến thể snapshot, quantity, unit_price, unit_cost khi xuất, discount_amount (phân bổ), line_total, is_gift. |
| 26 order_status_history | history_id PK, order_id FK, old_status, new_status, actor_id FK, reason, created_at. |
| 27 payments | payment_id PK, order_id FK, method COD, amount, status, collected_at, confirmed_by FK. |

### 7.2. Khuyến mãi (5 bảng)

| # / Bảng | Thuộc tính và liên kết chính |
| --- | --- |
| 28 promotions | promotion_id PK, name, type, discount_value, min_order_value, max_discount, start_at, end_at, usage_limit, per_user_limit, priority, status, created_by FK. |
| 29 promotion_products | promotion_id FK, variant_id FK; PK ghép, giới hạn số lượng tùy chọn. |
| 30 vouchers | voucher_id PK, promotion_id FK, code UQ, status, usage_limit. |
| 31 promotion_gifts | gift_id PK, promotion_id FK, buy_variant_id/gift_variant_id FK, buy_qty, gift_qty. |
| 32 promotion_usages | usage_id PK, promotion_id/order_id/user_id FK, voucher_id FK tùy chọn, amount, status, used_at. |

### 7.3. Đổi trả và đánh giá (4 bảng)

| # / Bảng | Thuộc tính và liên kết chính |
| --- | --- |
| 33 returns | return_id PK, order_id FK, requested_by FK, reason, type, status, requested_at, resolved_at. |
| 34 return_items | return_item_id PK, return_id/order_item_id FK, quantity, accepted_qty, restock_qty, condition, refund_amount. |
| 35 refunds | refund_id PK, return_id/payment_id FK, amount, status, processed_by FK, refunded_at. |
| 36 reviews | review_id PK, order_item_id FK UQ, user_id FK, rating, content, status, created_at. |

Lưu ý thiết kế: bổ sung FK nguồn chứng từ cụ thể cho stock_movements; cần làm rõ cách lưu phân bổ khuyến mãi từng dòng, truy vết đơn thay thế và lịch sử đổi trả. Có thể điều chỉnh số bảng nếu ERD vật lý yêu cầu; không tăng số bảng chỉ để đạt chỉ tiêu.

LUCID  /  ĐẶC TẢ HỆ THỐNG  /  08

## Mô hình dữ liệu và SQL nâng cao

### 8.1. Quan hệ ERD trọng tâm

| Quan hệ | Bội số / ý nghĩa |
| --- | --- |
| users ↔ roles qua user_roles | N–N; phân quyền. |
| categories, brands → products → product_variants | 1–N; biến thể thuộc một sản phẩm. |
| product_variants → inventory | 1–1; mỗi SKU có một bản ghi tồn. |
| suppliers → stock_receipts → stock_receipt_items | 1–N; nhập theo SKU. |
| stock_issues → stock_issue_items; stock_checks → stock_check_items | 1–N; chi tiết xuất và kiểm kê. |
| users → carts, orders, addresses; orders → order_items, payments, history | 1–N; giỏ và đơn theo khách. |
| promotions ↔ variants qua promotion_products | N–N; phạm vi khuyến mãi. |
| orders → promotion_usages, returns; returns → return_items, refunds | 1–N; lịch sử áp dụng và hoàn trả. |
| order_items → reviews; order_items → return_items | 1–0..1 đánh giá; 1–N dòng trả. |

### 8.2. Kiểu dữ liệu, ràng buộc và chỉ mục

BIGINT GENERATED AS IDENTITY cho PK; NUMERIC(15,2) cho tiền và NUMERIC(15,4) cho giá vốn; INTEGER cho số lượng; TIMESTAMPTZ cho thời gian. CHECK giá/số lượng hợp lệ, rating 1–5, start_at < end_at; UNIQUE email chuẩn hóa, SKU, mã đơn, voucher; FK hạn chế xóa dữ liệu giao dịch. Chuẩn hóa 3NF, snapshot giao dịch có chủ đích để giữ lịch sử.

Index đề xuất: products(category_id), products(brand_id), orders(user_id), orders(status, created_at), stock_movements(variant_id, created_at), FK thường truy vấn. Tận dụng unique index có sẵn từ PK/UQ; kiểm tra EXPLAIN ANALYZE trước tối ưu.

### 8.3. Danh mục đối tượng SQL dự kiến

| Loại | Đối tượng |
| --- | --- |
| 10 Views | vw_product_catalog, vw_inventory_summary, vw_low_stock, vw_order_details, vw_daily_revenue, vw_monthly_revenue, vw_monthly_profit, vw_best_selling_products, vw_customer_statistics, vw_promotion_performance. |
| 8 Functions | fn_calculate_average_cost, fn_get_available_stock, fn_validate_voucher, fn_calculate_discount, fn_calculate_order_total, fn_check_return_eligibility, fn_check_review_eligibility, fn_calculate_refund. |
| 8 Procedures | sp_receive_stock, sp_issue_stock, sp_create_order, sp_cancel_order, sp_confirm_delivery, sp_process_return, sp_process_refund, sp_adjust_inventory. |
| 6 nhóm Triggers | trg_update_timestamp, trg_inventory_audit, trg_order_status_history, trg_validate_order_transition, trg_validate_review, trg_validate_return. |

Procedure/service là đầu mối cập nhật kho; trigger chỉ kiểm tra hoặc ghi lịch sử, không trừ kho lần nữa. Tất cả thay đổi giao dịch dùng cùng kết nối pg; transaction do một tầng chịu trách nhiệm.

LUCID  /  ĐẶC TẢ HỆ THỐNG  /  09

## Kiến trúc, API và bảo mật

### 9.1. Kiến trúc ba tầng – Modular Monolith

| Tầng | Công nghệ và trách nhiệm |
| --- | --- |
| Presentation | React + Vite, Tailwind CSS, React Router; storefront và admin dashboard; gọi REST API JSON. |
| Application | Node.js + Express; routes → middleware → controllers → services → repositories; JWT, bcrypt; kiểm tra nghiệp vụ. |
| Database | PostgreSQL + node-postgres (pg), pgAdmin 4; SQL trực tiếp tham số hóa, transaction, khóa dòng, view/function/procedure/trigger. |

### 9.2. REST API đề xuất

| Nhóm | Endpoint tiêu biểu (prefix /api/v1) |
| --- | --- |
| Auth / users | POST /auth/register, /auth/login; GET /users/me; CRUD /addresses; quản trị /users. |
| Catalog | GET /products, /products/:slug; CRUD /admin/products, /categories, /brands, /variants. |
| Inventory | GET /admin/inventory; POST /stock-receipts, /stock-issues, /stock-checks; POST /:id/post trong nhóm chứng từ. |
| Cart / checkout | GET /cart; POST /cart/items; PATCH/DELETE /cart/items/:id; POST /checkout/preview; POST /orders. |
| Promotions | CRUD /admin/promotions, /admin/vouchers; POST /checkout/preview xác thực ưu đãi. |
| Orders / returns | GET /orders, /orders/:id; POST /orders/:id/cancel; PATCH /admin/orders/:id/status; POST /returns; các action duyệt, nhận, hoàn tiền. |
| Reviews / reports | POST /reviews; PATCH /reviews/:id; GET /admin/reports/{revenue,profit,inventory,promotions,...}. |

### 9.3. Yêu cầu phi chức năng và bảo mật

Mật khẩu bcrypt; JWT có hạn, bảo quản token an toàn, kiểm tra RBAC tại server; kiểm tra dữ liệu đầu vào, truy vấn tham số hóa, giới hạn đăng nhập, CORS theo origin, HTTPS, không ghi bí mật vào mã nguồn. Chỉ trả dữ liệu cần thiết, kiểm tra quyền sở hữu đơn/địa chỉ/đánh giá. Các role DB lucid_owner, lucid_app, lucid_report_reader dùng GRANT/REVOKE và đặc quyền tối thiểu.

Mục tiêu phản hồi truy vấn thông thường dưới 2 giây trong môi trường kiểm thử được mô tả; responsive, dễ dùng, có loading/empty/error state, log lỗi phù hợp, backup/restore, cấu hình bằng .env và hướng dẫn chạy lại. Không công khai dữ liệu thật, tài khoản admin demo cần được bảo vệ.

LUCID  /  ĐẶC TẢ HỆ THỐNG  /  10

## Giao diện và kế hoạch triển khai

### 10.1. Nhận diện LUCID

Luxury & Minimalism: bố cục thoáng, ảnh thời trang lớn, typography tinh tế; tham khảo Gucci về cách trình bày nhưng xây dựng thương hiệu riêng. Màu đề xuất: đen #111111, kem #F6F4EF, trắng #FFFFFF, vàng đồng #B49B72, xám #858585. Tiêu đề Cormorant Garamond/Playfair Display; nội dung Inter. Dùng hình ảnh có quyền sử dụng.

### 10.2. Danh sách màn hình (34 nhóm dự kiến)

| Storefront (17) | Admin (17) |
| --- | --- |
| Trang chủ; danh sách sản phẩm; chi tiết; thương hiệu; Flash Sale | Dashboard; sản phẩm; danh mục; thương hiệu; biến thể |
| Yêu thích; giỏ hàng; checkout; đặt hàng thành công | Tồn kho; phiếu nhập; phiếu xuất; kiểm kê; nhà cung cấp |
| Đăng nhập; đăng ký; hồ sơ; địa chỉ | Đơn hàng; đổi trả; khuyến mãi; voucher |
| Lịch sử đơn; chi tiết đơn; yêu cầu đổi trả; đánh giá | Khách hàng; nhân viên; báo cáo |

### 10.3. Cấu trúc mã nguồn đề xuất

LUCID/frontend/src/{components,layouts,pages,services,contexts,routes}; backend/{config,controllers,routes,services,repositories,middlewares}; database/{schema,seed,views,functions,procedures,triggers,indexes,permissions,tests}; docs/{SRS,ERD,UseCase,Report}; README.md, .env.example, .gitignore.

### 10.4. Lộ trình triển khai theo phụ thuộc

| Giai đoạn | Kết quả cần có |
| --- | --- |
| 1 · Tuần 1–2 | SRS, Use Case, DFD, ERD, 3NF, từ điển dữ liệu. |
| 2 · Tuần 2–4 | Schema PostgreSQL, seed, SQL nâng cao, test DB. |
| 3 · Tuần 4–7 | API xác thực, catalog, kho, KM, đơn, đổi trả, báo cáo. |
| 4 · Tuần 7–10 | Storefront và Admin, kết nối API, responsive. |
| 5 · Tuần 10–12 | Test tích hợp, bảo mật, deploy, báo cáo, demo. |

Phương án hosting đề xuất: Vercel (Frontend), Render (Backend), Neon (PostgreSQL), Cloudinary (ảnh). Chạy localhost trước; kiểm tra chi phí và giới hạn tại thời điểm triển khai. Công cụ: VS Code hoặc IDE phù hợp, Git/GitHub, Postman, pgAdmin. Thời hạn nộp chưa xác định; 12 tuần chỉ là kế hoạch tham khảo.

LUCID  /  ĐẶC TẢ HỆ THỐNG  /  11

## Kiểm thử và tiêu chí nghiệm thu

### 11.1. Kịch bản kiểm thử bắt buộc

| Mã | Kịch bản / kết quả mong đợi |
| --- | --- |
| TC-01–03 | Email trùng, SKU trùng bị từ chối; nhập hàng cập nhật tồn và giá vốn. |
| TC-04–05 | Đặt vượt tồn bị từ chối; hai khách đặt đồng thời không bán vượt kho. |
| TC-06–07 | Hủy trước đóng gói giải phóng tồn giữ; xuất kho không trừ hai lần. |
| TC-08–11 | Voucher hết hạn/vượt giới hạn bị từ chối; hết quà không áp dụng; voucher + freeship tính đúng. |
| TC-12–14 | Quá 7 ngày bị từ chối; hàng trả không đạt không tăng tồn; khách chưa nhận hàng không được đánh giá. |
| TC-15–16 | Nhân viên truy cập sai quyền bị từ chối; lỗi giữa checkout rollback toàn bộ. |
| TC-17–18 | Nhập giá vốn mới không đổi lợi nhuận đơn đã xuất; hoàn tiền một phần cập nhật báo cáo đúng. |
| Bổ sung | Gọi hủy/xuất/hoàn lặp không tạo biến động lần hai; đồng thời dùng lượt voucher cuối chỉ có giao dịch hợp lệ thành công. |

### 11.2. Điều kiện hoàn thành (Definition of Done)

Đủ 5 vai trò, 8 phân hệ và các luồng nghiệp vụ đã khảo sát; trên 12 bảng (mục tiêu 36), ERD đầy đủ, dữ liệu mẫu, SQL nâng cao có minh chứng. API và giao diện hoạt động với dữ liệu PostgreSQL thực, không dùng mock thay nghiệp vụ chính. Kiểm thử có kết quả, website truy cập online qua HTTPS, README tái lập môi trường, báo cáo và kịch bản demo hoàn chỉnh.

### 11.3. Các quyết định cần xác nhận trước khi lập trình

Các yêu cầu đã xác nhận: phạm vi thời trang, một kho, COD, phí ship, giữ hàng ngay, giá vốn bình quân, hủy trước đóng gói, đổi trả 7 ngày, 5 vai trò, React/Tailwind, triển khai online. Các đề xuất cần rà soát: 36 bảng và thuộc tính, kiến trúc, ưu tiên khuyến mãi, điều kiện freeship, phân bổ giảm giá, hoàn phí ship, thu hồi quà khi trả hàng, quy trình đơn thay thế và giao thất bại, cách ghi nhận báo cáo, hosting và lộ trình.

Bản này là tài liệu mô tả/đặc tả thiết kế, không phải mã nguồn hay ERD vật lý hoàn chỉnh. Khi chuyển sang thực hiện, cần chốt các chính sách còn mở, xây dựng DDL và test trên PostgreSQL trước khi tích hợp API.


---

## Phụ lục v1.1.0 — Mở rộng Trọng tâm Cơ sở dữ liệu (`Database-Centric Expansion`, `2026-12-13`)

> Bản mở rộng `v1.1.0` được tái xây dựng sạch từ nền `v1.0.1` (`commit 3f64baf`), giữ nguyên 100% các quy tắc cốt lõi của `SRS v1.0` và bổ sung 6 nhóm yêu cầu nghiệp vụ & CSDL mới:

### A. Hệ thống 4 Hạng Khách hàng (`Membership System` — Migration `020`)

| Hạng (`code`) | Tên hiển thị (`name`) | Chi tiêu tích lũy tối thiểu (`minimum_spend`) | Giá trị tối đa mỗi đơn (`order_value_limit`) | Đơn `PENDING` tối đa (`pending_order_limit`) |
| --- | --- | ---: | ---: | ---: |
| `MEMBER` | Thành viên | `0 ₫` | `30.000.000 ₫` | `5` |
| `SILVER` | Bạc | `10.000.000 ₫` | `40.000.000 ₫` | `5` |
| `GOLD` | Vàng | `30.000.000 ₫` | `50.000.000 ₫` | `5` |
| `DIAMOND` | Kim cương | `70.000.000 ₫` | `70.000.000 ₫` | `5` |

- **BR-54 (Chi tiêu hợp lệ COD ròng)**: Chỉ cộng giá trị hàng hóa thuần (`GREATEST(0, (subtotal - discount_amount) - exchange_credit_amount)`) của đơn hàng `status = 'COMPLETED'` có thanh toán `method = 'COD'`, `collected_at IS NOT NULL`, `status IN ('COLLECTED','PARTIALLY_REFUNDED','REFUNDED')`, sau đó trừ tổng `refunds.merchandise_amount` (`status = 'COMPLETED'`), chặn dưới `0.00`. Không tính phí giao hàng, đơn hủy, đơn chưa thu COD hoặc doanh thu trùng từ đổi hàng. Tính tập trung qua `fn_membership_spending(user_id)`.
- **BR-55 (Thăng hạng / Giảm hạng tự động & Bất biến chính sách)**: PostgreSQL tự động đồng bộ `customer_memberships` và ghi audit `membership_history` qua trigger `trg_membership_from_orders`, `trg_membership_from_payments`, `trg_membership_from_refunds`, và `fn_update_membership_policy` khi Admin chỉnh ngưỡng. Chính sách được quản lý tập trung tại `membership_tiers` (ngưỡng tăng dần nghiêm ngặt `tier_id 1 < 2 < 3 < 4`, bậc 1 cố định `minimum_spend = 0`).

### B. Giỏ hàng và thanh toán theo lựa chọn (v1.2.0, migration `036`)
- **BR-56**: Giỏ hàng không có trần số lượng, số SKU hoặc tổng giá trị theo hạng. Khách chọn từng dòng, chọn hoặc bỏ chọn tất cả, xóa các dòng được chọn. Mỗi yêu cầu checkout xác minh quyền sở hữu, tồn khả dụng, trạng thái kinh doanh, ID trùng và giá hiện hành. Khi thành công, chỉ dọn các dòng đã mua trong cùng transaction.

### C. Hạn mức Giá trị Đơn hàng (`Order Value Limit` — Migrations `022`, `026`)
- **BR-57**: Đơn COD thông thường áp dụng hạn mức trên tổng giá bán SKU hiện hành nhân số lượng được chọn trước khuyến mãi, không tính phí vận chuyển hoặc quà tặng tự sinh. `POST /checkout/preview`, `POST /orders` và trigger `trg_order_value_limit` kiểm tra `subtotal` trước chiết khấu. Cho phép bằng hạn mức, từ chối vượt hạn mức (`409 ORDER_VALUE_LIMIT_EXCEEDED`). Đơn thay thế vẫn áp dụng nghiệp vụ tài chính đổi hàng hiện hành. Token preview cho phép phát hiện thay đổi giá, lựa chọn, ưu đãi và hạn mức giữa hai bước.

### D. Giới hạn Tối đa 5 Đơn Chờ Xác Nhận (`Max 5 PENDING Orders` — Migration `023`)
- **BR-58**: Mỗi khách hàng tối đa `5` đơn `status = 'PENDING'` (gồm cả đơn thay thế đổi hàng). Cưỡng chế bằng khóa mức dòng khách hàng (`SELECT ... FROM users WHERE user_id = $1 FOR UPDATE`) + partial index `idx_orders_user_pending` + trigger `trg_order_pending_limit`. Idempotency replay trên đơn đã tạo không tính thêm slot; đơn bị từ chối rollback sạch tồn kho, quota, voucher và lịch sử.

### E. Lưu trữ Ảnh Cloudflare R2 & Bộ dữ liệu Thực tế CC BY 4.0 (`Migrations 024–025`)
- **BR-59**: Thay thế Vercel Blob bằng **Cloudflare R2** (`lucid01`, AWS SDK v3 S3-compatible). Mọi ghi/thay/xóa ảnh dùng outbox `storage_cleanup_jobs` tách hoàn toàn network I/O ra khỏi PostgreSQL transaction và dọn object mồ côi khi lỗi DB hoặc thay ảnh.
- **BR-60**: Dataset mới đạt tối thiểu `5.000` bản ghi nghiệp vụ (thực tế staging `6.968` bản ghi, `649` sản phẩm thật, `695` ảnh WebP, phân bổ đều 9 danh mục: 8 danh mục × 73 SP, Quần short × 65 SP), truy vết đầy đủ trên `catalog_sources`, `product_provenance`, `image_provenance` theo giấy phép **CC BY 4.0** (Zenodo/Wargön v3 & Amazon Berkeley Objects), gắn nhãn tường minh `Giá mô phỏng` (`catalog_price_basis = 'SIMULATED_VND'`).

### F. Báo cáo Mở rộng, Tối ưu Truy vấn & Bảo mật API Roles (`Migration 026`)
- **BR-61**: Bổ sung 2 view `security_invoker = true` (`vw_membership_tier_summary`, `vw_pending_orders_summary`), đồng bộ `vw_customer_statistics` với `fn_membership_spending` (thêm `tier_code`, `tier_name`, `pending_order_count`), bổ sung 2 chỉ mục `idx_orders_completed_customer` & covering index `idx_product_images_product_primary_order (... INCLUDE (image_url))` đạt `Index Only Scan`, và thu hồi toàn bộ quyền trên `public` khỏi `anon`/`authenticated`.

## Vòng đời dữ liệu v1.2.0

- BR-62. Cả preview và tạo đơn yêu cầu mảng `selectedCartItemIds` không rỗng gồm các chuỗi số dương duy nhất thuộc giỏ hiện hành. Thiếu, rỗng hoặc trùng trả 400. Sai chủ sở hữu trả 409. Hạn mức Member/Silver/Gold/Diamond là 30/40/50/70 triệu đồng trước giảm giá và không gồm phí vận chuyển.
- BR-63. Xóa thông thường lưu trữ có lý do và ghi audit. Chỉ `recycle_bin` cho biết một đối tượng nằm trong thùng rác. Không phân loại lại các trạng thái cũ. Không tự dọn theo thời gian. Sản phẩm có đúng một FK danh mục. Xử lý mọi cấp con, sản phẩm và SKU thuộc phạm vi đã xem trước. Kiểm tra lại khi ghi dưới khóa 120037.
- BR-64. Khôi phục giữ trạng thái cũ, tùy chọn các con cùng đợt và đủ điều kiện. Kiểm tra cha, màu, kích thước và thời hạn. Không tự mở đơn hoặc hoàn lại ưu đãi đã hủy. Đề xuất chỉ là liên kết vị trí, phải cấu hình lại. Khóa tài khoản và ẩn đánh giá vẫn theo nghiệp vụ riêng.
- BR-65. Xóa vĩnh viễn cần xác nhận riêng từ thùng rác. Không xóa đơn, thanh toán, phiếu đã ghi sổ, giao dịch tài chính hay sổ kho. Giữ SKU có lịch sử, tồn, giữ chỗ hoặc tham chiếu. Xử lý sản phẩm trước thương hiệu, danh mục con trước cha. Sản phẩm có thể xóa kèm SKU an toàn cùng đợt. Đánh giá theo từng ID, hiển thị cả thành công và từ chối.
- BR-66. Lưu thương hiệu và ảnh trên dòng đơn mới. Đơn cũ không suy diễn ảnh hoặc tên lịch sử. Nếu thiếu tên thì ghi rõ tên hiện tại. Chi tiết sử dụng giá, giảm giá và số lượng đã lưu, giữ timeline và hoàn tiền. Ngừng bán vô hiệu hóa mua lại.

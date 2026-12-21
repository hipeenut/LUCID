# PLAN.md — LUCID | Kế Hoạch Tổng Thể & Lộ Trình Phát Triển (`T00–v1.2.0`)

> **Dự án**: Website thương mại điện tử thời trang **LUCID** tích hợp Quản lý Kho, Khuyến mãi và Xử lý Đơn hàng sử dụng PostgreSQL và Node.js.
> **Ngày lập**: 2026-12-02 | **Cập nhật lần cuối**: 2026-12-21 (Hoàn tất và phát hành chính thức **`v1.2.0`**) | **Phiên bản**: `1.2.0`
> **Tài liệu nguồn**: [docs/SRS.md](SRS.md), [README.md](../README.md), [PROJECT_HISTORY.md](PROJECT_HISTORY.md).
> **Liên kết quản trị**: [TASKS.md](TASKS.md) · [DECISIONS.md](DECISIONS.md) · [RISKS.md](RISKS.md) · [traceability.md](traceability.md) · [PROGRESS.md](PROGRESS.md).

---

## 1. Phân tích Mục tiêu và Phạm vi Dự án

### 1.1. Mục tiêu cốt lõi
- **Mục tiêu nghiệp vụ**: Xây dựng hoàn chỉnh một website bán lẻ thời trang nam/nữ đa thương hiệu theo mô hình một cửa hàng trực tuyến kết nối liền mạch giữa **Storefront (mua sắm)** và **Admin Backoffice (vận hành kho, khuyến mãi, đơn hàng, đổi trả và báo cáo)**.
- **Mục tiêu kỹ thuật & học thuật (Đồ án môn Cơ sở dữ liệu)**:
  - Thiết kế cơ sở dữ liệu quan hệ chuẩn hóa đến **3NF** (kèm snapshot giao dịch có chủ đích), mục tiêu **36 bảng nền** thuộc 6 nhóm.
  - Bảo đảm toàn vẹn dữ liệu, bất biến kho (`0 <= reserved <= on_hand`), tính nguyên tử giao dịch (`ACID`), xử lý đồng thời (`FOR UPDATE`, chống oversell/deadlock/double submit) và khai thác SQL nâng cao (10 Views, 8 Functions, 8 Procedures, 6 nhóm Triggers, index có kiểm chứng `EXPLAIN ANALYZE`, phân quyền tối thiểu 3 DB roles).
  - Triển khai thực tế online qua HTTPS với trải nghiệm **Luxury & Minimalism** phù hợp người mới học lập trình có thể tái lập và bảo vệ đồ án.

### 1.2. Ranh giới Phạm vi (Scope Boundary)

| Trong phạm vi (In-Scope) | Ngoài phạm vi (Out-of-Scope — Cấm tự thêm) |
| --- | --- |
| 1 cửa hàng, 1 kho duy nhất; bán thương hiệu LUCID và nhiều thương hiệu thời trang khác | Marketplace, nhiều nhà bán hàng (multi-vendor), nhiều kho/chi nhánh |
| 9 danh mục cố định: Áo thun, Áo sơ mi, Áo khoác, Quần dài, Quần short, Phụ kiện, Váy và đầm, Giày dép, Túi xách | Điều chuyển hàng liên kho, kế toán doanh nghiệp tổng hợp |
| Bắt buộc đăng nhập mới đặt hàng; chỉ thanh toán **COD**; phí vận chuyển mặc định **30.000 VND/đơn** | Thanh toán trực tuyến (VNPay/MoMo/Stripe), tích hợp ngân hàng |
| Giao hàng mô phỏng; đổi trả trong **7 ngày**; hoàn tiền mô phỏng; đánh giá sau khi nhận hàng | Tích hợp API hãng vận chuyển thật (GHN/GHTK), hệ thống hạng thành viên/tích điểm |
| Giao diện responsive (375/768/1440 px), phong cách Luxury & Minimalism (tham khảo bố cục Gucci) | Sao chép logo, hình ảnh, tên thương hiệu hoặc nội dung của Gucci |
| Stack cố định: React+Vite+Tailwind+React Router; Node.js+Express (JS); PostgreSQL+`pg` (SQL tham số hóa); Modular Monolith | Chuyển sang ORM (Prisma/Sequelize/TypeORM), NoSQL, Microservices, GraphQL khi chưa duyệt |

---

## 2. Yêu cầu Chức năng (FR) & Yêu cầu Phi chức năng (NFR)

### 2.1. Phân tích 8 Phân hệ Chức năng (`FR-01` → `FR-08`)

| Mã | Phân hệ | Phạm vi chức năng chi tiết | Bảng nền liên quan | Nhiệm vụ chính |
| --- | --- | --- | --- | --- |
| `FR-01` | **Tài khoản & Phân quyền** | Đăng ký (`CUSTOMER`), đăng nhập, đăng xuất, refresh phiên, đổi mật khẩu, cập nhật hồ sơ, CRUD địa chỉ nhận hàng (có địa chỉ mặc định), quản trị khách hàng & nhân viên, gán/gỡ 5 vai trò RBAC, khóa/mở khóa tài khoản. | `roles`, `users`, `user_roles`, `addresses` | `T04, T05, T07, T20, T23` |
| `FR-02` | **Sản phẩm (Catalog)** | CRUD 9 danh mục (hỗ trợ `parent_id`), thương hiệu, sản phẩm (nam/nữ/unisex), bảng màu, bảng size (S–XL, 36–45, One Size), biến thể SKU (giá riêng), nhiều hình ảnh; tìm kiếm, lọc đa tiêu chí, sắp xếp, phân trang, ẩn/hiện (soft deactivate), tự tạo dòng `inventory` khi thêm SKU. | `categories`, `brands`, `products`, `colors`, `sizes`, `product_variants`, `product_images` | `T04, T05, T08, T19, T23` |
| `FR-03` | **Kho hàng & Giá vốn** | CRUD nhà cung cấp; lập & chốt (`DRAFT → POSTED`) phiếu nhập kho (tính giá vốn bình quân gia quyền di động); phiếu xuất kho (theo đơn hàng và xuất ngoài đơn); theo dõi tồn SKU (`on_hand`, `reserved`, `available`), ngưỡng cảnh báo tồn thấp riêng từng SKU (mặc định 5); kiểm kê & điều chỉnh tồn kho (kiểm tra stale count, cấm `on_hand < reserved`); kiểm tra hàng trả/hoàn; sổ lịch sử `stock_movements`. | `suppliers`, `inventory`, `stock_receipts`, `stock_receipt_items`, `stock_issues`, `stock_issue_items`, `stock_movements`, `stock_checks`, `stock_check_items` | `T04, T05, T09, T10, T14, T15, T24` |
| `FR-04` | **Mua sắm (Storefront)** | Giỏ hàng cá nhân (1 giỏ active/user), thêm/cập nhật số lượng/xóa SKU, danh sách yêu thích (`wishlists`), kiểm tra tồn khả dụng theo thời gian thực, nhập mã voucher, xem trước phân rã giá/ưu đãi/quà tặng/phí ship (`POST /checkout/preview`), đặt hàng COD (`POST /orders`) có chống đặt trùng (`idempotency_key`). | `carts`, `cart_items`, `wishlists` (+ đọc `catalog`, `inventory`, `promotions`) | `T12, T13, T20, T21` |
| `FR-05` | **Khuyến mãi & Voucher** | Quản trị 5 loại KM (`PERCENTAGE`, `FLASH_SALE`, `BUY_X_GET_Y`, `VOUCHER`, `FREE_SHIPPING`): phạm vi SKU, cấu hình quà tặng, thời gian hiệu lực, giá trị đơn tối thiểu, mức giảm tối đa, giới hạn tổng lượt / lượt mỗi khách / quota Flash Sale theo SKU, độ ưu tiên, bật/tắt; xem thống kê lượt sử dụng; không xóa chương trình đã có lịch sử. | `promotions`, `promotion_products`, `vouchers`, `promotion_gifts`, `promotion_usages` | `T11, T12, T13, T14, T25` |
| `FR-06` | **Xử lý Đơn hàng & COD** | Tiếp nhận đơn COD, lưu snapshot đầy đủ (sản phẩm/SKU/biến thể/giá/địa chỉ/giảm giá), vòng đời `PENDING → CONFIRMED → PACKING → SHIPPING → DELIVERED → COMPLETED`, nhánh ngoại lệ `CANCELLED` (khách hủy trước `PACKING`; nhân viên hủy tại `PACKING` trước xuất; hủy sau `DELIVERY_FAILED` khi kho đã nhận & đối soát) và giao lại; phối hợp xuất kho liên kết đơn (giảm đồng thời `on_hand` & `reserved`, snapshot `unit_cost`); xác nhận thu COD idempotent; lịch sử trạng thái và theo dõi đơn cá nhân. | `orders`, `order_items`, `order_status_history`, `payments` | `T13, T14, T21, T22, T26` |
| `FR-07` | **Đổi trả, Hoàn tiền & Đánh giá** | Khách gửi yêu cầu đổi/trả trong 7 ngày từ `delivered_at` (toàn phần/một phần, có lý do), kiểm soát số lượng trả còn lại; quy trình `REQUESTED → APPROVED/REJECTED → RECEIVED → INSPECTED → RESOLVED`; kho nhập lại hàng đạt theo giá vốn gốc, tách hàng lỗi không cộng tồn; hoàn tiền mô phỏng (`refunds`) không vượt COD đã thu; đổi hàng qua đơn thay thế (`replacement_for_order_id`) xử lý chênh lệch và không double count; đánh giá 1–5 sao cho từng `order_item` đã nhận, sửa review cá nhân, Admin ẩn review vi phạm. | `returns`, `return_items`, `refunds`, `reviews` | `T15, T22, T26` |
| `FR-08` | **Báo cáo & Thống kê** | 7 nhóm báo cáo trên dữ liệu PostgreSQL thật (múi giờ `Asia/Ho_Chi_Minh`): (1) Doanh thu ngày/tháng/năm (hàng hóa thuần, tách ship, trừ hoàn tiền theo ngày hoàn); (2) Lợi nhuận gộp (tính cả giá vốn quà tặng, chỉ đảo COGS hàng restock); (3) Sản phẩm bán chạy (tách quà tặng); (4) Tồn kho, giá trị tồn và cảnh báo dưới ngưỡng; (5) Thống kê khách hàng; (6) Hiệu quả khuyến mãi (lượt dùng, tổng giảm, doanh thu liên quan — không suy diễn nhân quả); (7) Thống kê đơn hàng theo trạng thái & khoảng thời gian. | 10 Views + bảng giao dịch/kho/KM | `T16, T27` |

### 2.2. Yêu cầu Phi chức năng (`NFR-01` → `NFR-10`)

| Mã | Nhóm | Yêu cầu cụ thể & Chỉ tiêu đo lường | Task kiểm chứng |
| --- | --- | --- | --- |
| `NFR-01` | **Bảo mật Xác thực & RBAC** | Mật khẩu băm bằng `bcrypt` (cost >= 12); JWT có thời hạn, cơ chế Cookie HttpOnly + CSRF + `token_version` thu hồi ngay khi khóa/đổi mật khẩu (`DEC-20`); kiểm tra RBAC và ownership 100% tại Backend; rate limit cho endpoint auth. | `T07, T17, T29` |
| `NFR-02` | **Bảo mật Dữ liệu & SQL** | 100% truy vấn SQL tham số hóa (`$1, $2...`) chống SQLi; whitelist `ORDER BY`; validate input bằng `Zod`; CORS theo Origin allowlist; Helmet security headers; không lộ `password_hash`, `average_cost`/`unit_cost`, secret hay stack trace ra API storefront; upload kiểm tra MIME thực & dung lượng. | `T06, T08, T17, T29` |
| `NFR-03` | **Đặc quyền tối thiểu CSDL** | Tách 3 role DB (`lucid_owner`, `lucid_app`, `lucid_report_reader`) bằng `GRANT`/`REVOKE`; tài khoản ứng dụng không phải owner; tài khoản báo cáo chỉ có quyền đọc (`SELECT`). | `T05, T16, T17, T29` |
| `NFR-04` | **Toàn vẹn & Đồng thời (ACID)** | Mọi nghiệp vụ kho, đặt đơn, hủy đơn, xuất kho, đổi trả chạy trong 1 PostgreSQL Transaction trên cùng 1 `pg` client; khóa dòng theo thứ tự SKU/ID nhất quán; chống bán vượt tồn (`TC-05`), chống vượt quota cuối, chống lặp (`idempotency`), rollback toàn phần khi lỗi giữa chừng (`TC-16`). | `T04, T09, T10, T13, T14, T15, T17` |
| `NFR-05` | **Chính xác Tài chính & Thời gian** | Tiền tệ dùng `NUMERIC(15,2)` + `decimal.js`, làm tròn VND nhất quán (`DEC-13`); giá vốn `NUMERIC(15,4)`; ID `BIGINT` truyền JSON an toàn dạng string; lưu `TIMESTAMPTZ` và chuẩn hóa báo cáo `Asia/Ho_Chi_Minh`. | `T04, T06, T12, T16` |
| `NFR-06` | **Hiệu năng truy vấn** | Các truy vấn/API phổ biến đạt thời gian phản hồi **< 2 giây** trên môi trường & dataset kiểm thử được mô tả rõ; các index quan trọng có minh chứng `EXPLAIN ANALYZE`. | `T16, T29` |
| `NFR-07` | **UI/UX, Responsive & Accessibility** | Responsive sạch trên 3 breakpoint (`375px`, `768px`, `1440px`), không tràn ngang; mọi màn hình có đủ 4 trạng thái `loading`, `empty`, `error`, `success`; hỗ trợ bàn phím (`Tab`/focus ring), `label` chuẩn, độ tương phản tốt; phong cách Luxury & Minimalism tiếng Việt. | `T18–T28` |
| `NFR-08` | **Khả năng Bảo trì & Kiến trúc** | Modular Monolith tách rõ tầng `routes → middlewares → controllers → services → repositories`; 1 tầng quản lý transaction; không dùng mock thay chức năng nghiệp vụ đã nghiệm thu; mã nguồn rõ ràng, có ESLint/Prettier. | `T03, T06, T17, T28` |
| `NFR-09` | **Vận hành, Backup & Tái lập** | Cấu hình qua biến môi trường (`.env.example` không có secret); migration idempotent có tracking; backup/restore thực tế bằng `pg_dump`/`pg_restore` trên DB test; tài liệu `README.md` cho phép người mới dựng lại trên Windows; deploy online qua HTTPS. | `T03, T04, T29, T30, T31` |
| `NFR-10` | **Bản quyền & An toàn Demo** | Không sử dụng logo, ảnh hoặc tài sản bản quyền của Gucci; mọi ảnh demo có nguồn hợp pháp; dữ liệu mẫu ghi rõ là dữ liệu mẫu; tài khoản admin demo được bảo vệ, không công khai mật khẩu trong Git/README công khai. | `T01, T05, T18, T30, T31` |

---

## 3. Phân tích 5 Vai trò (RBAC) & Ma trận Quyền hạn Cấp cao

| Chức năng / Nhóm API | `GUEST` (Chưa ĐN) | `CUSTOMER` | `WAREHOUSE_STAFF` | `ORDER_STAFF` | `PROMOTION_STAFF` | `ADMIN` |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| Xem trang chủ, danh mục, thương hiệu, SP active, Flash Sale, đánh giá công khai | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Đăng ký tài khoản `CUSTOMER` / Đăng nhập | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Hồ sơ cá nhân, đổi mật khẩu, CRUD địa chỉ cá nhân, yêu thích | ❌ | ✅ (của mình) | ✅ (hồ sơ mình) | ✅ (hồ sơ mình) | ✅ (hồ sơ mình) | ✅ (hồ sơ mình) |
| Giỏ hàng, Checkout Preview, Đặt đơn COD | ❌ | ✅ (của mình) | ❌ | ❌ | ❌ | ❌ *(hoặc tài khoản test riêng)* |
| Xem lịch sử đơn & tự hủy đơn (`PENDING`/`CONFIRMED`) | ❌ | ✅ (đơn mình) | ❌ | ❌ | ❌ | ❌ |
| Gửi yêu cầu đổi trả (≤ 7 ngày) & Đánh giá SP đã nhận (tạo/sửa của mình) | ❌ | ✅ (đơn mình) | ❌ | ❌ | ❌ | ❌ |
| Quản lý danh mục, thương hiệu, màu/size, sản phẩm, SKU, ảnh | ❌ | ❌ | Xem | Xem | Xem | ✅ (CRUD) |
| Quản lý khách hàng, nhân viên, gán vai trò, khóa/mở khóa, ẩn đánh giá | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |
| Nhà cung cấp, phiếu nhập/xuất, kiểm kê, ngưỡng tồn, xem giá vốn & lịch sử kho | ❌ | ❌ | ✅ | ❌ *(chỉ xem trạng thái)* | ❌ | ✅ |
| Xuất kho liên kết đơn hàng & nhận/kiểm tra hàng trả / hàng hoàn giao thất bại | ❌ | ❌ | ✅ | ❌ *(chỉ tạo yêu cầu/xem)* | ❌ | ✅ |
| Xác nhận đơn, đóng gói, giao hàng, thu COD, hủy tại `PACKING`/sau đối soát hoàn, duyệt/hoàn tiền/đổi trả | ❌ | ❌ | ❌ | ✅ | ❌ | ✅ |
| Tạo/sửa/bật/tắt 5 loại khuyến mãi & voucher | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ |
| Báo cáo kho & tồn thấp | ❌ | ❌ | ✅ | ❌ | ❌ | ✅ |
| Báo cáo hiệu quả khuyến mãi | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ |
| Báo cáo trạng thái đơn hàng | ❌ | ❌ | ❌ | ✅ | ❌ | ✅ |
| Báo cáo doanh thu, lợi nhuận gộp, bán chạy, khách hàng (tổng hợp) | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |

> **Lưu ý**: Ma trận quyền chi tiết tới từng endpoint (`ACCESS_MATRIX.md`) và quy tắc phối hợp giữa `ORDER_STAFF` ↔ `WAREHOUSE_STAFF` khi xuất kho đơn hàng sẽ được đặc tả đầy đủ ở `T01` và `T02`.

---

## 4. Phân tích đầy đủ 53 Quy tắc Nghiệp vụ (`BR-01` → `BR-53`)

### 4.1. Nhóm Sản phẩm (`BR-01` – `BR-09`)
- **BR-01**: Mỗi sản phẩm thuộc đúng 1 thương hiệu (`brand_id`) và 1 danh mục chính (`category_id`).
- **BR-02**: Mỗi sản phẩm có thể có nhiều hình ảnh (`product_images`) và có ít nhất 1 biến thể (`product_variants`) để mở bán.
- **BR-03**: Mỗi biến thể có mã `SKU` duy nhất toàn hệ thống (`UNIQUE`).
- **BR-04**: Không cho phép 2 biến thể trùng đồng thời bộ ba `(product_id, color_id, size_id)`.
- **BR-05**: Mỗi biến thể có giá bán riêng (`selling_price`); hỗ trợ 3 nhóm kích cỡ: quần áo (`S–XL`), giày (`36–45`), phụ kiện/túi (`One Size`).
- **BR-06**: Giá bán (`selling_price >= 0`) và giá vốn (`average_cost >= 0`, `unit_cost >= 0`) không âm.
- **BR-07**: Chỉ sản phẩm và biến thể trạng thái `ACTIVE` được hiển thị mua và đặt hàng trên storefront.
- **BR-08**: Không xóa vật lý dữ liệu danh mục/thương hiệu/sản phẩm/biến thể đã phát sinh giao dịch; chỉ ẩn/ngưng hoạt động (soft deactivate).
- **BR-09**: Sản phẩm thuộc đúng 9 danh mục thời trang đã xác nhận và có phân loại giới tính (`MEN`, `WOMEN`, `UNISEX`).

### 4.2. Nhóm Tồn kho & Giá vốn (`BR-10` – `BR-19`)
- **BR-10**: Quản lý tồn kho 1–1 theo từng `SKU` (`product_variants` ↔ `inventory`).
- **BR-11**: Theo dõi `quantity_on_hand`, `quantity_reserved`, `quantity_available = on_hand - reserved` (cột sinh tự động); bắt buộc `0 <= quantity_reserved <= quantity_on_hand`.
- **BR-12**: Mỗi SKU có ngưỡng cảnh báo tồn thấp riêng (`low_stock_threshold >= 0`), mặc định là `5`.
- **BR-13**: Khi đặt đơn thành công, khóa dòng tồn theo thứ tự SKU nhất quán và tăng `quantity_reserved` ngay (không giảm `quantity_on_hand`).
- **BR-14**: Khi hủy đơn trước xuất kho, giải phóng `quantity_reserved` đúng 1 lần (idempotent), không đổi `quantity_on_hand`.
- **BR-15**: Khi xuất kho cho đơn hàng, giảm đồng thời `quantity_on_hand` và `quantity_reserved` cùng một lượng trong 1 transaction (không trừ 2 lần), đồng thời snapshot `unit_cost` vào `order_items`.
- **BR-16**: Khi giao hàng thất bại (`DELIVERY_FAILED`), **không tự động cộng lại tồn kho**; chỉ hoàn tồn hàng đạt sau khi kho xác nhận nhận và kiểm tra hàng hoàn về (`DEC-18`).
- **BR-17**: Mọi biến động kho đều phải ghi vào `stock_movements` kèm tham chiếu chứng từ nguồn, `delta_on_hand`, `delta_reserved`, giá vốn, người thực hiện (`actor_id`) và thời gian (`TIMESTAMPTZ`).
- **BR-18**: Phiếu nhập/xuất đã chốt (`POSTED`) là bất biến và không được post lặp. Phiếu kiểm kê ghi `expected_qty`, `counted_qty`, `adjustment_qty`, lý do và người duyệt; kiểm tra thay đổi kể từ lúc đếm và cấm điều chỉnh làm `on_hand < reserved`.
- **BR-19**: Giá vốn tính theo bình quân gia quyền di động (`(old_qty * old_cost + in_qty * in_cost) / (old_qty + in_qty)`); hàng trả đạt yêu cầu nhập lại theo giá vốn gốc lúc xuất và tính lại bình quân. Mọi thao tác kho/đơn/đổi trả chạy nguyên tử trong Transaction, có lỗi phải `ROLLBACK` toàn bộ.

### 4.3. Nhóm Khuyến mãi (`BR-20` – `BR-29`)
- **BR-20**: Hỗ trợ 5 loại khuyến mãi: `PERCENTAGE`, `FLASH_SALE`, `BUY_X_GET_Y`, `VOUCHER`, `FREE_SHIPPING`.
- **BR-21**: Mọi chương trình có khung thời gian hiệu lực hợp lệ (`start_at < end_at`) và trạng thái hoạt động; chỉ áp dụng trong khoảng thời gian hiệu lực.
- **BR-22**: Kiểm soát tổng lượt dùng (`usage_limit`), lượt mỗi khách (`per_user_limit`) và quota SKU Flash Sale (`DEC-11`) dưới khóa đồng thời.
- **BR-23**: Quà tặng `BUY_X_GET_Y` theo SKU phải đủ tồn khả dụng (`DEC-12`), được giữ `reserved` khi đặt đơn và xuất kho như hàng thường (`is_gift = true`).
- **BR-24**: Mã `VOUCHER` duy nhất (`UNIQUE`), kiểm tra `min_order_value`, `max_discount`, tổng lượt dùng và lượt mỗi khách.
- **BR-25**: `FREE_SHIPPING` miễn tối đa bằng phí ship hiện hành (`30.000 VND`) khi đơn thỏa ngưỡng (`DEC-10`).
- **BR-26**: Kết hợp ưu đãi: tối đa 1 ưu đãi trực tiếp/sản phẩm (`DEC-09`), tối đa 1 `VOUCHER` + 1 `FREE_SHIPPING`/đơn; được kết hợp ưu đãi trực tiếp với voucher và freeship.
- **BR-27**: Thứ tự tính bắt buộc: `Giá gốc → Ưu đãi trực tiếp SP/quà → Voucher → Phí ship (30.000) → Freeship`.
- **BR-28**: Giá trị giảm không vượt quá giá trị hợp lệ tương ứng; tổng tiền thanh toán COD không âm.
- **BR-29**: Lưu snapshot số tiền giảm (tổng và phân bổ dòng hàng theo `DEC-13`) và `promotion_usages`; hủy đơn hợp lệ giải phóng lượt dùng đúng 1 lần; không xóa chương trình đã phát sinh usage.

### 4.4. Nhóm Đơn hàng & Thanh toán COD (`BR-30` – `BR-39`)
- **BR-30**: Bắt buộc đăng nhập, có giỏ hàng hợp lệ (SKU `ACTIVE`, `quantity > 0`) và địa chỉ nhận hàng hợp lệ mới được đặt đơn.
- **BR-31**: Chỉ hỗ trợ thanh toán **COD**; phí ship mặc định **30.000 VND/đơn**.
- **BR-32**: Toàn bộ giá bán, tồn kho, khuyến mãi, quà tặng, phí ship và tổng thanh toán do server tính lại tại thời điểm đặt hàng; không tin dữ liệu giá từ Frontend.
- **BR-33**: Lưu snapshot địa chỉ nhận, thông tin sản phẩm/SKU/màu/size, đơn giá, giảm giá, tổng tiền trên `orders` và `order_items`.
- **BR-34**: Chuỗi trạng thái chuẩn: `PENDING → CONFIRMED → PACKING → SHIPPING → DELIVERED → COMPLETED`; từ chối mọi chuyển đổi trái luồng.
- **BR-35**: Khách chỉ tự hủy đơn ở `PENDING` hoặc `CONFIRMED` (trước `PACKING`), giải phóng `reserved` và lượt dùng KM.
- **BR-36**: Nhân viên đơn hàng (`ORDER_STAFF`/`ADMIN`) có quyền hủy ở `PENDING`, `CONFIRMED`, `PACKING` (trước xuất kho) và phải ghi lý do.
- **BR-37**: `SHIPPING → DELIVERY_FAILED` cho phép giao lại (`DEC-18`), chỉ chuyển `CANCELLED` sau khi kho đã nhận và kiểm tra đối soát hàng hoàn.
- **BR-38**: Mọi thay đổi trạng thái đơn phải ghi `order_status_history` (trạng thái cũ/mới, `actor_id`, lý do, thời gian).
- **BR-39**: Chỉ ghi nhận doanh thu khi đơn giao thành công (`DELIVERED`/`COMPLETED`) **và** COD đã thu (`payments.status = 'COLLECTED'`, idempotent); đơn chuyển `COMPLETED` sau khi xác nhận giao và thu tiền.

### 4.5. Nhóm Đổi trả & Hoàn tiền (`BR-40` – `BR-48`)
- **BR-40**: Khách gửi yêu cầu đổi/trả trong vòng **7 ngày** kể từ `delivered_at`, cho toàn bộ hoặc một phần đơn hàng, bắt buộc có lý do.
- **BR-41**: Tổng số lượng đang xử lý + đã chấp nhận trên từng `order_item` không vượt quá số lượng đã mua còn đủ điều kiện.
- **BR-42**: Luồng trạng thái đổi trả chuẩn: `REQUESTED → APPROVED` (hoặc `REJECTED`) `→ RECEIVED → INSPECTED → RESOLVED`.
- **BR-43**: Nhân viên đơn hàng duyệt/từ chối yêu cầu; nhân viên kho nhận và kiểm tra chất lượng hàng trả.
- **BR-44**: Chỉ hàng trả đạt chuẩn (`GOOD`, `restock_qty`) được nhập lại tồn bán được theo giá vốn gốc lúc xuất và tính lại giá vốn bình quân.
- **BR-45**: Hàng trả không đạt (`DEFECTIVE_STORE`, `DAMAGED_BY_CUSTOMER`) không làm tăng `quantity_on_hand` (`DEC-16`).
- **BR-46**: Hoàn tiền mô phỏng lưu trong `refunds` kèm số tiền, `return_id`, `payment_id`, `processed_by`, `refunded_at`; chống hoàn lặp.
- **BR-47**: Tổng số tiền hoàn không bao giờ vượt quá số tiền COD đã thu của đơn hàng (`DEC-14`, `DEC-15`).
- **BR-48**: Đổi hàng thực hiện bằng trả hàng + tạo đơn thay thế liên kết (`replacement_for_order_id`), kiểm tra tồn kho mới, xử lý chênh lệch và không ghi doanh thu 2 lần (`DEC-17`).

### 4.6. Nhóm Đánh giá (`BR-49` – `BR-53`)
- **BR-49**: Chỉ khách đã mua và đã nhận hàng (`DELIVERED`/`COMPLETED`) mới được tạo đánh giá.
- **BR-50**: Điểm đánh giá `rating` là số nguyên từ `1` đến `5`.
- **BR-51**: Mỗi chi tiết đơn hàng (`order_item_id`) chỉ được tạo tối đa 1 đánh giá (`UNIQUE`).
- **BR-52**: Khách hàng chỉ được chỉnh sửa đánh giá do chính mình tạo (ownership check ở server).
- **BR-53**: `ADMIN` có quyền ẩn/hiện đánh giá vi phạm (không xóa vật lý mất kiểm toán).

### 4.7. Các quy tắc còn thiếu/chưa rõ phát hiện từ SRS & Giải pháp đề xuất
Qua rà soát kỹ `docs/SRS.md` (§4.1, §5.1, §5.3, §7.3, §11.3), đã phát hiện **16 điểm chính sách/kỹ thuật cần chốt** và đã biên soạn phương án mặc định rõ ràng tại [docs/DECISIONS.md](DECISIONS.md) (`DEC-09` → `DEC-24`):
1. Ưu tiên khuyến mãi trực tiếp & quy tắc tie-break (`DEC-09`).
2. Căn cứ ngưỡng `min_order_value` cho Voucher vs Freeship (`DEC-10`).
3. Cơ chế quota Flash Sale cấp SKU vs cấp chương trình (`DEC-11`).
4. Xử lý khi hết tồn kho quà tặng lúc preview và lúc tranh chấp submit (`DEC-12`).
5. Phân bổ Voucher xuống từng dòng `order_items` (Largest Remainder) & quy tắc làm tròn VND (`DEC-13`).
6. Hoàn phí vận chuyển khi trả toàn phần do lỗi cửa hàng vs khách đổi ý (`DEC-14`).
7. Xử lý/khấu trừ quà tặng `BUY_X_GET_Y` khi trả hàng một phần làm mất điều kiện (`DEC-15`).
8. Phân loại chất lượng hàng trả (`GOOD` / `DEFECTIVE_STORE` / `DAMAGED_BY_CUSTOMER`) và quy tắc hoàn tiền hàng lỗi (`DEC-16`).
9. Quy trình đổi hàng (`EXCHANGE`), đơn thay thế, tính chênh lệch và chống double count doanh thu (`DEC-17`).
10. Số lần giao lại tối đa và bước đối soát kho trước khi hủy sau `DELIVERY_FAILED` (`DEC-18`).
11. Định nghĩa toán học cho doanh thu hàng hóa, phí ship, refund theo ngày hoàn, COGS quà & đảo COGS (`DEC-19`).
12. Chiến lược JWT + HttpOnly Cookie + CSRF + `token_version` thu hồi tức thì (`DEC-20`).
13. DB local Windows (PostgreSQL + pgAdmin 4 / Docker) và StorageAdapter cho ảnh (`DEC-21`).
14. Kế hoạch Hosting Free Tier (`DEC-22` — chốt chính thức ở `T30`).
15. Nguyên tắc giữ 36 bảng nền và bổ sung cột audit/idempotency/phân bổ (`DEC-23` — chốt DDL ở `T02`).
16. Tương thích Node.js `v26.13.0` hiện có vs Node 22 LTS dự phòng (`DEC-24`).

---

## 5. Tổng quan Kiến trúc, CSDL nền & 34 Nhóm Màn hình

### 5.1. Kiến trúc 3 tầng — Modular Monolith
```mermaid
flowchart LR
  FE["Presentation Layer\nReact + Vite + Tailwind + React Router\n(Storefront 17 + Admin 17)"]
  API["Application Layer\nNode.js + Express (REST /api/v1)\nRoutes -> Middlewares -> Controllers -> Services -> Repositories"]
  DB[("Database Layer\nPostgreSQL + pg (SQL tham số hóa)\n36 bảng · 10 Views · 8 Functions · 8 Procedures · 6 nhóm Triggers")]
  IMG["Storage Adapter\nLocal Dev (uploads/) / Prod (Cloudinary)"]

  FE -- "HTTPS JSON + Cookie/CSRF" --> API
  API -- "pg Pool / withTransaction(client)" --> DB
  API -- "Upload/Serve Image" --> IMG
```

### 5.2. Tóm tắt 39 Bảng (36 Bảng nền SRS + 3 Bảng mở rộng) & 32 Đối tượng SQL Nâng cao (SRS §6–§8)
- **Nhóm 1 — Tài khoản & Sản phẩm (12 bảng)**: `roles`, `users`, `user_roles`, `addresses`, `categories`, `brands`, `products`, `colors`, `sizes`, `product_variants`, `product_images`, `wishlists`.
- **Nhóm 2 — Kho hàng (9 bảng)**: `suppliers`, `inventory`, `stock_receipts`, `stock_receipt_items`, `stock_issues`, `stock_issue_items`, `stock_movements`, `stock_checks`, `stock_check_items`.
- **Nhóm 3 — Giỏ hàng & Đơn hàng (6 bảng)**: `carts`, `cart_items`, `orders`, `order_items`, `order_status_history`, `payments`.
- **Nhóm 4 — Khuyến mãi (5 bảng nền + 1 mở rộng)**: `promotions`, `promotion_products`, `vouchers`, `promotion_gifts`, `promotion_usages`, `user_saved_vouchers` (`010`).
- **Nhóm 5 — Đổi trả & Đánh giá (4 bảng nền + 1 lịch sử)**: `returns`, `return_items`, `refunds`, `reviews`, `return_status_history` (`004`, duyệt tại Gate 2).
- **Kỹ thuật (1 bảng)**: `schema_migrations` (`migrate.js`).
- **Tổng số đối tượng PostgreSQL thực tế (kiểm chứng `T38` qua 11 migrations `001–011`)**: **39 bảng**, **10 Views**, **15 Functions** (`8` domain + `7` trigger functions), **8 Procedures**, **25 Triggers** (`6` nhóm nghiệp vụ + `19` timestamp), **98 Indexes** (gồm `uq_product_images_one_primary`), **258 Constraints**.
- **Đối tượng SQL nâng cao**:
  - **10 Views**: `vw_product_catalog`, `vw_inventory_summary`, `vw_low_stock`, `vw_order_details`, `vw_daily_revenue`, `vw_monthly_revenue`, `vw_monthly_profit`, `vw_best_selling_products`, `vw_customer_statistics`, `vw_promotion_performance`.
  - **8 Functions**: `fn_calculate_average_cost`, `fn_get_available_stock`, `fn_validate_voucher`, `fn_calculate_discount`, `fn_calculate_order_total`, `fn_check_return_eligibility`, `fn_check_review_eligibility`, `fn_calculate_refund`.
  - **8 Procedures**: `sp_receive_stock`, `sp_issue_stock`, `sp_create_order`, `sp_cancel_order`, `sp_confirm_delivery`, `sp_process_return`, `sp_process_refund`, `sp_adjust_inventory`.
  - **6 nhóm Triggers**: `trg_update_timestamp`, `trg_inventory_audit`, `trg_order_status_history`, `trg_validate_order_transition`, `trg_validate_review`, `trg_validate_return`.

### 5.3. Danh mục 34 Nhóm Màn hình (17 Storefront + 17 Admin)
- **Storefront (17)**: (1) Trang chủ, (2) Danh sách sản phẩm (Nam/Nữ/Danh mục/Tìm kiếm), (3) Chi tiết sản phẩm (chọn màu/size/SKU), (4) Thương hiệu, (5) Flash Sale, (6) Yêu thích, (7) Giỏ hàng, (8) Checkout (địa chỉ/voucher/COD), (9) Đặt hàng thành công, (10) Đăng nhập, (11) Đăng ký, (12) Hồ sơ cá nhân & đổi mật khẩu, (13) Sổ địa chỉ, (14) Lịch sử đơn hàng, (15) Chi tiết đơn & hủy đơn, (16) Yêu cầu & theo dõi đổi trả, (17) Đánh giá sản phẩm.
- **Admin Backoffice (17)**: (1) Dashboard KPI tổng quan, (2) Quản lý sản phẩm, (3) Quản lý danh mục, (4) Quản lý thương hiệu, (5) Quản lý biến thể/SKU/ảnh, (6) Quản lý tồn kho & cảnh báo, (7) Phiếu nhập kho, (8) Phiếu xuất kho, (9) Kiểm kê & điều chỉnh, (10) Nhà cung cấp, (11) Quản lý đơn hàng & COD, (12) Quản lý đổi trả & hoàn tiền, (13) Quản lý khuyến mãi, (14) Quản lý voucher, (15) Quản lý khách hàng, (16) Quản lý nhân viên & phân quyền, (17) Trung tâm báo cáo (7 nhóm báo cáo).

---

## 6. Quan hệ Phụ thuộc giữa các Module & Biểu đồ Phụ thuộc (`T00–T31`)

### 6.1. Phụ thuộc giữa các Module nghiệp vụ
```mermaid
flowchart TD
  M1["Auth & RBAC (FR-01)"] --> M2["Catalog & SKU (FR-02)"]
  M2 --> M3["Inventory & Costing (FR-03)"]
  M2 --> M5["Promotions & Vouchers (FR-05)"]
  M3 --> M4["Cart & Pricing Engine (FR-04)"]
  M5 --> M4
  M1 --> M4
  M4 --> M6["Orders & COD Lifecycle (FR-06)"]
  M3 --> M6
  M5 --> M6
  M6 --> M7["Returns, Refunds, Exchanges & Reviews (FR-07)"]
  M3 --> M7
  M3 --> M8["SQL Advanced & Reports (FR-08)"]
  M5 --> M8
  M6 --> M8
  M7 --> M8
```

### 6.2. Biểu đồ Phụ thuộc Task & 6 Cổng Phê duyệt (`T00–T31`)
```mermaid
flowchart TD
  subgraph P1["Giai đoạn 1: Phân tích & Thiết kế (Chỉ tài liệu)"]
    T00["T00: Khởi động & Lập kế hoạch"] --> G1{{"GATE 1: Duyệt DEC-09..24"}}
    G1 --> T01["T01: Use Case, DFD, State Machine, UI Spec"]
    T01 --> T02["T02: ERD 36 bảng, 3NF, Data Dictionary, OpenAPI"]
    T02 --> G2{{"GATE 2: Duyệt ERD & API Contract"}}
  end

  subgraph P2["Giai đoạn 2: Khởi tạo & Cơ sở dữ liệu"]
    G2 --> T03["T03: Repo, môi trường local, health/ready"]
    T03 --> T04["T04: Schema PostgreSQL & ràng buộc"]
    T04 --> T05["T05: Seed mẫu & 3 DB Roles"]
  end

  subgraph P3["Giai đoạn 3: Backend Modular Monolith"]
    T05 --> T06["T06: API Foundation, tx, validation, test harness"]
    T06 --> T07["T07: Auth, JWT/Cookie, RBAC"]
    T07 --> T08["T08: Catalog & Upload ảnh"]
    T08 --> T09["T09: Supplier, Nhập kho & Giá vốn BQ"]
    T09 --> T10["T10: Xuất kho, Kiểm kê & Cảnh báo tồn"]
    T10 --> T11["T11: Khuyến mãi & Voucher (5 loại)"]
    T11 --> T12["T12: Pricing Engine, Giỏ hàng & Preview"]
    T12 --> T13["T13: Tạo đơn COD & Concurrency Reserve"]
    T13 --> T14["T14: Vòng đời đơn, Xuất kho, COD & Hủy"]
    T14 --> T15["T15: Đổi trả, Hoàn tiền, Đơn thay thế & Review"]
    T15 --> T16["T16: 10 Views, 8 Funcs, 8 Procs, 6 Triggers & Reports"]
    T16 --> T17["T17: Backend QA & Security Audit (TC-01..18)"]
    T17 --> G3{{"GATE 3: Backend Pass (0 Crit/High)"}}
  end

  subgraph P4["Giai đoạn 4: Frontend Storefront & Admin"]
    G3 --> T18["T18: Frontend Foundation & Design System LUCID"]
    T18 --> T19["T19: Storefront Home, Catalog, Detail"]
    T19 --> T20["T20: Storefront Account, Address, Wishlist"]
    T20 --> T21["T21: Storefront Cart, Checkout, Order COD"]
    T21 --> T22["T22: Storefront Order Tracking, Return, Review"]
    T22 --> T23["T23: Admin Shell, Users & Catalog"]
    T23 --> T24["T24: Admin Suppliers & Inventory"]
    T24 --> T25["T25: Admin Promotions & Vouchers"]
    T25 --> T26["T26: Admin Orders & Returns"]
    T26 --> T27["T27: Admin Dashboard & 7 Báo cáo"]
  end

  subgraph P5["Giai đoạn 5: E2E QA, Bảo mật, Deploy & Bảo vệ"]
    T27 --> T28["T28: E2E Playwright/Browser & UI Polish"]
    T28 --> T29["T29: OWASP, EXPLAIN ANALYZE, Backup/Restore, RC"]
    T29 --> G4{{"GATE 4: Duyệt RC + Hosting & Chi phí"}}
    G4 --> T30["T30: Deploy Online HTTPS & Smoke Test"]
    T30 --> G5{{"GATE 5: Xác minh URL thật"}}
    G5 --> T31["T31: Báo cáo cuối, Demo Script & Nghiệm thu"]
    T31 --> G6{{"GATE 6: Nghiệm thu cuối"}}
  end
```

---

## 7. Cấu trúc Phân rã Công việc (WBS) & Chia Subtask (`T00–T31`)

> Nguyên tắc: Chia nhỏ công việc thành các giai đoạn `T00` → `T31` và các subtask (`.1`, `.2`, `.3`...) để dễ triển khai từng bước và kiểm thử độc lập. Chi tiết tiêu chí nghiệm thu của từng hạng mục nằm tại [docs/TASKS.md](TASKS.md).

### Giai đoạn 1 — Phân tích & Thiết kế (`T00–T02`, chỉ lập tài liệu)
- **`T00` — Khởi động dự án và lập kế hoạch**
  - `T00.1`: Đọc tài liệu đặc tả nguồn (`SRS.md`, `README.md`), kiểm tra môi trường Windows & phiên bản thư viện ổn định.
  - `T00.2`: Phân tích phạm vi, 8 FR, 10 NFR, 5 vai trò, 53 BR, 36 bảng nền, 34 nhóm màn hình và các điểm chính sách mở.
  - `T00.3`: Soạn `PLAN.md`, `TASKS.md`, `DECISIONS.md`, `RISKS.md`, `traceability.md`, `PROGRESS.md` và dừng tại **Gate 1**.
- **`T01` — Phân tích hệ thống và thiết kế UX/Use Case** *(Phụ thuộc: `T00` + Gate 1)*
  - `T01.1`: Viết đặc tả Use Case đầy đủ theo 5+1 actor (`docs/use-cases.md`) và ma trận phân quyền chi tiết (`docs/ACCESS_MATRIX.md`).
  - `T01.2`: Vẽ DFD mức ngữ cảnh & mức 1 cho luồng Kho–KM–Đơn (`docs/dfd.md`) và State Machine cho Đơn hàng, Chứng từ kho, Thanh toán COD, Đổi trả (`docs/state-machines.md`).
  - `T01.3`: Thiết kế Design System LUCID, Sitemap 17+17 nhóm màn hình và mô tả Wireframe điều hướng (`docs/UI_SPEC.md`).
- **`T02` — ERD vật lý, 3NF, từ điển dữ liệu và hợp đồng API** *(Phụ thuộc: `T01`)*
  - `T02.1`: Thiết kế ERD vật lý 36 bảng nền + các cột audit/idempotency/phân bổ (`docs/ERD.md`) và chứng minh chuẩn hóa 3NF + snapshot (`docs/NORMALIZATION.md`).
  - `T02.2`: Viết Từ điển dữ liệu đầy đủ cột/kiểu/ràng buộc/index/on-delete (`docs/DATA_DICTIONARY.md`) và ma trận trách nhiệm Procedure/Function/Trigger/Transaction.
  - `T02.3`: Viết hợp đồng REST API chuẩn OpenAPI 3.x (`docs/openapi.yaml`) bao phủ toàn bộ endpoint `/api/v1` và dừng tại **Gate 2**.

### Giai đoạn 2 — Khởi tạo Repository & Cơ sở dữ liệu (`T03–T05`)
- **`T03` — Khởi tạo repository và môi trường local** *(Phụ thuộc: `T02` + Gate 2)*
  - `T03.1`: Khởi tạo Git, `.gitignore`, `.env.example`, cấu trúc thư mục `frontend/`, `backend/`, `database/`, `scripts/`.
  - `T03.2`: Khởi tạo project Vite+React+Tailwind và Express+`pg`, pin `package-lock.json`, cài ESLint/Prettier, kiểm chứng tương thích Node.js (`DEC-24`).
  - `T03.3`: Thiết lập `pg` Pool, endpoint `/health` & `/ready` kết nối DB thật, cấu hình Vite proxy và hướng dẫn chạy Windows (kèm tùy chọn `docker-compose.yml`).
- **`T04` — Tạo schema PostgreSQL và ràng buộc** *(Phụ thuộc: `T03`)*
  - `T04.1`: Xây dựng cơ chế migration SQL idempotent có bảng tracking (`schema_migrations`).
  - `T04.2`: Viết các file migration SQL theo đúng thứ tự FK cho 36 bảng, `BIGINT` identity, `NUMERIC`, `TIMESTAMPTZ`, cột sinh `quantity_available`, các `CHECK`/`UNIQUE`/partial unique.
  - `T04.3`: Chạy migration trên `lucid_test` sạch, viết test SQL xác nhận ràng buộc (trùng email/SKU/active cart, `reserved > on_hand`, FK, rollback, idempotent re-run).
- **`T05` — Dữ liệu mẫu, role DB và truy vấn cơ bản** *(Phụ thuộc: `T04`)*
  - `T05.1`: Viết script tạo 3 DB roles (`lucid_owner`, `lucid_app`, `lucid_report_reader`) với `GRANT`/`REVOKE` tối thiểu và kiểm thử quyền đọc/ghi.
  - `T05.2`: Viết seed tái lập (không trùng, mật khẩu từ biến môi trường local) cho 5 roles, 9 danh mục, nhiều thương hiệu, màu/size, 20–30 sản phẩm đa SKU, nhà cung cấp, tài khoản demo 5 vai trò.
  - `T05.3`: Tách DB `lucid_dev` & `lucid_test`, xác minh truy vấn mẫu bằng `psql`/pgAdmin và cập nhật hướng dẫn.

### Giai đoạn 3 — Backend Modular Monolith (`T06–T17`)
- **`T06` — Nền tảng API, middleware, chuẩn lỗi và kiểm thử** *(Phụ thuộc: `T05`)*
  - `T06.1`: Tách `app.js` (factory) và `server.js`, khung `routes/controllers/services/repositories`, helper `withTransaction(client)`.
  - `T06.2`: Tích hợp Helmet, CORS allowlist, rate limit, Pino logger (redact secret), Zod validation, chuẩn phản hồi lỗi/pagination/BIGINT string/decimal.
  - `T06.3`: Thiết lập Vitest + Supertest chạy trên `lucid_test`, viết test `/health`, malformed JSON, invalid input, error mapping và transaction rollback.
- **`T07` — Đăng ký, đăng nhập, JWT và RBAC** *(Phụ thuộc: `T06`)*
  - `T07.1`: Triển khai `register`, `login`, `refresh`, `logout`, `me`, `change-password` với bcrypt, HttpOnly Cookie + CSRF + `token_version` (`DEC-20`), rate limit login.
  - `T07.2`: Xây dựng middleware `authenticate`, `requireRoles(...)`, `requireOwnership` và API admin quản lý nhân viên/khách/vai trò/khóa tài khoản.
  - `T07.3`: Viết integration test đầy đủ 5 roles: 401/403, token hết hạn/thu hồi, IDOR, chống tự nâng quyền khi đăng ký, không lộ `password_hash`.
- **`T08` — Catalog sản phẩm và hình ảnh** *(Phụ thuộc: `T07`)*
  - `T08.1`: CRUD admin cho `categories`, `brands`, `colors`, `sizes`, `products`, `product_variants` (tự tạo dòng `inventory` trong cùng transaction), soft deactivate khi có giao dịch.
  - `T08.2`: Tầng `StorageAdapter` (local dev) + upload/xóa/sắp xếp `product_images` kiểm tra MIME thực & giới hạn 5MB.
  - `T08.3`: Public API `/products` (search/filter/sort/pagination) & `/products/:slug` chỉ trả item `ACTIVE`, không lộ giá vốn; viết test đầy đủ.
- **`T09` — Nhà cung cấp, nhập kho và giá vốn** *(Phụ thuộc: `T08`)*
  - `T09.1`: CRUD `suppliers` và tạo/sửa `stock_receipts` + `stock_receipt_items` ở trạng thái `DRAFT`.
  - `T09.2`: Cài đặt `fn_calculate_average_cost`, `sp_receive_stock`, audit `stock_movements`, chốt phiếu `POSTED` (khóa SKU tăng dần, chống post lặp, bất biến sau post).
  - `T09.3`: Tạo tồn đầu kỳ cho dữ liệu demo qua phiếu nhập thật; viết test ví dụ `100×150k + 50×180k = 160k`, lỗi 1 dòng rollback, post lặp, concurrent receipt và RBAC.
- **`T10` — Xuất kho, kiểm kê, tồn và cảnh báo** *(Phụ thuộc: `T09`)*
  - `T10.1`: API & `sp_issue_stock` cho phiếu xuất ngoài đơn (chỉ dùng `available`, không xâm phạm `reserved`), snapshot giá vốn, chống post lặp.
  - `T10.2`: API kiểm kê `stock_checks` + `sp_adjust_inventory` (phát hiện stale count, lý do/duyệt, cấm điều chỉnh làm `on_hand < reserved`).
  - `T10.3`: API tồn kho, lịch sử `stock_movements`, ngưỡng cảnh báo theo SKU và views `vw_inventory_summary`, `vw_low_stock`; viết test đầy đủ.
- **`T11` — Quản lý khuyến mãi và voucher** *(Phụ thuộc: `T10`)*
  - `T11.1`: CRUD admin cho 5 loại KM (`PERCENTAGE`, `FLASH_SALE`, `BUY_X_GET_Y`, `VOUCHER`, `FREE_SHIPPING`), scope `promotion_products` (gồm `quantity_limit`), `promotion_gifts`, `vouchers`.
  - `T11.2`: Validation nghiệp vụ theo từng loại (`start_at < end_at`, trùng mã voucher, bật/tắt, chặn xóa khi đã có usage).
  - `T11.3`: Viết test RBAC (`PROMOTION_STAFF`/`ADMIN`), validation và toàn vẹn dữ liệu cho cả 5 loại.
- **`T12` — Pricing engine, giỏ hàng và checkout preview** *(Phụ thuộc: `T11`)*
  - `T12.1`: CRUD `addresses`, `wishlists`, `carts` & `cart_items` (kiểm soát 1 giỏ active/user, ownership).
  - `T12.2`: Cài đặt SQL functions (`fn_get_available_stock`, `fn_validate_voucher`, `fn_calculate_discount`, `fn_calculate_order_total`) và Pricing Engine server (`decimal.js`, `DEC-09` → `DEC-13`).
  - `T12.3`: API `POST /checkout/preview` (read-only, không giữ tồn/quota, trả breakdown đầy đủ + cảnh báo hết quà/hết hạn); viết test ví dụ chuẩn `1.000.000 − 200.000 − 80.000 + 30.000 − 30.000 = 720.000 đ`.
- **`T13` — Tạo đơn COD và giữ tồn trong transaction** *(Phụ thuộc: `T12`)*
  - `T13.1`: Cài đặt `sp_create_order` & API `POST /orders` (tính lại giá/KM trong transaction, khóa `inventory` tăng dần gồm cả SKU quà, khóa quota KM/voucher, giữ `reserved`, tạo snapshot `orders`/`order_items`/`payments`/`promotion_usages`/`order_status_history`, xóa giỏ).
  - `T13.2`: Cơ chế `idempotency_key` theo khách hàng và kiểm tra lệch giá so với preview (`409 CONFLICT`).
  - `T13.3`: Viết test đồng thời thật: 2 khách mua 4 khi tồn 5 (`TC-05`), tranh chấp lượt voucher/Flash Sale cuối, tranh chấp quà cuối (`TC-10`), double retry, tiêm lỗi giữa transaction kiểm chứng rollback (`TC-16`).
- **`T14` — Vòng đời đơn, xuất hàng, thu COD và hủy** *(Phụ thuộc: `T13`)*
  - `T14.1`: API xem danh sách/chi tiết đơn (ownership cho khách, phân quyền cho nhân viên) và trigger kiểm soát chuyển trạng thái + ghi `order_status_history`.
  - `T14.2`: Xuất kho liên kết đơn hàng (giảm đồng thời `on_hand` & `reserved`, snapshot `unit_cost`, chống xuất lặp `TC-07`) và `sp_confirm_delivery` (giao hàng, giao thất bại, giao lại ≤ 3 lần, thu COD idempotent, hoàn thành `COMPLETED`).
  - `T14.3`: `sp_cancel_order` (khách hủy trước `PACKING`, nhân viên hủy `PACKING` trước xuất, hoàn tồn đối soát kho sau `DELIVERY_FAILED` theo `DEC-18`); test toàn bộ transition hợp lệ/sai & idempotency.
- **`T15` — Đổi trả, hoàn tiền, đơn thay thế và đánh giá** *(Phụ thuộc: `T14`)*
  - `T15.1`: Cài đặt `fn_check_return_eligibility`, `fn_calculate_refund`, `sp_process_return`, `sp_process_refund`, trigger `trg_validate_return`; API đổi trả trong 7 ngày, khóa `order_item`/`payment` chống trả/hoàn vượt.
  - `T15.2`: Luồng duyệt → kho nhận/kiểm tra (`GOOD`/`DEFECTIVE_STORE`/`DAMAGED_BY_CUSTOMER` theo `DEC-16`), nhập lại hàng đạt theo giá vốn gốc, thu hồi/khấu trừ quà (`DEC-15`), hoàn phí ship có điều kiện (`DEC-14`), tạo đơn thay thế chống double count (`DEC-17`).
  - `T15.3`: Cài đặt `fn_check_review_eligibility`, `trg_validate_review` và API đánh giá 1–5 sao (tạo/sửa cá nhân, Admin ẩn); test `TC-12`, `TC-13`, `TC-14`, `TC-18`.
- **`T16` — Views, Functions, Procedures, Triggers và báo cáo** *(Phụ thuộc: `T15`)*
  - `T16.1`: Đối chiếu đủ 10 Views, 8 Functions, 8 Procedures, 6 nhóm Triggers trong SRS; hoàn thiện các đối tượng báo cáo còn lại mà không viết trùng lặp.
  - `T16.2`: Thiết lập index dựa trên query thực tế + kiểm tra `EXPLAIN ANALYZE`, cập nhật `GRANT` cho `lucid_report_reader` và `lucid_app`.
  - `T16.3`: Triển khai 7 API báo cáo `/api/v1/admin/reports/*` theo `DEC-19` (múi giờ `Asia/Ho_Chi_Minh`, chống JOIN double count); kiểm chứng với **fixture tính tay** (`TC-17`, `TC-18`).
- **`T17` — Kiểm thử và rà soát toàn bộ Backend** *(Phụ thuộc: `T16`)*
  - `T17.1`: Chạy migration từ sạch + seed + toàn bộ bộ test SQL/API trên `lucid_test`; đối chiếu contract `openapi.yaml` với API thực.
  - `T17.2`: Rà soát đầy đủ `TC-01` → `TC-18` + các test concurrency/idempotency/RBAC/IDOR/DB role.
  - `T17.3`: Xuất `docs/BACKEND_QA.md`, sửa hết lỗi Critical/High trong phạm vi và dừng tại **Gate 3**.

### Giai đoạn 4 — Frontend Storefront & Admin (`T18–T27`)
- **`T18` — Frontend foundation và Design System LUCID** *(Phụ thuộc: `T17` + Gate 3)*
  - `T18.1`: Thiết lập React Router, 2 layout (Storefront & Admin), API client (Cookie + CSRF + interceptor 401/refresh), AuthContext & ProtectedRoute theo role.
  - `T18.2`: Thiết lập Design Tokens LUCID (`#111111`, `#F6F4EF`, `#FFFFFF`, `#B49B72`, `#858585`, Cormorant Garamond/Playfair Display + Inter) và thư viện UI cơ bản (`Button`, `Input`, `Dialog`, `Toast`, `Table`, `Skeleton`, `EmptyState`, `ErrorState`).
  - `T18.3`: Kiểm tra responsive 375/768/1440, focus bàn phím và kết nối thử `/api/v1/health`.
- **`T19` — Storefront: trang chủ, catalog và chi tiết** *(Phụ thuộc: `T18`)*
  - `T19.1`: Trang chủ editorial Luxury & Minimalism, trang danh mục Nam/Nữ/9 danh mục, trang Thương hiệu, trang Flash Sale.
  - `T19.2`: Tìm kiếm, lọc (danh mục, thương hiệu, giới tính, màu, size, khoảng giá), sắp xếp, phân trang dùng API thật.
  - `T19.3`: Trang chi tiết sản phẩm (gallery ảnh lazy-load, chọn màu/size đổi SKU/giá/tồn theo thời gian thực, xem đánh giá).
- **`T20` — Storefront: tài khoản, địa chỉ và yêu thích** *(Phụ thuộc: `T19`)*
  - `T20.1`: Màn hình Đăng nhập, Đăng ký, Đăng xuất, tự chuyển hướng giữ `intended path`.
  - `T20.2`: Hồ sơ cá nhân, đổi mật khẩu, CRUD sổ địa chỉ (chọn mặc định).
  - `T20.3`: Danh sách yêu thích (`wishlists`) đồng bộ DB và xử lý rõ 401/403.
- **`T21` — Storefront: giỏ, checkout và đặt hàng** *(Phụ thuộc: `T20`)*
  - `T21.1`: Giỏ hàng (tăng/giảm/xóa SKU, cảnh báo vượt tồn).
  - `T21.2`: Màn hình Checkout (chọn/thêm địa chỉ, áp voucher, hiển thị breakdown giá/ưu đãi/quà tặng/phí ship từ `POST /checkout/preview`, hiển thị thông báo khi giá/tồn/quà thay đổi).
  - `T21.3`: Đặt hàng COD có `submit lock` + `idempotency_key` chống double-click và màn hình đặt hàng thành công đọc dữ liệu đơn thật.
- **`T22` — Storefront: theo dõi đơn, đổi trả và review** *(Phụ thuộc: `T21`)*
  - `T22.1`: Lịch sử đơn hàng, chi tiết đơn (dữ liệu snapshot), timeline trạng thái, nút hủy đơn chỉ hiển thị khi `PENDING`/`CONFIRMED`.
  - `T22.2`: Form gửi yêu cầu đổi/trả (chọn dòng/số lượng/loại/lý do, kiểm tra hạn 7 ngày) và màn hình theo dõi trạng thái đổi trả/hoàn tiền.
  - `T22.3`: Giao diện viết & chỉnh sửa đánh giá 1–5 sao cho từng sản phẩm đã nhận.
- **`T23` — Admin shell, tài khoản và catalog** *(Phụ thuộc: `T22`)*
  - `T23.1`: Admin Shell/Sidebar hiển thị menu động theo 5 vai trò + route guard.
  - `T23.2`: Màn hình CRUD Danh mục, Thương hiệu, Sản phẩm, Biến thể SKU & quản lý upload/sắp xếp hình ảnh.
  - `T23.3`: Màn hình quản lý Khách hàng, Nhân viên, gán vai trò, khóa/mở khóa và kiểm duyệt đánh giá.
- **`T24` — Admin: nhà cung cấp và quản lý kho** *(Phụ thuộc: `T23`)*
  - `T24.1`: Màn hình Nhà cung cấp, Bảng tồn kho (`on_hand`/`reserved`/`available`/`average_cost`, chỉnh ngưỡng cảnh báo, lọc tồn thấp).
  - `T24.2`: Màn hình Phiếu nhập kho (`DRAFT` + xác nhận `POSTED` bất biến) và Phiếu xuất kho.
  - `T24.3`: Màn hình Kiểm kê & điều chỉnh tồn (xử lý lỗi stale count) và Sổ lịch sử biến động `stock_movements`.
- **`T25` — Admin: khuyến mãi và voucher** *(Phụ thuộc: `T24`)*
  - `T25.1`: Form cấu hình động cho 5 loại khuyến mãi (chọn SKU, cấu hình quà tặng, lịch hiệu lực theo múi giờ VN, min/max/limit/priority).
  - `T25.2`: Màn hình quản lý mã Voucher, bật/tắt chương trình và xem thống kê lượt sử dụng thực tế.
- **`T26` — Admin: xử lý đơn và đổi trả** *(Phụ thuộc: `T25`)*
  - `T26.1`: Bảng đơn hàng, lọc trạng thái, xem chi tiết snapshot & lịch sử; các hành động đúng vai trò (`ORDER_STAFF` xác nhận/đóng gói/giao/COD/hủy vs `WAREHOUSE_STAFF` xuất kho/đối soát hàng hoàn).
  - `T26.2`: Màn hình xử lý đổi trả (`APPROVE`/`REJECT`, kho `RECEIVE`/`INSPECT` chọn `condition`, `REFUND` mô phỏng, tạo đơn thay thế `EXCHANGE`) kèm form lý do và xác nhận.
- **`T27` — Dashboard và toàn bộ báo cáo** *(Phụ thuộc: `T26`)*
  - `T27.1`: Dashboard KPI thật và biểu đồ Recharts (Doanh thu, Lợi nhuận gộp, Trạng thái đơn hàng).
  - `T27.2`: 7 trang/tab báo cáo chi tiết (bộ lọc ngày/tháng/năm chuẩn `Asia/Ho_Chi_Minh`, tách doanh thu hàng hóa/ship/refund/COGS, phân quyền báo cáo theo vai trò) đối chiếu khớp fixture SQL.

### Giai đoạn 5 — E2E QA, Bảo mật, Triển khai & Bảo vệ (`T28–T31`)
- **`T28` — Kiểm thử E2E và hoàn thiện UI/UX** *(Phụ thuộc: `T27`)*
  - `T28.1`: Viết và chạy kịch bản E2E Playwright / Browser cho trọn luồng 5 vai trò trên DB test seeded.
  - `T28.2`: Rà soát responsive (375/768/1440), keyboard accessibility, contrast, broken routes/images, console/network errors, rà lại 18 case SRS.
  - `T28.3`: Tạo `docs/E2E_REPORT.md` kèm ảnh minh chứng và sửa toàn bộ lỗi Critical/High.
- **`T29` — Security, performance, backup và release candidate** *(Phụ thuộc: `T28`)*
  - `T29.1`: Rà soát OWASP (JWT/Cookie/CSRF/CORS/SQLi/XSS/Upload/IDOR/DB role), chạy `npm audit` và secret scan.
  - `T29.2`: Đo thời gian phản hồi API phổ biến (< 2s) + chạy `EXPLAIN ANALYZE` an toàn trên dataset test.
  - `T29.3`: Chạy thử backup `pg_dump` và restore sang DB test mới; hoàn thiện `docs/SECURITY.md` và `docs/RELEASE_CHECKLIST.md`; dừng tại **Gate 4**.
- **`T30` — Triển khai online và smoke test** *(Phụ thuộc: `T29` + Gate 4)*
  - `T30.1`: Kiểm tra lại điều khoản/giá hiện tại của Vercel, Render, Neon/Supabase, Cloudinary; xin xác nhận Project Owner.
  - `T30.2`: Cấu hình deploy, danh sách biến môi trường (không secret), SSL DB, CORS/Cookie HTTPS, chạy migration & seed demo an toàn.
  - `T30.3`: Smoke test trên URL HTTPS thật cho cả 5 vai trò, checkout và admin (không công khai mật khẩu admin); dừng tại **Gate 5**.
- **`T31` — Nghiệm thu cuối, tài liệu và bảo vệ đồ án** *(Phụ thuộc: `T30` + Gate 5)*
  - `T31.1`: Đối chiếu chéo toàn bộ SRS, `traceability.md`, 36 bảng, ERD/3NF/Data Dictionary, SQL nâng cao, OpenAPI và `README.md`.
  - `T31.2`: Soạn `docs/FINAL_REPORT.md`, `docs/DEMO_SCRIPT.md` (luồng nhập kho → checkout có KM → xuất kho → COD → đổi trả → báo cáo + concurrency), `docs/KNOWN_LIMITATIONS.md`.
  - `T31.3`: Review độc lập cuối cùng và bàn giao nghiệm thu tại **Gate 6**.

---

## 8. Thư viện và Công cụ Phát triển

### 8.1. Thư viện chính (được pin trong `package-lock.json`)

> **Lưu ý**: Chưa cài bất kỳ gói nào ở `T00`. Phiên bản chính xác sẽ được pin vào `package-lock.json` tại `T03` sau khi kiểm tra tương thích với phiên bản Node.js trên máy.

| Khu vực | Thư viện | Phiên bản ổn định hiện tại | Vai trò & Lưu ý tương thích |
| --- | --- | --- | --- |
| **Frontend Core** | `react` / `react-dom` | `19.3.1` | Xây dựng UI component |
| | `vite` | `8.4.1` | Bundler & dev server nhanh |
| | `tailwindcss` | `4.3.5` | Styling Luxury & Minimalism *(lưu ý dùng cú pháp Tailwind v4 `@import "tailwindcss"` + `@tailwindcss/vite`)* |
| | `react-router-dom` | `7.18.7` | Định tuyến Storefront & Admin + route guards |
| **Frontend UI & Data** | `lucide-react` | `1.86.0` | Bộ icon nét mảnh tối giản phù hợp thẩm mỹ Luxury |
| | `recharts` | `3.11.3` | Biểu đồ doanh thu, lợi nhuận, trạng thái đơn ở `T27` |
| | `zod` | `4.6.7` | Validate form đồng bộ với Backend *(tùy chọn thêm `react-hook-form` ở `T18` nếu cần)* |
| **Backend Core** | `express` | `5.3.0` | REST API server *(Express 5 hỗ trợ async error propagation tự động; cần tuân thủ cú pháp path mới của Express 5)* |
| | `pg` | `8.23.1` | Driver PostgreSQL chính thức, SQL tham số hóa & transaction client |
| | `decimal.js` | `10.6.0` | Tính toán tiền VND & phân bổ voucher chính xác tuyệt đối, không lỗi float |
| | `dotenv` | `18.0.10` | Nạp biến môi trường cục bộ từ `.env` |
| | `pino` | `10.4.0` | Structured logger hỗ trợ `redact` mật khẩu/token/cookie |
| **Backend Auth & Security** | `bcrypt` | `6.0.0` | Băm mật khẩu (`saltRounds = 12`) *(kiểm tra prebuilt binary trên Node 26 tại `T03` theo `DEC-24`)* |
| | `jsonwebtoken` | `9.0.3` | Ký & xác thực Access/Refresh JWT |
| | `zod` | `4.6.7` | Validate params/query/body & ép kiểu an toàn |
| | `helmet` | `8.3.0` | Thiết lập HTTP Security Headers |
| | `cors` | `2.8.6` | Kiểm soát CORS Origin allowlist + credentials |
| | `express-rate-limit` | `8.7.5` | Giới hạn tốc độ đăng nhập & API nhạy cảm |
| | `multer` | `2.5.0` | Xử lý `multipart/form-data` upload ảnh (memory/disk + kiểm tra kích thước) |
| **Testing & QA** | `vitest` | `5.1.2` | Test runner nhanh cho Unit/SQL/API tests |
| | `supertest` | `7.3.2` | Kiểm thử HTTP API trực tiếp trên Express app factory |
| | `@playwright/test` | `1.65.2` | Kiểm thử E2E trình duyệt đa breakpoint ở `T28` |

### 8.2. Công cụ Phát triển, Kiểm thử và Bảo mật

| Loại | Tên | Vai trò trong dự án |
| --- | --- | --- |
| **Runtime & Quản lý gói** | `Node.js`, `npm`, `Git` | Chạy Backend/Frontend, quản lý phụ thuộc và kiểm soát phiên bản nhánh/tag. |
| **Cơ sở dữ liệu** | `PostgreSQL 16/17` (`psql`, `pg_dump`, `pg_restore`), `pgAdmin 4`, `Docker Compose` | Quản trị schema SQL thuần, diễn tập sao lưu/phục hồi và đối chiếu `EXPLAIN ANALYZE`. |
| **Kiểm thử & Chất lượng mã** | `Vitest`, `Supertest`, `Playwright`, `ESLint`, `Prettier` | Kiểm thử tích hợp/concurrency PostgreSQL, kiểm thử E2E đa trình duyệt (Chromium/Firefox/WebKit) và WCAG 2.1 AA. |
| **Bảo mật mã nguồn** | `Gitleaks`, `.githooks`, `scripts/secret-scan.mjs`, GitHub Actions CI | Quét và ngăn rò rỉ khóa bí mật trên mọi commit, push và pull request. |
| **Triển khai & Lưu trữ** | `Vercel`, `Supabase`, `Cloudflare R2` | Hosting Full-Stack cùng origin (`sin1`), PostgreSQL 17 quản trị có TLS CA và lưu trữ ảnh WebP tốc độ cao. |

---

## 9. Hướng dẫn Thiết lập Môi trường Windows (Dành cho người mới)

Hiện trạng máy Windows đã kiểm tra ngày `2026-12-02`:
- Đã có: `Node.js v26.13.0`, `npm 11.20.0`, `Git 2.56.0`, `Docker Desktop 29.9.3`.
- Chưa có: `PostgreSQL` (`psql`, `pg_dump`) và `pgAdmin 4`; chưa khởi tạo `.git`.
- Các task thiết kế **`T00`, `T01`, `T02` chưa cần PostgreSQL** (chỉ làm tài liệu). Bạn nên hoàn tất cài đặt bên dưới **trước khi bắt đầu `T03`**.

### Bước 1 — Cài đặt PostgreSQL + pgAdmin 4 trên Windows *(Cách khuyến nghị cho đồ án CSDL)*
1. Tải bộ cài chính thức **PostgreSQL 16 (hoặc 17)** từ trang chủ [https://www.postgresql.org/download/windows/](https://www.postgresql.org/download/windows/) (EnterpriseDB installer).
2. Khi cài đặt, giữ nguyên tích chọn: **PostgreSQL Server**, **pgAdmin 4**, **Command Line Tools** (`psql`, `pg_dump`, `pg_restore`).
3. Đặt mật khẩu cho superuser `postgres` (ghi nhớ để dùng cục bộ, **không gửi vào chat hoặc Git**); giữ nguyên cổng mặc định `5432`.
4. Thêm thư mục `bin` của PostgreSQL vào biến môi trường `PATH` của Windows (thường là `C:\Program Files\PostgreSQL\16\bin` hoặc `\17\bin`):
   - Nhấn phím Windows → tìm **"Edit the system environment variables"** → **Environment Variables** → chọn `Path` → **Edit** → **New** → dán đường dẫn thư mục `bin` → **OK**.
5. Mở cửa sổ PowerShell mới và kiểm tra:
   ```powershell
   psql --version
   pg_dump --version
   ```

### Bước 1 (Phương án thay thế nhanh) — Chạy PostgreSQL bằng Docker Desktop
Nếu chưa muốn cài trực tiếp ngay, bạn đã có sẵn `Docker Desktop`. Ở `T03`, hệ thống sẽ cung cấp file `docker-compose.yml` để khởi chạy PostgreSQL chỉ với 1 lệnh (`docker compose up -d`). Tuy nhiên, vẫn nên cài **pgAdmin 4** hoặc `psql` client để dễ thao tác trực quan khi làm báo cáo và bảo vệ đồ án.

### Bước 2 — (Dự phòng nếu gặp lỗi `bcrypt` trên Node v26 tại `T03`)
Nếu ở `T03` thư viện `bcrypt` không tương thích với `Node.js v26.13.0`, bạn có thể cài **nvm-windows** ([github.com/coreybutler/nvm-windows](https://github.com/coreybutler/nvm-windows)) rồi chạy:
```powershell
nvm install 22.14.0
nvm use 22.14.0
node -v
```

### Bước 3 — Khởi tạo Git (sẽ thực hiện có kiểm soát ở `T03`)
Không cần tự tạo repo bây giờ; tại `T03`, sau khi `.gitignore` hoàn chỉnh (chặn `.env` và `node_modules`), ta sẽ chạy `git init` và tạo commit đầu tiên sạch sẽ.


## 10. Giai đoạn 6 — Hậu kiểm Khắc phục & Hoàn thiện Sản phẩm (`T32–T41`, `2026-12-03`)

Theo yêu cầu ngày `2026-12-03`, dự án bổ sung lộ trình 10 nhiệm vụ hậu kiểm (`T32–T41`) tính từ checkpoint `checkpoint/pre-remediation-f962ae0` (thực hiện và kiểm chứng toàn bộ trên môi trường cục bộ & các CSDL test riêng biệt trước khi phát hành):

- **`T32`**: Khôi phục phiên single-flight (`AuthContext`/`apiClient`), xử lý giới hạn 72 byte bcrypt bằng `lucid-sha256-bcrypt-v1:` (`DEC-26`), bổ sung Double-Submit CSRF + rate limit (`60 req/15p/IP`) cho `/auth/refresh`.
- **`T33`**: Validation ngày lịch dương thực (`YYYY-MM-DD`, `from <= to`) trên toàn bộ 7 báo cáo (`shared/dateRange.js` → `400`) và decode/re-encode ảnh tĩnh qua `sharp`.
- **`T34`**: Hoàn thiện form chỉnh sửa Admin cho Danh mục, Thương hiệu, Nhà cung cấp, Khuyến mãi 5 loại (khóa thông số tài chính nếu có usage) và giá bán SKU (giữ nguyên snapshot đơn cũ).
- **`T35`**: Migration `011_product_image_primary.sql` (`uq_product_images_one_primary`), quản lý thứ tự & ảnh chính gallery (`PATCH /admin/products/:productId/images`) và phân trang backend + UI đầy đủ trên 6 danh sách Admin.
- **`T36`**: Nâng cấp `Modal` sang native `<dialog>.showModal()` có focus trap/restore, kiểm chứng responsive `375`/`768`/`1024`/`1440px` và `0` lỗi `axe-core` WCAG 2.1 AA.
- **`T37`**: Bộ kiểm thử E2E Playwright tái lập trong repo (`npm run test:e2e`, 16 kịch bản trên DB sạch `lucid_e2e`).
- **`T38`**: Kiểm chứng migration từ sạch (`001–011`), 15 bất biến dữ liệu, hủy đơn đồng thời và diễn tập `pg_dump`/`pg_restore`.
- **`T39`**: Load test cục bộ 8 kịch bản + `EXPLAIN ANALYZE` ([PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md)), unit test cấu hình deploy Vercel/Netlify và read-only live HTTPS smoke test.
- **`T40`**: Đồng bộ 100% tài liệu CSDL (`39` bảng, `11` migrations), `docs/openapi.yaml` (`121` operations), `DECISIONS.md`, `TASKS.md`, `DEPLOYMENT.md`, `KNOWN_LIMITATIONS.md`, `README.md`.
- **`T41`**: Independent Final Audit (review độc lập, chạy lại toàn bộ hồi quy + audit bảo mật, cập nhật `traceability.md`, `TEST_REPORT.md`, `FINAL_REPORT.md`).

Xem chi tiết theo dõi trạng thái từng hạng mục tại [TASKS.md](TASKS.md) và [REMEDIATION.md](REMEDIATION.md).

---

## 11. Giai đoạn 7 — Khắc phục Sau Kiểm toán Độc lập `349bc64` & Phát hành Production (`T43–T48`, `2026-12-03`)

Căn cứ kết quả kiểm toán tại commit `349bc64`, dự án triển khai tiếp 6 nhiệm vụ (`T43–T48`) để xử lý triệt để toàn bộ 2 lỗi Medium & 4 lỗi Low, gia cố bảo mật còn lại, hoàn thiện các chức năng Admin UI theo SRS, mở rộng kiểm thử tự động và phát hành chính thức lên Supabase + GitHub + Vercel:

- **`T43`**: Sửa toàn bộ `NEW-M01` (chặn hạ trạng thái khuyến mãi về `DRAFT`), `NEW-M02` (cho phép xóa trắng về `null` trên trường tùy chọn), `NEW-L01` (validate `best-sellers` `limit` `1..100`), `NEW-L02` (vòng focus `Tab`/`Shift+Tab` tuần hoàn trong `Modal`), `NEW-L03` (`repoRoot` động trong `scripts/e2e-server.mjs`) và `NEW-L04` (`crypto.timingSafeEqual` cho CSRF).
- **`T44`**: Gia cố `POST /auth/login` bằng bộ đếm giới hạn đăng nhập thất bại theo `IP + email` chuẩn hóa (`DEC-20`) và siết khớp chặt định dạng `sharp` vs magic bytes khi upload ảnh.
- **`T45`**: Hoàn thiện giao diện & API Admin theo SRS: thêm Màu sắc/Kích cỡ trên `/admin/variants`, chọn Danh mục cha (`parentId`) trên `/admin/categories`, lọc trạng thái trên `/admin/promotions`, và phân trang/tìm kiếm/lọc trạng thái trên `/admin/vouchers`.
- **`T46`**: Bổ sung regression test Backend (`78 → 85` tests) và mở rộng Playwright E2E (`16 → 22` kịch bản, phủ thêm concurrent 401 refresh trên Chromium thật, Modal wrap-around, Admin SRS UI, `EXCHANGE`, `DELIVERY_FAILED → đối soát → hủy`, `Stock Check`, `BUY_X_GET_Y`).
- **`T47`**: Tái xác minh toàn bộ cục bộ (`127/127` automated tests + fresh DB/backup-restore + OpenAPI `121/121`), áp dụng migration `011_product_image_primary` trên Supabase production, đẩy `main` lên GitHub và phát hành/kiểm chứng trực tuyến chỉ đọc trên Vercel **`https://lucid-fashion-boutique.vercel.app`**.
- **`T48`**: Đồng bộ toàn bộ tài liệu kỹ thuật, OpenAPI, ma trận truy vết (`NFR-09 = VERIFIED`), nhật ký tiến độ và báo cáo nghiệm thu cuối.

---

## 12. Giai đoạn 8 — Khắc phục Kiểm toán Cuối cùng, Gia cố Bảo mật & Phát hành `v1.0.0` → `v1.0.1` (`2026-12-06`)

- Hoàn tất khắc phục toàn bộ `45/45` phát hiện kiểm toán (`C-01..C-03`, `H-01..H-18`, `M-01..M-16`, `L-01..L-08`), ban hành migrations `013_audit_remediation.sql` và `014_audit_final_hardening.sql` trên local & Supabase production (`0` security lints).
- Thiết lập vĩnh viễn lớp bảo vệ secret Git (`.gitignore`, `.gitleaks.toml`, `.githooks/`, `scripts/secret-scan.mjs`, `.github/workflows/secret-scan.yml`, `docs/GIT_SECURITY.md`), phát hành tag **`v1.0.0`** và tiếp nối bằng bản vá **`v1.0.1`** (`3f64baf`) bổ sung xác minh CA TLS Supabase (`DB_SSL_REJECT_UNAUTHORIZED=true`) cùng cơ chế `SAVEPOINT` bounded retry chống trùng mã chứng từ.

---

## 13. Giai đoạn 9 — Clean Rebuild Trọng tâm CSDL, Cloudflare R2 & Ổn định Đa trình duyệt (`v1.1.0` → `v1.1.3`, `2026-12-13 – 12-18`)

- **Nền triển khai**: Tách nhánh sạch `feature/v1.1.0-clean-rebuild` từ `v1.0.1` (`3f64baf`), triển khai chuỗi migration `020–030` (Hạng thành viên 4 bậc chuẩn 3NF, giới hạn đơn hàng & trần 5 đơn `PENDING`, `flash_sales`, `hero_banners`, `recommended_products` 15 vị trí, chuyển lưu trữ ảnh sang **Cloudflare R2 `lucid01`** kèm outbox `storage_cleanup_jobs`, 2 view báo cáo mới, thu hồi quyền `anon`/`authenticated`) và phát hành **`v1.1.0`** (`85ef922`).
- **Hoàn thiện `v1.1.1` → `v1.1.3` (`031–035`)**: Bổ sung bộ crop banner thương hiệu/hero không phá hủy (`032–033`), trang danh bạ Maison A–Z, migration `035_reconcile_schema_drift_and_rls.sql` đồng bộ `49/49` RLS & trigger bất biến định danh tài chính, bọc nguyên tử `setupRoles.js` bằng cluster advisory lock, tối ưu chia nhỏ bundle Vite 8 (giảm chunk Dashboard `-93,4%`), sửa focus restore đa trình duyệt và phát hành **`v1.1.3`** (`1cf686d`, `326/326` test PASS).

---

## 14. Giai đoạn 10 — Quản trị Vòng đời Dữ liệu, Thùng rác, Selective Checkout & Mở rộng 641 Sản phẩm (`v1.2.0`, `2026-12-20 – 12-21`)

- **Cơ sở dữ liệu (`036–039`)**: Nâng schema lên **51 bảng / 51 RLS / 34 migrations** — `036` Selective Checkout & bỏ trần giỏ theo hạng; `037` quản lý xóa/lưu trữ có xem trước tác động & `data_lifecycle_audit`; `038` snapshot giá vốn nhập kho trước/sau & xóa phiếu nháp an toàn; `039` bảng `recycle_bin` bật RLS, khôi phục theo thứ tự phụ thuộc và snapshot lịch sử đơn hàng (`brand_name_snapshot`, `image_url_snapshot`).
- **Mở rộng dữ liệu & Tối ưu hiệu năng/UI**: Nạp thêm `586` ảnh WebP duy nhất lên Cloudflare R2, mở rộng production lên **641 sản phẩm / 2.342 SKU / 684 ảnh WebP / 68 thương hiệu / 47 danh mục** (phiếu nhập `PN-20261221-DRIVE01` `1.922` dòng); tối ưu `listPublicProducts` nhanh gấp **23×** (`205,3 ms → 8,9 ms`) + `CDN-Cache-Control`; khắc phục cắt trục Y `ProfitBarChart`, lỗi ngắt nút bảng Sản phẩm và bảng chi tiết phiếu kho.
- **Nghiệm thu & Phát hành chính thức (`2026-12-21`)**: Đạt **`362/362` test tự động PASS** (`196` Backend + `25` Frontend + `47×3` Playwright Chromium/Firefox/WebKit), áp dụng `036–039` lên Supabase Production (`16/16` bất biến = `0` vi phạm), gộp vào `main` (`0c88681`, tag `v1.2.0`), triển khai Vercel Production (`dpl_DhNezzD7ehSzQYvdzkATCmLcx5UZ`) và xác minh `17/17` màn hình live `0` lỗi. Xem chi tiết lịch sử tại [PROJECT_HISTORY.md](PROJECT_HISTORY.md).

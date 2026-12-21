# DECISIONS.md — LUCID | Sổ Quyết Định Nghiệp Vụ & Kiến Trúc

> **Mục đích**: Ghi nhận toàn bộ quyết định nghiệp vụ và kiến trúc đã được chốt qua các giai đoạn phát triển của dự án LUCID (`DEC-01` → `DEC-46`).
> **Ngày lập**: 2026-12-02 | **Cập nhật lần cuối**: 2026-12-21 (Chốt `DEC-01..DEC-46`, hoàn tất và phát hành chính thức **`v1.2.0`**)
> **Nguồn sự thật**: [docs/SRS.md](SRS.md), [README.md](../README.md) và [PROJECT_HISTORY.md](PROJECT_HISTORY.md).

---

## Cách đọc trạng thái quyết định

| Trạng thái | Ý nghĩa |
| --- | --- |
| `CONFIRMED` | Quyết định đã được phê duyệt và áp dụng nhất quán trên toàn hệ thống. |
| `OPEN (PROPOSED)` | Chính sách còn mở chờ thảo luận. *(Hiện không còn mục mở)*. |
| `DEFERRED_TO_GATE` | Định hướng đã chốt; chi tiết triển khai được xác nhận ở mốc thiết kế hoặc triển khai tương ứng. |

---

## Phần 1 — Các quyết định đã xác nhận (`CONFIRMED`)

| Mã | Chủ đề | Nội dung đã xác nhận | Trạng thái | Nguồn |
| --- | --- | --- | --- | --- |
| `DEC-01` | Phạm vi kinh doanh | Một cửa hàng thời trang nam/nữ trực tuyến, một kho duy nhất, bán sản phẩm LUCID và đa thương hiệu (giai đoạn `v1.0` gồm 9 danh mục nền; từ `v1.1.0`–`v1.2.0` mở rộng hợp lệ lên cây 47 danh mục và 68 thương hiệu). **Ngoài phạm vi**: marketplace, nhiều người bán, nhiều kho/điều chuyển liên kho, kế toán doanh nghiệp. | `CONFIRMED` | SRS §1.2, `DEC-37` |
| `DEC-02` | Thanh toán & Giao hàng | Khách bắt buộc đăng nhập để đặt hàng. Chỉ hỗ trợ **COD**; phí vận chuyển mặc định **30.000 VND/đơn**; giao hàng mô phỏng. **Ngoài phạm vi**: thanh toán trực tuyến/ngân hàng, tích hợp hãng vận chuyển thật. | `CONFIRMED` | SRS §1.2, §4.2 |
| `DEC-03` | Mô hình tồn kho | Quản lý tồn theo `SKU` (1–1 với `product_variants`) gồm `quantity_on_hand`, `quantity_reserved`, `quantity_available = on_hand - reserved`. Bất biến bắt buộc: `0 <= reserved <= on_hand`. Đặt đơn giữ `reserved` ngay; hủy trước xuất giải phóng `reserved`; xuất kho giảm đồng thời `on_hand` và `reserved` (không trừ 2 lần). Ngưỡng cảnh báo riêng từng SKU, mặc định `5`. | `CONFIRMED` | SRS §3.2 |
| `DEC-04` | Phương pháp giá vốn | Bình quân gia quyền di động: `avg_new = (old_on_hand * old_avg + recv_qty * recv_cost) / (old_on_hand + recv_qty)`. Lưu snapshot `unit_cost` của từng dòng đơn tại thời điểm xuất kho. Hàng trả đạt yêu cầu nhập lại kho theo đúng giá vốn gốc đã xuất và tính lại bình quân. | `CONFIRMED` | SRS §3.3 |
| `DEC-05` | Hủy đơn, Đổi trả & Đánh giá | Khách được tự hủy đơn trước trạng thái `PACKING` (`PENDING`/`CONFIRMED`). Yêu cầu đổi trả trong vòng **7 ngày** kể từ thời điểm nhận hàng (`delivered_at`). Chỉ khách đã mua và nhận hàng mới được đánh giá (`1–5` sao), mỗi `order_item` tối đa 1 đánh giá. | `CONFIRMED` | SRS §4.2, §5.1, §5.2 |
| `DEC-06` | Phân quyền 5 vai trò (RBAC) | Đúng 5 vai trò: `CUSTOMER`, `ADMIN`, `WAREHOUSE_STAFF`, `ORDER_STAFF`, `PROMOTION_STAFF`. Mọi kiểm tra vai trò và quyền sở hữu dữ liệu (ownership) bắt buộc thực hiện ở Backend; không tin dữ liệu từ Frontend. | `CONFIRMED` | SRS §2.1 |
| `DEC-07` | Công nghệ & Chuẩn dữ liệu | Frontend: React + Vite + Tailwind CSS + React Router (JavaScript). Backend: Node.js + Express (JavaScript), Modular Monolith, REST API (`/api/v1`), JWT + bcrypt. Database: PostgreSQL + `pg` (SQL trực tiếp tham số hóa, **không dùng ORM**). Tiền tệ VND (`NUMERIC(15,2)`), giá vốn `NUMERIC(15,4)`, khóa chính `BIGINT GENERATED AS IDENTITY` (truyền JSON an toàn dạng string nếu cần), thời gian `TIMESTAMPTZ`, múi giờ báo cáo `Asia/Ho_Chi_Minh`. | `CONFIRMED` | SRS §8.2, §9.1 |
| `DEC-08` | Nhận diện UI/UX | Phong cách **Luxury & Minimalism**, responsive (375 / 768 / 1440 px). Bảng màu: đen `#111111`, kem `#F6F4EF`, trắng `#FFFFFF`, vàng đồng `#B49B72`, xám `#858585`. Typography: Cormorant Garamond / Playfair Display (tiêu đề) + Inter (nội dung). Xây dựng nhận diện thương hiệu riêng LUCID, **không sao chép logo/ảnh/nội dung thương hiệu khác**. | `CONFIRMED` | SRS §10.1 |

---

## Phần 2 — Các chính sách nghiệp vụ đã chốt tại Gate 1 (`CONFIRMED — 2026-12-02`)

> **Trạng thái Gate 1**: Đã được Project Owner phê duyệt toàn bộ phương án mặc định từ `DEC-09` đến `DEC-24` vào ngày `2026-12-02` (với `DEC-21` xác nhận hỗ trợ cả 2 cách: cài trực tiếp PostgreSQL 16/17 + pgAdmin 4 và `docker-compose.yml` dự phòng). Riêng `DEC-22` (Hosting/chi phí thực tế) và `DEC-23` (DDL chi tiết 36 bảng) sẽ qua thêm bước chốt cuối tại `Gate 4 (T30)` và `Gate 2 (T02)`.

### `DEC-09` — Ưu tiên khuyến mãi trực tiếp & Quy tắc Tie-break khi trùng ưu đãi
- **Trạng thái**: `CONFIRMED (Gate 1 — 2026-12-02)`
- **Bối cảnh**: SRS §4.1 quy định chỉ áp dụng tối đa 1 ưu đãi trực tiếp (`PERCENTAGE`, `FLASH_SALE`, `BUY_X_GET_Y`) cho cùng một sản phẩm, nhưng chưa chốt cách chọn khi một SKU thỏa đồng thời từ 2 chương trình trở lên.
- **Đề xuất mặc định**:
  1. Mỗi dòng SKU trong giỏ chỉ nhận **1 chương trình ưu đãi trực tiếp thắng cuộc** (không tách lẻ số lượng trên cùng 1 dòng SKU để áp dụng 2 chương trình khác nhau).
  2. Thứ tự chọn ưu tiên:
     - **Tiêu chí 1 — Độ ưu tiên (`priority`)**: Số nguyên nhỏ hơn có độ ưu tiên cao hơn (mặc định `100`; ví dụ `priority = 10` thắng `priority = 20`). Khuyến nghị đặt mặc định theo loại: `FLASH_SALE` = 10, `BUY_X_GET_Y` = 20, `PERCENTAGE` = 30 (nhân viên có thể điều chỉnh).
     - **Tiêu chí 2 — Tie-break theo lợi ích khách hàng**: Nếu bằng `priority`, chọn chương trình mang lại **giá trị tiết kiệm lớn nhất** cho dòng hàng đó (với `BUY_X_GET_Y`, quy đổi giá trị tham chiếu = `số_quà_được_tặng × giá_bán_hiện_tại_của_quà`).
     - **Tiêu chí 3 — Tie-break cuối cùng**: Nếu vẫn bằng nhau, chọn chương trình có `promotion_id` nhỏ hơn (tạo trước) để kết quả hoàn toàn tất định (deterministic).
- **Lý do**: Dễ giải thích cho người dùng cuối, dễ kiểm thử tự động và tránh kết quả ngẫu nhiên giữa preview và checkout.

---

### `DEC-10` — Căn cứ tính ngưỡng tối thiểu cho Voucher và Free Shipping
- **Trạng thái**: `CONFIRMED (Gate 1 — 2026-12-02)`
- **Bối cảnh**: SRS §4.1 đặt thứ tự tính `giá gốc → ưu đãi SP/quà → voucher → phí ship → freeship` (ví dụ `1.000.000 − 200.000 − 80.000 + 30.000 − 30.000 = 720.000 đ`), cần chốt căn cứ so sánh `min_order_value`.
- **Đề xuất mặc định**:
  1. **Ngưỡng `min_order_value` của `VOUCHER`**: So với **tổng tiền hàng sau ưu đãi trực tiếp** (`subtotal_after_direct_discount`), không tính phí ship và không tính giá trị quà tặng.
  2. **Ngưỡng `min_order_value` của `FREE_SHIPPING`**: So với **tổng tiền hàng thực trả trước phí ship** (tức là sau ưu đãi trực tiếp **và sau voucher**: `merchandise_net_before_ship = subtotal - direct_discount - voucher_discount`), không tính phí ship.
  3. Nếu đơn đủ điều kiện nhiều chương trình `FREE_SHIPPING` đang hoạt động: tự động áp dụng 1 chương trình có `priority` nhỏ nhất (tie-break: `promotion_id` nhỏ nhất), mức giảm tối đa bằng `shipping_fee` (30.000 VND).
- **Lý do**: Khớp tuyệt đối thứ tự tính toán tuần tự của SRS và ngăn tình trạng khách đạt freeship nhờ cộng ảo giá trị đã giảm bằng voucher.

---

### `DEC-11` — Cơ chế Quota cho Flash Sale
- **Trạng thái**: `CONFIRMED (Gate 1 — 2026-12-02)`
- **Bối cảnh**: SRS §4.1 nêu Flash Sale có thể giới hạn số lượng/lượt dùng; `T11` yêu cầu xác nhận quota theo số lượng SKU.
- **Đề xuất mặc định**:
  1. Theo dõi quota Flash Sale ở 2 cấp:
     - **Cấp SKU (`promotion_products`)**: `quantity_limit` (số sản phẩm tối đa được hưởng giá Flash Sale cho SKU đó, nullable nếu không giới hạn) và `quantity_used` (đã giữ/bán).
     - **Cấp chương trình (`promotions`)**: `usage_limit` (tổng số đơn áp dụng) và `per_user_limit` (tối đa mỗi khách).
  2. Khi khách đặt số lượng $q$ vượt quá `quantity_limit - quantity_used` còn lại (ví dụ khách mua 3 nhưng Flash Sale chỉ còn 2 suất): **không tự tách dòng**, trả thông báo rõ trên preview/checkout để khách giảm số lượng hoặc mua theo chương trình tiếp theo/giá gốc.
  3. Khi tạo đơn (`T13`), khóa dòng `promotion_products` và `promotions` theo thứ tự ID tăng dần, tăng `quantity_used` / `usage_count` ngay trong transaction. Khi đơn hủy hợp lệ, hoàn trả `quantity_used` / `usage_count` đúng 1 lần.
- **Lý do**: Bảo toàn tính nguyên tử 1 dòng giỏ = 1 dòng `order_item`, chống oversell suất Flash Sale dưới truy cập đồng thời (`concurrency`).

---

### `DEC-12` — Xử lý khi hết tồn kho quà tặng (`BUY_X_GET_Y`)
- **Trạng thái**: `CONFIRMED (Gate 1 — 2026-12-02)`
- **Bối cảnh**: SRS §4.1 và TC-10 yêu cầu quà tặng phải đủ tồn và *"hết quà không áp dụng"*.
- **Đề xuất mặc định**:
  1. Quà tặng luôn được kiểm tra tồn khả dụng thực tế (`available_gift >= gift_qty`). Nếu SKU quà trùng với SKU mua, hệ thống tính tổng `buy_qty + gift_qty <= available`.
  2. **Tại `POST /checkout/preview`**: Nếu không đủ tồn quà, chương trình `BUY_X_GET_Y` **không được áp dụng**, trả cảnh báo rõ lý do (`GIFT_OUT_OF_STOCK`), đồng thời cho phép hệ thống xét ưu đãi trực tiếp khác (nếu có) hoặc giá gốc để khách biết trước khi bấm đặt.
  3. **Tại `POST /orders` (tạo đơn)**: Nếu tại thời điểm preview vẫn còn quà nhưng đúng lúc bấm đặt bị khách khác lấy hết suất quà cuối, hệ thống **ROLLBACK và trả lỗi `409 CONFLICT` (`GIFT_OUT_OF_STOCK`)** để Frontend tải lại preview và khách chủ động xác nhận đặt không quà (không âm thầm tạo đơn thiếu quà).
- **Lý do**: Vừa thỏa mãn TC-10 (*hết quà không áp dụng*), vừa bảo vệ trải nghiệm minh bạch cho khách hàng khi xảy ra tranh chấp đồng thời.

---

### `DEC-13` — Quy tắc phân bổ Voucher xuống dòng hàng & Làm tròn tiền VND
- **Trạng thái**: `CONFIRMED (Gate 1 — 2026-12-02)`
- **Bối cảnh**: SRS §7.1 yêu cầu lưu `discount_amount` (phân bổ) trên `order_items` cùng tính toán số học chính xác (`decimal.js` / `NUMERIC`) và quy tắc làm tròn VND nhất quán.
- **Đề xuất mặc định**:
  1. **Đơn vị làm tròn**:
     - Mọi số tiền thanh toán, giảm giá, phí ship, hoàn tiền bằng VND: làm tròn đến **1 VND nguyên** theo quy tắc `ROUND_HALF_UP` (lưu `NUMERIC(15,2)` với `.00`).
     - Giá vốn (`average_cost`, `unit_cost`): giữ chính xác **4 chữ số thập phân** (`NUMERIC(15,4)`) khi lưu và tính bình quân di động; khi tổng hợp COGS báo cáo làm tròn `ROUND_HALF_UP` đến 1 VND ở tầng hiển thị/tổng kết.
     - Toàn bộ phép tính tiền ở Backend dùng thư viện decimal (`decimal.js`) hoặc SQL `NUMERIC`, **tuyệt đối không dùng phép cộng/nhân float JS thô**.
  2. **Phân bổ Voucher xuống từng dòng `order_items`**:
     - Chỉ phân bổ cho các dòng hàng bán (`is_gift = false`) có `line_after_direct > 0`.
     - Công thức từng dòng: $\text{alloc}_i = \text{FLOOR}\left(\text{voucher\_discount} \times \frac{\text{line\_after\_direct}_i}{\sum \text{line\_after\_direct}}\right)$.
     - Phần dư làm tròn $R = \text{voucher\_discount} - \sum \text{alloc}_i$ (tối đa vài đồng VND) được cộng lần lượt `+1 VND` theo phương pháp **Largest Remainder** (dòng có phần thập phân dư lớn nhất, tie-break `variant_id` nhỏ hơn) để đảm bảo $\sum \text{alloc}_i = \text{voucher\_discount}$ **chính xác 100%**.
     - Lưu riêng 2 thành phần (hoặc cột chi tiết ở `T02`): `direct_discount_amount` và `voucher_discount_amount`, với `discount_amount = direct_discount_amount + voucher_discount_amount` và `line_total = unit_price * quantity - discount_amount`.
- **Lý do**: Khi trả hàng một phần, tiền hoàn của dòng $i$ tính chính xác theo `line_total / quantity` (có xử lý dư nếu trả lẻ), không bao giờ bị lệch tổng hoàn so với số COD đã thu.

---

### `DEC-14` — Chính sách hoàn phí vận chuyển khi đổi/trả hàng
- **Trạng thái**: `CONFIRMED (Gate 1 — 2026-12-02)`
- **Bối cảnh**: SRS §5.1 liệt kê *"hoàn phí ship"* là chính sách chưa xác nhận.
- **Đề xuất mặc định**:
  1. Trả hàng do **nhu cầu cá nhân khách hàng** (đổi ý, không vừa, không thích): **Không hoàn phí vận chuyển** 30.000 đ.
  2. Trả **toàn bộ sản phẩm đã mua** của đơn hàng do **lỗi từ phía LUCID** (giao sai SKU, hàng lỗi sản xuất — nhân viên xác nhận cờ `is_store_fault = true`) và đơn gốc có thu phí ship thực tế `(shipping_fee - shipping_discount) > 0`: **Cho phép hoàn lại phần phí ship đã thu đó**, lưu tách biệt `merchandise_refund_amount` và `shipping_refund_amount` để không làm sai lệch doanh thu hàng hóa.
  3. Trả một phần đơn hàng: không hoàn phí ship (trừ khi lần trả sau hoàn tất 100% các mặt hàng lỗi của đơn). Mọi trường hợp vẫn bắt buộc: `tổng tiền đã hoàn <= payments.amount` (COD đã thu).
- **Lý do**: Công bằng theo thực tế TMĐT và tách bạch rõ doanh thu hàng hóa vs phí vận chuyển trong báo cáo (`FR-08`).

---

### `DEC-15` — Xử lý quà tặng `BUY_X_GET_Y` khi trả hàng toàn phần hoặc một phần
- **Trạng thái**: `CONFIRMED (Gate 1 — 2026-12-02)`
- **Bối cảnh**: SRS §5.1 nêu cần quy tắc rõ khi trả một phần đơn có quà tặng.
- **Đề xuất mặc định**:
  1. Khi tạo đơn, dòng quà tặng (`is_gift = true`) lưu kèm snapshot `gift_reference_price` (= `selling_price` tại thời điểm đặt) và `source_promotion_id`.
  2. Khi khách trả hàng mua khiến **số lượng mua còn giữ lại không còn đủ điều kiện nhận quà tương ứng** (ví dụ mua 2 tặng 1, trả 1 còn 1 → mất suất 1 quà):
     - Khách phải gửi trả kèm số quà mất điều kiện trong cùng phiếu trả.
     - Nếu quà trả về đạt chuẩn (`GOOD`): nhập lại kho theo giá vốn gốc đã xuất (đảo COGS quà) và hoàn 100% tiền dòng hàng mua.
     - Nếu khách **không trả quà** hoặc quà bị hư hỏng do khách: khấu trừ `gift_reference_price × số_quà_thiếu` vào số tiền hoàn (giới hạn `refund_amount >= 0`).
  3. Nếu lý do trả là lỗi cửa hàng và khách đã trả đủ quà đi kèm (kể cả quà lỗi do kho): không khấu trừ.
- **Lý do**: Ngăn hành vi trục lợi khuyến mãi mua để lấy quà rồi trả hàng, đồng thời xử lý đúng COGS quà tặng trong báo cáo lợi nhuận.

---

### `DEC-16` — Phân loại chất lượng hàng trả & Xử lý hàng lỗi
- **Trạng thái**: `CONFIRMED (Gate 1 — 2026-12-02)`
- **Bối cảnh**: SRS §5.1 nêu cần làm rõ điều kiện hoàn tiền cho hàng lỗi khi không nhập lại tồn bán được.
- **Đề xuất mặc định**: Chuẩn hóa 3 trạng thái kiểm tra tại kho (`return_items.condition`):
  | Giá trị `condition` | Ý nghĩa | Nhập lại tồn (`restock_qty`) | Đảo COGS | Hoàn tiền |
  | --- | --- | --- | --- | --- |
  | `GOOD` | Hàng còn nguyên vẹn, bán lại được | Có (`restock_qty = accepted_qty`), nhập theo `unit_cost` gốc | Có (giảm COGS) | Có (100% giá trị thực trả) |
  | `DEFECTIVE_STORE` | Hàng lỗi sản xuất / hư hại do lỗi cửa hàng/vận chuyển | **Không** (`restock_qty = 0`) | **Không** (cửa hàng chịu chi phí hỏng) | Có (100% giá trị thực trả) |
  | `DAMAGED_BY_CUSTOMER` | Hư hỏng / đã sử dụng do khách hàng | **Không** (`restock_qty = 0`) | **Không** | **Không** (`accepted_qty = 0`, `refund_amount = 0`) |
- **Lý do**: Tuân thủ nghiêm ngặt TC-13 (*hàng trả không đạt không tăng tồn bán được*) nhưng vẫn phân biệt rõ lỗi cửa hàng (phải hoàn tiền) vs lỗi khách hàng (từ chối hoàn tiền).

---

### `DEC-17` — Quy trình Đổi hàng (`EXCHANGE`), Đơn thay thế & Xử lý chênh lệch
- **Trạng thái**: `CONFIRMED (Gate 1 — 2026-12-02)`
- **Bối cảnh**: SRS §5.1 yêu cầu đổi hàng bằng trả hàng + đơn thay thế liên kết (`replacement_for_order_id`), kiểm tra tồn, xử lý chênh lệch và không double count doanh thu.
- **Đề xuất mặc định**:
  1. Cho phép đổi sang biến thể khác đang `ACTIVE` và đủ tồn khả dụng (`available`).
  2. Trình tự bắt buộc: Khách gửi yêu cầu `EXCHANGE` (chọn dòng trả + biến thể muốn đổi) → Nhân viên duyệt (`APPROVED`) → Kho nhận và kiểm tra (`RECEIVED → INSPECTED`). Chỉ sau khi hàng trả có `accepted_qty > 0`, nhân viên mới xác nhận tạo **đơn thay thế** trong transaction (khóa SKU mới, giữ `reserved`).
  3. **Tính chênh lệch** dựa trên `credit_amount` (giá trị thực trả của hàng được chấp nhận đổi) và `new_items_total` (tổng giá bán hiện tại của hàng đổi mới):
     - Phí ship đơn thay thế: `0 đ` nếu `is_store_fault = true`; `30.000 đ` nếu đổi theo nhu cầu khách.
     - Nếu `new_items_total > credit_amount`: đơn thay thế thu COD = `(new_items_total - credit_amount) + replacement_shipping_fee`.
     - Nếu `new_items_total == credit_amount`: đơn thay thế thu COD = `replacement_shipping_fee` (bằng 0 nếu lỗi cửa hàng; `payments.status` có thể tự `COLLECTED` ngay khi `DELIVERED` với số tiền `0 đ`).
     - Nếu `new_items_total < credit_amount`: đơn thay thế thu COD = `replacement_shipping_fee`, và tạo phiếu `refunds` hoàn phần dư `(credit_amount - new_items_total)` cho khách.
  4. **Chống ghi doanh thu 2 lần (No Double Count)**:
     - Lưu `exchange_credit_amount` trên đơn thay thế.
     - Trong báo cáo doanh thu: khi đơn thay thế giao thành công & hoàn tất thanh toán/xác nhận, phần doanh thu ghi nhận thêm chỉ là **`new_items_total - exchange_credit_amount`** (nếu âm thì chính phần chênh lệch đã nằm ở bảng `refunds`), hoặc ghi nhận `new_items_total` đồng thời khấu trừ `exchange_credit_amount` — cả hai đảm bảo đổi ngang giá 500.000 đ → 500.000 đ có tổng doanh thu ròng bằng đúng **500.000 đ**.
- **Lý do**: Xử lý trọn vẹn cả 3 tình huống ngang giá / bù tiền / hoàn dư, dễ kiểm toán và không bao giờ nhân đôi doanh thu.

---

### `DEC-18` — Quy trình Giao hàng thất bại (`DELIVERY_FAILED`) & Hoàn tồn đối soát
- **Trạng thái**: `CONFIRMED (Gate 1 — 2026-12-02)`
- **Bối cảnh**: SRS §4.2 quy định: giao thất bại cho phép giao lại; chỉ hủy và hoàn tồn sau khi kho đã nhận và đối soát hàng hoàn về.
- **Đề xuất mặc định**:
  1. Mỗi đơn hàng lưu bộ đếm `delivery_attempt_count` (mặc định `0`, tăng `+1` mỗi lần chuyển sang `SHIPPING`). Tối đa **3 lần giao hàng**.
  2. Chuyển `SHIPPING → DELIVERY_FAILED` bắt buộc nhập lý do (khách không nghe máy, sai địa chỉ, từ chối nhận...). **Tuyệt đối không cộng lại tồn kho tại bước này**.
  3. Nếu `delivery_attempt_count < 3`, `ORDER_STAFF` có thể giao lại (`DELIVERY_FAILED → SHIPPING`).
  4. Khi quyết định hủy sau giao thất bại:
     - Bước 1: `WAREHOUSE_STAFF` thực hiện thao tác **Nhận & kiểm tra hàng hoàn do giao thất bại** (ghi nhận số lượng hàng còn nguyên vẹn `restock_qty` vs hư hại vận chuyển `damaged_qty`, cập nhật `on_hand += restock_qty` theo `unit_cost` gốc lúc xuất, tính lại bình quân gia quyền, ghi `stock_movements` tham chiếu `order_id`, đặt cờ `return_reconciled_at` trên đơn hàng).
     - Bước 2: Chỉ khi `return_reconciled_at IS NOT NULL`, `ORDER_STAFF`/`ADMIN` mới được chuyển `DELIVERY_FAILED → CANCELLED` (giải phóng lượt dùng khuyến mãi/voucher đúng 1 lần; thanh toán COD chuyển `VOIDED`/`CANCELLED`).
- **Lý do**: Tách bạch rõ trách nhiệm giữa `WAREHOUSE_STAFF` và `ORDER_STAFF`, không bao giờ xảy ra tồn kho ảo khi hàng còn đang nằm ngoài đơn vị giao hàng.

---

### `DEC-19` — Quy ước Ghi nhận Báo cáo Doanh thu, Lợi nhuận & Chi phí
- **Trạng thái**: `CONFIRMED (Gate 1 — 2026-12-02)`
- **Bối cảnh**: SRS §5.3 và `T16` cần định nghĩa chính xác từng chỉ số báo cáo và múi giờ để tránh sai lệch khi đối chiếu fixture tính tay.
- **Đề xuất mặc định**:
  1. **Múi giờ báo cáo**: Mọi gom nhóm ngày/tháng/năm đều quy đổi về `Asia/Ho_Chi_Minh` (`UTC+7`) từ cột `TIMESTAMPTZ`.
  2. **Điều kiện ghi nhận doanh thu**: Đơn thuộc trạng thái `DELIVERED` hoặc `COMPLETED` **VÀ** có thanh toán `payments.status = 'COLLECTED'`. Ngày ghi nhận là ngày của `payments.collected_at` (theo `Asia/Ho_Chi_Minh`).
  3. **Tách phí vận chuyển**: `Doanh thu hàng hóa` chỉ tính tiền hàng sau giảm giá trực tiếp & voucher (không cộng phí ship); `Phí ship thực thu` hiển thị ở cột/chỉ tiêu riêng.
  4. **Ghi nhận hoàn tiền**: Trừ hoàn tiền hàng hóa theo ngày của `refunds.refunded_at` (`Asia/Ho_Chi_Minh`) để không làm thay đổi số liệu đã khóa của tháng trước (có thể bổ sung view đối chiếu theo ngày đơn gốc ở tab chi tiết nếu cần).
  5. **Giá vốn hàng bán ròng (Net COGS)**:
     - Cộng toàn bộ `order_items.quantity × order_items.unit_cost` của các đơn ghi nhận doanh thu — **bao gồm cả dòng quà tặng (`is_gift = true`)**.
     - Trừ đi `return_items.restock_qty × original_unit_cost` của hàng trả đạt chuẩn đã nhập lại kho (theo ngày nhập kho hoàn).
     - Hàng trả lỗi/hỏng không nhập lại kho (`restock_qty = 0`) **không đảo COGS**.
  6. **Lợi nhuận gộp**: `Doanh thu hàng hóa thuần − Giá vốn hàng bán ròng` (chưa bao gồm chi phí vận hành ngoài phạm vi đồ án như thuê mặt bằng/lương nhân sự).
  7. **Sản phẩm bán chạy**: Tính theo số lượng bán ròng của hàng bán (`is_gift = false`), trừ `accepted_qty` đã trả; hiển thị cột quà tặng (`is_gift = true`) tách riêng.
- **Lý do**: Nhất quán 100% với SRS §5.3, chuẩn kế toán quản trị cơ bản, không double count và vượt qua mọi kịch bản `TC-17`, `TC-18`.

---

### `DEC-20` — Chiến lược Xác thực JWT, Cookie, CSRF & Thu hồi phiên
- **Trạng thái**: `CONFIRMED (Gate 1 — 2026-12-02)`
- **Bối cảnh**: Yêu cầu bảo mật `T07` quy định bảo quản token an toàn, chống XSS/CSRF, hỗ trợ hoạt động tốt cả local lẫn khi triển khai HTTPS.
- **Đề xuất mặc định**:
  1. **Mô hình Token**:
     - `Access Token` (JWT ký HS256, thời hạn **30 phút**): lưu trong **HttpOnly Cookie** (`lucid_access_token`) cho trình duyệt; đồng thời middleware cho phép đọc từ `Authorization: Bearer <token>` khi gọi kiểm thử API/Postman (có cấu hình rõ).
     - `Refresh Token` (JWT ký bằng secret riêng, thời hạn **7 ngày**): lưu trong **HttpOnly Cookie** (`lucid_refresh_token`), path giới hạn `/api/v1/auth`.
  2. **Thu hồi phiên ngay lập tức**: Bổ sung cột `token_version INTEGER NOT NULL DEFAULT 1` trên bảng `users`. Khi người dùng đổi mật khẩu, đăng xuất toàn bộ, bị `ADMIN` khóa tài khoản hoặc thay đổi vai trò, tăng `token_version = token_version + 1` → mọi token cũ lập tức vô hiệu mà không cần Redis.
  3. **Bảo vệ Cookie & CSRF**:
     - Local HTTP (`localhost`): `HttpOnly: true`, `SameSite: 'Lax'`, `Secure: false`.
     - Production HTTPS (Vercel chuyển tiếp `/api/v1/*` tới Render): `HttpOnly: true`, `SameSite: 'None'`, `Secure: true`. Cookie thuộc origin frontend để phiên hoạt động khi trình duyệt chặn cookie bên thứ ba. API gửi `Cache-Control: private, no-store` cho phản hồi.
     - Chống CSRF trên mọi request thay đổi dữ liệu (`POST/PATCH/PUT/DELETE`): kết hợp **CORS Origin Allowlist nghiêm ngặt** + **CSRF Double-Submit Cookie (`lucid_csrf_token` readable + header `X-CSRF-Token`)** khi xác thực bằng Cookie.
  4. **Password Hashing & Rate Limit**: `bcrypt` với `saltRounds = 12`; rate limit riêng cho `/auth/login`, `/auth/register` (ví dụ tối đa 10 lần / 15 phút theo IP + email).
- **Lý do**: Cân bằng giữa bảo mật thực tế (chống XSS nhờ HttpOnly, chống CSRF nhờ Double-Submit, thu hồi được token khi khóa tài khoản) và độ đơn giản phù hợp Modular Monolith không cần thêm Redis.

---

### `DEC-21` — Môi trường Database Local trên Windows & Lưu trữ hình ảnh
- **Trạng thái**: `CONFIRMED (Gate 1 — 2026-12-02)`
- **Bối cảnh**: Kiểm tra máy Windows ngày 2026-12-02 cho thấy đã có `Docker Desktop 29.9.3`, nhưng **chưa cài `PostgreSQL`, `psql` hay `pgAdmin 4`**. Ngoài ra cần chọn nơi lưu ảnh sản phẩm ở local vs online.
- **Đề xuất mặc định**:
  1. **PostgreSQL Local**: Khuyến nghị cài đặt trực tiếp **PostgreSQL 16 (hoặc 17) + pgAdmin 4** trên Windows (để có sẵn `psql`, `pg_dump`, `pgAdmin 4` phục vụ minh chứng đồ án CSDL), đồng thời cung cấp file `docker-compose.yml` tùy chọn (dùng `postgres:16-alpine`) cho trường hợp muốn khởi chạy nhanh trên Docker Desktop có sẵn.
  2. **Tách riêng 2 DB**: `lucid_dev` (phát triển & demo) và `lucid_test` (chạy automated tests), không bao giờ chạy test tự động vào `lucid_dev`.
  3. **Lưu trữ hình ảnh (`StorageAdapter`)**:
     - Local Dev (`STORAGE_DRIVER=local`): lưu vào `backend/uploads/` (bị bỏ qua trong `.gitignore`), kiểm tra chữ ký file/MIME (`jpeg`, `png`, `webp`), giới hạn tối đa `5 MB/ảnh`, tạo tên file UUID an toàn (không tin tên gốc).
     - Production (`STORAGE_DRIVER=cloudinary` tại `T30`): tải lên Cloudinary (Free tier) để ảnh bền vững khi server Render khởi động lại.
- **Lý do**: Tách bạch môi trường dev/test/prod, dễ chạy trên Windows cho người mới, đảm bảo ảnh không mất khi deploy.

---

### `DEC-22` — Chiến lược Triển khai Online (Hosting) & Chi phí
- **Trạng thái**. `CONFIRMED` (2026-12-02). Project Owner duyệt triển khai bản demo trên các gói miễn phí đã rà soát.
- **Đề xuất mặc định (Mục tiêu chi phí 0 VND — Free Tier cho đồ án)**:
  - Frontend: **Vercel** (Free Hobby tier, HTTPS tự động).
  - Backend: **Render** (Free Web Service, Node 24, Singapore). Render công bố dịch vụ ngủ sau 15 phút và khởi động lại trong khoảng một phút. [Render Free](https://render.com/docs/free)
  - Database: **Neon** (Free Postgres tier có SSL & branching) — phương án dự phòng: **Supabase Postgres** (Free tier).
  - Ảnh: **Cloudinary** (Free tier).
- **Rà soát `T30` (2026-12-02)**. Đã kiểm tra điều khoản và hạn mức các gói demo. PostgreSQL yêu cầu TLS có xác thực chứng chỉ và API kết nối bằng role `lucid_app`. Bản phát hành `477bae4` đã lên `origin/main`. Còn xác thực tài khoản cloud để triển khai. [DEPLOYMENT.md](DEPLOYMENT.md)
- **Chuyển đổi Production (`2026-12-03` — Yêu cầu mục #10 của Project Owner)**: Đã chuyển nền tảng triển khai chính thức sang **Vercel Full-Stack** (`https://lucid-fashion-boutique.vercel.app`, root `vercel.json` + `api/index.mjs` tại region `sin1`, Node `24.x`) kết nối **Supabase PostgreSQL 17.12** (Organization `LUCID`, project `pedlnlxjntiyilhfaium`, role hạn quyền `lucid_vercel`) và **Vercel Blob** (`STORAGE_DRIVER=vercel-blob`, store `lucid-product-uploads`). Cấu hình Netlify (`netlify.toml`) và Render/Cloudinary (`render.yaml`, `frontend/vercel.js`) được giữ lại như phương án dự phòng tương thích. Xem [DEPLOYMENT.md](DEPLOYMENT.md).

---

### `DEC-23` — Nguyên tắc giữ 36 bảng nền & bổ sung cột/bảng kỹ thuật ở `T02`
- **Trạng thái**: `CONFIRMED (Gate 2 — 2026-12-02)` — Đã phê duyệt giữ đủ 36 bảng nền + `#37 schema_migrations` + `#38 return_status_history` cùng toàn bộ cột bổ sung trong `docs/ERD.md` & `docs/DATA_DICTIONARY.md`.
- **Đề xuất mặc định**:
  1. Giữ trọn **36 bảng nghiệp vụ nền** theo SRS §6–§7 làm cốt lõi.
  2. Bổ sung các cột thiết yếu để đảm bảo bất biến, audit và idempotency (ví dụ: `users.token_version`, `orders.idempotency_key`, `orders.delivery_attempt_count`, `orders.return_reconciled_at`, `orders.exchange_credit_amount`, `order_items.direct_discount_amount`, `order_items.voucher_discount_amount`, `order_items.gift_reference_price`, `promotion_products.quantity_limit/quantity_used`, các FK nguồn nullable trên `stock_movements`, `returns.is_store_fault`, `refunds.merchandise_amount/shipping_amount`).
  3. Chỉ thêm tối đa 1–2 bảng kỹ thuật/lịch sử khi có lý do chứng minh rõ tại `T02` (ví dụ `schema_migrations` quản lý chạy migration tự động, và cân nhắc `return_status_history` để truy vết trạng thái đổi trả). Mọi thay đổi so với 36 bảng gốc phải được Project Owner phê duyệt ở `T02` trước khi chạy SQL ở `T04`.

---

### `DEC-24` — Tương thích phiên bản Node.js trên máy local Windows
- **Trạng thái**: `CONFIRMED (Gate 1 — 2026-12-02)`
- **Bối cảnh**: Kiểm tra thực tế máy hiện đang cài `Node.js v26.13.0` và `npm 11.20.0`. Phiên bản này rất mới (dòng chẵn/mới phát hành) nên một số gói C++ native addon như `bcrypt` có thể chưa có sẵn prebuilt binary trên Windows nếu không có Build Tools.
- **Đề xuất mặc định**:
  1. Ở `T03`, ưu tiên kiểm tra cài đặt thực tế các package đã pin trên chính `Node.js v26.13.0` hiện có.
  2. Nếu `bcrypt` gặp lỗi build native trên Windows với Node 26: Project Owner lựa chọn một trong hai hướng được ghi rõ (ưu tiên hướng 1):
     - **Hướng 1 (Khuyến nghị)**: Cài thêm **Node.js 22 LTS** qua `nvm-windows` (không làm hỏng môi trường hiện tại) để đảm bảo ổn định tuyệt đối với mọi thư viện Express/PostgreSQL/Playwright.
     - **Hướng 2 (Dự phòng)**: Giữ Node 26 và chuyển sang `bcryptjs` (pure JS, cùng chuẩn thuật toán bcrypt) sau khi xin duyệt.

---

## Bảng tổng hợp xác nhận nhanh (Cổng duyệt Gate 1 — Đã chốt `2026-12-02`)

| Mã | Quyết định | Phương án đã chốt | Trạng thái duyệt |
| --- | --- | --- | --- |
| `DEC-09` | Ưu tiên KM & tie-break | 1 KM trực tiếp/dòng: `priority` nhỏ hơn → tiết kiệm lớn nhất → `promotion_id` nhỏ hơn | `CONFIRMED` (`2026-12-02`) |
| `DEC-10` | Ngưỡng Voucher & Freeship | Voucher tính sau KM trực tiếp; Freeship tính sau KM trực tiếp + Voucher | `CONFIRMED` (`2026-12-02`) |
| `DEC-11` | Quota Flash Sale | Theo `quantity_limit` mỗi SKU + tổng/per-user; vượt quota báo lỗi, không tự tách dòng | `CONFIRMED` (`2026-12-02`) |
| `DEC-12` | Hết tồn quà `BUY_X_GET_Y` | Preview cảnh báo & bỏ KM; khi submit tranh chấp hết quà thì rollback `409` để khách xác nhận lại | `CONFIRMED` (`2026-12-02`) |
| `DEC-13` | Phân bổ Voucher & Làm tròn | VND tròn nguyên `ROUND_HALF_UP`, giá vốn 4 số thập phân; phân bổ Largest Remainder chính xác 100% | `CONFIRMED` (`2026-12-02`) |
| `DEC-14` | Hoàn phí ship khi trả | Khách đổi ý: không hoàn; trả toàn đơn do lỗi LUCID: hoàn phí ship đã thu (tách cột) | `CONFIRMED` (`2026-12-02`) |
| `DEC-15` | Quà tặng khi trả 1 phần | Mất điều kiện quà phải trả kèm quà; thiếu/hỏng quà thì trừ `gift_reference_price` vào tiền hoàn | `CONFIRMED` (`2026-12-02`) |
| `DEC-16` | Hàng lỗi / Không đạt | `GOOD` (restock + hoàn tiền), `DEFECTIVE_STORE` (không restock + hoàn tiền), `DAMAGED_BY_CUSTOMER` (không restock + không hoàn) | `CONFIRMED` (`2026-12-02`) |
| `DEC-17` | Đổi hàng & Chênh lệch | Trả + đơn thay thế liên kết sau khi kho `INSPECTED`; bù COD nếu đắt hơn, refund nếu rẻ hơn, trừ `exchange_credit` chống double count | `CONFIRMED` (`2026-12-02`) |
| `DEC-18` | Giao thất bại & Hoàn tồn | Tối đa 3 lần giao; chỉ `CANCELLED` và cộng tồn hàng đạt sau khi kho xác nhận nhận & đối soát hàng hoàn | `CONFIRMED` (`2026-12-02`) |
| `DEC-19` | Định nghĩa Báo cáo | Múi giờ `Asia/Ho_Chi_Minh`, ghi nhận khi `DELIVERED/COMPLETED + COD COLLECTED`, tách ship, refund theo ngày hoàn, COGS tính cả quà & chỉ đảo hàng restock | `CONFIRMED` (`2026-12-02`) |
| `DEC-20` | Auth JWT / Cookie / CSRF | Access (30p) + Refresh (7d) HttpOnly Cookie + CSRF Double-Submit + `token_version` thu hồi tức thì + bcrypt rounds 12 | `CONFIRMED` (`2026-12-02`) |
| `DEC-21` | DB local & Lưu trữ ảnh | **Hỗ trợ cả 2**: cài trực tiếp PostgreSQL 16/17 + pgAdmin 4 cho đồ án CSDL, kèm sẵn `docker-compose.yml` dự phòng; ảnh local dev → Cloudinary prod qua adapter | `CONFIRMED` (`2026-12-02`) |
| `DEC-22` | Hosting online | **Vercel Full-Stack** (`sin1`, `vercel.json` + `api/index.mjs`) + **Supabase PostgreSQL** (`LUCID`) + **Vercel Blob** (thay thế Netlify từ `2026-12-03`; giữ Render/Netlify làm dự phòng) | `CONFIRMED` (`2026-12-03`) |
| `DEC-23` | Mở rộng 36 bảng nền | Giữ trọn 36 bảng cốt lõi + `#37 schema_migrations` + `#38 return_status_history` (`Gate 2`) + `#39 user_saved_vouchers` (`010`, ví voucher khách hàng) + `uq_product_images_one_primary` (`011`, `T35`) | `CONFIRMED` (`2026-12-03`) |
| `DEC-24` | Phiên bản Node.js local | Test trên Node `v26.13.0` (`bcryptjs` pure JS không phụ thuộc native addon), tương thích Node 22/24 LTS | `CONFIRMED` (`2026-12-02`) |
| `DEC-25` | Quy trình phát triển & kiểm chứng liên tục | Mọi hạng mục `T03 → T48` đều áp dụng chu trình thiết kế → triển khai → kiểm thử tự động trên PostgreSQL thật → rà soát bảo mật/toàn vẹn → đồng bộ tài liệu, giữ nguyên 100% quy tắc nghiệp vụ SRS | `CONFIRMED` (`2026-12-03`) |
| `DEC-26` | Chính sách Hậu kiểm Bảo mật, Phiên, Báo cáo & Upload (`T32–T33`) | Password hash `lucid-sha256-bcrypt-v1:` bảo toàn đủ 8–128 ký tự UTF-8; Double-Submit CSRF + rate limit 60 req/15p/IP cho `/auth/refresh`; khôi phục phiên single-flight; kiểm ngày lịch dương thực trên 7 báo cáo (`400`); decode & re-encode ảnh tĩnh qua `sharp` | `CONFIRMED` (`2026-12-03`) |
| `DEC-27` | Gia cố Bảo mật, Semantics Trường Tùy chọn & Phát hành Production (`T43–T48`) | CSRF dùng `crypto.timingSafeEqual`; `POST /auth/login` áp dụng rate limit đăng nhập thất bại theo `IP + email` chuẩn hóa; `sharp` khớp chặt format với magic bytes; trường tùy chọn hỗ trợ xóa về `null` tường minh; cấm chuyển ngược KM ngoài `DRAFT` về `DRAFT`; phát hành chính thức lên Supabase (`011`), GitHub `main` và Vercel kèm kiểm chứng live chỉ đọc | `CONFIRMED` (`2026-12-03`) |
| `DEC-28` | Khắc phục Toàn diện Kiểm toán Cuối & Gia cố Bảo mật `v1.0.0` (`013_audit_remediation.sql`) | Hoàn tiền lũy kế chống vượt trần làm tròn (`C-01`); tự động tính khấu trừ quà `BUY_X_GET_Y` (`fn_calculate_return_gift_deduction`, `C-02`); chỉ cho đổi/trả đơn đã thu COD + hoàn tiền phân bổ chuỗi thanh toán gốc/thay thế + hủy đơn thay thế chỉ do nhân viên và tự động hoàn tín dụng đổi hàng (`C-03`); thứ tự khóa chuẩn toàn cục `inventory -> promotions -> promotion_products -> vouchers` (`H-02`); `sp_reconcile_failed_delivery` hỗ trợ `damagedQty` (`H-05`); siết quyền tối thiểu DB + trigger bất biến chứng từ đã chốt (`H-10`/`H-11`); Top-Layer Toast `popover="manual"` (`H-13`), CSP & Permissions-Policy (`M-12`), ẩn `accessToken` trong cookie `/refresh` (`M-01`) | `CONFIRMED` (`2026-12-06`) |
| `DEC-29` | Bản vá Bảo mật & Độ tin cậy `v1.0.1` (`M-04` Verified Supabase TLS & `L-02` SAVEPOINT Doc-Code Retry) | Nạp chứng chỉ CA chính thức `prod-ca-2021.crt` (`Supabase Root 2021 CA`) qua `DB_SSL_CA_BASE64`, làm sạch `sslmode` trong `pg` 8.23 (`env.js`/`migrate.js`), xác minh Preview trước rồi bật `DB_SSL_REJECT_UNAUTHORIZED=true` trên Production (`M-04`); bổ sung `insertWithDocCodeRetry` bảo vệ bằng PostgreSQL `SAVEPOINT` (tối đa 5 lần thử -> `409 DOC_CODE_GENERATION_FAILED`) chỉ retry đúng constraint mã chứng từ trên đủ 7 điểm `INSERT` (`L-02`) | `CONFIRMED` (`2026-12-06`) |

---

### `DEC-26` — Chính sách Hậu kiểm Mật khẩu, Khôi phục Phiên, Ngày Báo cáo & Upload Ảnh (`2026-12-03`)
- **Trạng thái**: `CONFIRMED (T32–T33 — 2026-12-03)`
- **Mật khẩu & Giới hạn 72 byte của bcrypt**:
  - Toàn bộ hash mới (đăng ký khách, tạo nhân viên, seed, đổi mật khẩu) sử dụng định dạng có phiên bản `lucid-sha256-bcrypt-v1:` + `bcrypt` cost 12 trên digest SHA-256 UTF-8 phân tách miền mã hóa Base64 (44 byte). Bảo toàn đầy đủ mật khẩu 8–128 ký tự (bao gồm tiếng Việt/Unicode và byte vượt quá 72 byte) mà không thay DB hay hạ cấp thuật toán.
  - Hash bcrypt thuần cũ vẫn xác thực bình thường với mật khẩu `<= 72` byte UTF-8. Mật khẩu cũ mơ hồ `> 72` byte UTF-8 trả mã lỗi tường minh `LEGACY_PASSWORD_RECOVERY_REQUIRED` (không cắt thầm lặng, không tự ghi đè dữ liệu production; yêu cầu quy trình khôi phục có sự hỗ trợ của quản trị viên vì SRS không có luồng quên mật khẩu công khai).
- **Khôi phục phiên & Bảo vệ `/auth/refresh`**:
  - `POST /api/v1/auth/refresh` khi dùng Cookie bắt buộc kiểm Double-Submit CSRF (`X-CSRF-Token`) và áp dụng bộ giới hạn tần suất riêng (`60` request / 15 phút / IP trong bộ nhớ tiến trình). Client dùng JSON token vẫn giữ nguyên luồng không cookie; CORS allowlist không đổi.
  - `AuthContext` giữ trạng thái đang tải cho tới khi 1 lần gọi `restoreSession()` dùng chung (`single-flight`) hoàn tất, tránh chuyển hướng sớm về `/login` hoặc lặp vô hạn.
- **Bộ lọc ngày báo cáo (`shared/dateRange.js`)**:
  - Mọi endpoint `/api/v1/admin/reports/*` chỉ chấp nhận ngày lịch dương thực `YYYY-MM-DD` (bao gồm kiểm tra năm nhuận) với `from <= to`, diễn giải theo múi giờ `Asia/Ho_Chi_Minh`. Ngày không tồn tại (vd `2026-02-30`), chuỗi sai định dạng (vd `2026-12`) hoặc `from > to` đều trả `HTTP 400` trước khi chạm SQL.
- **Upload & Decode Ảnh thực (`sharp`)**:
  - Mọi ảnh upload đều được decode và tái mã hóa tĩnh JPEG/PNG/WebP qua `sharp` trước khi ghi vào `StorageAdapter`; giới hạn `<= 5 MiB` đầu vào/đầu ra, `<= 16 triệu` pixel, `<= 8192 px/cạnh`. Ảnh giả/cắt cụt (vd 12 byte header giả) bị từ chối với `HTTP 400` và không gọi storage. Tham khảo: [Sharp API](https://sharp.pixelplumbing.com/api-constructor/), [bcrypt 72-byte limit](https://github.com/dcodeIO/bcrypt.js/).

---

### `DEC-27` — Gia cố Bảo mật, Semantics Cập nhật `null` & Phát hành Production (`T43–T48`, `2026-12-03`)
- **Trạng thái**: `CONFIRMED (T43–T48 — 2026-12-03)`
- **So sánh CSRF hằng thời gian (`NEW-L04`)**: Mọi kiểm tra Double-Submit CSRF (`csrf.middleware.js` và `auth.middleware.js`) sử dụng hàm dùng chung `timingSafeStringEqual(a, b)` dựa trên `crypto.timingSafeEqual` trên UTF-8 buffer cùng độ dài.
- **Rate limit đăng nhập thất bại theo IP + Email (`T44` / `DEC-20`)**: Ngoài bộ đếm theo IP (`authRateLimiter`), `POST /api/v1/auth/login` áp dụng thêm `createLoginAccountRateLimiter` (`10` lần thất bại / 15 phút trên khóa `ipKeyGenerator(req.ip) + ':' + email.trim().toLowerCase()`, `skipSuccessfulRequests: true`), giúp chặn brute-force theo tài khoản mà không khóa nhầm tài khoản khác dùng chung NAT/IP hoặc người dùng đăng nhập đúng.
- **Siết chặt định dạng ảnh `sharp` (`T44`)**: Định dạng do `sharp` decode (`meta.format`) bắt buộc trùng khớp 1-1 với định dạng suy từ magic bytes (`jpeg`/`png`/`webp`), đồng thời từ chối ảnh động nhiều khung hình (`pages > 1`) với `HTTP 400`.
- **Semantics trường tùy chọn & trạng thái khuyến mãi (`NEW-M01`, `NEW-M02`)**: Các endpoint `PATCH` phân biệt rõ "không gửi field (`undefined` → giữ nguyên)" và "gửi `null`/chuỗi rỗng (`hasOwnProperty` → xóa trắng `NULL`)" trên `promotions.description`, `users.phone`, `products.description`, `categories.parent_id`, `brands.description`, `suppliers.*`, `stock_receipts.note`. `PATCH /admin/promotions/:id` chặn tuyệt đối chuyển ngược bản ghi ngoài `DRAFT` về `DRAFT` (`409 INVALID_PROMOTION_STATUS_TRANSITION`).
- **Phát hành Production có kiểm soát (`T47`)**: Sau khi hoàn tất `127/127` kiểm thử cục bộ trên `lucid_test`/`lucid_e2e`, áp dụng `011_product_image_primary` lên Supabase `pedlnlxjntiyilhfaium`, đẩy `main` lên GitHub để Vercel tự build và chỉ chạy kiểm chứng trực tuyến **chỉ đọc** (tuyệt đối không ghi dữ liệu test vào DB production).

### Tương thích schema khi khôi phục API giỏ hàng (2026-12-05)

`GET /cart` đọc các bảng giỏ hàng hiện có. `POST /cart/items` dùng hàm SQL khi hàm đã được cài đặt. Với schema trước migration giỏ hàng, API dùng một transaction trên các bảng hiện có, khóa giỏ trước khi cộng số lượng và kiểm tra tồn khả dụng. Cách này cho phép phát hành bản sửa ứng dụng khi migration giỏ hàng chưa được áp dụng. Bản sửa chỉ bao gồm API giỏ hàng.


### Phạm vi giỏ hàng dựa trên `69d752f` (2026-12-05)

Phạm vi hiện hành lấy nghiệp vụ từ `69d752f` và thêm hai thao tác giỏ hàng. Đăng ký khách tạo giỏ `ACTIVE` trống trong cùng transaction với tài khoản và vai trò. Xóa toàn bộ dùng một lần gọi `DELETE /cart`, chỉ xóa dòng hàng của giỏ `ACTIVE` thuộc khách hiện tại. Hai thao tác dùng schema hiện có. Migration `012_retire_cart_order_enhancements.sql` dọn hàm, view và trigger của bản thử nghiệm ở những DB đã cài.

---

### `DEC-28` — Khắc phục Toàn diện Kiểm toán Cuối & Gia cố Bảo mật `v1.0.0` (`2026-12-06`)
- **Trạng thái**: `CONFIRMED (Final Audit Remediation — 2026-12-06)`
- **Toàn vẹn Tài chính, Đổi trả & Hoàn tiền (`C-01`, `C-02`, `C-03`)**:
  - `fn_calculate_refund` tính lũy kế theo thứ tự `(inspected_at, return_id)` của tất cả các lần trả đã kiểm định trên từng `order_item_id`, đảm bảo tổng tiền hoàn mọi lần trả một phần không bao giờ vượt `line_total` do làm tròn VND (`C-01`).
  - `fn_calculate_return_gift_deduction` tự động tính tiền khấu trừ quà `BUY_X_GET_Y` theo `DEC-15` khi khách trả hàng chính mà không trả kèm quà đạt chuẩn (`C-02`); `inspectReturn` đồng bộ `return_items.gift_deduction_amount` và `return_items.refund_amount` nhất quán 100% với `fn_calculate_refund`.
  - `fn_check_return_eligibility` yêu cầu đơn hàng đã được xác nhận thu tiền COD (hoặc nằm trong chuỗi đổi hàng có khoản đã thu). `refunds` bổ sung cột `cancelled_replacement_order_id`, gỡ `UNIQUE(return_id)` đơn và thay bằng 2 partial unique index (`uq_refunds_return_payment_normal`, `uq_refunds_cancelled_replacement_payment`), cho phép `sp_process_refund` phân bổ hoàn tiền qua cả khoản thu COD của đơn thay thế lẫn đơn gốc trong chuỗi đổi hàng.
  - Khách hàng không được tự hủy đơn thay thế (`REPLACEMENT_ORDER_CANCEL_STAFF_ONLY`); nhân viên hủy đơn thay thế qua `sp_cancel_order` sẽ tự động tạo bản ghi hoàn tiền `cancelled_replacement_order_id` trả lại đầy đủ `exchange_credit_amount` về khoản đã thu của đơn gốc để không làm mất tín dụng hợp lệ của khách (`C-03`).
- **Đồng bộ Khóa Transaction, Kho & Phân quyền CSDL (`H-02`, `H-05`, `H-10`, `H-11`, `H-12`, `M-09`)**:
  - Thứ tự khóa chuẩn toàn cục trong `createOrder` và `sp_cancel_order`: `inventory (variant_id ASC) → promotions (promotion_id ASC) → promotion_products (promotion_id ASC, variant_id ASC) → vouchers (voucher_id ASC)`.
  - Bổ sung stored procedure `sp_reconcile_failed_delivery` hỗ trợ tách `restockQty` vs `damagedQty`, bỏ hoàn toàn bypass `allowInventoryMutation` ở Node.js, bổ sung 6 trigger chống sửa/xóa chứng từ kho đã chốt (`POSTED`/`APPROVED`/`CANCELLED`), gắn `SET search_path = public, pg_temp` cho toàn bộ 22 functions & 9 procedures và `security_invoker = true` cho 10 views ngay trong migration `013_audit_remediation.sql`.
  - Thu hồi quyền `DELETE` trên các bảng lịch sử/kế toán và `UPDATE` trên `refunds` đối với `lucid_app`; thu hồi quyền `EXECUTE` trên toàn bộ functions/procedures đối với `PUBLIC`/`lucid_report_reader` và giới hạn `lucid_report_reader` chỉ đọc các cột không nhạy cảm (`user_id, full_name, email, status`) để chạy 10 views báo cáo dưới `security_invoker = true` mà vẫn chặn tuyệt đối `password_hash`/`token_version`/`phone`.
- **Bảo mật Web, API, UI & Git (`M-01`, `M-08`, `M-12`, `H-13..H-18`)**:
  - Thiết lập bảo mật Git vĩnh viễn (`.githooks/pre-commit`, `.githooks/pre-push`, `.gitleaks.toml`, `scripts/secret-scan.mjs`, `.github/workflows/secret-scan.yml`, `docs/GIT_SECURITY.md`).
  - Bổ sung `Content-Security-Policy` và `Permissions-Policy` trên `vercel.json`; ẩn `accessToken` khỏi JSON response ở cookie flow `/auth/refresh` và môi trường non-test; đồng bộ 100% RBAC báo cáo (`best-sellers` chỉ `ADMIN`, `order-status` chỉ `ADMIN`/`ORDER_STAFF`); nâng cấp `ToastProvider` lên Browser Top Layer (`popover="manual"`), thêm `ButtonLink` loại bỏ toàn bộ nested `<Link><Button>`, thêm `Drawer` hỗ trợ Esc/focus-trap và tự động xử lý hết phiên/khóa tài khoản giữa phiên.

---

### `DEC-29` — Bản vá Bảo mật & Độ tin cậy `v1.0.1` (`M-04` & `L-02`, `2026-12-06`)
- **Trạng thái**: `CONFIRMED (Patch v1.0.1 — 2026-12-06)`
- **Xác minh chứng chỉ TLS kết nối Supabase Supavisor (`M-04`)**:
  - Sử dụng chứng chỉ gốc chính thức `prod-ca-2021.crt` tải từ Supabase Dashboard (`CN=Supabase Root 2021 CA`, serial `6CBC4CA1DEB63F692D0A2024C67289C2D13D54F6`, hiệu lực tới `2031-04-26`, lưu ngoài repository) mã hóa Base64 vào biến môi trường `DB_SSL_CA_BASE64` trên Vercel (`preview` và `production`).
  - Bổ sung `sanitizeConnectionStringForExplicitSsl()` trong `backend/src/config/env.js` và `backend/src/db/migrate.js` loại bỏ các tham số truy vấn `sslmode`/`sslrootcert`/`sslcert`/`sslkey` khỏi `connectionString` khi `DB_SSL=true` để tránh việc `pg-connection-string` (`pg` 8.23) ghi đè đối tượng `ssl` làm mất thuộc tính `ca`.
  - Kiểm chứng an toàn trước trên Vercel Preview (`dpl_HbNtLrbk9MKv59xuBUr4Xcv6B9y5`, `/api/v1/ready` `200 OK`, `database.status=connected`, `latencyMs=47`) trước khi kích hoạt `DB_SSL_REJECT_UNAUTHORIZED=true` trên Vercel Production.
- **Cơ chế Retry có giới hạn khi trùng mã chứng từ (`L-02`)**:
  - Bổ sung `DOC_CODE_CONSTRAINTS` và `insertWithDocCodeRetry(client, { constraintName, generateCode, insertFn, maxAttempts = 5 })` trong `backend/src/utils/sql.js`, bọc mỗi lần `INSERT` trong `SAVEPOINT sp_doc_code_<n>` / `ROLLBACK TO SAVEPOINT` / `RELEASE SAVEPOINT`.
  - Chỉ thực hiện retry khi PostgreSQL trả chính xác mã `23505` và `err.constraint === constraintName` (`orders_order_code_key`, `returns_return_code_key`, `stock_receipts_receipt_code_key`, `stock_issues_issue_code_key`, `stock_checks_check_code_key`). Mọi xung đột `UNIQUE` khác (như `uq_orders_user_idempotency`, `uq_orders_source_return`, `uq_stock_issues_order_posted`) hoặc lỗi khác lan truyền ngay lập tức mà không retry; vượt quá số lần thử trả `HTTP 409 DOC_CODE_GENERATION_FAILED`.
  - Áp dụng đồng nhất tại toàn bộ 7 điểm `INSERT` mã chứng từ (`orders`, `orders` thay thế `EXC`, `returns`, `stock_receipts`, `stock_issues` thủ công, `stock_issues` xuất đơn, `stock_checks`), đảm bảo không lặp lại bất kỳ hiệu ứng phụ nào (giữ tồn, thanh toán, lịch sử trạng thái) trong cùng transaction.


---

## Phụ lục Quyết định Kiến trúc `v1.1.0` (`DEC-29..DEC-36`, `2026-12-13`)

- **`DEC-29` (Clean Rebuild từ `3f64baf`)**: Khởi tạo nhánh sạch `feature/v1.1.0-clean-rebuild` từ chính xác commit `3f64baf` (`v1.0.1`), lưu bản dự phòng nhánh cũ tại `C:/ProjectGit/LUCID-PRE-REBUILD-BACKUP`, và dùng chuỗi migration tiến `020–026` chạy an toàn trên cả DB sạch (`001–014`) lẫn bản restore Supabase (`015–018`).
- **`DEC-30` (3NF Không lưu `total_spending` dư thừa trong `customer_memberships`)**: `customer_memberships` chỉ giữ `(user_id, tier_id, updated_at)`; chi tiêu COD ròng tính nhất quán qua `fn_membership_spending(user_id)` để không bao giờ xảy ra sai lệch (*update anomaly*) giữa số dư lưu sẵn và giao dịch/hoàn tiền thực tế.
- **`DEC-31` (Strict Cart SKU Limit tại Trigger PostgreSQL)**: Cưỡng chế giới hạn `30/40/50/60` SKU ở cả Frontend, Backend và Trigger PostgreSQL (`trg_cart_items_sku_limit`, `trg_carts_reactivate_sku_limit`), chặn cả tăng số lượng trên SKU đã có khi giỏ đạt trần, giữ nguyên giỏ khi khách bị giảm hạng và bảo toàn quà tặng tự động `BUY_X_GET_Y`.
- **`DEC-32` (Order Value Limit toàn diện gồm đơn thay thế & `UPDATE`)**: Kiểm tra `orders.total_amount <= order_value_limit` sau khuyến mãi + phí ship (và sau tín dụng đổi hàng với đơn thay thế), mở rộng trigger `trg_order_value_limit` sang `BEFORE INSERT OR UPDATE OF user_id, total_amount, status` và chặn `p_total IS NULL` (`026`).
- **`DEC-33` (Tối đa 5 Đơn `PENDING` bằng khóa `users FOR UPDATE` + Partial Index)**: Dùng `idx_orders_user_pending` + khóa mức dòng khách hàng đúng thứ tự khóa toàn cục (`inventory → promotions → users → orders`) chống deadlock và chống vượt 5 đơn khi concurrent checkout + replacement order tranh slot cuối.
- **`DEC-34` (Cloudflare R2 Outbox không giữ DB Lock trong lúc I/O mạng)**: `writeProductImage` thực hiện `reserveR2Upload` → `ensureR2Object` ngoài PostgreSQL transaction, sau đó khóa `products FOR UPDATE` + `lockR2Upload` + ghi `product_images` + `finishR2Upload` trong transaction ngắn, kích hoạt dọn bù trừ tức thời nếu TX thất bại. Giữ fallback Vercel Blob cho tới khi nghiệm thu cutover.
- **`DEC-35` (Dataset thực tế CC BY 4.0 + Gắn nhãn Giá mô phỏng)**: Dùng 2 nguồn mở CC BY 4.0 đã kiểm định quyền tái phân phối (`Zenodo/Wargön v3` 430 SP & `Amazon Berkeley Objects` 219 SP = `649` SP / `695` ảnh WebP / `6.968` bản ghi nghiệp vụ đủ 9 danh mục), tách biệt `reference_price`/`reference_price_band` với `selling_price` gắn nhãn **Giá mô phỏng** (`catalog_price_basis = 'SIMULATED_VND'`).
- **`DEC-36` (Bảo mật `anon`/`authenticated` & Bảo vệ Production Cutover)**: Migration `026` thu hồi 100% quyền bảng/view/sequence/routine khỏi `anon`/`authenticated` và thu hẹp trigger nội bộ; mọi thao tác reset Supabase, xóa 2.000 ảnh R2 cũ và gắn tag `v1.1.0` chỉ thực hiện sau khi chủ dự án duyệt kế hoạch cutover riêng.

---

## Phụ lục Quyết định Kiến trúc & Nghiệm thu `v1.1.3` (`DEC-37..DEC-41`, `2026-12-18`)

- **`DEC-37` (Cập nhật Tiêu chí Nghiệm thu của Chủ dự án — `LUCID-01`, `LUCID-02`, `LUCID-03`)**:
  - `LUCID-01` → **`REMOVED REQUIREMENT`**: Loại bỏ yêu cầu bắt buộc có hồ sơ nguồn gốc/giấy phép sản phẩm và hình ảnh khỏi tiêu chí nghiệm thu. Giữ nguyên 3 bảng `catalog_sources`, `product_provenance`, `image_provenance` và toàn bộ dữ liệu/ràng buộc hiện có, nhưng chuyển bước kiểm tra provenance trong `catalogImportOperations.js` thành tùy chọn (chỉ báo lỗi khi bản ghi provenance *đã tồn tại* bị sai lệch). Chủ dự án tự chịu trách nhiệm bản quyền hình ảnh; việc bỏ tiêu chí không khẳng định mọi ảnh đều đã được cấp phép.
  - `LUCID-02` → **`OWNER MANAGED`**: Mục tiêu 5.000+ bản ghi do chủ dự án tự bổ sung; không seed giả vào production.
  - `LUCID-03` → **`ACCEPTED CHANGE`**: Cây danh mục mở rộng (37 danh mục tổng, 11 danh mục lá có sản phẩm trên production) là thay đổi hợp lệ của chủ dự án; giữ nguyên, không khôi phục giới hạn 9 danh mục.
- **`DEC-38` (Đồng bộ Schema Drift & RLS qua Migration `035` — `LUCID-07`)**: Hợp nhất 3 hàm & 3 trigger bất biến định danh tài chính (`fn_membership_financial_identity`, `fn_membership_payment_identity`, `fn_membership_refund_identity` và `trg_membership_{order,payment,refund}_identity`) vốn tồn tại trên production vào migration tiến idempotent `035_reconcile_schema_drift_and_rls.sql` (map lỗi `FINANCIAL_IDENTITY_IMMUTABLE` → HTTP `409` trong `backend/src/utils/errors.js`). Bật RLS trên 49/49 bảng gốc, đồng nhất `88` policy giữa `035` và `001_db_roles_and_grants.sql` (gỡ `lucid_app_catalog_read` trùng lặp và `9` policy chết trên bảng không có `GRANT`), thu hồi quyền `INSERT`/`UPDATE` dư trên `schema_migrations` và 3 bảng provenance của `lucid_app`/`lucid_vercel`, và bổ sung `SELECT` tối thiểu cho `lucid_report_reader` trên `roles`, `user_roles`, `user_saved_vouchers` cùng policy `lucid_report_read` trên `users` (vẫn giới hạn cột `(user_id, full_name, email, status)`). Chấp nhận đúng `+3` policy có điều kiện `lucid_vercel_*_all` trên Supabase production (`91` policy tổng sau `035`).
- **`DEC-39` (Atomic Transactional Role Provisioning & Cluster Advisory Lock — `LUCID-11`)**: `backend/src/db/setupRoles.js` thực thi toàn bộ `CREATE ROLE`, `ALTER ROLE`, `GRANT CONNECT ON DATABASE` và `001_db_roles_and_grants.sql` trong một transaction duy nhất (tường minh `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`, `lock_timeout = 30s`), tuần tự hóa bằng cluster-wide advisory lock `(8411, 1)` trên DB bảo trì `postgres` kết hợp `pg_advisory_xact_lock(8411, 2)` trên DB đích để chống race condition & partial rollback khi chạy song song nhiều DB/process.
- **`DEC-40` (Không Tạo Index Suy Đoán ở `v1.1.3`)**: Kiểm chứng `EXPLAIN (ANALYZE, BUFFERS)` trên bộ dữ liệu mở rộng `11.558` dòng (`lucid_uat`, PostgreSQL 17.9) cho thấy mọi truy vấn catalog/đơn hàng/thành viên đạt `< 4.1 ms` và `vw_monthly_profit` đạt `11.244 ms` (`55` shared buffer hits). Giữ nguyên `139` index hiện hành, tránh tăng chi phí ghi; các khuyến nghị index bổ sung chỉ cân nhắc khi vượt mốc `50.000` đơn hàng.
- **`DEC-41` (Cô lập Môi trường & Tính Trung thực Kiểm thử — `LUCID-10`, `F08`, `F40`)**:
  - `LUCID-10`: Xác nhận lỗi crash tiến trình nội dung Gecko trên Playwright `1.65.2` + Firefox `159.0` xảy ra tất định khi gọi đồng thời `getByRole('region', ...)` và `AxeBuilder.analyze()` trên cùng một `Page` của `/account/membership`. Khắc phục bằng cách tách hai nhóm kiểm tra sang 2 tab anh em (`context.newPage()`) trong cùng `BrowserContext` — giữ nguyên 100% assertion và rule WCAG 2.0/2.1 A/AA.
  - `F08` (ghi/xóa R2 thực): Giữ trạng thái `BLOCKED` vì chỉ có duy nhất bucket production `lucid01`, token API R2 cấp quyền theo bucket (không theo prefix), và tài khoản môi trường thiếu quyền `r2:write` để tạo bucket staging. Không ghi/xóa bất kỳ byte nào trên `lucid01`; toàn bộ vòng đời outbox cleanup/retry/backoff/rollback/concurrent `SKIP LOCKED` được kiểm chứng trên PostgreSQL 17 thật.
  - `F40` (Native GitHub Secret Scanning / Push Protection): Kiểm soát thực thi thường trực qua `.githooks`, `scripts/secret-scan.mjs`, `.gitleaks.toml` và GitHub Actions `.github/workflows/secret-scan.yml`; chủ sở hữu repository đã kích hoạt bổ sung Native Secret Scanning & Push Protection trên GitHub Settings.

---

## Phụ lục Quyết định Kiến trúc & Phát hành `v1.2.0` (`DEC-42..DEC-46`, `2026-12-21`)

- **`DEC-42` (Selective Checkout Bắt buộc `selectedCartItemIds` & Điều chỉnh Chính sách Hạn mức — Migration `036`)**: Bỏ giới hạn số lượng/SKU/giá trị trên giỏ hàng theo hạng để khách linh hoạt lưu giỏ mua sắm, chuyển sang kiểm tra trần **tiền hàng trước khuyến mãi** (`30/40/50/70` triệu đồng theo hạng, không tính phí vận chuyển, giữ tối đa `5` đơn `PENDING`) trên các dòng được chọn thanh toán. Cả `POST /checkout/preview` và `POST /orders` bắt buộc truyền mảng `selectedCartItemIds` không rỗng, duy nhất và thuộc quyền sở hữu của khách (trả `400` nếu thiếu/rỗng/trùng, `409` nếu sai chủ sở hữu — loại bỏ hoàn toàn hành vi tự checkout toàn giỏ); chỉ dọn các dòng đã mua trong cùng transaction.
- **`DEC-43` (Thùng rác Tập trung `recycle_bin` & Quy tắc Xóa/Khôi phục An toàn — Migrations `037`, `039`)**: Nút Xóa thông thường đối với 11 nhóm dữ liệu danh mục chuyển sang lưu trữ có lý do, ghi nhật ký `data_lifecycle_audit` và đăng ký vào bảng `recycle_bin` (bật RLS, tách biệt hoàn toàn với trạng thái tạm ngừng kinh doanh độc lập). Mọi thao tác xóa dây chuyền (thương hiệu → sản phẩm → SKU; danh mục cha → con → sản phẩm/SKU) đều hiển thị trước phạm vi tác động và kiểm tra lại dưới advisory lock khi ghi. Xóa vĩnh viễn chỉ thực hiện từ `/admin/recycle-bin` có xác nhận riêng, tuyệt đối chặn khi còn lịch sử đơn hàng, thanh toán, đổi trả, tồn kho hoặc giữ chỗ; không tự dọn thùng rác theo thời gian.
- **`DEC-44` (Bảo toàn Lịch sử Mua hàng & Bảo vệ Ảnh trên Cloudflare R2 — Migration `039`)**: Bổ sung `brand_name_snapshot` và `image_url_snapshot` trên `order_items` (tự chụp qua `trg_snapshot_order_catalog` cho đơn mới, không suy diễn bịa dữ liệu cho đơn cũ). Tiến trình dọn R2 (`storage_cleanup_jobs`) kiểm tra tham chiếu trên cả `product_images` lẫn `order_items.image_url_snapshot` để tuyệt đối không xóa ảnh lịch sử. Sản phẩm ngừng bán bị vô hiệu hóa nút mua lại nhưng đơn đang giao (`SHIPPING`) và thu COD vẫn hoàn tất bình thường.
- **`DEC-45` (Chi tiết Phiếu kho Kèm Snapshot Giá vốn & Xóa Nháp Có Kiểm soát — Migration `038`)**: Lưu snapshot giá vốn bình quân trước/sau khi chốt phiếu nhập, cung cấp màn hình chi tiết đồng nhất cho phiếu nhập/xuất/kiểm kê cùng lịch sử `stock_movements`, và cho phép xóa phiếu ở trạng thái `DRAFT` qua `fn_delete_warehouse_entity` trong khi vẫn khóa bất biến mọi chứng từ đã chốt (`POSTED`/`APPROVED`).
- **`DEC-46` (Mở rộng Danh mục `641` Sản phẩm Thực tế, Tối ưu Truy vấn 23× & Phát hành Chính thức `v1.2.0`)**: Chuẩn hóa và tải `586` ảnh WebP duy nhất lên Cloudflare R2 (`lucid01`), mở rộng production lên **641 sản phẩm / 2.342 biến thể SKU / 684 ảnh WebP / 68 thương hiệu / 47 danh mục** (phiếu nhập `PN-20261221-DRIVE01` `1.922` dòng / `37.885` đơn vị). Viết lại `listPublicProducts` dùng `COUNT(*) OVER()` + `LATERAL` + `CDN-Cache-Control` (rút độ trễ từ `205,3 ms` xuống `8,9 ms`), hoàn thiện biểu đồ `ProfitBarChart` và bảng quản trị. Áp dụng `036–039` lên Supabase Production, hợp nhất `feature/v1.2.0` → `main` (`0c88681`, tag `v1.2.0`) và xác minh trực tiếp trên `https://lucid-fashion-boutique.vercel.app` (`362/362` test tự động + `17/17` màn hình live `0` lỗi).

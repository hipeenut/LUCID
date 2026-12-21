# RISKS.md — LUCID | Sổ Quản Lý Rủi Ro Kỹ Thuật & Nghiệp Vụ

> **Ngày lập**: 2026-12-02 | **Task nguồn**: `T00`
> **Mục đích**: Nhận diện sớm các rủi ro về môi trường, cơ sở dữ liệu, đồng thời (concurrency), tài chính/báo cáo, bảo mật và triển khai để phòng ngừa từ giai đoạn thiết kế (`T01–T02`) đến nghiệm thu (`T31`).

---

## Thang đánh giá

- **Mức độ ảnh hưởng (Impact)**: `Critical` (hỏng dữ liệu/lộ bảo mật/sai tiền), `High` (tắc tiến độ/lỗi nghiệp vụ chính), `Medium` (giảm trải nghiệm/tốn công sửa), `Low` (nhỏ).
- **Xác suất (Likelihood)**: `High`, `Medium`, `Low`.

---

## 1. Rủi ro Môi trường & Công cụ

| Mã | Rủi ro | Mức độ | Xác suất | Tác động & Dấu hiệu | Biện pháp phòng ngừa / Giảm thiểu | Task liên quan |
| --- | --- | --- | --- | --- | --- | --- |
| `RSK-01` | Máy Windows chưa cài PostgreSQL (`psql`, `pg_dump`, `pgAdmin 4`) | `High` | `High` | Chặn hoàn toàn từ `T03–T04` trở đi; không thể chạy migration, test transaction hay backup/restore. | Cung cấp hướng dẫn cài PostgreSQL + pgAdmin 4 từng bước trên Windows trong `docs/PLAN.md` + tùy chọn `docker-compose.yml` dùng Docker Desktop đang có sẵn. Xác minh kết nối DB thật trước khi sang `T04`. | `T00`, `T03`, `T04` |
| `RSK-02` | `Node.js v26.13.0` không phải bản LTS ổn định lâu dài | `Medium` | `Medium` | Các gói C++ native addon (như `bcrypt`) có thể thất bại khi `npm install` trên Windows nếu thiếu prebuilt binary hoặc Visual Studio Build Tools. | Kiểm thử `npm install` sớm tại `T03` với `package-lock.json` được pin chặt; dự phòng cài Node 22 LTS qua `nvm-windows` theo `DEC-24`. | `T03`, `T06`, `T07` |
| `RSK-03` | Chưa khởi tạo Git repository (`c:\ProjectGit\LUCID`) | `Medium` | `High` | Dễ mất mã nguồn, không đối chiếu được `git diff` khi chạy `REVIEW.md` hoặc hoàn tác lỗi. | Khởi tạo Git sớm tại `T03`, thiết lập `.gitignore` chặt (chặn `.env`, `node_modules`, `uploads`, log) ngay commit đầu tiên; commit tách biệt từng task sau khi duyệt. | `T03` |
| `RSK-04` | Xung đột cấu hình Tailwind CSS v4 vs v3 khi cài mới bằng `npm` | `Low` | `Medium` | Tailwind v4 thay đổi cách cấu hình CSS (`@import "tailwindcss"`, `@theme`) so với `tailwind.config.js` v3; dễ lỗi build nếu cấu hình lẫn lộn. | Kiểm tra phiên bản cài đặt thực tế từ `package.json` và tài liệu chính thức tại `T03`/`T18`, ghi rõ vào `DECISIONS.md` và pin `package-lock.json`. | `T03`, `T18` |

---

## 2. Rủi ro Cơ sở dữ liệu & Xử lý Đồng thời (Database & Concurrency)

| Mã | Rủi ro | Mức độ | Xác suất | Tác động & Dấu hiệu | Biện pháp phòng ngừa / Giảm thiểu | Task liên quan |
| --- | --- | --- | --- | --- | --- | --- |
| `RSK-05` | **Bán vượt tồn (Overselling)** khi nhiều khách đặt cùng 1 SKU hoặc quà tặng đồng thời (`TC-05`, `TC-10`) | `Critical` | `High` | `quantity_reserved > quantity_on_hand` hoặc 2 đơn cùng thắng trên số tồn còn lại cuối cùng. | Dùng PostgreSQL `CHECK (0 <= quantity_reserved AND quantity_reserved <= quantity_on_hand)`, khóa hàng bằng `SELECT ... FOR UPDATE` trên `inventory` theo **thứ tự `variant_id` tăng dần** (bao gồm cả SKU quà tặng) trong cùng 1 transaction/client `pg`. Viết test đồng thời thật ở `T13` và `T17`. | `T02`, `T04`, `T13`, `T17` |
| `RSK-06` | **Deadlock** khi nhiều giao dịch khóa nhiều SKU / quota theo thứ tự khác nhau | `High` | `Medium` | PostgreSQL báo lỗi `40P01 deadlock detected`, hủy đơn ngẫu nhiên dưới tải song song. | Chuẩn hóa thứ tự khóa toàn hệ thống: `inventory` (tăng dần theo `variant_id`) → `promotions` (tăng dần `promotion_id`) → `promotion_products` → `vouchers` → `orders`. Áp dụng nhất quán trong mọi procedure/service. | `T02`, `T09`, `T10`, `T13` |
| `RSK-07` | **Trừ tồn 2 lần (Double Deduction)** hoặc **Ghi trùng audit** do chồng chéo giữa Service, Procedure và Trigger (`TC-07`) | `Critical` | `Medium` | Xuất kho trừ `on_hand` hai lần hoặc ghi 2 dòng `stock_movements` cho 1 sự kiện; mất khớp sổ kho. | Lập ma trận trách nhiệm rõ ở `T02`: **duy nhất 1 tầng** (Procedure hoặc Service gọi Procedure trong 1 transaction) cập nhật `inventory`; Trigger **chỉ kiểm tra ràng buộc (validate) và/hoặc ghi audit**, tuyệt đối không thực hiện lại lệnh cập nhật tồn. Kiểm chứng bằng test `TC-07`. | `T02`, `T09`, `T10`, `T14`, `T16` |
| `RSK-08` | **Vượt giới hạn Voucher / Flash Sale** dưới truy cập đồng thời (lượt dùng cuối) | `Critical` | `Medium` | 2 khách dùng cùng lúc lượt cuối của voucher/Flash Sale đều thành công, vượt `usage_limit` hoặc `quantity_limit`. | Khóa dòng `promotions`, `vouchers`, `promotion_products` bằng `FOR UPDATE` trước khi kiểm tra và tăng `used_count`; bổ sung ràng buộc `CHECK (used_count <= usage_limit)`. Viết test concurrency ở `T13`. | `T04`, `T11`, `T13`, `T17` |
| `RSK-09` | **Thao tác lặp (Double Submit / Retry)** khi đặt đơn, post phiếu kho, xuất hàng, thu COD, hủy đơn, hoàn tiền | `Critical` | `High` | Khách bấm đặt hàng 2 lần sinh 2 đơn COD; nhân viên bấm xuất/hủy/hoàn 2 lần làm sai tồn hoặc hoàn tiền gấp đôi. | Thiết kế `idempotency_key` (`UNIQUE (user_id, idempotency_key)`) cho `POST /orders`; kiểm tra chặt trạng thái hiện tại với `FOR UPDATE` (ví dụ chỉ post khi `status = 'DRAFT'`, chỉ thu COD khi `status = 'PENDING'`); disable nút submit ở UI nhưng **chặn gốc tại DB/Backend**. | `T02`, `T09`, `T10`, `T13`, `T14`, `T15`, `T21` |
| `RSK-10` | **Transaction bị tách nhiều kết nối `pg.Pool`** hoặc Procedure tự `COMMIT` phá vỡ tính nguyên tử | `Critical` | `Medium` | Khi lỗi bước sau (ví dụ tạo `order_items` fail), thay đổi `inventory` trước đó không được `ROLLBACK` (`TC-16`). | Dùng helper `withTransaction(async (client) => ...)` truyền duy nhất `client` qua tất cả repository; stored procedure gọi trong transaction do caller quản lý **không tự `COMMIT`/`ROLLBACK`**. Bắt buộc có test tiêm lỗi (injected failure) kiểm tra `ROLLBACK` ở `T06`, `T09`, `T13`. | `T06`, `T09`, `T13`, `T17` |
| `RSK-11` | **Dữ liệu kiểm kê cũ (Stale Stock Count)** ghi đè biến động mới | `High` | `Medium` | Trong lúc kiểm kê có đơn mới giữ/xuất hàng; duyệt phiếu kiểm kê làm `on_hand < reserved` hoặc lệch số thực tế. | Lưu `expected_qty` lúc mở phiếu, khi duyệt khóa dòng `inventory`, so sánh với `on_hand` hiện tại để cảnh báo/từ chối nếu biến động và kiểm tra cứng `counted_qty >= quantity_reserved`. | `T10`, `T24` |

---

## 3. Rủi ro Nghiệp vụ Tài chính, Khuyến mãi & Báo cáo

| Mã | Rủi ro | Mức độ | Xác suất | Tác động & Dấu hiệu | Biện pháp phòng ngừa / Giảm thiểu | Task liên quan |
| --- | --- | --- | --- | --- | --- | --- |
| `RSK-12` | **Sai số làm tròn dấu phẩy động (Floating-Point Error)** và lệch phân bổ voucher | `High` | `High` | Tổng các dòng `order_items.line_total` lệch 1–2 đ so với `orders.total_amount`, hoặc hoàn tiền toàn bộ nhiều lần vượt `payments.amount`. | Cấm float cho tiền tệ; dùng `NUMERIC(15,2)` / `NUMERIC(15,4)` ở DB + `decimal.js` ở Backend; áp dụng quy tắc làm tròn `ROUND_HALF_UP` + phân bổ **Largest Remainder** (`DEC-13`). | `T12`, `T13`, `T15` |
| `RSK-13` | **Double Counting trong Báo cáo** do `JOIN` nhân bản dòng hoặc tính trùng đơn thay thế | `Critical` | `High` | Khi `orders` JOIN cùng lúc `order_items`, `payments`, `promotion_usages`, `refunds` gây nhân đôi doanh thu; hoặc đổi hàng tính 2 lần doanh thu. | Tách CTE/subquery tổng hợp trước khi JOIN trong mọi View báo cáo (`vw_daily_revenue`, `vw_monthly_profit`...); trừ `exchange_credit_amount` theo `DEC-17`; đối chiếu bắt buộc với **fixture tính tay** ở `T16` và `T27`. | `T15`, `T16`, `T27` |
| `RSK-14` | **Lệch lịch sử lợi nhuận** khi nhập kho lô mới đổi giá vốn bình quân (`TC-17`) | `High` | `Medium` | Báo cáo lấy `inventory.average_cost` hiện tại thay vì `order_items.unit_cost` đã snapshot lúc xuất kho, làm biến đổi lợi nhuận các tháng cũ. | Bắt buộc lưu `order_items.unit_cost` tại thời điểm xuất kho và mọi view lợi nhuận chỉ đọc `order_items.unit_cost`. Kiểm chứng bằng `TC-17`. | `T14`, `T16`, `T17` |
| `RSK-15` | **Lệch ngày báo cáo do múi giờ UTC vs Việt Nam (`UTC+7`)** | `Medium` | `High` | Đơn đặt lúc `23:30` giờ Việt Nam bị tính sang ngày hôm sau theo UTC hoặc ngược lại. | Lưu mọi thời điểm bằng `TIMESTAMPTZ` (UTC); mọi truy vấn nhóm ngày/tháng/năm và bộ lọc ngày của Frontend đều chuyển tường minh theo `AT TIME ZONE 'Asia/Ho_Chi_Minh'`. | `T04`, `T16`, `T27` |
| `RSK-16` | **Gian lận đổi trả vượt số lượng mua hoặc trả lấy lời quà tặng** | `High` | `Medium` | Khách gửi nhiều yêu cầu trả song song cho cùng 1 `order_item`, hoặc trả hàng nhưng giữ quà. | Khóa dòng `order_item` và kiểm tra tổng `quantity` của các `return_items` không thuộc `REJECTED` ≤ `order_items.quantity`; áp dụng `DEC-15` thu hồi/khấu trừ giá trị quà. | `T15`, `T17` |

---

## 4. Rủi ro Bảo mật & Quyền truy cập

| Mã | Rủi ro | Mức độ | Xác suất | Tác động & Dấu hiệu | Biện pháp phòng ngừa / Giảm thiểu | Task liên quan |
| --- | --- | --- | --- | --- | --- | --- |
| `RSK-17` | **IDOR & Leo thang đặc quyền (Privilege Escalation)** (`TC-15`) | `Critical` | `Medium` | Khách A xem/hủy đơn hoặc địa chỉ của Khách B; tài khoản public tự gửi `role: ADMIN` khi đăng ký; `ORDER_STAFF` gọi API kho/admin. | Kiểm tra JWT + `role` + `ownership` ở mọi route được bảo vệ; đăng ký public hardcode chỉ gán `CUSTOMER`; test tự động 401/403 và IDOR trên cả 5 vai trò. | `T07`, `T14`, `T15`, `T17`, `T29` |
| `RSK-18` | **Rò rỉ giá vốn (`average_cost`, `unit_cost`), mật khẩu hash hoặc stack trace** cho khách hàng | `High` | `Medium` | API storefront trả nguyên dòng `SELECT *` làm lộ `password_hash`, `average_cost` hoặc lỗi SQL chi tiết. | Luôn `SELECT` danh sách cột tường minh (DTO mapping riêng cho Public vs Admin); error middleware ẩn stack trace ngoài môi trường dev; logger redact trường `password`, `token`, `cookie`. | `T06`, `T07`, `T08`, `T17`, `T29` |
| `RSK-19` | **Rò rỉ Secret vào Git / Chat / Log** | `Critical` | `Low` | Đẩy nhầm `.env`, mật khẩu DB, `JWT_SECRET` hoặc credential admin lên repository. | Tạo `.gitignore` ngay từ `T03`, chỉ commit `.env.example` không có giá trị thật; seed tạo mật khẩu từ biến môi trường local; chạy secret scan trước khi phát hành ở `T29`. | `T03`, `T05`, `T29`, `T30` |
| `RSK-20` | **SQL Injection, XSS, CSRF & Upload file độc hại** | `Critical` | `Medium` | Chèn SQL vào bộ lọc tìm kiếm/sắp xếp động; tải file `.html`/`.svg`/`.exe` giả mạo ảnh; tấn công CSRF trên cookie đăng nhập. | 100% SQL dùng tham số `$1, $2...`; cột `ORDER BY` dùng whitelist tĩnh; validation đầu vào bằng `Zod`; CSRF Double-Submit + CORS allowlist; upload kiểm tra MIME thực/magic bytes + giới hạn 5MB + tên file UUID. | `T06`, `T07`, `T08`, `T29` |
| `RSK-21` | **Lạm dụng quyền DB owner cho ứng dụng** | `High` | `Medium` | Ứng dụng kết nối bằng superuser `postgres` nên lỗi code có thể `DROP TABLE` hoặc thay đổi schema. | Tách 3 role DB theo SRS §9.3: `lucid_owner` (chỉ chạy migration), `lucid_app` (chỉ DML/EXECUTE cần thiết), `lucid_report_reader` (chỉ `SELECT` trên view báo cáo). Kiểm thử thực tế ở `T05` và `T17`. | `T05`, `T16`, `T17`, `T29` |

---

## 5. Rủi ro Triển khai Online & Vận hành

| Mã | Rủi ro | Mức độ | Xác suất | Tác động & Dấu hiệu | Biện pháp phòng ngừa / Giảm thiểu | Task liên quan |
| --- | --- | --- | --- | --- | --- | --- |
| `RSK-22` | **Lỗi Cross-Origin Cookie khi deploy Vercel (FE) + Render (BE)** | `High` | `High` | Trình duyệt chặn cookie `SameSite=Lax` khác domain hoặc trình duyệt chặn third-party cookie khi demo. | Thiết kế cấu hình Cookie động theo môi trường (`SameSite=None; Secure` + `trust proxy` trên Render) và CORS `credentials: true` với đúng domain FE; kiểm thử kỹ trên Chrome/Edge ở `T30`. | `T07`, `T20`, `T30` |
| `RSK-23` | **Render Free Tier ngủ đông (Cold Start) & mất file ổ đĩa tạm** | `Medium` | `High` | Request đầu sau 15 phút chậm 30–50 giây; ảnh upload vào thư mục local bị xóa sạch sau mỗi lần restart/redeploy. | Dùng Cloudinary cho ảnh ở môi trường production (`DEC-21`); ghi rõ hạn chế cold start của gói miễn phí trong `KNOWN_LIMITATIONS.md` và làm ấm (warm-up) server trước buổi bảo vệ đồ án. | `T21`, `T30`, `T31` |
| `RSK-24` | **Vi phạm bản quyền tài sản hình ảnh/nhận diện thương hiệu** | `Medium` | `Low` | Sao chép ảnh/logo bên thứ ba hoặc ảnh sản phẩm chưa kiểm duyệt gây vi phạm SRS §1.2. | Chỉ dùng ảnh có nguồn hợp lệ, nhận diện thương hiệu riêng **LUCID** và rà soát trực quan trước khi phát hành. | `T01`, `T05`, `T18`, `T19` |
| `RSK-25` | **Tràn số `BIGINT` ở JavaScript (`Number.MAX_SAFE_INTEGER`)** | `Medium` | `Low` | `pg` trả cột `BIGINT` dạng `string`; nếu ép kiểu `Number()` bừa bãi có thể sai ID lớn. | Thống nhất truyền và so sánh ID dạng `string` ở API JSON và Frontend; chỉ validate regex số nguyên dương bằng Zod. | `T02`, `T06`, `T18` |

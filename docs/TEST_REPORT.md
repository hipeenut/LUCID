# LUCID — Báo cáo Tổng hợp Kiểm thử (Master Test Report)

- **Ngày cập nhật**: `2026-12-06` (Chốt **Final Security & Reliability Patch `v1.0.1`** — `M-04` & `L-02`)
- **Nguyên tắc**: Mọi kết quả `PASS` trong Mục 11 và Mục 12 dưới đây được chạy thực tế **sau lần chỉnh sửa mã nguồn cuối cùng** trên PostgreSQL 16.16 cục bộ (`lucid_test`, `lucid_e2e`, DB mới sạch & DB restore), Express 5, Vite 8 và trình duyệt Playwright Chromium, Firefox `159.0` và WebKit `27.2` thật; không tái sử dụng kết quả cũ cho mã nguồn đã thay đổi. Các Mục 1–10 được giữ lại làm lịch sử kiểm chứng của từng giai đoạn trước đó.

## 1. Tổng hợp Thực thi Tự động & Trình duyệt

| Tầng kiểm thử | Công cụ / Lệnh | Số bài test | Kết quả | Chi tiết báo cáo |
|---|---|---|---|---|
| **Backend Lint** | `npm --prefix backend run lint` | Toàn bộ `backend/` | **PASS (0 lỗi)** | ESLint 10 |
| **Backend Integration & Concurrency (`T03–T17`)** | `npm --prefix backend test` (trên `lucid_test`) | **24 / 24** (7 suites) | **100% PASS** | `docs/BACKEND_QA.md` |
| **Frontend Lint** | `npm --prefix frontend run lint` | Toàn bộ `frontend/` | **PASS (0 lỗi)** | ESLint 10 + React Hooks |
| **Frontend Production Build** | `npm --prefix frontend run build` | 2,831 modules | **PASS (~0.85s)** | Vite 8 + Tailwind v4 |
| **Frontend Unit Tests** | `npm --prefix frontend test` | **9 / 9** (3 suites) | **100% PASS** | `apiClient`, `format` và cấu hình Vercel |
| **Browser E2E & Responsive (`T28`)** | Playwright Chromium (`1440`/`768`/`375`) | Full Storefront + Admin + 11 viewports | **100% PASS** | `docs/E2E_REPORT.md` |
| **Security & Dependency Audit (`T29`)** | Secret Scan + `npm audit --omit=dev` | Backend + Frontend + Git | **PASS (0 vuln, 0 secret)** | `docs/SECURITY.md` |
| **Performance & `EXPLAIN ANALYZE` (`T29`)** | Live fetch (`localhost:4000`) + PostgreSQL `EXPLAIN` | 7 endpoints + 4 queries | **PASS (6.4–45.7ms)** | `docs/RELEASE_CHECKLIST.md` |
| **Backup & Restore Drill (`T29`)** | `pg_dump -Fc` → `pg_restore` sang DB mới | 38 bảng, 10 views, 8 procs | **PASS** | `docs/RELEASE_CHECKLIST.md` |

## 2. Ma trận 22 Kịch bản Kiểm thử Cốt lõi SRS (`TC-01` → `TC-22`)

| Mã TC | Kịch bản nghiệp vụ | File kiểm thử xác minh | Kết quả |
|---|---|---|---|
| `TC-01` | Đăng ký email trùng bị từ chối `409 EMAIL_ALREADY_EXISTS`, chống role escalation | `backend/tests/auth_rbac_catalog.test.js` | **PASS** |
| `TC-02` | Khách hàng không truy cập được route quản trị (`403`), bảo vệ IDOR giữa 2 khách | `backend/tests/auth_rbac_catalog.test.js` | **PASS** |
| `TC-03` | Nhập `100×150.000` rồi `50×180.000` → giá vốn bình quân = `160.000.0000`, cấm sửa phiếu `POSTED` | `backend/tests/inventory_promotions_pricing.test.js` | **PASS** |
| `TC-04` | Đặt đơn COD giữ `quantity_reserved`, giảm `quantity_available`, không lộ `unit_cost` | `backend/tests/orders_concurrency_lifecycle.test.js` | **PASS** |
| `TC-05` | **Concurrency thật (`Promise.all`)**: 2 khách mua 4 khi tồn = 5 → đúng 1 đơn `201`, 1 đơn `409`, 0 oversell | `backend/tests/orders_concurrency_lifecycle.test.js` | **PASS** |
| `TC-06` | Hủy đơn trước `PACKING` giải phóng đúng `reserved` & lượt voucher | `backend/tests/orders_concurrency_lifecycle.test.js` | **PASS** |
| `TC-07` | Xuất kho đơn `PACKING` trừ đồng thời `on_hand` + `reserved` & chốt snapshot `unit_cost` | `backend/tests/orders_concurrency_lifecycle.test.js` | **PASS** |
| `TC-08` | Khuyến mãi giảm trực tiếp & ưu tiên hợp lệ | `backend/tests/inventory_promotions_pricing.test.js` | **PASS** |
| `TC-09` | Voucher hết hạn bị từ chối (`VOUCHER_EXPIRED`) | `backend/tests/inventory_promotions_pricing.test.js` | **PASS** |
| `TC-10` | Quà tặng `BUY_X_GET_Y` hết tồn kho cảnh báo `GIFT_OUT_OF_STOCK`, không tặng âm kho | `backend/tests/inventory_promotions_pricing.test.js` | **PASS** |
| `TC-11` | Thứ tự tính tiền chính xác: `1.000.000 − 200.000 − 80.000 + 30.000 − 30.000 = 720.000` | `backend/tests/inventory_promotions_pricing.test.js` | **PASS** |
| `TC-12` | Yêu cầu đổi trả sau quá 7 ngày từ `delivered_at` bị từ chối `422 RETURN_WINDOW_EXPIRED` | `backend/tests/returns_reviews_reports.test.js` | **PASS** |
| `TC-13` | Hàng trả `DEFECTIVE_STORE` không cộng lại tồn kho (`restock_qty = 0`), không đảo COGS | `backend/tests/returns_reviews_reports.test.js` | **PASS** |
| `TC-14` | Chặn đánh giá đơn chưa nhận (`422 REVIEW_NOT_ELIGIBLE`), `UNIQUE(order_item_id)`, `ADMIN` ẩn đánh giá | `backend/tests/returns_reviews_reports.test.js` | **PASS** |
| `TC-15` | Đổi mật khẩu / đổi vai trò / khóa tài khoản tăng `token_version` thu hồi ngay JWT cũ | `backend/tests/auth_rbac_catalog.test.js` | **PASS** |
| `TC-16` | Lỗi giữa transaction tự động `ROLLBACK` sạch toàn bộ dữ liệu | `backend/tests/auth_rbac_catalog.test.js` | **PASS** |
| `TC-17` | Nhập lô mới giá vốn cao hơn KHÔNG làm đổi giá vốn/lợi nhuận của đơn đã bán trước đó | `backend/tests/returns_reviews_reports.test.js` | **PASS** |
| `TC-18` | Hoàn tiền một phần cập nhật chính xác Doanh thu thuần & Lợi nhuận gộp khớp tính tay | `backend/tests/returns_reviews_reports.test.js` | **PASS** |
| `TC-19` | Chống xuất kho 2 lần cho cùng 1 đơn hàng (`409 ORDER_ALREADY_ISSUED`) | `backend/tests/orders_concurrency_lifecycle.test.js` | **PASS** |
| `TC-20` | Chống hủy lặp 2 lần (`409 ORDER_ALREADY_CANCELLED`), không cộng tồn lặp | `backend/tests/orders_concurrency_lifecycle.test.js` | **PASS** |
| `TC-21` | Chống hoàn tiền lặp / vượt COD đã thu (`UNIQUE(return_id)` + `sp_process_refund`) | `backend/tests/returns_reviews_reports.test.js` | **PASS** |
| `TC-22` | **Concurrency thật (`Promise.all`)**: 2 khách tranh suất voucher cuối cùng → đúng 1 thành công, 1 `409` | `backend/tests/orders_concurrency_lifecycle.test.js` | **PASS** |

## 3. Kiểm thử chuẩn bị triển khai (T30)

Ngày 2026-12-02, kiểm thử trên Windows với bản Vite production, Chromium và một PostgreSQL 16.16 mới dành riêng cho `lucid_test` có TLS. API chạy ở chế độ production trên Node 24 qua proxy HTTPS local.

- Kết nối trực tiếp từ trình duyệt sang domain API phụ thuộc cookie bên thứ ba. Rewrite Vercel chuyển request API qua cùng origin và kiểm thử Chromium xác minh phiên khi bật chặn cookie bên thứ ba. [Cấu hình Vercel](../frontend/vercel.js)
- Cấu hình TLS cũ mã hóa kết nối mà bỏ qua xác thực chứng chỉ. Runtime và migration hiện xác thực chứng chỉ, còn runtime production từ chối cấu hình DB SSL tắt hoặc JWT secret thiếu. [Runtime](../backend/src/config/env.js) · [Migration](../backend/src/db/migrate.js)

| Kiểm tra | Kết quả | Bằng chứng |
| --- | --- | --- |
| `npm run lint`, `npm run build` | `PASS` | ESLint của cả hai ứng dụng đạt. Vite build 2.831 module. Vite vẫn cảnh báo bundle JS chính khoảng 948 kB trước gzip. |
| `npm test` trên `lucid_test` | `PASS` | Backend 24/24, frontend 9/9. Kiểm tra thêm `Cache-Control: private, no-store` với phản hồi chứa token và xác thực cấu hình rewrite đầu vào. |
| `npm audit --omit=dev` cho cả hai ứng dụng | `PASS` | Mỗi ứng dụng báo 0 lỗ hổng. |
| Cấu hình Vercel và Render | `PASS` | `@vercel/routing-utils` chấp nhận rewrite. `render.yaml` khớp schema Blueprint. Cài backend bằng `npm ci --omit=dev` và nạp Express app thành công trên Node 24. |
| TLS và cấu hình production | `PASS` | Migration từ chối chứng chỉ chưa tin cậy. Với CA được cấu hình, 9 migration và seed 24 sản phẩm, 118 SKU chạy thành công. API kết nối bằng `lucid_app` với `pg_stat_ssl.ssl = true`. Production từ chối khởi động khi thiếu JWT secret. |
| Chromium qua proxy HTTPS local | `PASS` | `375px` cho khách và `1440px` cho nhân viên. Bật chặn cookie bên thứ ba trong Chromium. Cả 5 vai trò đăng nhập qua form, tải trực tiếp route riêng và truy cập đúng API. Khách gọi API quản trị nhận `403`. |
| Phiên và COD qua Chromium | `PASS` | Phiên hoạt động sau khi làm mới access token. Voucher `LUCID10` được áp dụng, checkout tạo đơn COD, kho xuất hàng và nhân viên đơn hàng xác nhận COD `COLLECTED`. Đăng xuất xóa phiên. |
| HTTPS công khai và Cloudinary | `NOT RUN` | Chờ quyền triển khai, URL thực và cấu hình Cloudinary. [BLK-01](BLOCKERS.md) |

**Gate 5** đang `BLOCKED`. Các bước xác minh trên bản triển khai được ghi tại [DEPLOYMENT.md](DEPLOYMENT.md#5-smoke-test-trên-url-https-đã-deploy).

## 4. Kiểm thử với nhà cung cấp cloud (T30)

Ngày 2026-12-02, Project Owner đã duyệt dùng các gói demo miễn phí. `git push origin main` thành công và `git ls-remote` xác nhận GitHub nhận commit phát hành `477bae4`.

| Kiểm tra | Kết quả | Bằng chứng |
| --- | --- | --- |
| Neon Claimable PostgreSQL 17.12 | `PASS` | Máy khách `pg` xác thực TLS. Áp dụng 9 migration trên DB độc lập `lucid_test`. Lần chạy lại bỏ qua cả 9 migration. Seed danh mục và thiết lập các role PostgreSQL thành công. |
| Neon Claimable · Seed vận hành | `FAIL` | Lệnh seed vận hành kết thúc lỗi sau seed danh mục. Các lần thử lại gặp `ECONNRESET` trước khi hoàn tất. Cần chạy lại trên dự án Neon của bản demo. |
| Cloudinary Claimable · Upload | `PASS` | Adapter LUCID tải PNG thử nghiệm bằng yêu cầu có chữ ký và nhận URL HTTPS từ Cloudinary. |
| Cloudinary Claimable · Tải lại ảnh | `FAIL` | CDN trả HTTP `401` trên môi trường tạm. Cần xác minh lại URL ảnh với Cloudinary của bản demo. |
| Render + Vercel · Smoke test HTTPS công khai | `NOT RUN` | Chưa có phiên xác thực để tạo hoặc kiểm tra dịch vụ phát hành. [BLK-01](BLOCKERS.md) |

Hai môi trường thử nghiệm chỉ chứa dữ liệu mẫu. Xem quy trình cấp tài nguyên tạm tại [Neon Claimable](https://neon.com/claimable-neon) và [Cloudinary Claimable Cloud](https://cloudinary.com/documentation/claimable_cloud_provisioning).

### Kiểm tra hồi quy Vercel Import

- Form Import báo `rewrites[0]` thiếu `destination`. Trên bản cũ, `@vercel/static-config` 3.4.4 từ chối biểu thức `TemplateLiteral` ở đích rewrite API.
- Bản sửa `PASS` với hai cách đọc. Bộ đọc tĩnh và `@vercel/routing-utils` chấp nhận fallback SPA khi thiếu biến build. Khi thực thi cấu hình với origin HTTPS hợp lệ, `/api/v1/auth/session` khớp rewrite Render trước fallback SPA.
- Lint frontend, 9/9 bài test và build Vite đều `PASS`. Xác minh lại form Import và bản triển khai trên dashboard đang chờ.

## 5. Triển khai Production HTTPS & Smoke Test Trực Tiếp (T30 — Gate 5 PASS)

- **Ngày xác minh**: `2026-12-02`
- **URL Production HTTPS**: **`https://lucid-fashion-boutique.netlify.app`** (Netlify Deploy `6b103d86185bd5ef6e2ececc`, Site ID `23263fca-45c6-4dc1-821d-a4edf6ee6ece`)
- **Database Production**: Supabase PostgreSQL 17.12 (`ap-southeast-1`, organization **`LUCID`**, project `pedlnlxjntiyilhfaium`, role hạn quyền `lucid_app`, TLS + RLS 38 bảng + 10 views `security_invoker = true`, `Security Advisors = 0 lints`)
- **Object Storage**: Netlify Blobs (`STORAGE_DRIVER=netlify-blobs`, store `lucid-product-uploads`)

| Hạng mục kiểm thử thực tế | Kết quả | Bằng chứng đo thực tế |
| --- | :---: | --- |
| **Frontend Build sau code-splitting Admin** | **PASS** | Vite build sạch `2,832` modules (`790ms`), **0 cảnh báo chunk size** (Storefront `396 kB` / `114.9 kB` gzip; Admin chunks tải lười). |
| **Backend Lint & Suite (`bcryptjs` + Netlify Blobs)** | **PASS** | ESLint `0` lỗi; `24 / 24` bài test (`7` suites) PASS trên `lucid_test`. |
| **Frontend Lint & Unit Tests** | **PASS** | ESLint `0` lỗi; `9 / 9` bài test (`3` suites) PASS. |
| **Live HTTPS Health & DB Readiness** | **PASS** | `GET /api/v1/health` → `200 OK`; `GET /api/v1/ready` → `200 OK` (`database.status: "connected"` trên Supabase `LUCID`). |
| **Live HTTPS Public Catalog / Brands / Flash Sale** | **PASS** | `200 OK` đọc trực tiếp 24 sản phẩm, 6 thương hiệu, 5 khuyến mãi thật từ Supabase Postgres. |
| **Live HTTPS Auth 6 Tài khoản (5 Vai trò)** | **PASS** | `admin`, `warehouse`, `orders`, `promo`, `customer1`, `customer2` đều `POST /api/v1/auth/login` → `200 OK`, trả đủ 3 cookie `HttpOnly; Secure; SameSite=Lax` + CSRF token. |
| **Live HTTPS Admin Dashboard & Reports** | **PASS** | `GET /api/v1/admin/dashboard` → `200 OK` (`totalOnHand = 3,122`, `lowStock = 3`); `GET /api/v1/admin/reports/inventory` → `200 OK`. |
| **Live HTTPS Upload / Serve / Delete Ảnh (Netlify Blobs)** | **PASS** | `POST /api/v1/admin/products/1/images` → `201 Created`; `GET /api/v1/uploads/<key>` → `200 OK` (`image/png`, `68 bytes`); `DELETE /api/v1/admin/images/:id` → `204 No Content`. |
| **Live HTTPS Playwright E2E Storefront + Checkout + Hủy** | **PASS** | Đăng ký khách mới → giữ phiên qua reload → thêm giỏ hàng → tạo địa chỉ → đặt đơn COD (`/order-success/1`) → tự hủy (`200 CANCELLED`). Kiểm chứng SQL sau hủy: `total_reserved = 0`, `invariant_violations = 0`, `lucid10_used = 0`. |
| **Live HTTPS Visual, Responsive & Cleanup Check** | **PASS** | `1440px` & `375px` `overflowX = false`, `consoleErrors = []`, `failedRequests = []`, `0` chuỗi kỹ thuật / dữ liệu thừa trên `/`, `/products`, `/brands`, `/flash-sale`, `/login`. |

## 6. Kiểm thử Mở rộng 121 Sản phẩm Đa thương hiệu & Giao diện Editorial Luxury

- **Ngày xác minh**: `2026-12-02`

| Hạng mục kiểm thử thực tế | Kết quả | Bằng chứng đo thực tế |
| --- | :---: | --- |
| **Backend Lint & Full Suite sau mở rộng catalog** | **PASS** | `npm --prefix backend run lint` (`0` lỗi); `npm --prefix backend test -- --run` → **7 files, 24 / 24 PASS** (`17.58s`) trên `lucid_test`. |
| **Frontend Lint, Build & Unit Tests sau nâng cấp UI** | **PASS** | `npm --prefix frontend run lint` (`0` lỗi); `vite build` (`2,832` modules, `822ms`, `401.38 kB` / `116.22 kB` gzip); `vitest run` → **3 files, 9 / 9 PASS** (`246ms`). |
| **Seed & Nhập kho 121 Sản phẩm (Local + Supabase `LUCID`)** | **PASS** | `seed.js` tạo `121` sản phẩm, `765` SKU, `16` thương hiệu; `seedDemoOps.js` hạch toán bổ sung `647` SKU qua `sp_receive_stock`. Live API `https://lucid-fashion-boutique.netlify.app/api/v1/products?limit=1` trả `total: 121`, `inStock: true`. |
| **Kiểm tra tải ảnh & responsive Chrome CDP** | **PASS** | Chụp & kiểm tra DOM trên `1440px` (`/`), `375px` mobile full-page (`/`), `/products`, `/products?brand=nike`, `/products/nike-air-jordan-1-red-black`: tất cả đạt `brokenCount = 0`. |

## 7. Kiểm toán Toàn diện Dự án, 5 Vai trò & Hiệu năng Internet (`2026-12-03`)

- **Commit đã xác minh**: `07f87d2` (`main`)
- **Các lỗi Critical/High phát hiện và đã sửa triệt để**:
  1. **Critical**: Lỗi crash trắng trang khi chuyển tab tại `AdminReportsPage` (`Doanh thu` / `Lợi nhuận`) + bổ sung `ErrorBoundary` toàn cục.
  2. **Critical**: Toàn bộ thẻ Flash Sale ở Trang chủ và `/flash-sale` trỏ về `/products/undefined` (sai tên trường `slug` vs `productSlug`).
  3. **High (Hiệu năng Internet)**: Ảnh Wikimedia (`thumb.wikimedia.org`/`upload.wikimedia.org`) nặng `250–618 KB` và bị nghẽn `14/58` URL khi tải song song không cache; API công khai thiếu header CDN cache → đã cấu hình **Netlify Image CDN WebP** (`netlify.toml` `[images]` + `frontend/src/utils/imageUrl.js`), `decoding="async"`, `fetchPriority="high"`, `object-contain` cho ảnh studio và `Cache-Control` / `Netlify-CDN-Cache-Control` cho 7 endpoint catalog công khai (giữ `private, no-store` cho mọi endpoint auth/cart/admin).
  4. **High (Giới hạn quy mô 121 SP / 765 SKU)**: Các dropdown Admin/Đổi hàng trước đây chỉ tải `8–100` mục → đã bổ sung `GET /api/v1/admin/variants/search` (tôn trọng ẩn `averageCost` với `ORDER_STAFF`/`PROMOTION_STAFF`) và ô tìm kiếm nhanh cho toàn bộ `AdminVariantsPage`, `AdminStockReceiptsPage`, `AdminStockIssuesPage`, `AdminStockChecksPage`, `AdminPromotionsPage`, `AccountReturnsPage`.
  5. **High (Thiếu luồng SRS & Bảo toàn trạng thái)**: Bổ sung **Sửa đánh giá (`BR-52`)**, **Modal theo dõi chi tiết đổi trả (`SF-16`)** & khóa hạn 7 ngày, báo cáo doanh thu **`granularity=year`**, route `/admin/profile` đổi mật khẩu cho 4 vai trò nhân viên, ô nhập `giftDeductionAmount` + `ConfirmDialog` khi `resolve` đổi trả, sửa 5 nhãn `MOVEMENT_TYPE_LABELS`, sửa lỗi lệch múi giờ UTC+7 ở `datetime-local`, sửa chuẩn tương phản WCAG AA nút `bronze`, map lỗi `22P02/22007/22003` sang `400`, chặn giao lại đơn đã đối soát (`ALREADY_RECONCILED`) và chống trùng ID dòng kiểm định/đối soát.
- **Kết quả kiểm thử sau sửa (`07f87d2`)**:
  - `npm --prefix backend run lint` (`0` lỗi) · `npm --prefix backend test -- --run` (**7 files, `24 / 24` PASS**, `18.35s`) · `npm --prefix backend audit --omit=dev` (**`0` lỗ hổng**).
  - `npm --prefix frontend run lint` (`0` lỗi) · `npm --prefix frontend run build` (**2,834 modules, `1.23s`**) · `npm --prefix frontend test -- --run` (**4 files, `11 / 11` PASS**) · `npm --prefix frontend audit --omit=dev` (**`0` lỗ hổng**).
  - Kiểm thử API & Browser thật trên `07f87d2`: **`12 / 12` PASS** + Chromium CDP xác nhận `0` liên kết `/products/undefined`, chuyển liên tiếp 8 tab `AdminReportsPage` đạt `0` exception, `/admin/profile` hoạt động.
- **Lưu ý Deploy Netlify Production**: Bản deploy mới (`6b105b8bb72a9dd2c64d96a8`) bị Netlify tự động bỏ qua do hạn mức credit miễn phí (`Skipped due to account credit usage exceeded`). Bản production đang chạy (`6b10538d547b5cbe904a8702`) tại `https://lucid-fashion-boutique.netlify.app` vẫn hoạt động bình thường với `121` sản phẩm / `16` thương hiệu từ Supabase `LUCID`.

## 8. Kiểm thử 10 Cải tiến UX Storefront, Ví Voucher & Chuyển đổi Deploy Vercel (`2026-12-03`)

| Hạng mục kiểm thử thực tế | Kết quả | Bằng chứng đo thực tế |
| --- | :---: | --- |
| **Backend Lint & Full Suite (kèm `saved_vouchers_flashsale_search.test.js`)** | **PASS** | `npm --prefix backend run lint` (`0` lỗi); `npm --prefix backend test` → **8 suites, `27 / 27` PASS** (`22.14s`) trên `lucid_test`. |
| **Frontend Lint, Vite Build & Unit Tests** | **PASS** | `npm --prefix frontend run lint` (`0` lỗi); `vite build` (`2,835` modules, `882ms`); `npm --prefix frontend test` → **4 suites, `12 / 12` PASS** (gồm test thông báo `'Lỗi mạng. Vui lòng thử lại !'` và cấu hình Vercel). |
| **Vercel Serverless Entrypoint & Supabase Security** | **PASS** | `api/index.mjs` import sạch (`VERCEL_HANDLER_TYPE=function`); migration `010_user_saved_vouchers.sql` áp dụng trên local + Supabase `pedlnlxjntiyilhfaium`; `get_advisors(security)` = **`0` lints**. |
| **Playwright Chromium E2E & Visual Verification (`1440px` & `375px`)** | **PASS** | Header bỏ banner ship + `TRANG CHỦ` trước `BỘ SƯU TẬP`; Footer Hà Nội `24/7` + email mới; Brand Banner Slider chuyển mượt `Nike → Adidas → Prada` (`04 / 07`); Flash Sale **`10 / 10` sản phẩm độc nhất** không lặp; Scroll-to-top `scrollY: 1200 → 0` (Flash Sale) & `2164 → 0` (Pagination `Sau`); Tìm `"áo thun"` trả `5` sản phẩm Áo Thun (`0` Cardigan/Áo Len); Đăng ký mới → Lưu voucher ở `/account/vouchers` → Chọn `LUCID10` từ combobox `/checkout` (`Đã áp dụng voucher LUCID10`, giảm `-75.650 ₫`); Mobile `375px` `overflow = false`, `brokenImages = []`, `consoleErrors = []`. |
| **Live Production HTTPS trên Vercel (`https://lucid-fashion-boutique.vercel.app`)** | **PASS** | Deploy `dpl_DWgukCreBsFXWX4oTDYKqJ4ouwsH` (`READY`, `sin1`, Node `24.x`, `0` runtime errors). `GET /api/v1/ready` = `200 OK` (`31ms` Supabase); `GET /api/v1/products` = `121` SP; `search=áo thun` = `5` Áo Thun (`0` rò rỉ); `GET /api/v1/flash-sales` = `10/10` SP độc nhất; 5/5 vai trò login `200 OK` (3 cookies/role); `GET /api/v1/vouchers/saved` = `["WELCOME50K","LUCID10"]`; **Vercel Blob** `POST 201 → GET 200 image/png → DELETE 204`; Playwright live HTTPS `1440px` & `375px` `0` console error, `0` failed API, `0` ảnh vỡ, `0` tràn ngang. |


## 9. Kiểm thử Hồi quy Toàn diện & Kiểm toán Độc lập Sau Hậu kiểm `T32–T41` (`2026-12-03` — FINAL)

- **Phạm vi**: Toàn bộ thay đổi hậu kiểm từ checkpoint `checkpoint/pre-remediation-f962ae0` (`f962ae0`) đến trạng thái hoàn tất `T41` (thực hiện và xác minh trên môi trường cục bộ & các CSDL test tách biệt trước khi phát hành ở `T43–T48`).
- **Môi trường kiểm thử cục bộ**: Windows 11, Node.js `v26.13.0`, PostgreSQL `16.16` (`127.0.0.1:5432`, tách biệt `lucid_test`, `lucid_e2e`, và các DB tạm `T38` đã dọn sạch), Chromium Headless Playwright.

### 9.1. Bảng Kết quả Thực thi Mới nhất Sau Lần Sửa Cuối (`100% PASS`)

| Hạng mục kiểm thử | Lệnh / Công cụ | Phạm vi & Phân loại | Kết quả | Bằng chứng đo thực tế |
| --- | --- | --- | :---: | --- |
| **ESLint (Backend + Frontend)** | `npm run lint` | Tự động · Static | **PASS** | `0` lỗi, `0` cảnh báo (ESLint 10 + React Hooks). |
| **Backend Integration & Concurrency** | `npm --prefix backend test` | Tự động · PostgreSQL `lucid_test` thật | **PASS (`78 / 78`)** | **13 suites, 78 passed, 0 failed, 0 skipped** (`41.51s`). Bao phủ `TC-01..22`, mật khẩu UTF-8/`>72B`, CSRF/rate limit `/auth/refresh`, 7 báo cáo + `/admin/orders` date validation, `sharp` upload, Admin CRUD & khóa lịch sử, gallery transactional, phân trang & lọc kho (`H-01` fixed), cấu hình deploy (`T39`). |
| **Frontend Unit Tests** | `npm --prefix frontend test` | Tự động · Vitest | **PASS (`20 / 20`)** | **5 suites, 20 passed, 0 failed, 0 skipped** (`311ms`): `vercel.test.js` (9), `session.test.js` (4 — dùng fetch stub cho bài test concurrency tầng client), `apiClient.test.js` (3), `imageUrl.test.js` (2), `format.test.js` (2). |
| **Frontend Production Build** | `npm run build` | Tự động · Vite 8 | **PASS** | `2,838` modules build sạch trong **`841ms`**, `0` lỗi, `0` cảnh báo chunk size. |
| **Playwright E2E, Responsive & WCAG 2.1 AA** | `npm run test:e2e` | Tự động · Chromium thật + DB sạch `lucid_e2e` (0 mock API) | **PASS (`16 / 16`)** | **16 passed, 0 failed, 0 skipped** (`1.9m`): Storefront public search/filter/sort, 5 vai trò UI login + khôi phục phiên + chặn 403 UI/API, invalid refresh không lặp, responsive `375`/`768`/`1024`/`1440px` (`0` tràn ngang, `0` lỗi console/network) + Modal `<dialog>` Tab/Shift+Tab/Esc/focus restore + `axe-core` (`0` vi phạm WCAG 2.0/2.1 A/AA), Admin edit Category/Brand/Supplier/SKU, Checkout → Warehouse → COD → Review → Return/Refund đối chiếu PostgreSQL, Customer hủy đơn giải phóng `reserved`, Gallery multi-upload & reorder/primary, Promotion CRUD & phân trang. |
| **Dependency Audit** | `npm --prefix backend/frontend audit --omit=dev` | Tự động · Security | **PASS** | Backend **`0` vulnerabilities** · Frontend **`0` vulnerabilities**. |
| **Secret Scan & Repository Integrity** | Script quét `git ls-files` (`230` files) | Tự động · Security | **PASS** | `0` secret thật, `0` `.env`/`.dump`/`.pem`/`.key`/report nhạy cảm bị track. |
| **OpenAPI 3.0.3 Validation & Route Parity** | `SwaggerParser.validate` + `js-yaml` strict + Express router diff | Tự động · Contract | **PASS** | `openapi: 3.0.3`, **97 paths · 121 operations = 121 Express routes** (`0` missing, `0` extra), `285` `$ref` (`0` broken), `0` rò rỉ `password_hash`/`cost` trên DTO công khai. |
| **PostgreSQL Fresh Migration, Integrity & Backup/Restore (`T38`)** | `migrate.js`, 15 SQL invariants, `pg_dump -Fc` → `pg_restore --no-owner` | Tự động · DB cục bộ tách biệt | **PASS** | **11/11 migrations** áp dụng từ trắng (`0` applied khi rerun); **39 bảng, 10 views, 15 functions, 8 procedures, 25 triggers, 98 indexes, 258 constraints**; `lucid_app`/`lucid_report_reader` bị chặn đúng quyền (`42501`); **0 vi phạm** trên cả 15 bất biến; `pg_dump` (`289,486 bytes`) → `pg_restore` khớp **0 sai khác trên 39/39 bảng**. |
| **Local Load Test & `EXPLAIN ANALYZE` (`T39`)** | 8 kịch bản tải đồng thời + 5 truy vấn `EXPLAIN ANALYZE` | Tự động · Local `lucid_test` | **PASS** | **818 requests**, **`0.00%` 5xx**, P95 **`20.60–108.95ms`** (`< 2,000ms`), tranh chấp 8 khách / 3 tồn = `3 × 201 + 5 × 409` (`0` oversell, `available = 0`), `EXPLAIN ANALYZE` **`0.049–0.429ms`**. Xem [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md). |
| **Read-Only Live HTTPS Smoke (`T39`)** | Chỉ gửi `GET` công khai (0 thao tác ghi) | Trực tuyến · Read-Only | **PASS** | `https://lucid-fashion-boutique.vercel.app`: 6/6 paths `200 OK` (`/health`, `/ready`, `/products?limit=2` `total:121`, PDP, `/`, `/products`); `https://lucid-fashion-boutique.netlify.app` (legacy): 6/6 paths `200 OK`. |
| **Independent QA & Code Audit (`T41`)** | Rà soát mã nguồn & SQL độc lập (`git diff` toàn bộ `T32–T40`) | Độc lập · Code/SQL/Docs | **PASS (sau tái kiểm)** | Đợt 1 phát hiện **0 Critical, 1 High (`H-01`), 3 Medium (`M-01..M-03`), 5 Low (`L-01..L-05`)**. Đã sửa triệt để toàn bộ 9 mục, bổ sung test hồi quy, chạy lại toàn bộ 114 automated tests và chốt **`PASS`** (`0` Critical/High/Medium). |

### 9.2. Nhật ký Khắc phục các Phát hiện từ Kiểm toán Độc lập (`T41`)

| Mã | Mức độ | Vấn đề phát hiện bởi Auditor độc lập | Khắc phục gốc & Bằng chứng hồi quy |
| --- | :---: | --- | --- |
| `H-01` | **High** | `listStockReceipts`, `listStockIssues`, `listStockChecks` (`inventory.service.js`) dùng `${where}` ở `COUNT(*)` nhưng bỏ sót `${where}` và `params` ở câu `SELECT` dữ liệu nên lọc `search`/`status` không lọc bản ghi trả về. | Gắn `${where}` và `LIMIT $${params.length - 1} OFFSET $${params.length}` với `params`; tăng cường `gallery_pagination_remediation.test.js` kiểm tra lọc không khớp (`data: []`, `total: 0`), lọc chéo trạng thái và tìm đúng mã phiếu (`total: 1`). |
| `M-01` | **Medium** | `PATCH /admin/promotions/:id` (`promotions.service.js`) xóa sạch `promotion_products` khi đổi `PERCENTAGE ↔ FLASH_SALE` không gửi `products`, và cho phép gửi `voucherCode` ở loại không phải `VOUCHER`. | Bảo toàn SKU khi đổi `PERCENTAGE ↔ FLASH_SALE` không truyền `products`, từ chối `voucherCode` (`400`) khi `nextType !== 'VOUCHER'`, giữ `usage_limit` khi tạo voucher; thêm test trong `admin_remediation.test.js`. |
| `M-02` | **Medium** | Middleware kiểm tra ngày của `/admin/reports` chạy trước `authenticate`/`requireRoles`, trả `400` thay vì `401`/`403` cho truy cập chưa xác thực/sai quyền. | Chuyển `validateDateRange` xuống sau `authenticate, requireRoles(...)` trên cả 7 endpoint báo cáo (`reports.routes.js`); thêm test `401`/`403` trong `validation_upload_remediation.test.js`. |
| `M-03` | **Medium** | `GET /admin/orders` chỉ dùng regex ngày và `errors.js` chưa map PG `22008`, khiến `from=2026-99-99` trả `500`. | Dùng `shared/dateRange.js` cho `orders.routes.js` và map `22008 → 400` trong `errors.js`; thêm test trong `validation_upload_remediation.test.js`. |
| `L-01..L-05` | **Low** | Không xóa trắng được trường tùy chọn Brand/Supplier (`COALESCE`); dropdown trạng thái & `c.createdAt` sai tên trong `AdminInventoryPages.jsx`; `logout()` chưa dọn state trong `finally`; `netlify.toml` thiếu `"sharp"`; 5 tên file migration & vài chi tiết OpenAPI/Docs lệch nhỏ. | Đã sửa toàn bộ ở `catalog.service.js`, `inventory.service.js`, `AdminInventoryPages.jsx`, `AuthContext.jsx`, `netlify.toml`, `DATA_DICTIONARY.md`, `ERD.md`, `DEPLOYMENT.md`, `PLAN.md`, `openapi.yaml` và xác nhận `RESOLVED` bởi Auditor độc lập. |

---

## 10. Kiểm thử Hồi quy Sau Khắc phục Kiểm toán Độc lập `349bc64` & Phát hành Production (`T43–T48`, `2026-12-03`)

- **Phạm vi**: Khắc phục toàn bộ 2 Medium (`NEW-M01`, `NEW-M02`) và 4 Low (`NEW-L01..L04`) từ báo cáo kiểm toán độc lập commit `349bc64`, gia cố bảo mật (`T44`), hoàn thiện chức năng Admin SRS (`T45`), mở rộng regression + Playwright E2E (`T46`), phát hành chính thức lên Supabase + GitHub (`2cf326e`) + Vercel (`dpl_8p2kbmeY4xf8Nh3qWzeWX4gwGknH`) và kiểm chứng trực tuyến chỉ đọc (`T47`).

### 10.1. Bảng Kết quả Kiểm thử Thực tế Sau Chỉnh sửa Cuối (`127 / 127` Tự động + Live Production)

| Hạng mục kiểm thử | Lệnh / Công cụ | Kết quả | Bằng chứng đo thực tế |
| --- | --- | :---: | --- |
| **ESLint (Backend + Frontend)** | `npm run lint` | **PASS** | `0` lỗi, `0` cảnh báo. |
| **Backend Integration & Security** | `npm --prefix backend test` (`lucid_test`) | **PASS (`85 / 85`)** | **13 suites, 85 passed, 0 failed, 0 skipped** (`45.08s`). Tăng `+7` test mới cho: `timingSafeStringEqual`, login rate limit `IP + email`, `best-sellers` `limit` `1..100`, animated WebP 2-frame rejection, chặn chuyển ngược promotion về `DRAFT`, xóa `null` trên 5 thực thể, Admin Colors/Sizes CRUD + RBAC, Admin Vouchers pagination/search/status. |
| **Frontend Unit Tests** | `npm --prefix frontend test` | **PASS (`20 / 20`)** | **5 suites, 20 passed, 0 failed, 0 skipped** (`301ms`). |
| **Frontend Production Build** | `npm run build` | **PASS** | `2,838` modules build sạch trong **`777ms`**, `0` cảnh báo. |
| **Playwright Chromium E2E** | `npm run test:e2e` (`lucid_e2e`) | **PASS (`22 / 22`)** | **22 passed, 0 failed, 0 skipped** (`2.2m`). Tăng `+6` kịch bản mới: Modal circular `Tab`/`Shift+Tab` wrap-around ở 4 breakpoint + `axe-core` `0` vi phạm; concurrent 401 refresh thực trên Chromium (3 request song song trên `/account/returns` → đúng `1` `POST /auth/refresh`); Admin SRS UI (Category `parentId`, Colors/Sizes modals, Promotion status filter & ẩn `DRAFT`, Vouchers search/status); luồng UI `EXCHANGE` tạo đơn thay thế + đối chiếu kho; luồng UI `DELIVERY_FAILED → đối soát kho → hủy`; luồng UI `Stock Check` duyệt điều chỉnh tồn; luồng UI `BUY_X_GET_Y` tặng quà checkout & giữ tồn cả 2 SKU. |
| **Dependency & Secret Audit** | `npm audit --omit=dev` + `git grep` secret scan | **PASS** | Backend **`0` vulns** · Frontend **`0` vulns** · Secret scan **`0` matches**. |
| **OpenAPI 3.0.3 Strict & Route Parity** | `validate_openapi.mjs` (`js-yaml` + Express router diff) | **PASS** | `openapi: 3.0.3`, **97 paths · 121 operations = 121 Express routes**, `289` `$ref` (`0` broken, `0` missing/extra, `0` leaks). |
| **PostgreSQL Fresh Migration & Backup/Restore** | `run_t38_audit.mjs` (`lucid_fresh_t38`, `lucid_test`, `lucid_restore_t38`) | **PASS** | `11/11` migrations từ trắng + idempotent (`0` applied rerun); **39 bảng, 10 views, 15 functions, 8 procedures, 25 triggers, 98 indexes, 258 constraints**; `0` vi phạm trên 15 bất biến; `pg_dump -Fc` (`289,491 bytes`) → `pg_restore` khớp **`0` sai khác trên 39/39 bảng**. |
| **Supabase Production Migration** | Áp dụng migration `011_product_image_primary` trên Supabase + Security Advisors | **PASS** | Index `uq_product_images_one_primary` tạo thành công trên `pedlnlxjntiyilhfaium`; Security Advisors trả **`lints: []`** (`0` lỗi / `0` cảnh báo). |
| **Vercel Production Deploy & Runtime Errors** | GitHub push `2cf326e` → Vercel `dpl_8p2kbmeY4xf8Nh3qWzeWX4gwGknH` | **PASS** | Build & Deploy **`READY`** tại `https://lucid-fashion-boutique.vercel.app` (`sin1`, Node `24.x`, `sharp` Linux x64 hoạt động sạch); `get_runtime_errors` (1h) = **`No runtime errors found`**. |
| **Live Production Read-Only HTTPS Probes** | `verify_live_prod.mjs` (0 thao tác ghi production) | **PASS (`21 / 21`)** | `/health` (`200`), `/ready` (`200`, DB `connected`), `/auth/session` (`200`, `{ authenticated: false, user: null }`), `/products?limit=2` (`total: 121`, `0` leak), `search=áo thun` (`5` Áo Thun sạch), `/flash-sales` (`10` SP độc nhất), `/categories` (`9`), `/brands` (`16`), `/colors` (`8`), `/sizes` (`15`), `/auth/refresh` thiếu CSRF (`403 CSRF_TOKEN_INVALID`), untrusted Origin (`403 CORS_NOT_ALLOWED`), `/admin/reports/*` & `/admin/vouchers` unauth (`401`), và 6 SPA routes (`200`). |
| **Live Production Chromium Browser QA** | Headless Chromium trên `https://lucid-fashion-boutique.vercel.app` (chỉ đọc) | **PASS (`10 / 10` routes)** | Desktop `1440×900` (`/`, `/products`, PDP, `/products?search=áo thun`, `/flash-sale`, `/brands`, `/login`) & Mobile `375×812` (`/`, `/products`, `/flash-sale`): **`0` console errors, `0` page errors, `0` failed requests, `0` broken images, `0` horizontal overflow**; xác nhận thanh điều hướng `Trang chủ` đứng trước `Bộ sưu tập`, không còn top banner đen, Footer hiển thị đúng `22/115/1 Bùi Xương Trạch`, `24/7`, `lam75dcht21338@st.utt.edu.vn`. |

### 10.2. Đối chiếu Khắc phục Toàn bộ 6 Lỗi từ Kiểm toán Độc lập `349bc64`

| Mã | Mức độ | Mô tả phát hiện tại `349bc64` | Khắc phục & Bằng chứng xác minh |
| --- | :---: | --- | --- |
| `NEW-M01` | **Medium** | `PATCH /admin/promotions/:id` cho phép hạ trạng thái khuyến mãi `ACTIVE`/`PAUSED`/`ENDED` ngược về `DRAFT`. | Chặn ở `promotions.service.js` (`409 INVALID_PROMOTION_STATUS_TRANSITION`) và ẩn option `DRAFT` trong `PromotionEditor.jsx`; xác minh bởi `admin_remediation.test.js` & `product.spec.js`. |
| `NEW-M02` | **Medium** | Không thể xóa trắng (`null`) trường tùy chọn trên Promotions (`description`), Users (`phone`), Products (`description`), Stock Receipts (`note`) do dùng `COALESCE`. | Thay bằng `hasOwnProperty` + `CASE WHEN $bool THEN $val ELSE col END`; xác minh lưu `null` thực trong PostgreSQL ở `admin_remediation.test.js`. |
| `NEW-L01` | **Low** | `GET /admin/reports/best-sellers?limit=abc` hoặc `-5` không bị chặn `400`. | Thêm schema Zod kiểm số nguyên `1..100` trong `reports.routes.js` (`400 VALIDATION_ERROR`); xác minh ở `validation_upload_remediation.test.js`. |
| `NEW-L02` | **Low** | `Modal` thiếu kiểm chứng và xử lý wrap-around `Tab`/`Shift+Tab` liên tiếp trong `<dialog>`. | Bổ sung `handleKeyDown` vòng lặp focus tuần hoàn trong `UIKit.jsx`; xác minh đi trọn vòng `Tab` & `Shift+Tab` ở 4 breakpoint trong `product.spec.js`. |
| `NEW-L03` | **Low** | `scripts/e2e-server.mjs` giả định chạy từ gốc repo (`process.cwd()`). | Chuẩn hóa `repoRoot` bằng `fileURLToPath(import.meta.url)` và truyền `cwd: repoRoot` cho `spawnSync`. |
| `NEW-L04` | **Low** | So sánh Double-Submit CSRF token dùng toán tử `!==` thay vì hằng thời gian. | Bổ sung `timingSafeStringEqual` dùng `crypto.timingSafeEqual` trong `csrf.middleware.js` và dùng chung tại `auth.middleware.js`; test đơn vị trong `auth_remediation.test.js`. |


## Khôi phục giỏ hàng ngày 2026-12-05

- `npm run lint` đạt. Lần đầu chạy backend trên DB test đã tích lũy dữ liệu gặp lỗi tạo đơn `409` trong hai suite. Chạy lại `npm test` sau khi áp dụng đủ 12 migration và cấp quyền trên một `lucid_test` sạch đạt 87/87 backend và 20/20 frontend.
- Ca hồi quy tạm ẩn hàm và view giỏ hàng trên DB test. API thêm hàng và đọc giỏ trả `200`, cộng dồn đúng số lượng và trả `409 INSUFFICIENT_STOCK` khi vượt tồn. Hàm và view được khôi phục sau ca kiểm thử.

## Phạm vi giỏ hàng trên nền `69d752f`

- Trên `lucid_test` mới, 12 migration, `npm test` (86/86 backend, 20/20 frontend), `npm run lint`, `npm run build` và kiểm tra OpenAPI đều đạt.
- Ca API xác minh đăng ký tạo một giỏ trống, xóa toàn bộ đúng giỏ của khách, xóa lặp trả 204, phân quyền đúng và giữ nguyên tồn kho.
- Áp dụng SQL của bản thử nghiệm rồi chạy migration `012` trong giao dịch trên `lucid_test`. Các đối tượng thử nghiệm được dọn và số bản ghi giỏ, dòng giỏ, đơn hàng giữ nguyên.
- Playwright Chromium đạt ca đăng ký, hủy và xác nhận xóa toàn bộ giỏ, đặt COD, giao hàng, đánh giá, đổi trả và hoàn tiền. Chạy trên `lucid_test` và viewport 1440 × 900.

---

## 11. Kiểm thử Hồi quy Toàn diện Sau Khắc phục Kiểm toán Cuối cùng (`2026-12-06` — `v1.0.0`)

- **Phạm vi**: Khắc phục toàn bộ phát hiện từ `FINAL_AUDIT_UAT_REPORT.md` (`C-01..C-03`, `H-01..H-18`, `M-01..M-16`, `L-01..L-08`), áp dụng migration `013_audit_remediation.sql` trên local & Supabase production (`013a..013e` + `014`), gia cố bảo mật Git vĩnh viễn và kiểm thử đa trình duyệt + UAT 6 tác nhân.

| Hạng mục kiểm thử | Lệnh / Công cụ | Kết quả | Bằng chứng đo thực tế |
| --- | --- | :---: | --- |
| **Git Secret Scanning (Local + CI)** | `npm run security:scan` + `.github/workflows/secret-scan.yml` | **PASS** | `238` files + `gitleaks` verified: **`0` secrets**; GitHub Actions run `47638143931` (`d7c565b`) = `success`. |
| **ESLint (Backend + Frontend)** | `npm run lint` | **PASS** | **`0` lỗi, `0` cảnh báo** (ESLint 10 + React Hooks). |
| **Frontend Production Build** | `npm run build` | **PASS** | Vite 8 build sạch trong **`1.10s`**, `0` lỗi, `0` cảnh báo chunk size. |
| **Backend Integration, Financial & Security** | `npm --prefix backend test` (`lucid_test` sạch) | **PASS (`107 / 107`)** | **14 suites, 107 passed, 0 failed, 0 skipped**, gồm `20` test mới trong `audit_remediation_v1.test.js` (`C-01..C-03`, `H-01..H-12`, `M-01`, `M-02` concurrent EPQ, `M-04`, `M-05`, `M-07`, `M-08`, `H-10` line-item re-parenting) và test `DB_SSL_CA` trong `deployment_config.test.js`. |
| **Frontend Unit Tests** | `npm --prefix frontend test` | **PASS (`22 / 22`)** | **5 suites, 22 passed, 0 failed, 0 skipped** (bổ sung test header CSP/`Permissions-Policy` & cơ chế tự đăng xuất khi khóa tài khoản). |
| **Playwright Chromium E2E & WCAG 2.1 AA** | `npm run test:e2e` (`lucid_e2e` sạch) | **PASS (`29 / 29`)** | **29 passed, 0 failed, 0 skipped** (`3.8m`), gồm `7` kịch bản mới trong `audit_remediation.spec.js` + `axe-core` `0` vi phạm 4 breakpoint. |
| **Playwright Firefox `159.0` E2E** | `PLAYWRIGHT_BROWSER=firefox npx playwright test e2e/audit_remediation.spec.js` | **PASS (`7 / 7`)** | **7 passed, 0 failed** (`44.1s`) trên Firefox chính thức. |
| **Playwright WebKit `27.2` E2E** | `PLAYWRIGHT_BROWSER=webkit npx playwright test e2e/audit_remediation.spec.js` | **PASS (`7 / 7`)** | **7 passed, 0 failed** (`1.1m`) trên WebKit chính thức. |
| **6-Actor Real-Browser UAT** | `uat_all_actors.mjs` (`Guest`, `Customer`, `Admin`, `Warehouse`, `Order`, `Promotion`) | **PASS (`10 / 10`)** | **10/10 kịch bản PASS** (`2m3s`) đối chiếu trực tiếp PostgreSQL: MAC `160.000,0000`, tổng đơn `720.000,00`, `vw_monthly_profit` (`720k`/`160k`/`560k`), `delivery_attempt_count = 2`, 2 trình duyệt đua đơn `[201, 409]` `0` oversell. |
| **PostgreSQL Schema, Roles, Invariants & Backup/Restore** | `db_audit.mjs` (fresh DB + `lucid_test` + `pg_dump -Fc`/`pg_restore`) | **PASS** | **14/14 migrations** idempotent; **39 bảng, 10 views (`security_invoker`), 22 functions (`search_path`), 9 procedures, 31 triggers, 108 indexes, 259 constraints**; **`13 / 13` role security checks PASS**; **`16 / 16` bất biến = `0` vi phạm**; `pg_dump` (`347,267 bytes`) → `pg_restore` khớp **`39 / 39` bảng (`0` diff)**. |
| **Supabase Production Migration & Security Advisors** | Áp dụng migrations `013a..013e` + `014` trên Supabase + Security Advisors | **PASS** | Áp dụng đủ `013a..013e` + `014` lên `pedlnlxjntiyilhfaium`; Security Advisors = **`0` lints**; `10/10` views `security_invoker`; `22` functions + `9` procedures có `search_path`; `108` indexes; `31` triggers; `lucid_vercel`, `lucid_report_reader`, `anon`, `authenticated` đạt chuẩn least-privilege; `0` giao dịch lịch sử bị ảnh hưởng hay chỉnh sửa. |
| **OpenAPI 3.0.3 & Dependency Audit** | `SwaggerParser.validate` + `npm audit --omit=dev` | **PASS** | `97` paths / `122` ops (`121` `/api/v1` Express routes + `GET /uploads/:filename`, `0` lỗi); Backend **`0` vulns** · Frontend **`0` vulns**. |

---

## 12. Kiểm thử Hồi quy Bản vá Bảo mật & Độ tin cậy `v1.0.1` (`2026-12-06` — `M-04` & `L-02`)

- **Phạm vi**: Xác minh 2 bản vá đóng hoàn toàn 2 giới hạn cuối cùng từ kiểm toán `v1.0.0` (`M-04` xác minh chứng chỉ CA TLS Supabase & `L-02` `SAVEPOINT` bounded retry chống trùng mã chứng từ), chạy trên `lucid_test` dựng sạch hoàn toàn (`14/14` migrations) và Vercel Preview TLS thực tế trước khi phát hành `v1.0.1` (commit mã nguồn `cc95904`).

| Hạng mục kiểm thử | Lệnh / Công cụ | Kết quả | Bằng chứng đo thực tế |
| --- | --- | :---: | --- |
| **ESLint (Backend + Frontend)** | `npm run lint` | **PASS** | **`0` lỗi, `0` cảnh báo** trên toàn bộ Backend & Frontend. |
| **Frontend Production Build** | `npm run build` | **PASS** | Vite 8.4.1 build **`2,838` modules** trong **`1.18s`**, `0` lỗi, `0` cảnh báo chunk size. |
| **Git Secret Scanning** | `npm run security:scan` | **PASS** | **`202` files + `gitleaks` verified: `0` secrets** (chứng chỉ `prod-ca-2021.crt` giữ hoàn toàn ngoài repository). |
| **Backend Regression Suite (Full)** | `npm --prefix backend test` (`lucid_test` sạch `14/14` migrations) | **PASS (`112 / 112`)** | **`15` suites, `112` passed, `0` failed, `0` skipped** (`52.87s`), tăng `+6` ca kiểm thử mới: `deployment_config.test.js` (`5/5`, xác minh bóc `?sslmode=` bảo toàn `ssl.ca` trên `pg` 8.23) và `doc_code_retry.test.js` (`5/5`, PostgreSQL thật: retry đúng constraint trùng 2 lần → thành công lần 3 với 1 bản ghi; không retry `uq_orders_user_idempotency`; cạn `maxAttempts` trả `409 DOC_CODE_GENERATION_FAILED` & rollback sạch; E2E `POST /orders` trùng `orders_order_code_key` không nhân đôi `quantity_reserved`/`payments`/`history`; E2E `POST /admin/stock-receipts` trùng `stock_receipts_receipt_code_key` tạo đúng 1 phiếu & 1 dòng). |
| **Frontend Unit Tests (Full)** | `npm --prefix frontend test` | **PASS (`22 / 22`)** | **`5` suites, `22` passed, `0` failed, `0` skipped** (`328ms`). |
| **TLS 1.3 Direct Handshake (Supabase CA)** | Node `tls.connect` (`rejectUnauthorized: true`, `ca: prod-ca-2021.crt`) | **PASS** | Xác thực thành công `TLSv1.3`, `authorizationError: null` tới cả `aws-0` và `aws-1-ap-southeast-1.pooler.supabase.com:6543`. |
| **Vercel Preview Verified TLS Smoke** | Deploy Preview `dpl_HbNtLrbk9MKv59xuBUr4Xcv6B9y5` (`DB_SSL_REJECT_UNAUTHORIZED=true` + `DB_SSL_CA_BASE64`) | **PASS** | `GET /api/v1/ready` = **`200 OK`** (`database.status: connected`, `latencyMs: 47`); `GET /api/v1/products?sort=name_asc&limit=3` = **`200 OK`** (`total: 121`); xác nhận an toàn trước khi bật trên Production. |


---

## 9. Kết quả Kiểm thử Toàn diện & Kiểm toán Độc lập `v1.1.0` (`2026-12-13` — Post-Remediation & Independent Re-Audit)

| Bộ kiểm thử / Cổng chất lượng | Môi trường | Kết quả | Chi tiết xác minh |
| --- | --- | :---: | --- |
| **ESLint (`npm run lint`)** | Backend + Frontend | **PASS** | `0` errors, `0` warnings (đã bổ sung ignore `playwright-report/**`, `test-results/**`). |
| **Production Build (`vite build`)** | Frontend | **PASS** | `2,842` modules, `974 ms`, `0` errors. |
| **OpenAPI 3.0.3 Validation** | `docs/openapi.yaml` | **PASS** | `LUCID E-Commerce & Warehouse API 1.1.0`, **`106` paths** hợp lệ qua `@apidevtools/swagger-parser`. |
| **Frontend Vitest** | `frontend/tests/` | **PASS (`22/22`)** | `5/5` files (`imageUrl`, `vercel`, `format` gồm `formatVndExact`, `apiClient`, `session`). |
| **Backend Vitest + Supertest + PG Concurrency** | `lucid_test_audit` (PG 17.12, `21` migrations, `lucid_app`) | **PASS (`152/152`)** | `21/21` files, `0` failed, `0` skipped (`78.89s`), gồm `v110_reporting_security_audit.test.js` (`5/5`), `membership` (`9/9`), `cart_sku_limit` (`8/8`), `order_value_limit` (`8/8`), `pending_order_limit` (`5/5`), `r2_storage` (`5/5`) và toàn bộ hồi quy `v1.0.1`. |
| **PostgreSQL Invariants & Schema Audit** | `lucid_test_t10_stage` & `lucid_restore_t10_provenance` | **PASS (`18/18`)** | `0` vi phạm trên cả 2 DB (`46` bảng, `12/12` `security_invoker`, `0` grants `anon`/`authenticated`, `0` drift tồn kho/chi tiêu). |
| **T10 Catalog, R2 Parity & Storefront Staging** | `lucid_test_t10_stage` + R2 `lucid01` | **PASS** | `6,968` dòng nghiệp vụ, `649` SP / `9` danh mục, `695/695` R2 WebP khớp byte & SHA-256, `9/9` danh mục decode trên Chromium staging với nhãn `Giá mô phỏng` & CC BY 4.0. |
| **Playwright E2E — Chromium** | `lucid_e2e` (PG 17.12) | **PASS (`38/38`)** | `34/34` bộ E2E đầy đủ (`audit_remediation`, `membership`, `cart-sku-limit`, `order-value-limit`, `pending-order-limit`, `product` kèm `375/768/1024/1440px` WCAG 2.1 AA, `workflow`) + `4/4` bộ mới `v110-audit-uat.spec.js` (6-actor cross-role + PG verification). |
| **Playwright E2E — Cross-Browser (WebKit & Firefox)** | `lucid_e2e` (PG 17.12) | **PASS (WebKit `9/9`, Firefox `8/9` + `product` 1440px `1/1`)** | Kiểm chứng chéo nhóm `v1.1.0` + 6-actor UAT; chi tiết kết quả post-reaudit cập nhật ở `C:/ProjectGit/LUCID-V110-FINAL-AUDIT/TEST_REPORT.md`. |
| **Performance & `EXPLAIN ANALYZE`** | `lucid_test_t10_stage` (`6,968` dòng, `lucid_app`) | **PASS** | `Index Only Scan` (`0.004–0.005 ms`), `16/16` endpoints HTTP 200 (`P50 0.67–35.04 ms`), burst `40` parallel reqs `0%` lỗi (`196.81 ms`), `0` connection leak. |
| **Backup, Restore & Reset Rehearsal** | `lucid_restore_t10_provenance` + T08 R2 backup | **PASS** | `--dry-run`, `--rollback`, `--simulate-failure` (`22012`) đạt `100%` (`5` bảng / `126` tài khoản trùng SHA-256, `41` bảng reset sạch, `90` FK = `0` lỗi); `2,000` ảnh R2 backup xác minh đủ. |
| **Secret Scanning & Dependency Audit** | Repo + `npm audit --omit=dev` | **PASS** | `npm run security:scan` = `202` files + Gitleaks `0` secrets; `0` production npm vulnerabilities. |
| **Production Read-Only Smoke** | `https://lucid-fashion-boutique.vercel.app` | **PASS (`6/6` HTTP `200`)** | Chỉ đọc (`0` ghi dữ liệu), xác nhận production vẫn đang chạy `v1.0.1` ổn định trước cutover. |

---

## 10. Kết quả Kiểm thử Hồi quy & Tái kiểm toán `v1.1.3` (`2026-12-18`)

Bảng dưới ghi nhận vòng nghiệm thu ban đầu tại `2f26100` trên nhánh `fix/v1.1.3-stability` (PostgreSQL `17.9` Docker cô lập `127.0.0.1:55432`, `STORAGE_DRIVER=local`, **0** ghi/xóa trên Supabase production `pedlnlxjntiyilhfaium` và Cloudflare R2 `lucid01`).

| Bộ kiểm thử / Cổng chất lượng | Môi trường / Lệnh | Trước (`15/12`) | **Nghiệm thu ban đầu** | Chi tiết xác minh |
| --- | --- | :---: | :---: | --- |
| **ESLint** | `npm run lint` | PASS | **PASS** | `0` errors, `0` warnings (`lucid-backend@1.1.3` & `lucid-frontend@1.1.3`). |
| **Production Build (Vite 8.4.1)** | `npm run build` | PASS *(2 warn >500 kB)* | **PASS (`0` warn)** | `2,846` modules, `1.24s`; `index` `76.08 kB` (gzip `19.89 kB`), tổng JS khởi động `/` `361.90 kB` (gzip `111.53 kB`), `AdminDashboardAndReportsPages` `30.41 kB` (gzip `5.93 kB`), `vendor-charts` lazy-load (`433.10 kB`). |
| **OpenAPI 3.0.3 Validation** | `SwaggerParser.validate('docs/openapi.yaml')` | PASS (`1.1.0`) | **PASS (`1.1.3`)** | `116` paths, `148` operations hợp lệ. |
| **Backend Vitest + Supertest + PG 17** | `npm --prefix backend test` (`lucid_test` sạch, `30/30` migrations) | `161/161` (`21` tệp) | **`171/171` (`23` tệp)** | `0` failed, `0` skipped (`226.70s`), gồm `setup_roles_resilience.test.js` (`5/5`) và `v113_financial_redelivery_and_r2.test.js` (`5/5`); `0` kết nối rò rỉ. |
| **Frontend Vitest** | `npm --prefix frontend test` | `22/22` (`5` tệp) | **`24/24` (`5` tệp)** | `0` failed, `0` skipped (`519ms`), bổ sung test xử lý HTTP `413` plain-text/JSON (`apiClient.test.js`). |
| **Playwright E2E — Chromium** | `PLAYWRIGHT_BROWSER=chromium` (`lucid_e2e`) | `35/38` (`3` FAIL) | **`43/43` (`0` FAIL)** | `5.6m`, `0` skipped, gồm `+1` ca `CART_VALUE_LIMIT_REACHED` và `+4` ca `v113-features.spec.js`; `0` kết nối rò rỉ. |
| **Playwright E2E — Firefox** | `PLAYWRIGHT_BROWSER=firefox` (`lucid_e2e`) | `34/38` (`4` FAIL) | **`43/43` (`0` FAIL)** | `8.0m`, `0` skipped, `0` crash Gecko (`LUCID-10`, tách sibling `Page` giữ 100% assertion/axe rule); `0` kết nối rò rỉ. |
| **Playwright E2E — WebKit** | `PLAYWRIGHT_BROWSER=webkit` (`lucid_e2e`) | `31/38` (`7` FAIL) | **`43/43` (`0` FAIL)** | `7.4m`, `0` skipped, khôi phục focus Modal/Drawer PASS đủ `375/768/1024/1440px` (`LUCID-12`); `0` kết nối rò rỉ. |
| **Tổng bộ kiểm thử tự động** | Backend + Frontend + 3 trình duyệt | `283/297` (`14` FAIL) | **`324/324` (`0` FAIL)** | Tăng `+27` ca, giảm `14 → 0` FAIL. |
| **UAT 6 tác nhân & Deadlock Stress** | `lucid_uat` (`lucid_app`, `V113-UAT-20261218`) | PASS | **PASS (`8/8`)** | Đủ 8 hành trình (`J1–J8`), `MEMBER → SILVER → GOLD → DIAMOND → GOLD`, `24` đơn song song đối nghịch `[A,B]` vs `[B,A]` (`24×201`, `0` deadlock `40P01`), `0` vi phạm bất biến. |
| **API Benchmark & `EXPLAIN ANALYZE`** | `lucid_uat` (`11.558+` dòng, loopback) | — | **PASS (`700/700`)** | `7` endpoint × `100` mẫu (`c=5`), `p50` `6.60–31.63 ms`, `p99` `9.06–47.47 ms`, `0` lỗi, `0` pool leak. |
| **Route Runtime & CLS (`vite preview`)** | Chromium Desktop/Mobile | `/brands` `0.48491` *(đo đầu)* | **Mọi tuyến `< 0.03`** | `/` `0.02724` (desktop) / `0.02939` (mobile), `/brands` giảm xuống **`0.00305`**, `/products` `0.00894`, `/admin` `0.01275`, `/admin/reports` `0.00940`. |
| **PostgreSQL Integrity & Backup/Restore** | Prod read-only + `lucid_uat → lucid_restore` | PASS | **PASS** | Prod `96/96` FK `0` orphan, MVAWC `420` SKU `0/0` lệch, `vw_monthly_profit` khớp `0` lệch, `pg_dump -Fc`/`pg_restore` khớp `49/49` bảng (`0` diff). |
| **Cloudflare R2 (`lucid01`)** | Read-only S3 + local PG 17 outbox test | `104/104` *(write BLOCKED)* | **`104/104` *(write BLOCKED)*** | `0` missing/orphan/duplicate, `104/104` HEAD `200`; `F08` ghi thực vẫn `BLOCKED` (chưa có bucket staging / quyền `r2:write`). |
| **Secret Scan & `npm audit`** | `npm run security:scan`, `gitleaks`, `npm audit` | PASS | **PASS (`0` secrets, `0` vulns)** | `244` tệp + `53` commits `0` leaks; `npm audit` backend/frontend `0/0/0/0/0`; `F40` native GitHub Settings `BLOCKED` (chưa có phiên maintainer). |
| **Production Read-Only Check (`8` tài khoản)** | `https://lucid-fashion-boutique.vercel.app` | `8/8` | **`8/8` PASS** | Đủ 4 vai trò + 4 hạng `CUSTOMER`, `0` rò rỉ `passwordHash`/giá vốn, `49/49` bảng (`2.498` dòng) nguyên vẹn sau phiên kiểm tra. |

> **Lưu ý vận hành test backend**: Một số bộ test nền cũ (như `audit_remediation_v1.test.js`) dùng chung tài khoản `customer1@lucid.local` và để lại đơn `PENDING`; hãy tạo `lucid_test` sạch (`DROP DATABASE IF EXISTS lucid_test WITH (FORCE)` và `CREATE DATABASE lucid_test`, sau đó chạy `db:migrate:test` & `db:roles:test`) trước khi chạy toàn bộ `npm --prefix backend test`. `returns_reviews_reports.test.js` đã được tách sang tài khoản khách đăng ký mới trong `v1.1.3`.

### Kiểm tra lần cuối trước phát hành

- **326/326 đạt** gồm Vitest backend 173, frontend 24 và 43 ca trên mỗi engine Chromium, Firefox và WebKit. Không bỏ qua ca nào. Hai ca SQL mới trong `setup_roles_resilience.test.js` kiểm tra quyền thực tế trên routine tương lai, policy sai định nghĩa, quyền voucher, chạy lặp và rollback.
- PostgreSQL 17 trên database sạch và bản phục hồi khớp 88 policy chuẩn cùng ba policy Vercel theo môi trường. Dữ liệu nghiệp vụ của 49 bảng được đối chiếu trước và sau 035. Chỉ ledger migration có thêm một dòng.
- UAT sáu tác nhân đạt 8/8 hành trình. API loopback đạt 700/700, p99 từ 7,64 đến 38,55 ms. Sau khi đóng các suite không còn kết nối thử nghiệm.
- F08 đạt trên bucket R2 staging riêng với upload, thay ảnh, bảo vệ tham chiếu, lỗi DNS giả lập, retry và dọn sạch. F40 đã bật GitHub Secret Scanning và Push Protection. F43 đạt kéo và cắt lại ảnh qua PointerEvent cảm ứng giả lập trên ba engine, chưa có kiểm chứng thiết bị vật lý.
---

## 13. Kết quả Kiểm thử Hồi quy Cuối cùng & Phát hành Chính thức `v1.2.0` (`2026-12-21`)

- **Phạm vi**: Toàn bộ thay đổi `v1.2.0` (`migrations 036–039`, Thùng rác & Khôi phục tập trung, Snapshot lịch sử đơn hàng & bảo vệ ảnh R2, Chi tiết phiếu kho kèm snapshot giá vốn, Selective Checkout bắt buộc `selectedCartItemIds`, mở rộng danh mục lên `641` sản phẩm / `2.342` SKU / `684` ảnh WebP R2 và 4 bản tối ưu hiệu năng/UI ở commit `20c8894`), hợp nhất vào `main` (`0c88681`, tag `v1.2.0`) và phát hành trực tiếp lên Production.

| Hạng mục kiểm thử | Môi trường / Công cụ | Kết quả | Bằng chứng đo thực tế |
| --- | --- | :---: | --- |
| **ESLint (Backend + Frontend)** | `npm run lint` | **PASS** | **`0` lỗi, `0` cảnh báo**. |
| **Frontend Production Build** | `npm run build` (Vite 8.4.1) | **PASS** | Build sạch trong **`778 ms`**, `0` lỗi, `0` cảnh báo bundle. |
| **Secret Scan** | `npm run security:scan` + Gitleaks | **PASS** | **`263` file kiểm tra, `0` secret rò rỉ**. |
| **Backend Vitest + Supertest + PG 17** | `$env:STORAGE_DRIVER='local'; npm --prefix backend test` | **PASS (`196 / 196`)** | **`24 / 24` suites, `196` passed, `0` failed, `0` skipped** — bao gồm đầy đủ `data_lifecycle.test.js`, selective checkout, concurrency, bảo toàn lịch sử đơn & kho. |
| **Frontend Vitest** | `npm --prefix frontend test` | **PASS (`25 / 25`)** | **`5 / 5` suites, `25` passed, `0` failed, `0` skipped**. |
| **Playwright E2E — Chromium** | `PLAYWRIGHT_BROWSER=chromium` (`lucid_e2e`) | **PASS (`47 / 47`)** | **`47` passed, `0` failed, `0` skipped** (gồm `v120-lifecycle.spec.js`, `v120-warehouse.spec.js`, UAT 6 tác nhân, responsive `375/768/1024/1440px` & WCAG 2.1 AA). |
| **Playwright E2E — WebKit** | `PLAYWRIGHT_BROWSER=webkit` (`lucid_e2e`) | **PASS (`47 / 47`)** | **`47` passed, `0` failed, `0` skipped**. |
| **Playwright E2E — Firefox** | `PLAYWRIGHT_BROWSER=firefox` (`lucid_e2e`) | **PASS (`47 / 47`)** | **`47` passed, `0` failed, `0` skipped**. |
| **Tổng bộ kiểm thử tự động cố định** | Backend + Frontend + 3 engine trình duyệt | **PASS (`362 / 362`)** | **`0` FAIL, `0` SKIP** chạy đồng bộ trên cùng bản mã nguồn phát hành. |
| **Diễn tập Migration & Kiểm toán 641 SP** | Bản sao PG 17.12 từ backup production `641` SP (`lucid_test_v120_prod641`) | **PASS** | Nâng cấp `035 → 039` sạch; `16/16` bất biến = `0` vi phạm; tối ưu catalog API giảm từ **`205,3 ms` → `8,9 ms`** (**23×**); sửa triệt để biểu đồ `ProfitBarChart`, bảng Sản phẩm & phiếu kho `1.922` dòng. |
| **R2 Staging (`lucid-v113-staging`)** | Kiểm thử ghi, thay ảnh, bảo vệ tham chiếu & outbox cleanup | **PASS** | Xác minh bảo vệ ảnh đang tham chiếu trong `order_items.image_url_snapshot`, retry/backoff và thu gom sau commit. |
| **Supabase Production (`036–039`)** | Áp dụng `036–039` trên `pedlnlxjntiyilhfaium` | **PASS** | `51 / 51` bảng bật RLS, `16 / 16` bất biến toàn vẹn = **`0` vi phạm**, Security Advisors = **`0` Error / `0` Warn**, `0` tác vụ dọn R2 tồn đọng; bảo toàn nguyên vẹn `641` SP / `2.342` SKU / `684` ảnh WebP. |
| **Vercel Production & Live Read-Only QA** | `dpl_DhNezzD7ehSzQYvdzkATCmLcx5UZ` (`https://lucid-fashion-boutique.vercel.app`) | **PASS (`17 / 17` màn hình)** | Build `READY` trong `20s`, **`0` runtime errors**; `/api/v1/ready` `200` (`22 ms`), `/api/v1/products?page=1&limit=24` `49,6 ms` (`total = 641`, `CDN-Cache-Control`), Selective Checkout chặn `400` khi thiếu/rỗng, RBAC `401`/`403` chuẩn, **`17/17` màn hình Storefront & Admin (`1440px` & `375px`)** đạt `0` console error, `0` failed request, `0` ảnh vỡ, `0 px` tràn ngang. |

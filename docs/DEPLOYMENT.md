# LUCID — Triển khai bản Production HTTPS (Vercel Full-Stack + Supabase `LUCID`)

## 0. Môi trường Production Đang Chạy Thực Tế: Vercel Full-Stack + Supabase `LUCID` + Cloudflare R2 (`v1.2.0` — `2026-12-21`)

LUCID chạy triển khai trọn gói **Frontend + Backend API cùng origin** trực tiếp trên **Vercel** (`sin1`), kết nối tới **Supabase PostgreSQL 17.12** (Organization `LUCID`, project `pedlnlxjntiyilhfaium`, Singapore `ap-southeast-1`) và lưu trữ ảnh trên **Cloudflare R2 (`lucid01`)**:

| Thành phần | Nền tảng | Định danh / URL đang chạy |
| --- | --- | --- |
| **Website (Storefront + Admin + REST API cùng origin)** | **Vercel** (Hobby · Node `24.x` · Region `sin1`) | **`https://lucid-fashion-boutique.vercel.app`** (Project `prj_h9YdwktAY2gmA71LntJC1gIQgNba`, Deploy **`dpl_DhNezzD7ehSzQYvdzkATCmLcx5UZ`**, `READY`, commit `0c88681` / tag `v1.2.0`, `0` runtime errors, bật `Content-Security-Policy` & `Permissions-Policy`) |
| **Express 5 REST API (`/api/v1/*`)** | **Vercel Serverless Functions** (`sin1`) | Root `vercel.json` + `api/index.mjs` export `createApp()` (`attachDatabasePool` từ `@vercel/functions`, `sharp` Linux x64, `CDN-Cache-Control` cho catalog công khai), rewrite `/api/(.*)` & `/uploads/(.*)` → `/api/index.mjs` |
| **Cơ sở dữ liệu PostgreSQL 17.12** | **Supabase** (`LUCID` / `pedlnlxjntiyilhfaium`) | **51 bảng**, **34 migrations (`001–014`, `020–039`)**, 12 views (`security_invoker = true`), 58 functions, 9 procedures, 72 triggers, 149 indexes, 355 constraints, **51/51 bảng bật RLS** (`Security Advisors = 0 Error / 0 Warn`), role hạn quyền `lucid_vercel` (kế thừa `lucid_app`), dữ liệu `641` sản phẩm / `2.342` SKU |
| **Lưu trữ ảnh sản phẩm & banner** | **Cloudflare R2** (`STORAGE_DRIVER=r2`) | Bucket `lucid01` (`684` ảnh WebP đã xác minh + outbox dọn rác `storage_cleanup_jobs` bảo vệ ảnh lịch sử đơn hàng) |

- **Cài đặt trên Vercel Project (Deploy từ gốc Repository — Root Directory để trống `.`)**:
  - `Framework Preset`: **Other** (`vercel.json` tự khai báo `installCommand: npm --prefix backend install --omit=dev && npm --prefix frontend install --include=dev`, `buildCommand: npm --prefix frontend run build`, `outputDirectory: frontend/dist`, `functions`, `rewrites`, `headers`).
  - `Deployment Protection`: `ssoProtection = preview` (Production công khai cho khách hàng trên Internet; Preview giữ bảo vệ nhóm).
  - **Environment Variables đang cấu hình trên Vercel** (Production & Preview, không commit secret vào Git):
    - `NODE_ENV=production`
    - `DATABASE_URL` *(Secret — Supavisor `:6543` Singapore với role hạn quyền `lucid_vercel`)*
    - `DB_SSL=true`, `DB_SSL_REJECT_UNAUTHORIZED=true`, `DB_SSL_CA_BASE64` *(chứng chỉ X.509 công khai `prod-ca-2021.crt` — `Supabase Root 2021 CA`, serial `6CBC4CA1DEB63F692D0A2024C67289C2D13D54F6` — đã xác minh TLS 1.3 trên Preview & Production; `env.js` và `migrate.js` tự động loại `sslmode` xung đột để `pg` 8.x luôn dùng đúng CA)*, `DB_POOL_MAX=5`, `DB_IDLE_TIMEOUT_MS=20000`
    - `COOKIE_SAME_SITE=lax`
    - `CORS_ORIGIN=https://lucid-fashion-boutique.vercel.app` *(backend tự động cho phép thêm `VERCEL_URL`, `VERCEL_BRANCH_URL` và `VERCEL_PROJECT_PRODUCTION_URL`)*
    - `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` *(Secret — hai chuỗi ngẫu nhiên độc lập >= 32 ký tự)*
    - `STORAGE_DRIVER=vercel-blob` + `BLOB_READ_WRITE_TOKEN` *(tự gắn từ Vercel Blob store `lucid-product-uploads`)*

- **Trạng thái Phát hành Production (`T32–T48` — ĐÃ TRIỂN KHAI LIVE `2026-12-03`)**:
  1. **Migration DB mới (`APPLIED`)**: Đã áp dụng thành công `011_product_image_primary` (`uq_product_images_one_primary`) trên Supabase `pedlnlxjntiyilhfaium` trước khi phát hành code; `get_advisors(security)` xác nhận **`0` lỗi / `0` cảnh báo**.
  2. **Dependency Linux cho Vercel (`sharp`) (`VERIFIED`)**: Vercel build commit `2cf326e` hoàn tất sạch thành deployment **`dpl_8p2kbmeY4xf8Nh3qWzeWX4gwGknH`** (`READY`), `get_runtime_errors` trong cửa sổ 1 giờ ghi nhận **`0` runtime errors** sau toàn bộ lưu lượng API và trình duyệt.
  3. **Bảo mật & Tương thích mật khẩu/Cookie/CSRF (`LIVE`)**: Kiểm chứng trực tiếp trên HTTPS xác nhận `GET /api/v1/auth/session` (`200`), `POST /api/v1/auth/refresh` thiếu CSRF bị chặn `403 CSRF_TOKEN_INVALID`, untrusted Origin bị chặn `403 CORS_NOT_ALLOWED`, và `/admin/reports/*` chưa xác thực trả `401` trước khi kiểm ngày.
  4. **Kiểm chứng Trực tuyến Sau Phát hành (chỉ đọc — 0 dữ liệu rác ghi vào production)**: `21/21` HTTPS API/security/SPA checks `PASS` (`121` sản phẩm, `5` áo thun, `10` sản phẩm Flash Sale độc nhất) và Headless Chromium QA trên `10` route (`1440px` & `375px`) đạt `0` console error, `0` failed request, `0` ảnh vỡ, `0` tràn ngang.
  5. **Kiểm thử cấu hình tự động**: `frontend/tests/vercel.test.js` (`9/9`) và `backend/tests/deployment_config.test.js` (`4/4`) đều `PASS`.

---

## 0.1. Môi trường Netlify trước đây (`2026-12-02`)

| Thành phần | Nền tảng | Định danh / URL công khai |
| --- | --- | --- |
| **Website (Storefront + Admin + REST API cùng origin)** | **Netlify** (Free plan) | **`https://lucid-fashion-boutique.netlify.app`** (Site ID `23263fca-45c6-4dc1-821d-a4edf6ee6ece`, Deploy `6b103d86185bd5ef6e2ececc`) |
| **Cơ sở dữ liệu PostgreSQL 17.12** | **Supabase** (Organization **`LUCID`**, Free plan) | Project `lucid-fashion` (`pedlnlxjntiyilhfaium`, Singapore `ap-southeast-1`, kết nối Supavisor TLS qua role hạn quyền `lucid_app`) |
| **Lưu trữ ảnh upload sản phẩm** | **Netlify Blobs** (`STORAGE_DRIVER=netlify-blobs`) | Store `lucid-product-uploads`, phục vụ qua `GET /api/v1/uploads/:key` |

- **Lợi ích cùng origin (Same-Origin HTTPS)**: Frontend (`frontend/dist`) và Express 5 API (`/api/v1/*` qua `netlify/functions/api.mjs` + `backend/src/serverless.js`) chạy trên cùng một domain `https://lucid-fashion-boutique.netlify.app`, giúp cookie `HttpOnly; Secure; SameSite=Lax` + CSRF hoạt động ổn định trên mọi trình duyệt (kể cả khi chặn cookie bên thứ ba).
- **Bảo mật Supabase (mốc Netlify `2026-12-02` trước `010`)**: Đã bật Row Level Security (RLS) cho toàn bộ 38 bảng khi đó (sau mở rộng lên 39 bảng cùng `010_user_saved_vouchers.sql` có RLS), đặt `security_invoker = true` cho cả 10 views và khóa `search_path = public, pg_temp` cho 23 functions/procedures (`Supabase Security Advisors = 0 lints`). PostgREST public (`anon`/`authenticated`) không thể đọc/ghi dữ liệu; chỉ role `lucid_app`/`lucid_vercel` kết nối từ backend mới có quyền thao tác tối thiểu.
- **Biến môi trường cấu hình trên Netlify (không lưu secret trong Git)**: `NODE_ENV=production`, `TZ=Asia/Ho_Chi_Minh`, `DATABASE_URL` (Supavisor `:6543` với `lucid_app`), `DB_SSL=true`, `DB_SSL_REJECT_UNAUTHORIZED=false`, `DB_POOL_MAX=5`, `DB_IDLE_TIMEOUT_MS=20000`, `CORS_ORIGIN=https://lucid-fashion-boutique.netlify.app`, `COOKIE_SAME_SITE=lax`, `STORAGE_DRIVER=netlify-blobs`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`.

---

## 1. Tài khoản và gói dịch vụ dự phòng (Render + Vercel + Neon + Cloudinary)

Project Owner đã duyệt gói miễn phí cho bản demo. Dùng nhánh `main` của `hipeenut/LUCID` trên Vercel (cấu hình Render được giữ như phương án dự phòng). Nhập thông tin đăng nhập và secret trực tiếp trong dashboard hoặc môi trường dòng lệnh riêng.

| Dịch vụ | Gói dự kiến cho đồ án, kiểm tra ngày 2026-12-02 |
| --- | --- |
| Vercel | Hobby miễn phí cho dự án cá nhân phi thương mại. [Vercel Hobby](https://vercel.com/docs/plans/hobby), [Fair Use Guidelines](https://vercel.com/docs/limits/fair-use-guidelines) |
| Render | Free Web Service. Dịch vụ ngủ sau 15 phút không có lưu lượng và có thể cần khoảng một phút để khởi động lại. [Render Free](https://render.com/docs/free) |
| Neon | Free PostgreSQL. Trang giá công bố 100 CU-giờ/tháng và 1 GB lưu trữ cho mỗi project. [Neon Pricing](https://neon.com/pricing) |
| Supabase (dự phòng) | Free PostgreSQL với 500 MB mỗi project và tạm dừng sau một tuần không hoạt động. [Supabase Pricing](https://supabase.com/pricing) |
| Cloudinary | Free với 25 credit cho lưu trữ, băng thông và biến đổi ảnh. [Cloudinary Credits](https://cloudinary.com/documentation/developer_onboarding_faq_credits) |

## 2. Tạo cơ sở dữ liệu demo

1. Tạo PostgreSQL 16 riêng cho demo. Chọn Singapore nếu khả dụng để cùng khu vực với API. Lấy host và port từ kết nối **direct** của Neon.
2. Trong phiên PowerShell riêng ở gốc repository, cung cấp `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` và `DB_PASSWORD` của tài khoản quản trị database demo. Đặt `DB_SSL=true`. Nếu nhà cung cấp yêu cầu CA riêng, đặt `NODE_EXTRA_CA_CERTS` thành đường dẫn tệp PEM do nhà cung cấp cấp trước khi chạy Node. [node-postgres SSL](https://node-postgres.com/features/ssl), [Supabase SSL](https://supabase.com/docs/guides/platform/ssl-enforcement)
3. Cung cấp `DB_APP_USER=lucid_app`, ba mật khẩu ngẫu nhiên riêng biệt `DB_APP_PASSWORD`, `DB_OWNER_PASSWORD`, `DB_REPORT_PASSWORD`, và một `SEED_DEMO_PASSWORD` mạnh. Xác nhận đích là cơ sở dữ liệu demo mới rồi chạy lần lượt. Các script có hậu tố `:dev` đọc nhóm biến `DB_*`. Script seed cấp quyền SQL cho các role trước khi tạo dữ liệu.

   ```powershell
   npm run db:migrate:dev
   npm run db:seed:dev
   node backend/src/db/seedDemoOps.js
   ```

4. Kiểm tra các lệnh kết thúc thành công. `seedDemoOps.js` tạo tồn kho, voucher `LUCID10` và địa chỉ mẫu. Trên Neon dùng SQL để tạo các role hạn quyền vì role tạo từ console mặc định được cấp quyền quản trị của Neon. Với Supabase, dùng kết nối trực tiếp hoặc session pooler phù hợp và xác minh quyền của ba role trước khi nối API. [Neon Manage Roles](https://neon.com/docs/manage/roles), [Supabase Database Connections](https://supabase.com/docs/guides/database/connecting-to-postgres)

## 3. Cấu hình Cloudinary và Render

1. Lấy `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` và `CLOUDINARY_API_SECRET` từ tài khoản demo. Tạo Blueprint từ `render.yaml` ở gốc repository. Blueprint dùng Node 24, build bằng `npm ci --omit=dev` từ `backend` và sinh hai JWT secret độc lập. [Render Blueprints](https://render.com/docs/blueprint-spec), [Render Node.js](https://render.com/docs/node-version)
2. Nhập cấu hình trong Render Dashboard.

   | Biến | Giá trị |
   | --- | --- |
   | `NODE_ENV`, `DB_SSL` | `production`, `true` |
   | `DB_HOST`, `DB_PORT`, `DB_NAME` | Thông số kết nối PostgreSQL demo |
   | `DB_APP_USER`, `DB_APP_PASSWORD` | Role `lucid_app` đã cấp quyền ở bước 2 và mật khẩu tương ứng |
   | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Giá trị Blueprint tự sinh. Nếu cấu hình thủ công, cung cấp hai chuỗi ngẫu nhiên riêng biệt, ít nhất 32 ký tự mỗi chuỗi |
   | `CORS_ORIGIN` | Origin HTTPS chính thức của frontend Vercel, gồm scheme và host. Có thể điền giá trị dự kiến rồi cập nhật bằng origin thực tế ở bước 4 |
   | `STORAGE_DRIVER` | `cloudinary` |
   | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Giá trị từ Dashboard Cloudinary |
   | `NODE_EXTRA_CA_CERTS` | Khi dùng CA riêng, đường dẫn tới PEM được mount vào Render bằng Secret File |

3. Kiểm tra `GET /api/v1/health` và `GET /api/v1/ready` trên origin Render. Cả hai phải trả `200`, trong đó `/ready` có `database.status: "connected"`.

## 4. Cấu hình Vercel

1. Import nhánh `main` mới nhất. Đặt **Root Directory** là `frontend`, **Framework Preset** là Vite và **Node.js Version** là 24.x. Nếu form Import cũ đang báo `rewrites[0]` thiếu `destination`, mở lại trang Import để lấy cấu hình mới nhất. [Vercel Import](https://vercel.com/new)
2. Trước khi deploy, đặt biến Production `LUCID_API_ORIGIN` thành origin HTTPS của API Render đã tạo ở bước 3, gồm scheme và host. Frontend lấy `VITE_API_BASE_URL=/api/v1` theo mặc định. `frontend/vercel.js` khai báo fallback `index.html` để bước Import đọc tĩnh và thêm rewrite `/api/v1/*` tới Render khi chạy build. Trình duyệt nhận cookie từ cùng origin với frontend. [Vercel Programmatic Configuration](https://vercel.com/docs/project-configuration/vercel-ts), [Vercel Rewrites](https://vercel.com/docs/routing/rewrites)
3. Sau khi có domain Vercel, đối chiếu `CORS_ORIGIN` trên Render với domain thực tế và cập nhật nếu khác. Mở `/api/v1/ready` trên Vercel và xác nhận phản hồi JSON. Tải trực tiếp `/products` và `/admin/orders` để xác minh định tuyến và chuyển hướng đăng nhập.

## 5. Smoke test trên URL HTTPS đã deploy (`PASS` — `2026-12-02`)

- [x] Ghi URL live (`https://lucid-fashion-boutique.netlify.app`), Deploy ID (`6b103d86185bd5ef6e2ececc`) và bằng chứng kiểm thử vào [TEST_REPORT.md](TEST_REPORT.md#5-triển-khai-production-https--smoke-test-trực-tiếp-t30--gate-5-pass).
- [x] Mở Storefront ở desktop (`1440px`) và mobile (`375px`), xác minh catalog đọc Supabase PostgreSQL, `0` lỗi Console/CORS/Mixed Content, `0` tràn ngang và `0` text kỹ thuật thừa.
- [x] Đăng ký tài khoản `CUSTOMER` mới trên HTTPS, kiểm tra giữ phiên sau reload, thêm sản phẩm vào giỏ, tạo địa chỉ, đặt đơn COD thật (`/order-success/1`) và tự hủy đơn (`sp_cancel_order` hoàn nguyên `total_reserved = 0` và `lucid10_used = 0`).
- [x] Xác minh toàn bộ **6/6 tài khoản mẫu đủ 5 vai trò** đăng nhập `HTTP 200` với 3 cookie (`HttpOnly; Secure; SameSite=Lax`) + CSRF.
- [x] Xác minh `ADMIN` truy cập Dashboard (`totalOnHand = 3,122`, `lowStock = 3`), Báo cáo kho (`200 OK`) và tải ảnh PNG lên **Netlify Blobs** (`POST 201` → `GET 200 image/png` → `DELETE 204`).
- [x] Cập nhật [TASKS.md](TASKS.md), [PROGRESS.md](PROGRESS.md) và [BLOCKERS.md](BLOCKERS.md) chốt **Gate 5 = PASS** (`T30 = DONE`).


---

## 6. Nâng cấp Hạ tầng & Kế hoạch Cutover `v1.1.0` (`Cloudflare R2 + Supabase 020–026`, `2026-12-13`)

### 6.1. Chuyển đổi Lưu trữ Ảnh sang Cloudflare R2 (`lucid01`)
- `STORAGE_DRIVER=r2` sử dụng AWS SDK for JavaScript v3 (S3-compatible API) trỏ tới bucket `lucid01`.
- Biến môi trường cần thiết trên `backend/.env` và Vercel Production (tuyệt đối không commit vào Git):
  `STORAGE_DRIVER=r2`, `R2_ACCOUNT_ID`, `R2_BUCKET=lucid01`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ENDPOINT`, `R2_PUBLIC_BASE_URL` (và `R2_OBJECT_PREFIX` cho staging).
- Nhất quán PostgreSQL ↔ R2: `writeProductImage` tách hoàn toàn network I/O ra khỏi PostgreSQL transaction, đặt ý định dọn dẹp vào `storage_cleanup_jobs` trước khi upload, và kích hoạt `scheduleImmediateR2Cleanup` + CLI `backend/src/db/storage-cli.js` để thu gom object mồ côi khi lỗi DB hoặc thay/xóa ảnh.
- Phương án Rollback về Vercel Blob vẫn được giữ nguyên (`STORAGE_DRIVER=vercel-blob` + `BLOB_READ_WRITE_TOKEN`) cho đến khi hoàn tất nghiệm thu production `v1.1.0`.

### 6.2. Lịch sử Cutover `v1.1.0` → `v1.1.3` (Đã hoàn tất)
1. **Cutover `v1.1.0` (`2026-12-14`, tag `v1.1.0`)**: Sao lưu bản trước cutover ngoài repo, áp dụng migrations `020–030` lên Supabase `pedlnlxjntiyilhfaium`, chuyển `STORAGE_DRIVER=r2` trên Vercel và nạp bộ danh mục kiểm định lên bucket `lucid01`.
2. **Nâng cấp `v1.1.1` → `v1.1.3` (`2026-12-14 – 12-18`, tag `v1.1.3`)**: Áp dụng migrations `031–035` (đồng bộ `49/49` RLS & trigger bất biến định danh tài chính), hoàn tất xác minh đa trình duyệt và triển khai trên `https://lucid-fashion-boutique.vercel.app`.

---

## 7. Quy trình Phát hành & Rollback `v1.2.0` (Đã phát hành chính thức `2026-12-21`)

### 7.1. Kết quả Phát hành Production `v1.2.0`
- **Sao lưu trước phát hành**: Đã sao lưu đầy đủ dữ liệu `641` sản phẩm trên Supabase bằng `pg_dump -Fc` (PG 17.12) và diễn tập restore + nâng cấp `036–039` trên DB cô lập (`16/16` bất biến = `0` vi phạm).
- **Áp dụng Migration Production**: Chạy lần lượt `036_selective_checkout`, `037_data_lifecycle`, `038_warehouse_details_and_deletion`, `039_recycle_and_order_snapshots` trên Supabase `pedlnlxjntiyilhfaium` (`51/51` RLS, `16/16` bất biến = `0` vi phạm, `0` lỗi bảo mật, `0` tác vụ `storage_cleanup_jobs` tồn đọng).
- **Đồng bộ GitHub & Vercel Production**: Merge `--no-ff feature/v1.2.0` → `main` (`0c88681`), gắn tag `v1.2.0` → Vercel Deployment `dpl_DhNezzD7ehSzQYvdzkATCmLcx5UZ` đạt **`READY`** trong `20s`, `0` runtime errors, `17/17` màn hình live pass.

### 7.2. Quy trình Chuẩn & Xử lý Sự cố / Rollback
1. Luôn sao lưu bằng `pg_dump -Fc` (PostgreSQL 17 tương thích) và diễn tập restore + chạy migration trên DB cô lập trước khi áp dụng production.
2. Chạy seed/test chỉ với database `lucid_test*`, `lucid_e2e`, `lucid_fresh*` hoặc `lucid_restore*` trên localhost; dùng `STORAGE_DRIVER=local` cho E2E và bucket staging riêng cho kiểm thử R2. Không chạy seed hoặc cấp lại mật khẩu role trên production.
3. Khi chạy migration tiến (`036–039`), kiểm tra checksum, `51/51` bảng bật RLS, quyền `SELECT` trên `recycle_bin`, quyền `EXECUTE` của runtime và tuyệt đối không cấp `DELETE` trực tiếp cho `lucid_app`/`lucid_vercel`. Sau khi có thao tác xóa vĩnh viễn có thể xử lý outbox bằng `npm --prefix backend run db:storage-cleanup -- 25`.
4. Nếu migration lỗi trước commit, runner tự rollback transaction. Nếu ứng dụng gặp sự cố sau commit, tạm dừng ghi, xử lý bằng migration sửa tiến hoặc rollback deployment Vercel về bản tương thích gần nhất (`dpl_DxJfjG8Qr3GrvMZhCw1UZHr1pA4C` cho `v1.1.3` chỉ khi tương thích schema); không đưa API tự chọn toàn giỏ hay worker bỏ qua kiểm tra ảnh lịch sử trở lại phục vụ. Chỉ restore snapshot vào DB riêng sau khi đối soát toàn bộ giao dịch phát sinh; không sửa checksum hay xóa migration đã áp dụng.

---

## 8. Quy trình Phát hành & Vận hành `v1.3.0` (Đã phát hành chính thức `2026-12-27`)

### 8.1. Kết quả Phát hành Production `v1.3.0`
- **Áp dụng Migration Production (`040–041`)**: Supabase PostgreSQL 17.12 (`pedlnlxjntiyilhfaium`) đạt **`52` bảng / `52/52` RLS** (`91` policy chuẩn + `5` policy `lucid_vercel_*`), **`36` migrations** (`001–014`, `020–041`), **`207` indexes** (`0` unindexed foreign keys), **`0` lỗi/cảnh báo Security Advisor**, `vw_monthly_profit` chạy `29,63 ms` (4 `Index Only Scan`) và tìm kiếm tiếng Việt GIN đạt `1,467 ms`.
- **Đồng bộ GitHub & Vercel Production**: Merge `--no-ff comprehensive_system_audit_report` → `main` (`5b3c504`), gắn tag `v1.3.0` → Vercel Deployment `dpl_6auux8qV1E7kJ74i3oxSTLuGuuw4` đạt **`READY`** trong `21,9s` (`sin1`), `0` runtime errors, CLS **`0.0006`**, LCP **`1.497 ms`**, ForcedReflow **`0 ms`**, Lighthouse Desktop & Mobile **A11y `100` / BP `100` / SEO `100`**.
- **Tự động dọn Cloudflare R2**: Kích hoạt Vercel Schedule `r2-storage-cleanup` (`0 * * * *`, `Asia/Ho_Chi_Minh`) trỏ tới `api/storage-cleanup.mjs` → `backend/src/jobs/storageCleanupSchedule.js` để định kỳ xử lý hàng đợi `public.storage_cleanup_jobs`.
- **Khuyến nghị Vercel Firewall WAF (Dashboard)**: Bổ sung 3 custom rate-limit rules trực tiếp trên Vercel Dashboard (`POST /api/v1/auth*` 20 req/60s, `/api/v1/admin*` 120 req/60s, `/api/v1/*` 300 req/60s) song song với lớp Express rate limiter hiện hành.

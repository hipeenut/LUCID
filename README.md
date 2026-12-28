# LUCID — Website Thương Mại Điện Tử Thời Trang Luxury & Minimalism

**v1.3.0 — Security Hardening, DB Optimization & Core Web Vitals Upgrade** (phát hành chính thức ngày `2026-12-27` trên nhánh `main`, commit `5b3c504`, tag `v1.3.0`). Phiên bản nâng cấp toàn diện bảo mật (Refresh Token Rotation & phát hiện replay trong `refresh_sessions`, khóa chặt `SECURITY DEFINER`, kiểm tra `linkUrl` nội bộ, đồng bộ security headers), tối ưu PostgreSQL (bao phủ 43/43 FK index, 5 GIN trigram tiếng Việt không dấu, tối ưu `vw_monthly_profit` & `fn_update_membership_policy` set-based), tự động dọn Cloudflare R2 qua Vercel Schedules, tối ưu Core Web Vitals (CLS `0.0006`, `0 ms` ForcedReflow, `/products/featured` + `CDN-Cache-Control`, Lighthouse A11y/BP/SEO `100/100`), chuẩn hóa CI/CD GitHub Actions và OpenAPI `1.3.0`. Xem [hành trình phát triển dự án](docs/PROJECT_HISTORY.md), [hướng dẫn vận hành & nâng cấp](docs/DEPLOYMENT.md) và [ghi chú phiên bản](RELEASE_NOTES.md).

Website thương mại điện tử thời trang nam/nữ đa thương hiệu theo mô hình **một cửa hàng, một kho, thanh toán COD (phí ship 30.000 VND)**, tích hợp quản lý kho, 5 loại khuyến mãi, xử lý đơn hàng, đổi trả 7 ngày, đánh giá và báo cáo kinh doanh — xây dựng theo kiến trúc **Modular Monolith**.

- **Frontend**: React 19 + Vite 8 + Tailwind CSS v4 + React Router 7 (JavaScript)
- **Backend**: Node.js + Express 5 + `node-postgres (pg)` (SQL trực tiếp tham số hóa, không dùng ORM) + `sharp` (decode & tái mã hóa ảnh upload)
- **Database**: PostgreSQL 16/17. Schema **v1.3.0** đang vận hành trên Production và local gồm **52 bảng**, **36 migrations (`001–014`, `020–041`)**, 12 views (`security_invoker = true`), `pg_trgm` (schema `extensions`) + GIN trigram search, bao phủ toàn bộ khóa ngoại và **52/52 bảng bật RLS**.
- **Lưu trữ & Hạ tầng**: Vercel Full-Stack (`sin1`, `vercel.json` + `api/index.mjs` + `api/storage-cleanup.mjs` Schedule, **`https://lucid-fashion-boutique.vercel.app`**) + **Cloudflare R2** (`lucid01`, outbox `storage_cleanup_jobs`) + Supabase PostgreSQL 17.12 (`lucid-fashion`)
- **Tài liệu nguồn**: [docs/PROJECT_HISTORY.md](docs/PROJECT_HISTORY.md) · [docs/SRS.md](docs/SRS.md) · [docs/PLAN.md](docs/PLAN.md) · [docs/DECISIONS.md](docs/DECISIONS.md) · [docs/ERD.md](docs/ERD.md) · [docs/openapi.yaml](docs/openapi.yaml) · [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) · [docs/GIT_SECURITY.md](docs/GIT_SECURITY.md)

---

## Điểm nổi bật bản v1.3.0

- **An ninh & Phiên đăng nhập**: Refresh Token Rotation lưu hash SHA-256 trong `refresh_sessions` (RLS) kèm phát hiện replay theo `family_id` (`401 TOKEN_REVOKED`), đăng xuất từng thiết bị phía server, thu hồi quyền gọi trực tiếp hàm purge nội bộ `SECURITY DEFINER`, cô lập `STORAGE_DRIVER=local` khi test, kiểm soát `linkUrl` nội bộ và đồng bộ `X-Frame-Options: DENY` / CSP / `Permissions-Policy`.
- **Tối ưu PostgreSQL & API**: Bổ sung 43 FK index + 4 partial covering index + 5 GIN trigram index tiếng Việt (`fn_vi_search_norm`), tối ưu `vw_monthly_profit` một lượt quét & `fn_update_membership_policy` set-based, cung cấp `/products/featured` và `/products/variants/search`, bật `CDN-Cache-Control` và chạy tự động `api/storage-cleanup.mjs` mỗi giờ qua Vercel Schedules.
- **Core Web Vitals, UX & CI/CD**: Triệt tiêu CLS trang chủ và ForcedReflow, chuyển shimmer sang GPU `transform`, bổ sung skip-to-content/a11y/debounce toàn diện, `sitemap.xml` & `llms.txt`, hoàn thiện OpenAPI `1.3.0` và pipeline `.github/workflows/ci.yml`.

## Điểm nổi bật bản v1.2.0

- **Thùng rác & Khôi phục (`/admin/recycle-bin`)**: Nút Xóa trên 11 nhóm dữ liệu danh mục chuyển vào lưu trữ có lý do và audit (`recycle_bin` bật RLS); hỗ trợ khôi phục theo thứ tự phụ thuộc hoặc xóa vĩnh viễn có xác nhận và chặn xóa khi còn lịch sử giao dịch/tồn kho ([SRS — Vòng đời dữ liệu](docs/SRS.md#vòng-đời-dữ-liệu-v120)).
- **Bảo toàn Lịch sử Mua hàng**: Lưu `brand_name_snapshot` và `image_url_snapshot` trên `order_items`, bảo vệ ảnh lịch sử khi dọn R2, vô hiệu hóa mua lại mặt hàng ngừng bán và giữ nguyên vận hành các đơn đang giao/COD.
- **Selective Checkout nghiêm ngặt**: Khách chọn từng dòng giỏ để thanh toán; cả `POST /checkout/preview` và `POST /orders` bắt buộc truyền `selectedCartItemIds` hợp lệ (trả `400` nếu thiếu/rỗng/trùng).
- **Chi tiết Phiếu kho & Hiệu năng 641 Sản phẩm**: Xem chi tiết phiếu nhập/xuất/kiểm kê kèm snapshot giá vốn trước/sau, tối ưu truy vấn catalog nhanh hơn 23× (`205,3 ms → 8,9 ms`) kèm `CDN-Cache-Control` và hoàn thiện giao diện Quản trị/Nhân viên. Xem [phân quyền](docs/ACCESS_MATRIX.md), [hợp đồng API](docs/openapi.yaml) và [triển khai](docs/DEPLOYMENT.md).

## 1. Cấu trúc thư mục dự án

```text
LUCID/
├── api/               # Vercel Serverless entry (api/index.mjs -> createApp, api/storage-cleanup.mjs Schedule)
├── frontend/          # React + Vite + Tailwind CSS v4 + React Router + Playwright E2E (frontend/e2e/)
│   └── src/{components,layouts,pages,services,contexts,routes,utils}
├── backend/           # Express 5 Modular Monolith + pg Pool + Sharp upload pipeline
│   └── src/{config,routes,middlewares,controllers,modules,services,jobs,utils,db}
├── shared/            # Tiện ích chia sẻ giữa Frontend & Backend (vd dateRange.js)
├── database/          # SQL thuần: 36 migrations (001-014, 020-041, 52 bảng / 52 RLS), permissions (3 DB roles), init, README.md
├── docs/              # SRS, PLAN, TASKS, PROGRESS, DECISIONS, RISKS, traceability, ERD (52 bảng), DATA_DICTIONARY (52 bảng), NORMALIZATION, openapi.yaml (v1.3.0), GIT_SECURITY, PERFORMANCE_REPORT, TEST_REPORT, FINAL_REPORT
├── scripts/           # Script PowerShell kiểm tra môi trường, e2e-server.mjs & secret-scan.mjs
├── .githooks/         # Git pre-commit & pre-push secret scanning hooks
├── .github/workflows/ # GitHub Actions CI (ci.yml) & secret scanning (secret-scan.yml)
├── .gitleaks.toml     # Quy tắc quét secret Gitleaks riêng cho LUCID
├── vercel.json        # Cấu hình triển khai Vercel Full-Stack (Frontend + /api/index.mjs + Schedules + CSP/Permissions-Policy)
├── docker-compose.yml # Tùy chọn chạy PostgreSQL 16 dự phòng bằng Docker Desktop
├── .env.example       # Mẫu biến môi trường gốc (không chứa secret)
└── package.json       # Lệnh quản lý tiện lợi cho toàn dự án (lint, build, test, test:e2e, db:*)
```

---

## 2. Yêu cầu công cụ & Cài đặt trên Windows (PowerShell)

1. **Node.js** (`>= 20.19.0`, khuyến nghị Node 22 LTS hoặc bản tương thích đã kiểm thử) + `npm`.
2. **Git** cho Windows.
3. **PostgreSQL 16/17** (hỗ trợ cả 2 phương án đã chốt ở `DEC-21`):
   - **Cách A (Khuyến nghị cho đồ án CSDL)**: Tải & cài trực tiếp từ [postgresql.org/download/windows](https://www.postgresql.org/download/windows/) (chọn đủ PostgreSQL Server, pgAdmin 4, Command Line Tools `psql`/`pg_dump`), sau đó thêm `C:\Program Files\PostgreSQL\16\bin` (hoặc `17\bin`) vào `PATH`.
   - **Cách B (Nhanh bằng Docker Desktop dự phòng)**: Mở ứng dụng **Docker Desktop**, tạo `.env` ở thư mục gốc từ `.env.example`, đặt `POSTGRES_PASSWORD` cục bộ rồi chạy `docker compose up -d` (tự tạo sẵn 2 DB `lucid_dev` và `lucid_test`).

Kiểm tra nhanh công cụ trên máy:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\check-env.ps1
```

---

## 3. Hướng dẫn chạy dự án cục bộ trên Windows PowerShell

### Bước 1 — Cài đặt thư viện (đã pin trong `package-lock.json`)
```powershell
npm run install:all
```

### Bước 2 — Tạo file biến môi trường cục bộ *(KHÔNG commit lên Git)*
```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```
Mở `backend\.env` và điền `DB_PASSWORD` / `TEST_DB_PASSWORD` khớp mật khẩu PostgreSQL trên máy bạn.

### Bước 3 — Khởi tạo 2 cơ sở dữ liệu tách biệt (`lucid_dev` và `lucid_test`)
- **Nếu cài PostgreSQL trực tiếp** (hoặc tạo qua pgAdmin 4):
  ```powershell
  psql -U postgres -c "CREATE DATABASE lucid_dev;"
  psql -U postgres -c "CREATE DATABASE lucid_test;"
  ```
- **Nếu dùng Docker Desktop dự phòng**:
  ```powershell
  Copy-Item .env.example .env
  # Sửa POSTGRES_PASSWORD trong .env trước khi chạy:
  npm run db:up
  ```

### Bước 4 — Chạy Backend và Frontend (mở 2 cửa sổ PowerShell riêng)
Cửa sổ 1 — Backend API (`http://localhost:4000`):
```powershell
npm run dev:backend
```
Cửa sổ 2 — Frontend Vite (`http://localhost:5173`, tự proxy `/api` sang `:4000`):
```powershell
npm run dev:frontend
```

### Bước 5 — Kiểm tra sức khỏe API và kết nối PostgreSQL thật
```powershell
Invoke-RestMethod http://localhost:4000/api/v1/health
Invoke-RestMethod http://localhost:4000/api/v1/ready
```
- `/api/v1/health` trả `200 OK` (`status: "ok"`).
- `/api/v1/ready` trả `200 OK` (`database.status: "connected"`) khi PostgreSQL đang chạy và mật khẩu đúng; trả `503` an toàn (không lộ stack/secret) nếu DB chưa sẵn sàng.

### Các lệnh kiểm tra chất lượng & bảo mật (Lint / Build / Tests / E2E / Secret Scan)
```powershell
npm run lint                   # ESLint Backend + Frontend
npm run build                  # Production build Vite (frontend/dist)
npm test                       # Backend Vitest + Supertest (lucid_test) & Frontend Vitest
npm run test:e2e               # Playwright Chromium E2E tái lập trên DB sạch lucid_e2e (tự khởi tạo/tắt server)
npm run security:hooks:install # Kích hoạt Git hooks (.githooks/pre-commit & pre-push)
npm run security:scan          # Quét secret toàn bộ repository (scanner độc lập + gitleaks)
```

> Lưu ý DB kiểm thử: `npm test` chỉ thao tác trên `lucid_test`; `npm run test:e2e` tự tái tạo `lucid_e2e` sạch mỗi lần chạy; không bao giờ chạy test tự động vào `lucid_dev` hay database production.

---

## 4. Hành trình Phát triển Dự án (Từ Khởi đầu đến `v1.3.0`)

Dự án LUCID được phát triển theo lộ trình tăng trưởng có kiểm chứng qua 7 giai đoạn lớn (xem chi tiết đầy đủ tại [docs/PROJECT_HISTORY.md](docs/PROJECT_HISTORY.md)):

1. **Nền tảng kiến trúc & MVP (`T00–T31`, `2026-12-02`)**: Phân tích SRS, Use Cases, DFD, ERD 38 bảng chuẩn 3NF, OpenAPI 3.0.3; triển khai Backend Modular Monolith (`Express 5 + pg`) với 32 đối tượng SQL (`001–009`), 17 màn hình Storefront + 17 màn hình Admin Backoffice, kiểm thử E2E, diễn tập `pg_dump`/`pg_restore` và phát hành trực tuyến đợt đầu.
2. **Chuyển Vercel Full-Stack & Hậu kiểm Kỹ thuật (`T32–T48`, `2026-12-03`)**: Chuyển triển khai cùng origin sang **Vercel Full-Stack** (`https://lucid-fashion-boutique.vercel.app`) + Supabase PostgreSQL 17; bổ sung hash mật khẩu `lucid-sha256-bcrypt-v1:` (>72 byte UTF-8), CSRF hằng thời gian, rate limit IP+email, decode ảnh `sharp`, bảng `user_saved_vouchers` (`010`), `uq_product_images_one_primary` (`011`), Modal `<dialog>` chuẩn WCAG 2.1 AA và bộ Playwright E2E tự động (`127/127` test PASS).
3. **Kiểm toán Cuối cùng, Gia cố Bảo mật & Phát hành `v1.0.0` → `v1.0.1` (`2026-12-06`)**: Đóng toàn bộ `45/45` phát hiện kiểm toán (`013–014`), thiết lập hệ thống quét secret Git vĩnh viễn (`.githooks/`, `.gitleaks.toml`, `scripts/secret-scan.mjs`, GitHub Actions CI), bật `Content-Security-Policy` & `Permissions-Policy`, xác minh CA TLS 1.3 Supabase (`DB_SSL_REJECT_UNAUTHORIZED=true` + `DB_SSL_CA_BASE64`) và bổ sung `SAVEPOINT` bounded retry chống trùng mã chứng từ (`v1.0.1`).
4. **Clean Rebuild Trọng tâm CSDL & Chuyển đổi Cloudflare R2 (`v1.1.0`, `2026-12-13 – 12-14`)**: Bổ sung 11 migrations (`020–030`) cho Hạng thành viên 4 bậc (`fn_membership_spending` chuẩn 3NF), hạn mức giá trị đơn hàng & trần 5 đơn `PENDING`, bảng `flash_sales` độc lập cộng dồn voucher, `hero_banners` (ảnh ngang), `recommended_products` (`Gợi ý cho bạn`), chuyển lưu trữ ảnh sang **Cloudflare R2** (`lucid01` + outbox `storage_cleanup_jobs`), thêm 2 view báo cáo mới và thu hồi toàn bộ quyền `anon`/`authenticated`.
5. **Ổn định Đa trình duyệt, Đồng bộ Schema/RLS & Tối ưu Bundle (`v1.1.1` → `v1.1.3`, `2026-12-14 – 12-18`)**: Bổ sung crop banner thương hiệu/hero không phá hủy (`032–033`), trang danh bạ Maison A–Z, migration `035` đồng bộ `49/49` RLS & trigger bất biến định danh tài chính, bọc nguyên tử `setupRoles.js` bằng cluster advisory lock, tối ưu bundle Vite 8 (lazy-load Recharts, giảm chunk Dashboard `-93,4%`), sửa focus restore đa trình duyệt và đạt `326/326` test PASS trên Chromium/Firefox/WebKit.
6. **Vòng đời Dữ liệu, Thùng rác, Selective Checkout & Danh mục 641 Sản phẩm (`v1.2.0`, `2026-12-20 – 12-21`, `RELEASED`)**:
   - Bổ sung 4 migrations tiến (`036–039`): nâng tổng schema lên **51 bảng / 51 RLS / 34 migrations**, hoàn thiện Thùng rác & Khôi phục tập trung (`recycle_bin`), bảo toàn snapshot lịch sử đơn hàng (`brand_name_snapshot`, `image_url_snapshot`), chi tiết phiếu kho kèm snapshot giá vốn và Selective Checkout bắt buộc `selectedCartItemIds`.
   - Mở rộng dữ liệu thực tế trên Supabase + Cloudflare R2 lên **641 sản phẩm, 2.342 biến thể SKU, 684 ảnh WebP R2, 68 thương hiệu, 47 danh mục** (kèm phiếu nhập kho `PN-20261221-DRIVE01` 1.922 dòng).
   - Tối ưu truy vấn danh sách sản phẩm nhanh gấp 23× (`205,3 ms → 8,9 ms`) + `CDN-Cache-Control`, hoàn thiện biểu đồ/bảng Quản trị, đạt **`362/362` test tự động PASS** (`196` Backend + `25` Frontend + `47×3` E2E đa trình duyệt) và xác minh trực tiếp `17/17` màn hình production với `0` lỗi runtime.
7. **Gia cố Bảo mật, Tối ưu PostgreSQL 17 & Core Web Vitals (`v1.3.0`, `2026-12-27`, `RELEASED`, tag `v1.3.0` @ `5b3c504`)**:
   - Bổ sung 2 migrations tiến (`040–041`): nâng tổng schema lên **52 bảng / 52 RLS / 36 migrations / 207 indexes (`0` unindexed FK)**, gồm cascade permanent delete bảo toàn 100% lịch sử bằng snapshot + `ON DELETE SET NULL` (`040`), bảng `refresh_sessions` cho Refresh Token Rotation & phát hiện replay, khóa chặt `SECURITY DEFINER`, 43 FK index + 4 partial covering index + 5 GIN trigram tiếng Việt không dấu (`fn_vi_search_norm` + `extensions.pg_trgm`) và tối ưu `vw_monthly_profit` (`29,63 ms`, 4 `Index Only Scan`).
   - Triển khai Vercel Schedule `r2-storage-cleanup` chạy mỗi giờ (`api/storage-cleanup.mjs`), endpoint `/products/featured` & `/products/variants/search` có `CDN-Cache-Control` (`X-Vercel-Cache: HIT`), tối ưu trang chủ giảm CLS xuống **`0.0006`**, loại bỏ hoàn toàn ForcedReflow (`0 ms`), đạt Lighthouse Desktop & Mobile **A11y `100` / BP `100` / SEO `100`**, hoàn thiện OpenAPI `1.3.0` & CI `.github/workflows/ci.yml`, vượt qua `208×2` Backend + `30` Frontend + `47` E2E PASS (`0` runtime errors trên Production).

- **Tài liệu theo dõi & nghiệm thu**: Xem [docs/PROJECT_HISTORY.md](docs/PROJECT_HISTORY.md), [docs/PROGRESS.md](docs/PROGRESS.md), [docs/TASKS.md](docs/TASKS.md), [docs/REMEDIATION.md](docs/REMEDIATION.md), [docs/TEST_REPORT.md](docs/TEST_REPORT.md), [docs/FINAL_REPORT.md](docs/FINAL_REPORT.md) và [docs/GIT_SECURITY.md](docs/GIT_SECURITY.md).
- **Nguyên tắc kỹ thuật dự án**: Không lưu secret vào Git, bảo toàn lịch sử migration tiến, mọi thay đổi đều đi kèm kiểm thử tự động trên PostgreSQL thật và đối chiếu toàn vẹn dữ liệu.

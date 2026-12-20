# LUCID — Website Thương Mại Điện Tử Thời Trang Luxury & Minimalism

**v1.2.0 — Advanced Data Management, Warehouse & Selective Checkout** (ứng viên phát hành trên `feature/v1.2.0`). Thay đổi chính gồm quản lý vòng đời dữ liệu, xem chi tiết phiếu kho và thanh toán phần giỏ được chọn. Giới hạn 30/40/50/70 triệu đồng áp dụng cho tiền hàng trước khuyến mãi mỗi đơn. Xem [hướng dẫn nâng cấp](docs/DEPLOYMENT.md) và [ghi chú phiên bản](RELEASE_NOTES.md).

Website thương mại điện tử thời trang nam/nữ đa thương hiệu theo mô hình **một cửa hàng, một kho, thanh toán COD (phí ship 30.000 VND)**, tích hợp quản lý kho, 5 loại khuyến mãi, xử lý đơn hàng, đổi trả 7 ngày, đánh giá và báo cáo kinh doanh — xây dựng theo kiến trúc **Modular Monolith**.

- **Frontend**: React 19 + Vite 8 + Tailwind CSS v4 + React Router 7 (JavaScript)
- **Backend**: Node.js + Express 5 + `node-postgres (pg)` (SQL trực tiếp tham số hóa, không dùng ORM) + `sharp` (decode & tái mã hóa ảnh upload)
- **Database**: PostgreSQL 16/17. Schema v1.2.0 local đã đo trực tiếp có **51 bảng**, 463 cột, 349 cột NOT NULL, **34 migrations `001–014`, `020–039`**, 12 views, 58 functions, 9 procedures, 72 triggers, 149 indexes, 355 constraints, 39 sequences, 51/51 bảng bật RLS và 90 policies local. Production v1.1.3 vẫn ở migration 035.
- **Lưu trữ & Hạ tầng**: Vercel Full-Stack (`sin1`, `vercel.json` + `api/index.mjs`, **`https://lucid-fashion-boutique.vercel.app`**) + **Cloudflare R2** (`lucid01`, thay thế Vercel Blob cho v1.1.0 kèm cơ chế bù trừ `storage_cleanup_jobs`) + Supabase PostgreSQL 17 (`lucid-fashion`)
- **Tài liệu nguồn**: [docs/SRS.md](docs/SRS.md) · [docs/PLAN.md](docs/PLAN.md) · [docs/DECISIONS.md](docs/DECISIONS.md) · [docs/ERD.md](docs/ERD.md) · [docs/openapi.yaml](docs/openapi.yaml) · [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) · [docs/GIT_SECURITY.md](docs/GIT_SECURITY.md)

---

## Nghiệm thu v1.2.0

Xóa dữ liệu danh mục sẽ chuyển vào [Thùng rác & Khôi phục](/docs/SRS.md#vòng-đời-dữ-liệu-v120). Mở `/admin/recycle-bin` để xem lý do, khôi phục hoặc xác nhận xóa vĩnh viễn. Khách phải gửi `selectedCartItemIds` ở cả bước xem trước và đặt đơn. Xem [quyền](docs/ACCESS_MATRIX.md), [hợp đồng API](docs/openapi.yaml) và [hướng dẫn nâng cấp](docs/DEPLOYMENT.md).

## 1. Cấu trúc thư mục dự án

```text
LUCID/
├── api/               # Vercel Serverless entry (api/index.mjs -> createApp)
├── frontend/          # React + Vite + Tailwind CSS v4 + React Router + Playwright E2E (frontend/e2e/)
│   └── src/{components,layouts,pages,services,contexts,routes,utils}
├── backend/           # Express 5 Modular Monolith + pg Pool + Sharp upload pipeline
│   └── src/{config,routes,middlewares,controllers,modules,services,utils,db}
├── shared/            # Tiện ích chia sẻ giữa Frontend & Backend (vd dateRange.js)
├── database/          # SQL thuần: 34 migrations (001-014, 020-039), permissions (3 DB roles), init, README.md
├── docs/              # SRS, PLAN, TASKS, PROGRESS, DECISIONS, RISKS, traceability, ERD, DATA_DICTIONARY, NORMALIZATION, openapi.yaml (v1.2.0), GIT_SECURITY, PERFORMANCE_REPORT, TEST_REPORT, FINAL_REPORT
├── scripts/           # Script PowerShell kiểm tra môi trường, e2e-server.mjs & secret-scan.mjs
├── .githooks/         # Git pre-commit & pre-push secret scanning hooks
├── .github/workflows/ # GitHub Actions CI secret scanning (secret-scan.yml)
├── .gitleaks.toml     # Quy tắc quét secret Gitleaks riêng cho LUCID
├── vercel.json        # Cấu hình triển khai Vercel Full-Stack (Frontend + /api/index.mjs + CSP/Permissions-Policy)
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

## 4. Các cổng phê duyệt & Danh mục nhiệm vụ (`T00–T48`)

- **Cổng phê duyệt (`T00–T31` — đã `DONE`)**:
  - **Gate 1 (`T00`)**: Duyệt chính sách mở `DEC-09..24` (`DONE`).
  - **Gate 2 (`T02`)**: Duyệt ERD & hợp đồng `openapi.yaml` (`DONE`).
  - **Gate 3 (`T17`)**: Nghiệm thu toàn bộ Backend (`DONE`).
  - **Gate 4 (`T29`)**: Nghiệm thu E2E/Security/Backup-Restore & duyệt dịch vụ/chi phí Hosting (`DONE`).
  - **Gate 5 (`T30`)**: Xác minh URL HTTPS thật online (`DONE` — `https://lucid-fashion-boutique.vercel.app`).
  - **Gate 6 (`T31`)**: Nghiệm thu cuối đợt 1 & bàn giao bảo vệ đồ án (`DONE`).
- **Giai đoạn Hậu kiểm & Hoàn thiện Sản phẩm (`T32–T41`, `DONE`)**: Khắc phục bảo mật/phiên (`T32`), validation ngày & upload `sharp` (`T33`), hoàn thiện Admin CRUD/gallery/pagination (`T34–T35`), Modal `<dialog>`/WCAG 2.1 AA (`T36`), Playwright E2E tái lập (`T37`), DB integrity & `pg_dump/pg_restore` (`T38`), load test & deploy config (`T39`), đồng bộ tài liệu (`T40`) và Independent Final Audit (`T41`).
- **Giai đoạn Đóng Kiểm toán Độc lập & Phát hành Production (`T43–T48`, `DONE`)**: Khắc phục toàn bộ 2 Medium + 4 Low (`T43`), gia cố CSRF hằng thời gian + login rate limit IP/email + khớp chặt định dạng `sharp` (`T44`), hoàn thiện Admin SRS UI/API Màu sắc/Kích cỡ/Danh mục cha/Voucher pagination (`T45`), mở rộng `127/127` kiểm thử tự động (`85` Backend + `20` Frontend + `22` Playwright E2E — `T46`), áp dụng `011_product_image_primary` trên Supabase & phát hành live lên Vercel **`https://lucid-fashion-boutique.vercel.app`** kèm xác minh trực tuyến chỉ đọc (`T47`) và đồng bộ toàn bộ tài liệu (`T48`).
- **Giai đoạn Khắc phục Kiểm toán Cuối cùng, Gia cố Bảo mật & Phát hành `v1.0.0` → `v1.0.1` (`2026-12-06`, `DONE` — Feature Freeze)**: Khắc phục toàn bộ `45 / 45` lỗi (`C-01..C-03`, `H-01..H-18`, `M-01..M-16`, `L-01..L-08`, gồm xác minh chứng chỉ CA TLS Supabase `DB_SSL_REJECT_UNAUTHORIZED=true` + `DB_SSL_CA_BASE64` và `SAVEPOINT` bounded retry chống trùng mã chứng từ ở `v1.0.1`), migrations `013_audit_remediation.sql` & `014_audit_final_hardening.sql` trên local + Supabase (`0` security lints), thiết lập vĩnh viễn lớp bảo vệ secret Git, bổ sung `Content-Security-Policy` & `Permissions-Policy` trong `vercel.json`, đạt **`112/112` Backend + `22/22` Frontend + `29/29` Chromium + `7/7` Firefox + `7/7` WebKit E2E + `10/10` 6-Actor UAT**, lưu trữ riêng tài liệu điều phối nội bộ và chốt bản phát hành **`v1.0.1`**.
- **Giai đoạn Nâng cấp Trọng tâm CSDL & Phát hành Chính thức `v1.1.0` (Clean Rebuild từ `3f64baf` — `2026-12-14`, `RELEASED`)**:
  - Khởi động lại sạch trên nhánh `feature/v1.1.0-clean-rebuild` từ chính xác commit nền `3f64baf` (`v1.0.1`), bảo toàn 100% chức năng cũ, TLS CA verification (`DB_SSL_REJECT_UNAUTHORIZED=true`), `SAVEPOINT` doc-code retry và hệ thống bảo mật Git.
  - Bổ sung 11 migrations tiến (`020–030`): **Membership 4 hạng** (`Thành viên` / `Bạc` / `Vàng` / `Kim cương`) tính chi tiêu COD ròng tự động bằng `fn_membership_spending`; **Strict Cart Limit** (`30/40/50/60` sản phẩm/SKU) chặn tức thì mọi thao tác thêm/tăng vượt ngưỡng ngay từ lúc thêm vào giỏ (PostgreSQL trigger `030` + khóa đồng thời + UI guard); **Order Value Limit** (`30/40/50/70` triệu VND, gồm cả đơn thay thế và chặn `UPDATE` trực tiếp); **Tối đa 5 đơn `PENDING`** mỗi khách hàng (`FOR UPDATE` + `Idempotency-Key`); **Bảng `flash_sales` độc lập** (`028`, giảm giá % & số lượng áp dụng theo sản phẩm, cộng dồn cùng Voucher khi thanh toán và hoàn trả hạn mức tự động trong `sp_cancel_order`); **Bảng `hero_banners`** (`029`, tối đa `10` ảnh bìa trang chủ bắt buộc định dạng ngang `width > height` ở cả upload `sharp` và DB `CHECK`); **Băng chuyền `Gợi ý cho bạn`** (`027`/`030`, tối đa `15` sản phẩm do Admin/Promotion Staff tuyển chọn, nút `< >` & tự trượt mỗi `5s`); **Cloudflare R2** (`lucid01`, public URL `r2.dev` theo xác nhận đồ án) kèm outbox bù trừ `storage_cleanup_jobs`; **2 view báo cáo mới** (`vw_membership_tier_summary`, `vw_pending_orders_summary`) và thu hồi triệt để quyền `anon`/`authenticated` (`026`).
  - **Đồng bộ Production Supabase + Cloudflare R2 + Vercel**: Reset sạch dữ liệu nghiệp vụ cũ và `2.696` object R2 cũ (kèm backup `supabase-pre-cutover.pg-dump` ngoài repo), giữ đúng **8 tài khoản chuẩn 5 vai trò**, nạp **37 danh mục**, **49 thương hiệu**, **40 nhà cung cấp**, **82 sản phẩm thật kiểm định trực quan từ Google Drive** (**420 SKU**, **98 ảnh WebP R2**, **3 ảnh bìa ngang `1920×1080` WebP R2**, **15 Gợi ý cho bạn**, **5 Flash Sale**, **2 Voucher + Free Shipping**, **12 phiếu nhập kho**, **420 stock movements**). Đạt **`155/155` Backend Vitest**, **`22/22` Frontend Vitest**, **`0` Supabase Security Advisor lints**, **`0` secrets**, và phát hành live tại **`https://lucid-fashion-boutique.vercel.app`** (`v1.1.0`).
- **Giai đoạn Ổn định, Đồng bộ CSDL & Chuẩn bị `v1.1.3` (`2026-12-18`, nhánh `fix/v1.1.3-stability`)**:
  - Khắc phục toàn bộ `9/9` lỗi kỹ thuật từ đợt kiểm toán `2026-12-15` (`LUCID-04..LUCID-12`), đồng bộ trạng thái 3 yêu cầu chủ dự án (`LUCID-01: REMOVED REQUIREMENT`, `LUCID-02: OWNER MANAGED`, `LUCID-03: ACCEPTED CHANGE` — xem `docs/DECISIONS.md` `DEC-37..DEC-41`).
  - Migration `035_reconcile_schema_drift_and_rls.sql` hợp nhất 3 hàm/trigger bất biến định danh tài chính (`FINANCIAL_IDENTITY_IMMUTABLE` → HTTP `409`), bật RLS `49/49` bảng và đồng nhất `88` policy chuẩn (`+3` `lucid_vercel_*_all` có điều kiện trên Supabase); `setupRoles.js` bọc trọn role DDL + `GRANT CONNECT` + grants SQL trong 1 transaction với cluster advisory lock `(8411, 1)` & `(8411, 2)`.
  - Tối ưu tách chunk Vite 8 / Rolldown (lazy-load biểu đồ Recharts `ProfitBarChart` và các route phụ Storefront, `0` cảnh báo bundle), gia cố khôi phục focus Modal/Drawer đa trình duyệt (bao gồm WebKit) & `touch-action: none` cho bộ crop banner thương hiệu, tách lifecycle `pg.Pool` cho E2E, và đồng bộ toàn bộ tài liệu CSDL (`49` bảng, `30` migrations) cùng `docs/openapi.yaml` (`1.1.3`).
- **Theo dõi tiến độ chi tiết**: Xem [docs/TASKS.md](docs/TASKS.md), [docs/PROGRESS.md](docs/PROGRESS.md), [docs/REMEDIATION.md](docs/REMEDIATION.md), [docs/TEST_REPORT.md](docs/TEST_REPORT.md), [docs/FINAL_REPORT.md](docs/FINAL_REPORT.md) và [docs/GIT_SECURITY.md](docs/GIT_SECURITY.md).
- **Quy tắc vận hành**: Không tự ý thay đổi phạm vi/stack, không lưu secret vào Git, mỗi task hoàn thành đều cần bằng chứng kiểm thử thực tế.
- **Khai báo sử dụng công cụ AI (Minh bạch học thuật)**: Trong quá trình phát triển, kiểm thử, rà soát bảo mật và biên soạn tài liệu kỹ thuật, dự án có sử dụng trợ lý lập trình AI hỗ trợ theo định hướng, kiểm duyệt và quyết định nghiệp vụ của chủ dự án. Các tài liệu điều phối nội bộ không cần công khai đã được lưu trữ ngoài repository (không viết lại lịch sử Git).

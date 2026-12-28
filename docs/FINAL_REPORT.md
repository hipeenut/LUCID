# LUCID — Báo cáo Nghiệm thu Tổng thể & Lịch sử Phát hành (`v1.0.0` → `v1.2.0`)

- **Dự án**: Website Thương mại Điện tử Thời trang Nam/Nữ Đa Thương Hiệu **LUCID** (Storefront + Admin Backoffice)
- **Phiên bản phát hành chính thức hiện tại**: **`v1.2.0`** (`2026-12-21`, nhánh `main`, commit `0c88681`, tag `v1.2.0`)
- **Lịch sử các mốc hoàn thành**: Nền tảng & Hậu kiểm **`T00–T48`** → Kiểm toán & Bảo mật **`v1.0.0` / `v1.0.1`** (`2026-12-06`) → Mở rộng trọng tâm CSDL & Cloudflare R2 **`v1.1.0`** (`2026-12-14`) → Ổn định & Đồng bộ RLS **`v1.1.1`–`v1.1.3`** (`2026-12-18`) → Vòng đời dữ liệu, Thùng rác, Selective Checkout & Danh mục 641 sản phẩm **`v1.2.0`** (`2026-12-21`). Xem hành trình chi tiết tại [PROJECT_HISTORY.md](PROJECT_HISTORY.md).
- **URL Production HTTPS**: **`https://lucid-fashion-boutique.vercel.app`** (Vercel Full-Stack `sin1`, Deploy `dpl_DhNezzD7ehSzQYvdzkATCmLcx5UZ` · `DB_SSL_REJECT_UNAUTHORIZED=true` + `Supabase Root 2021 CA` · Cloudflare R2 `lucid01` · Supabase PostgreSQL 17.12 `pedlnlxjntiyilhfaium` đã áp dụng đủ `34` migrations `001–014`, `020–039`, `51/51` bảng bật RLS, `0` lỗi bảo mật).
- **Chế độ triển khai**: Giữ nguyên kiến trúc cốt lõi (1 cửa hàng, 1 kho, COD, phí ship `30.000 ₫`, 5 vai trò RBAC, PostgreSQL + `pg` SQL tham số hóa trực tiếp không ORM).
- **Kết luận chất lượng bàn giao `v1.2.0`**: **`GO — ĐÃ PHÁT HÀNH CHÍNH THỨC LÊN PRODUCTION`** (**`362 / 362`** test tự động PASS trên cùng mã nguồn phát hành: `196` Backend + `25` Frontend + `47×3` Playwright Chromium/Firefox/WebKit; `16/16` bất biến PostgreSQL = `0` vi phạm; `51/51` RLS; `0` lỗi ESLint/build/secret; `17/17` màn hình live production PASS; `0` Vercel runtime errors).

---

## 1. Đối chiếu Toàn diện Phạm vi SRS & Kết quả Xác minh

| Hạng mục | Yêu cầu SRS / Kiểm toán | Trạng thái | Bằng chứng thực tế |
| --- | --- | :---: | --- |
| **Stack & Kiến trúc** | React + Vite + Tailwind + React Router; Node + Express (JS); PostgreSQL + `pg` (không ORM) | `VERIFIED` | React 19.3 + Vite 8.4 + Tailwind v4 + React Router 7; Express 5.3 + `pg 8.23` + Zod 4 + `decimal.js` + `sharp`; PostgreSQL `16.16` local / `17.12` Supabase. |
| **Cơ sở dữ liệu (`001–014`)** | 36 bảng SRS + bảng mở rộng minh bạch, chuẩn 3NF, 3 DB roles least-privilege, toàn vẹn kho/tài chính | `VERIFIED` | **39 bảng** (`38` nghiệp vụ + `schema_migrations`), **10 views** (`10/10` `security_invoker = true`), **22 functions** (`search_path = public, pg_temp`), **9 procedures** (gồm `sp_reconcile_failed_delivery`), **31 triggers** (gồm 6 trigger bất biến chứng từ kho `OLD` + `NEW`), **108 indexes**, **259 constraints**, **14 migrations**. **`13/13` role security checks PASS**; **0 vi phạm** trên **16 bất biến**; `pg_dump -Fc` → `pg_restore` khớp **0 sai khác / 39 bảng**; Supabase `013a..013e` + `014` Security Advisors = **`0` lints**. |
| **Xác thực, Phiên & Bảo mật (`T32–T33`, `T43–T44`, `v1.0.0`)** | Khôi phục phiên mượt, bcrypt >72B UTF-8, CSRF constant-time, rate limit, CSP/Permissions-Policy, Git secret protection | `VERIFIED` | Single-flight `restoreSession()` + tự đăng xuất khi nhận `401`/`403 ACCOUNT_LOCKED`; bỏ lộ `accessToken` khỏi `AuthContext`; `lucid-sha256-bcrypt-v1:` (`DEC-26`); CSRF `crypto.timingSafeEqual`; `loginAccountLimiter` + `refreshLimiter` + `changePasswordLimiter`; chặn HTTP Parameter Pollution; chặn khóa/hạ quyền Admin cuối cùng an toàn concurrency (`pg_advisory_xact_lock`); `vercel.json` bật `Content-Security-Policy` & `Permissions-Policy`; lớp bảo vệ secret Git vĩnh viễn (`.githooks/`, `.gitleaks.toml`, `scripts/secret-scan.mjs`, `.github/workflows/secret-scan.yml`). |
| **8 Phân hệ & 53 BR (`FR-01..08`)** | Catalog 121 SP / 765 SKU / 16 thương hiệu, Kho & MAC, 5 loại KM + Ví Voucher, COD, Đổi trả 7 ngày, Review, 7 Báo cáo, Admin SRS UI đầy đủ | `VERIFIED` | **112/112** Backend tests (`lucid_test`) + **22/22** Frontend tests + **29/29** Chromium E2E + **7/7** Firefox + **7/7** WebKit + **10/10** 6-Actor UAT bao phủ `TC-01..22`, hoàn tiền lũy kế, khấu trừ quà `BUY_X_GET_Y`, hoàn tiền chuỗi đơn thay thế, đối soát giao thất bại tách `restockQty`/`damagedQty`, thứ tự khóa chuẩn chống deadlock, `sort=name_asc`, xác minh CA TLS Supabase (`M-04`), SAVEPOINT bounded doc-code retry (`L-02`) và RBAC 5 vai trò. |
| **UI/UX, Responsive & Accessibility (`T36`, `T43`, `v1.0.0`)** | Luxury & Minimalism (`0` tài sản Gucci), `375/768/1024/1440px`, Modal/Drawer focus trap, Top-Layer Toast, WCAG 2.1 AA | `VERIFIED` | `Modal` native `<dialog>.showModal()` có vòng lặp `Tab`/`Shift+Tab` tuần hoàn; `ToastContext` dùng Browser Top Layer `popover="manual"` luôn nổi trên modal; `Drawer` mobile bẫy focus; loại bỏ 100% `<Link><Button>` (`ButtonLink`); đầy đủ `aria-label` mobile; `0` tràn ngang 4 breakpoint; `0` vi phạm `axe-core` WCAG 2.0/2.1 A/AA. |
| **Hiệu năng & Hợp đồng API (`T39`, `T40`, `T48`, `v1.0.0`)** | API `< 2s`, `EXPLAIN ANALYZE`, OpenAPI 3.0.3 khớp 100% mã nguồn | `VERIFIED` | Load test 8 kịch bản (`818` reqs, `0.00%` 5xx, P95 **`20.60–108.95ms`**, `EXPLAIN ANALYZE` `0.049–0.429ms` — [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md)); bổ sung thêm 8 chỉ mục FK nóng ở `013`; OpenAPI 3.0.3 `SwaggerParser.validate` `OK` (**97 paths / 122 ops** = `121` `/api/v1` Express routes + `GET /uploads/:filename`). |
| **Triển khai Online & Kiểm chứng Production (`T47`, `v1.0.0`)** | Migration production, Vercel Full-Stack, runtime stability, kiểm chứng live chỉ đọc | `VERIFIED` | Supabase `pedlnlxjntiyilhfaium` đã áp dụng `013a..013e` (`0` security lints, `0` giao dịch lịch sử bị ảnh hưởng); GitHub `main` kích hoạt GitHub Actions `Secret Scanning & Git Security` (`success`); live production tại `https://lucid-fashion-boutique.vercel.app` luôn kiểm chứng chỉ đọc, `0` ghi dữ liệu test vào production. |

---

## 2. Tổng hợp Các Giai đoạn Khắc phục & Hoàn thiện (`T32–T48`)

1. **Hậu kiểm nền `T32–T41` (từ baseline `f962ae0` → `349bc64`)**:
   - Khắc phục 5 lỗi bảo mật/validation nền (`restoreSession` single-flight, `lucid-sha256-bcrypt-v1:`, CSRF + rate limit `/auth/refresh`, validation ngày lịch dương, decode ảnh `sharp`).
   - Hoàn thiện Admin CRUD sửa đầy đủ, gallery transactional (`011_product_image_primary.sql`), phân trang 6 danh sách Admin, native `<dialog>` Modal + WCAG 2.1 AA, bộ Playwright E2E tự động, diễn tập `pg_dump`/`pg_restore`, load test cục bộ, đồng bộ 100% OpenAPI & tài liệu và sửa triệt để 9 phát hiện (`H-01`, `M-01..M-03`, `L-01..L-05`) từ Independent Audit `T41`.
2. **Đóng kiểm toán độc lập `349bc64` & Phát hành Production (`T43–T48`)**:
   - Sửa triệt để **2/2 Medium** (`NEW-M01` chặn hạ trạng thái khuyến mãi về `DRAFT`; `NEW-M02` cho phép xóa trắng về `null` trên `promotions.description`, `users.phone`, `products.description`, `stock_receipts.note`) và **4/4 Low** (`NEW-L01` validate `best-sellers` `limit 1..100`; `NEW-L02` circular `Tab`/`Shift+Tab` trong `Modal`; `NEW-L03` `repoRoot` trong `scripts/e2e-server.mjs`; `NEW-L04` CSRF `crypto.timingSafeEqual`).
   - Gia cố thêm `loginAccountLimiter` (`IP + email` chuẩn hóa) trên `POST /auth/login` và khớp chặt `meta.format === expectedSharpFormat` kèm test từ chối ảnh WebP động 2 khung hình.
   - Hoàn thiện các phần giao diện Admin còn thiếu theo SRS: Modal thêm Màu sắc & Kích cỡ trên `/admin/variants`, chọn Danh mục cha (`parentId`) trên `/admin/categories`, bộ lọc trạng thái trên `/admin/promotions`, phân trang/tìm kiếm/lọc trạng thái trên `/admin/vouchers`.
   - Mở rộng kiểm thử tự động lên **127 tests PASS** (`85` Backend + `20` Frontend + `22` Playwright E2E) và phát hành trọn vẹn lên Supabase + GitHub + Vercel với xác minh trực tuyến chỉ đọc `100% PASS`.

3. **Đợt Khắc phục Kiểm toán Cuối cùng & Gia cố Bảo mật `v1.0.0` (`2026-12-06`)**:
   - Đóng hoàn toàn `C-01..C-03`, `H-01..H-18`, `M-01..M-16`, `L-01..L-08` từ báo cáo kiểm toán độc lập `FINAL_AUDIT_UAT_REPORT.md` (`DEC-28`), ban hành `database/migrations/013_audit_remediation.sql` và áp dụng lên Supabase production (`013a..013e`, `0` security advisors).
   - Thiết lập vĩnh viễn lớp bảo vệ secret Git (`.githooks/`, `.gitleaks.toml`, `scripts/secret-scan.mjs`, `.github/workflows/secret-scan.yml`, `docs/GIT_SECURITY.md`).
   - Mở rộng kiểm thử đa trình duyệt (Chromium `29/29`, Firefox `7/7`, WebKit `7/7`), bộ hồi quy Backend `112/112` (gồm `5/5` test `L-02` SAVEPOINT retry và `DB_SSL_CA` + `sslmode` stripping `M-04`), Frontend `22/22`, kiểm toán DB `db_audit.mjs` và UAT 6 tác nhân `10/10`.
4. **Bản vá Bảo mật & Độ tin cậy Cuối cùng `v1.0.1` (`2026-12-06`)**:
   - Đóng hoàn toàn `M-04`: nạp `prod-ca-2021.crt` (`Supabase Root 2021 CA`, serial `6CBC4CA1DEB63F692D0A2024C67289C2D13D54F6`) qua `DB_SSL_CA_BASE64`, loại bỏ `sslmode` xung đột trong `pg` 8.23, kiểm chứng trên Vercel Preview (`dpl_HbNtLrbk9MKv59xuBUr4Xcv6B9y5` → `/api/v1/ready` `200 OK`) rồi kích hoạt **`DB_SSL_REJECT_UNAUTHORIZED=true`** trên Production.
   - Đóng hoàn toàn `L-02`: bổ sung `insertWithDocCodeRetry` dùng PostgreSQL `SAVEPOINT` (tối đa `5` lần thử → `409 DOC_CODE_GENERATION_FAILED`) chỉ retry đúng constraint `UNIQUE` mã chứng từ trên 7 điểm `INSERT`, kèm `5/5` test hồi quy thực trên PostgreSQL (`doc_code_retry.test.js`).

---

## 3. Hạn chế Trung thực Còn Tồn Tại

Chi tiết đầy đủ nằm tại [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md):
1. **Phạm vi cố ý theo SRS**: Chỉ thanh toán COD, phí ship cố định `30.000 ₫`, hoàn tiền mô phỏng sổ sách, một kho duy nhất, không gửi email SMTP và không có luồng quên mật khẩu công khai (tài khoản hash bcrypt cũ `> 72` byte UTF-8 nếu phát sinh cần quản trị viên hỗ trợ khôi phục theo `DEC-26`).
2. **Rate limiter in-memory trên Serverless**: `authRateLimiter`, `loginAccountLimiter`, `refreshLimiter` và `changePasswordLimiter` lưu bộ đếm trong bộ nhớ tiến trình Express; trên Vercel Serverless có thể đặt lại khi cold-start hoặc tách theo instance (phù hợp quy mô đồ án; có thể nâng cấp sang Upstash Redis / Vercel Firewall WAF khi mở rộng).
3. **GitHub Native Secret Scanning & Push Protection**: GitHub Actions `Secret Scanning & Git Security` và local Git hooks đang bảo vệ tự động mọi commit/push; cài đặt native Secret Scanning & Push Protection trong GitHub Repository Settings cần tài khoản chủ sở hữu repo xác nhận trực tiếp trên giao diện GitHub.
4. **Kiểm chứng live chỉ đọc**: Mọi lượt xác minh trực tiếp trên `https://lucid-fashion-boutique.vercel.app` luôn thực hiện ở chế độ chỉ đọc để bảo toàn dữ liệu thực trên CSDL production.

---

## 4. Danh mục Tài liệu Bàn giao Đầy đủ (`docs/`)

- **Quản trị & Quy hoạch**: [PROJECT_HISTORY.md](PROJECT_HISTORY.md) · [SRS.md](SRS.md) · [PLAN.md](PLAN.md) · [TASKS.md](TASKS.md) · [PROGRESS.md](PROGRESS.md) · [DECISIONS.md](DECISIONS.md) · [RISKS.md](RISKS.md) · [REMEDIATION.md](REMEDIATION.md) · [traceability.md](traceability.md) · [BLOCKERS.md](BLOCKERS.md)
- **Phân tích & Thiết kế**: [use-cases.md](use-cases.md) · [ACCESS_MATRIX.md](ACCESS_MATRIX.md) · [dfd.md](dfd.md) · [state-machines.md](state-machines.md) · [UI_SPEC.md](UI_SPEC.md) · [ERD.md](ERD.md) · [DATA_DICTIONARY.md](DATA_DICTIONARY.md) · [NORMALIZATION.md](NORMALIZATION.md) · [openapi.yaml](openapi.yaml)
- **Kiểm thử, Hiệu năng, Bảo mật & Vận hành**: [BACKEND_QA.md](BACKEND_QA.md) · [E2E_REPORT.md](E2E_REPORT.md) · [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md) · [SECURITY.md](SECURITY.md) · [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) · [TEST_REPORT.md](TEST_REPORT.md) · [DEPLOYMENT.md](DEPLOYMENT.md) · [DEMO_SCRIPT.md](DEMO_SCRIPT.md) · [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) · [FINAL_REPORT.md](FINAL_REPORT.md)


---

## 5. Báo cáo Kiểm toán, Nghiệm thu & Phát hành Chính thức `v1.1.0` (`2026-12-14` — `RELEASED`)

- **Nhánh & Phát hành**: `feature/v1.1.0-clean-rebuild` → hợp nhất vào `main` & gắn tag **`v1.1.0`** (Clean Rebuild từ chính xác `v1.0.1` / `3f64baf`, giữ nguyên toàn bộ 45 bản sửa lỗi `v1.0.1`, TLS CA `DB_SSL_REJECT_UNAUTHORIZED=true`, `SAVEPOINT` doc-code retry và hệ thống bảo mật Git).
- **Quy mô CSDL PostgreSQL 17.12 trên Supabase Production (`pedlnlxjntiyilhfaium`, Migrations `001–014`, `020–030`)**:
  - **49 bảng**, **12 views** (`12/12` `security_invoker = true`), **43 functions** (`search_path = public, pg_temp`), **9 procedures**, **47 triggers**, **139 indexes**, **340 constraints**, **25 migrations**, **`0` Supabase Security Advisor lints**, **`0` quyền `anon`/`authenticated`**.
  - **Các năng lực v1.1.0 bổ sung hoàn chỉnh (`020–030`)**:
    1. **Membership 4 hạng** (`0 / 10M / 30M / 70M`) tự động tính chi tiêu COD ròng (`020`).
    2. **Strict Immediate Cart Limit** (`30 / 40 / 50 / 60` tổng số lượng & SKU) chặn ngay từ lúc thêm vào giỏ ở cả PostgreSQL trigger (`021` + `030`), Backend API và Frontend UI.
    3. **Order Value Limit** (`30 / 40 / 50 / 70` triệu VND) & **Tối đa 5 đơn `PENDING`** (`022`–`023`) khóa đồng thời an toàn.
    4. **Bảng `flash_sales` độc lập (`028`)**: Giảm giá `%` và giới hạn số lượng theo từng sản phẩm, **cho phép áp dụng cộng dồn với Voucher khi thanh toán**, tự động khóa hàng & hoàn lại `quantity_used` khi hủy đơn trong `sp_cancel_order`.
    5. **Ảnh bìa đầu trang `hero_banners` (`029`)**: Admin quản lý tối đa `10` ảnh bìa, bắt buộc ảnh định dạng ngang (`width > height`) ở cả `sharp` Backend & `CHECK (width > height)` PostgreSQL.
    6. **Băng chuyền `Gợi ý cho bạn` (`027` + `030`)**: Tối đa `15` sản phẩm do **Admin hoặc Nhân viên Khuyến mãi** quản lý, có nút `< >` hai bên và tự trượt 1 sản phẩm mỗi `5s`.
- **Đồng bộ Production Supabase + Cloudflare R2 (`lucid01`, `r2.dev`) + Vercel**:
  - Đã tạo backup trước cutover (`supabase-pre-cutover.pg-dump` lưu ngoài repo), reset sạch dữ liệu nghiệp vụ cũ & xóa `2.696` object R2 cũ.
  - Giữ đúng **8 tài khoản chuẩn 5 vai trò** (thông tin đăng nhập lưu riêng ngoài repository theo yêu cầu bảo mật).
  - Nạp danh mục & sản phẩm thực tế do chủ dự án chỉ định từ Google Drive: **37 danh mục**, **49 thương hiệu**, **40 nhà cung cấp**, **82 sản phẩm thật đã kiểm định trực quan theo đúng thương hiệu**, **420 biến thể SKU**, **98 ảnh sản phẩm WebP R2**, **3 ảnh bìa ngang `1920×1080` WebP R2**, **15 sản phẩm Gợi ý cho bạn**, **5 Flash Sale**, **2 Voucher (`LUCID10`, `LUCID200K`) + Free Shipping**, **12 phiếu nhập kho**, **420 stock movements**, **`0` vi phạm tồn kho**.
  - Chuyển biến môi trường Vercel `STORAGE_DRIVER=r2` (sử dụng public URL `r2.dev` theo xác nhận chủ dự án cho đồ án).
- **Kết quả Kiểm thử Tự động (Sau hoàn thiện `027–030`)**:
  - `npm run lint`: **PASS** (`0` lỗi) · `vite build`: **PASS** (`2,843` modules) · OpenAPI `1.1.0` (`113` paths): **PASS**
  - Backend Vitest (`21/21` files, PostgreSQL thật): **`155/155` PASS**
  - Frontend Vitest (`5/5` files): **`22/22` PASS**
  - Secret scan (`202` files + Gitleaks): **`0` secrets** · Supabase Security Advisors: **`0` lints**.
- **Cổng nghiệm thu cuối cùng `v1.1.0`**: **`GO — ĐÃ PHÁT HÀNH CHÍNH THỨC LÊN PRODUCTION`** (`https://lucid-fashion-boutique.vercel.app`).

---

## 6. Báo cáo Giai đoạn Ổn định `v1.1.1`–`v1.1.3` & Phát hành Chính thức `v1.2.0` (`2026-12-14 – 2026-12-21`)

### 6.1. Giai đoạn `v1.1.1` → `v1.1.3` (`2026-12-14 – 12-18`, tag `v1.1.3` @ `1cf686d`)
- **Nâng cấp UX & Hiển thị (`031–034`)**: Cưỡng chế giới hạn giá trị giỏ tức thời (`031`), bộ crop banner thương hiệu & hero `16:9` bảo toàn ảnh gốc (`032–033`), danh bạ thương hiệu Maison A–Z, tối ưu WebP phía client chống Vercel `413` và giảm CLS `/brands` xuống `0.00305`.
- **Đồng bộ CSDL & Ổn định Đa trình duyệt (`035`)**: Hợp nhất 3 trigger bất biến định danh tài chính (`FINANCIAL_IDENTITY_IMMUTABLE` → HTTP `409`), bật RLS `49/49` bảng & đồng nhất `88` policy chuẩn, bọc nguyên tử `setupRoles.js` với cluster advisory lock `(8411, 1)/(8411, 2)`, tối ưu bundle Vite 8 (`AdminDashboardAndReportsPages` giảm `-93,4%`), sửa focus restore Modal/Drawer trên WebKit/Firefox/Chromium và đạt **`326/326` PASS** (`173` BE + `24` FE + `43×3` E2E).

### 6.2. Phát hành Chính thức `v1.2.0` (`2026-12-20 – 12-21`, commit `0c88681`, tag `v1.2.0`)
- **Kiến trúc & Schema (`036–039`)**: Nâng quy mô CSDL production lên **51 bảng** (`51/51` bật RLS), **34 migrations (`001–014`, `020–039`)**, **12 views**, **58 functions**, **9 procedures**, **72 triggers**, **149 indexes**, **355 constraints**:
  1. **Selective Checkout nghiêm ngặt (`036`)**: Bỏ giới hạn giỏ hàng theo hạng, áp trần tiền hàng trước khuyến mãi `30/40/50/70` triệu đồng/đơn (tối đa `5` đơn `PENDING`), bắt buộc `selectedCartItemIds` ở cả `POST /checkout/preview` và `POST /orders` (chặn `400`/`409`, không tự checkout toàn giỏ).
  2. **Thùng rác & Khôi phục tập trung (`037`, `039`)**: Lưu trữ mặc định 11 nhóm dữ liệu danh mục vào `recycle_bin` (bật RLS) kèm `data_lifecycle_audit`, khôi phục đúng thứ tự phụ thuộc và xóa vĩnh viễn có xác nhận (chặn khi còn lịch sử đơn hàng/thanh toán/tồn kho).
  3. **Bảo toàn Lịch sử Mua hàng & R2 (`039`)**: Chụp `brand_name_snapshot` và `image_url_snapshot` trên `order_items`, bảo vệ ảnh lịch sử khỏi tiến trình dọn R2 và vô hiệu hóa mua lại mặt hàng ngừng bán trong khi giữ nguyên xử lý giao hàng/COD cho đơn đang vận chuyển.
  4. **Chi tiết Phiếu kho & Xóa nháp (`038`)**: Lưu snapshot giá vốn trước/sau nhập kho, trang chi tiết phiếu nhập/xuất/kiểm kê thống nhất kèm lịch sử `stock_movements` và xóa nháp an toàn.
- **Mở rộng Dữ liệu Thực tế & Tối ưu Hiệu năng/UI (`20c8894`)**:
  - Nạp mới `586` ảnh WebP duy nhất lên Cloudflare R2 (`lucid01`), nâng quy mô production lên **`641` sản phẩm, `2.342` SKU, `684` ảnh WebP R2, `68` thương hiệu, `47` danh mục** cùng phiếu nhập kho `PN-20261221-DRIVE01` (`1.922` dòng / `37.885` sản vị).
  - Tối ưu `listPublicProducts` dùng `COUNT(*) OVER()` + `LATERAL` + `CDN-Cache-Control`, giảm độ trễ từ **`205,3 ms` → `8,9 ms`** (**23×**) trên bản sao 641 SP và **`49,6 ms`** trên production; khắc phục cắt trục Y `ProfitBarChart`, lỗi ngắt chữ nút `XÓA`/`SỬA` và ngắt dòng số tiền/SKU trên phiếu kho `1.922` dòng.
- **Kết quả Nghiệm thu Cuối `v1.2.0`**:
  - **Tự động trên mã nguồn cố định**: **`362 / 362` PASS** (`196` Backend + `25` Frontend + `47×3` Playwright Chromium/Firefox/WebKit), `0` lỗi ESLint/build/secret.
  - **Production Supabase & Vercel**: `16/16` bất biến PostgreSQL = `0` vi phạm, `51/51` RLS, `0` lỗi bảo mật Error/Warn; Vercel `dpl_DhNezzD7ehSzQYvdzkATCmLcx5UZ` **`READY`** (`0` runtime errors); kiểm chứng chỉ-đọc `17/17` màn hình live ở `1440px` & `375px` đạt `0` lỗi console, `0` ảnh vỡ, `0 px` tràn ngang.

---

## 7. Phát hành Chính thức `v1.3.0` — Gia cố Bảo mật, Tối ưu PostgreSQL 17 & Core Web Vitals (`2026-12-27`, commit `5b3c504`, tag `v1.3.0`)

- **Kiến trúc & Schema (`040–041`)**: Nâng quy mô CSDL Production lên **52 bảng** (`490` cột, `347` `NOT NULL`, **`52/52` bảng bật RLS**: `91` policy chuẩn local / `96` policy Supabase), **36 migrations (`001–014`, `020–041`)**, **12 views** (`security_invoker = true`), **68 functions**, **9 procedures**, **79 triggers**, **207 indexes** (`0` unindexed FK), **355 constraints** (`52 PK / 101 FK / 36 UNIQUE / 166 CHECK`), **39 sequences**:
  1. **Cascade Permanent Delete bảo toàn 100% lịch sử (`040`)**: Bổ sung `17` cột snapshot trên chứng từ kho, `stock_movements`, `promotion_usages`, `return_items` kèm `6` `BEFORE INSERT` triggers và chuyển `12` khóa ngoại lịch sử sang `ON DELETE SET NULL`.
  2. **Refresh Token Rotation & Khóa chặt `SECURITY DEFINER` (`041`)**: Thêm `#52 refresh_sessions` (RLS, 4 indexes) phát hiện replay (`401 TOKEN_REVOKED`) & đăng xuất từng thiết bị; thu hồi `EXECUTE` các hàm purge nội bộ khỏi `PUBLIC`/`lucid_app`/`lucid_vercel`/`lucid_report_reader`; `0` errors / `0` warnings trên `Supabase Security Advisor`.
  3. **Tối ưu truy vấn & Edge Caching (`041`)**: Thêm **43 FK indexes** (`43 → 0` unindexed FK), **4 partial covering `INCLUDE` indexes**, `fn_vi_search_norm` + `extensions.pg_trgm` + **5 GIN trigram indexes** (`1,467 ms`), tối ưu `vw_monthly_profit` (`29,63 ms`, 4 `Index Only Scan`); thêm `/products/featured`, `/products/variants/search` (`CDN-Cache-Control`, `X-Vercel-Cache: HIT`) và Vercel Schedule `r2-storage-cleanup`.
  4. **Core Web Vitals, UX/A11y & CI/CD**: Giảm CLS Production xuống **`0.0006`** (từ `0.1177`), triệt tiêu ForcedReflow (`0 ms`), đạt Lighthouse Desktop & Mobile **A11y `100` / BP `100` / SEO `100`**, chuẩn hóa OpenAPI `1.3.0` và pipeline `.github/workflows/ci.yml`.
- **Kết quả Nghiệm thu `v1.3.0`**:
  - **Tự động**: `208×2` Backend Vitest PASS + `30` Frontend Vitest PASS + `47` Playwright Chromium E2E PASS + `0` ESLint/Prettier/OpenAPI/audit/secret-scan errors (`283` files + Gitleaks = `0` secrets).
  - **Live Production (`dpl_6auux8qV1E7kJ74i3oxSTLuGuuw4`)**: `READY` trong `21,9s` (`sin1`), `0` Vercel runtime errors, `0` lỗi Console, `31/31` requests `200/304`.

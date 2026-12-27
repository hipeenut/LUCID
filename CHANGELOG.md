# Changelog

Mọi thay đổi đáng chú ý của dự án **LUCID** được ghi nhận theo chuẩn [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) và [Semantic Versioning](https://semver.org/).

## [1.3.0] — 2026-12-27 (tag `v1.3.0`)

### Added

- **Migration `041_v130_security_indexes_perf.sql`** (52 bảng, 36 migrations `001–041`, 52/52 RLS):
  - Bảng `public.refresh_sessions` bật RLS hỗ trợ **Refresh Token Rotation**, phát hiện tái sử dụng theo `family_id` (`401 REFRESH_TOKEN_REUSED` thu hồi toàn bộ chuỗi) và đăng xuất từng thiết bị phía máy chủ (bên cạnh `allDevices: true`).
  - Bổ sung chỉ mục B-tree bao phủ toàn bộ **43 khóa ngoại chưa có index** (khắc phục hoàn toàn cảnh báo Supabase Performance Advisor) + **4 partial covering indexes** (`INCLUDE`) cho các view báo cáo doanh thu/lợi nhuận/hoàn tiền.
  - Bổ sung hàm `IMMUTABLE` `public.fn_vi_search_norm(text)` + kích hoạt `pg_trgm` (tách biệt trong schema `extensions`) và **5 chỉ mục GIN trigram** cho tìm kiếm tên sản phẩm, thương hiệu tiếng Việt không dấu, SKU, mã đơn hàng và email.
- **Vercel Schedule tự động dọn ảnh R2 (`r2-storage-cleanup`)**: Hàm private `api/storage-cleanup.mjs` chạy theo lịch `0 * * * *` (`Asia/Ho_Chi_Minh`) qua `@vercel/schedules` xử lý hàng đợi `storage_cleanup_jobs`.
- **API Công khai tối ưu hiệu năng**: `GET /api/v1/products/featured?limit=12` (cân bằng theo danh mục qua SQL `ROW_NUMBER()`, thay thế truy vấn `limit=100` trên trang chủ) và `GET /api/v1/products/variants/search` (loại bỏ N+1 20 request khi khách tìm SKU đổi hàng).
- **CI/CD GitHub Actions (`.github/workflows/ci.yml`)**: Tự động chạy ESLint, Prettier `format:check`, xác thực schema OpenAPI 3.0.3 (`SwaggerParser.validate`), secret scan, Vite build, Frontend Vitest và Backend Vitest trên PostgreSQL 16.
- **SEO & Agentic Browsing**: Bổ sung `frontend/public/sitemap.xml`, `frontend/public/llms.txt` và redirect tương thích `/flash-sales` → `/flash-sale`.
- **Kiểm thử tự động mở rộng**: `backend/tests/v130_audit_hardening.test.js` (10 tests) và `frontend/tests/constants.test.js` (4 tests) + mở rộng `setup_roles_resilience.test.js` & `vercel.test.js`.

### Changed

- **Tối ưu truy vấn & thủ tục PostgreSQL**:
  - Viết lại `vw_monthly_profit` với CTE `MATERIALIZED` một lượt quét `orders`/`payments` (giảm 3× số lượt quét bảng, giữ nguyên `security_invoker = true` và làm tròn VND).
  - Chuyển `fn_update_membership_policy` sang cập nhật tập hợp (set-based CTE thay vòng lặp từng khách hàng).
  - Thu hẹp phạm vi `pg_advisory_xact_lock(120037)` khỏi thao tác ảnh, banner, gợi ý và kiểm duyệt đánh giá để tránh tranh chấp khóa với giỏ hàng.
- **Tối ưu hiệu năng & trải nghiệm Frontend**:
  - Trang chủ `HomePage.jsx` gọi `/products/featured?limit=12` và giữ khung skeleton khớp bố cục cho Danh mục & Brand Banner, triệt tiêu CLS (`0.12 → < 0.01`); sửa key copy ảnh bìa tránh nhấp nháy văn bản mỗi 6 giây; chuyển sang `matchMedia` và `loading="lazy"`.
  - Loại bỏ `getBoundingClientRect()` đồng bộ trong `Motion.jsx` (giảm ForcedReflow về `0 ms`); chuyển `.lux-shimmer` sang GPU `transform: translate3d` thay `background-position`.
  - `React.memo(ProductCard)`, ổn định `toggleWishlist` qua ref và khử trùng sự kiện `focus`/`visibilitychange` (cooldown 2s) trong `CartContext`/`CheckoutPage`; chạy song song `loadPreview` trong bootstrap Checkout.
  - Bổ sung `<Suspense>` bên trong `StorefrontLayout`/`AdminLayout`, skip-to-content link, phím `Escape`/outside-click cho thanh tìm kiếm header, `aria-pressed`/nhãn hết hàng trên trang chi tiết, giải thích rõ khi nút Thêm giỏ/Thanh toán bị vô hiệu, bản dịch tiếng Việt cho `OrderStatusDonut` & hỗ trợ `prefers-reduced-motion`, xem trước tổng hợp `purgeImpact` cho xóa hàng loạt Thùng rác, và debounce + `AbortController` cho toàn bộ ô tìm kiếm SKU/sản phẩm trong trang quản trị.
- **Tái cấu trúc & bảo trì**: Tách `backend/src/modules/catalog/lifecycle.service.js`, `merchandising.service.js`, `frontend/src/utils/constants.js`, `frontend/src/components/admin/SuggestionsManager.jsx` và `frontend/src/pages/storefront/AccountProfileAndAddresses.jsx`.
- **CDN Caching & Bảo vệ lưu lượng**: Bật `CDN-Cache-Control` (`s-maxage=30..60`, `stale-while-revalidate=60..120`) cho các endpoint catalog công khai (giữ `no-store` cho `/banners` và `/categories`), bổ sung `publicReadRateLimiter`, `writeRateLimiter` cho các mutation khách hàng, giới hạn `LIMIT` trên truy vấn danh sách và giới hạn phân trang công khai (`maxPage=1000`).

### Fixed

- **Bảo mật DB & Ứng dụng**: Thu hồi quyền `EXECUTE` trên các hàm `SECURITY DEFINER` nội bộ (`fn_purge_variant_internal`, `fn_purge_product_internal`, `fn_sku_purge_blocker`, `fn_lifecycle_sku_safe`, `fn_snapshot_*`) khỏi `PUBLIC`/`lucid_app`/`lucid_vercel`/`lucid_report_reader`; bổ sung chốt `lucid.purge_in_progress` và cố định `SET search_path = pg_catalog, public, pg_temp` cho `fn_catalog_status_retirement` và `fn_delete_lifecycle`.
- **Cô lập môi trường kiểm thử & SSL**: `env.js` ép `storage.driver = 'local'` trong `NODE_ENV=test` (ngăn rò rỉ file test lên Cloudflare R2) và chặn `DB_SSL_REJECT_UNAUTHORIZED=false` trên production nếu thiếu `DB_SSL_ALLOW_INSECURE=true`.
- **Chống Open Redirect / XSS trên liên kết**: Kiểm tra `isSafeInternalPath` ở cả Backend và Frontend cho `hero_banners.linkUrl` và `isSafeExternalUrl` cho liên kết nguồn dữ liệu sản phẩm.
- **Bảo mật Header & Netlify**: Đồng bộ `frameguard: deny` trong `helmet`, thêm `Content-Security-Policy` và `Permissions-Policy` vào `netlify.toml`.
- **Hợp đồng OpenAPI & Prettier**: Sửa lỗi cú pháp YAML flow-mapping trong `docs/openapi.yaml` (nâng lên `1.3.0`, đạt `SwaggerParser.validate`), bổ sung `.prettierignore` và đồng bộ định dạng toàn mã nguồn.
- **Ổn định test lặp lại**: Cô lập tài khoản khách thử nghiệm trong `audit_remediation_v1.test.js` tránh chạm trần 5 đơn `PENDING` khi chạy liên tiếp.

## [1.2.0] — 2026-12-21 (`0c88681`, tag `v1.2.0`)

### Added

- Migration `036`: thanh toán phần giỏ được chọn (`selectedCartItemIds`), kiểm tra tiền hàng trước khuyến mãi, loại bỏ giới hạn giỏ theo hạng.
- Migration `037`: quản lý vòng đời xóa/lưu trữ, xem trước phạm vi tác động, nhật ký `data_lifecycle_audit`, tự động hủy đơn chưa đóng gói đủ điều kiện và cảnh báo nhân viên.
- Migration `038`: ảnh chụp giá vốn nhập trước/sau, truy vấn chi tiết phiếu nhập/xuất/kiểm kê và xóa chứng từ nháp có kiểm soát.
- Migration `039`: thùng rác tập trung theo quyền (`recycle_bin` bật RLS), khôi phục theo đợt đúng thứ tự cây danh mục & 11 nhóm dữ liệu, chặn sửa bản ghi đang lưu trữ, chặn khôi phục voucher/khuyến mãi hết hạn và xóa vĩnh viễn có xác nhận (bảo toàn lịch sử giao dịch và ảnh lịch sử).
- Lưu ảnh và thương hiệu trên dòng đơn mới (`brand_name_snapshot`, `image_url_snapshot`), bảo vệ ảnh lịch sử khi dọn R2 và tự động dọn R2 sau commit khi xóa vĩnh viễn; mua lại chỉ khả dụng với mặt hàng đang bán.
- Mở rộng danh mục sản phẩm thực tế trên Supabase + Cloudflare R2 (`lucid01`) lên **641 sản phẩm, 2.342 SKU, 684 ảnh WebP R2, 68 thương hiệu, 47 danh mục** kèm phiếu nhập kho chính thức `PN-20261221-DRIVE01` (`1.922` dòng, `37.885` đơn vị).
- Giao diện lựa chọn nhiều dòng giỏ, trang Thùng rác & Khôi phục (`/admin/recycle-bin`), trang Chi tiết phiếu kho (`/admin/stock-receipts/:id`, `stock-issues/:id`, `stock-checks/:id`) với lịch sử biến động.

### Changed

- Hai API checkout (`POST /checkout/preview`, `POST /orders`) bắt buộc gửi `selectedCartItemIds` hợp lệ (không âm thầm thanh toán toàn giỏ); liên kết thiếu lựa chọn tự điều hướng về giỏ hàng.
- Giữ hạn mức đơn `30/40/50/70` triệu đồng tiền hàng trước khuyến mãi và tối đa `5` đơn `PENDING`; phí vận chuyển, voucher, Flash Sale và quà tặng không làm thay đổi điều kiện hạn mức tiền hàng.
- Tối ưu truy vấn `listPublicProducts` dùng `COUNT(*) OVER()` + `LATERAL` (giảm độ trễ từ `205,3 ms` xuống `8,9 ms` trên bản sao 641 sản phẩm) và bổ sung `CDN-Cache-Control` cho Vercel Edge CDN (`49,6 ms` trên production).
- Tối ưu giao diện Admin & Nhân viên: thanh bên thu gọn & trả focus mobile drawer, đồng nhất `.admin-toolbar`, bảng thích ứng màn hình nhỏ, giữ bộ lọc URL khi xem chi tiết, debounce tìm kiếm bằng `AbortController`, chuẩn hóa font serif tiếng Việt.

### Fixed

- Khắc phục trục Y biểu đồ `ProfitBarChart` bị cắt chữ số đầu ở mốc trăm triệu VND bằng định dạng gọn tiếng Việt (`180 tr`, `135 tr`, `90 tr`, `45 tr`, `... tỷ`).
- Khắc phục nút `XÓA` / `SỬA` trong Quản lý Sản phẩm bị ngắt giữa từ (`whitespace-nowrap`, `min-w-[940px]`).
- Khắc phục số tiền & mã SKU bị xuống dòng giữa số trên trang chi tiết phiếu kho 1.922 dòng và memoize bộ lọc bảng bằng `useMemo`.
- Phát hành chính thức lên Production: Supabase migrations `036–039` (`16/16` bất biến = `0` vi phạm, `51/51` RLS), Vercel `dpl_DhNezzD7ehSzQYvdzkATCmLcx5UZ` (`READY`, `0` runtime errors), xác minh `362/362` test tự động + `17/17` màn hình live.

## [1.1.3] — 2026-12-18

### Added
- **Migration `035_reconcile_schema_drift_and_rls.sql`** (`LUCID-07`): Hợp nhất 3 hàm & 3 trigger bất biến định danh tài chính (`fn_membership_financial_identity`, `fn_membership_payment_identity`, `fn_membership_refund_identity` và `trg_membership_{order,payment,refund}_identity`) với `SET search_path = pg_catalog, pg_temp`, bật RLS cho toàn bộ `49/49` bảng gốc và đồng nhất `88` policy chuẩn (`+3` policy có điều kiện `lucid_vercel_*_all` trên Supabase).
- **`backend/tests/setup_roles_resilience.test.js`** (`7` tests): Kiểm thử rollback nguyên tử khi lỗi giữa chừng (failure injection), chạy đồng thời cùng DB và chéo DB (`lucid_test` + `lucid_dev`), `aclexplode(datacl)`, quyền tối thiểu và `LUCID-07`.
- **`backend/tests/v113_financial_redelivery_and_r2.test.js`** (`5` tests): Kiểm thử giới hạn 3 lần giao lại & `reconcile-return` (`F18`), đổi hàng chênh lệch giá cao/thấp & hoàn tiền chia nhiều đợt (`F41`), và vòng đời outbox R2 cleanup/retry/backoff/referenced-protection/`SKIP LOCKED`.
- **`frontend/src/components/admin/ProfitBarChart.jsx`** (`LUCID-08`): Component lazy-load cho biểu đồ Recharts `BarChart` trên trang Dashboard Admin.
- **`frontend/e2e/db.js`** (`LUCID-06`): Factory `createE2ePool()` tách vòng đời `pg.Pool` độc lập theo từng file spec E2E.
- **`frontend/e2e/v113-features.spec.js`** (`4` tests): Kiểm thử `robots.txt`, `/api/v1/banners` `no-store`, CLS `< 0.1`, danh bạ Maison A–Z, header hiển thị tên đầy đủ + hạng thành viên + active nav across viewports, crop banner thương hiệu trên viewport cảm ứng (`390×844`, `hasTouch: true`, `touch-action: none`) bảo toàn ảnh gốc, và tối ưu ảnh WebP/JPEG phía client.
- `CHANGELOG.md` và `RELEASE_NOTES.md`.

### Changed
- **`backend/src/db/setupRoles.js`** (`LUCID-11`): Bọc toàn bộ `CREATE ROLE`, `ALTER ROLE`, `GRANT CONNECT ON DATABASE` và `001_db_roles_and_grants.sql` trong một transaction `BEGIN ... COMMIT` duy nhất (`SET LOCAL lock_timeout = '30s'`, `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`), tuần tự hóa bằng cluster-wide advisory lock `(8411, 1)` trên DB `postgres` + `pg_advisory_xact_lock(8411, 2)` trên DB đích và retry 3 lần cho xung đột DDL.
- **`database/permissions/001_db_roles_and_grants.sql`**: Đồng bộ khai báo RLS với migration `035`, gỡ policy trùng `lucid_app_catalog_read` và `9` policy chết, thu hồi quyền `INSERT`/`UPDATE` dư trên `schema_migrations` và 3 bảng provenance khỏi `lucid_app`/`lucid_vercel`, bổ sung `SELECT` tối thiểu trên `roles`, `user_roles`, `user_saved_vouchers` và policy `lucid_report_read` trên `users` (giới hạn cột phi nhạy cảm) cho `lucid_report_reader`.
- **`backend/src/db/catalogImportOperations.js`** (`LUCID-01`, `LUCID-02`, `LUCID-03`): Chuyển kiểm tra provenance, ngưỡng 5.000 dòng và mốc cứng 9 danh mục thành tùy chọn (chỉ báo lỗi khi dữ liệu provenance thực tế tồn tại bị sai cấu trúc hoặc lệch kế toán).
- **`frontend/vite.config.js`, `frontend/src/routes/AppRoutes.jsx`, `frontend/src/pages/admin/AdminDashboardAndReportsPages.jsx`** (`LUCID-08`): Cấu hình Rolldown `codeSplitting.groups` (`vendor-react`, `vendor-charts`, `vendor-icons`), lazy-load các route phụ Storefront và biểu đồ `ProfitBarChart` (không thay đổi `chunkSizeWarningLimit`).
- **Tài liệu CSDL & OpenAPI** (`LUCID-09`): Đồng bộ `docs/NORMALIZATION.md`, `docs/ERD.md`, `docs/DATA_DICTIONARY.md`, `database/README.md`, `docs/DECISIONS.md` (`DEC-37..DEC-41`), `docs/SRS.md`, `docs/ACCESS_MATRIX.md`, `docs/state-machines.md`, `docs/TEST_REPORT.md` (§10), `README.md` theo đúng **49 bảng gốc / 30 migrations**, nâng `docs/openapi.yaml` lên `1.1.3` (`116` paths / `148` ops).
- **Đồng bộ phiên bản**: Cập nhật `"1.1.3"` cho `package.json`, `backend/package.json`, `backend/package-lock.json`, `frontend/package.json`, `frontend/package-lock.json`, `shared/package.json`.

### Fixed
- PostgreSQL 17 thu hồi quyền `EXECUTE` mặc định của `PUBLIC` theo từng role tạo routine. Migration 035 và setupRoles kiểm tra cả định nghĩa policy, khôi phục quyền đọc voucher và thu hồi quyền ghi dư trên sổ cái và view báo cáo.
- **`LUCID-04`** (`frontend/e2e/cart-sku-limit.spec.js`): Đồng bộ kiểm thử giỏ hàng với chính sách hiện hành (tổng số lượng, số SKU phân biệt, giá trị giỏ tức thời `409 CART_VALUE_LIMIT_REACHED`, đồng bộ nhiều tab và giữ giỏ khi thu hẹp chính sách).
- **`LUCID-05`** (`frontend/e2e/product.spec.js`): Sửa locator nút lưu thương hiệu (`Lưu thương hiệu`) và bổ sung đối chiếu PostgreSQL trực tiếp cho CRUD danh mục/thương hiệu/nhà cung cấp/giá SKU.
- **`LUCID-06`** (`frontend/e2e/*.spec.js`): Chấm dứt lỗi `Cannot use a pool after calling end on the pool` bằng cách thay thế singleton `pool` bằng `createE2ePool()` riêng theo từng spec.
- **`LUCID-07`** (`backend/src/utils/errors.js`): Ánh xạ lỗi `FINANCIAL_IDENTITY_IMMUTABLE` sang HTTP `409`.
- **`LUCID-10`** (`frontend/e2e/v110-audit-uat.spec.js`): Cô lập lỗi crash tiến trình nội dung Gecko trên Playwright `1.65.2` + Firefox `159.0` bằng cách tách kiểm tra `getByRole` sang tab anh em (`context.newPage()`) trong cùng `BrowserContext` — giữ nguyên 100% assertion và rule WCAG 2.0/2.1 A/AA.
- **`LUCID-12`** (`frontend/src/components/ui/UIKit.jsx`, `frontend/src/components/admin/ReferenceManager.jsx`): Khắc phục lỗi không trả focus về nút mở Modal/Drawer sau khi nhấn `Escape` trên WebKit (`375/768/1024/1440px`) bằng `returnFocusTo`, bộ theo dõi trigger `pointerdown`/`keydown` (WeakRef), `openOverlayStack` cho modal lồng nhau và `queueMicrotask` guard.
- **`F43`** (`frontend/src/components/admin/BrandBannerCropper.jsx`): Bổ sung `touch-none` (`touch-action: none`) và bọc `try/catch` quanh `setPointerCapture` cho khung crop banner thương hiệu.
- **CLS `/brands`** (`frontend/src/pages/storefront/BrandsAndFlashSalePages.jsx`): Giữ chỗ chiều cao khung đếm và thanh lọc A–Z khi đang tải, giảm CLS từ `0.48491` xuống `0.00305`.
- **`backend/tests/returns_reviews_reports.test.js`**: Tách tài khoản khách đăng ký riêng trong `beforeAll` để tránh xung đột trần 5 đơn `PENDING` khi chạy lại trên cùng DB `lucid_test`.

## [1.1.2] — 2026-12-14 (`026aab7`)
- Hiển thị toàn bộ thương hiệu trong spotlight và thêm bộ crop banner thương hiệu không phá hủy (`032_brand_banner_crop.sql`).

## [1.1.1] — 2026-12-14 (`e9c95aa`)
- Cưỡng chế giới hạn giá trị giỏ hàng tức thời (`031_strict_cart_value_limit.sql`) và cảnh báo dừng thêm khi chạm trần số lượng/giá trị.

## [1.1.0] — 2026-12-14 (`85ef922`)
- Clean rebuild từ `v1.0.1` (`3f64baf`); bổ sung migrations `020–030` (Membership 4 hạng, Strict Cart Limit, Order Value Limit, giới hạn 5 đơn `PENDING`, `flash_sales`, `hero_banners`, `recommended_products` 15 slot, Cloudflare R2 + `storage_cleanup_jobs`, 2 view báo cáo mới, thu hồi quyền `anon`/`authenticated`).

## [1.0.1] — 2026-12-06 (`3f64baf`)
- Xác minh chứng chỉ CA TLS kết nối Supabase Supavisor (`DB_SSL_REJECT_UNAUTHORIZED=true` + `DB_SSL_CA_BASE64`) và `SAVEPOINT` bounded retry chống trùng mã chứng từ.

## [1.0.0] — 2026-12-06 (`97337e5`)
- Phát hành chính thức đầu tiên sau kiểm toán toàn diện (`013`–`014`), thiết lập `.githooks`/Gitleaks/CI secret scanning và triển khai Vercel Full-Stack + Supabase PostgreSQL 17.

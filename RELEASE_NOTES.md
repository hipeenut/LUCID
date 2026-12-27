# LUCID v1.3.0 — Security Hardening, DB Optimization & Core Web Vitals Upgrade

- **Ngày phát hành chính thức**: `2026-12-27`
- **Nhánh / Tag**: `main`, tag `v1.3.0`
- **Production URL**: `https://lucid-fashion-boutique.vercel.app` (Vercel Full-Stack + Vercel Firewall WAF + Vercel Schedules · Supabase PostgreSQL 17.12 migration `041` · Cloudflare R2 `lucid01`)

### Điểm nổi bật của bản phát hành `v1.3.0`

- **An ninh Toàn diện (P0/P1)**:
  - **Refresh Token Rotation & Reuse Detection**: Lưu phiên làm mới tại `public.refresh_sessions` (RLS enabled), tự động phát hiện và thu hồi cả chuỗi phiên khi phát hiện replay token cũ (`401 REFRESH_TOKEN_REUSED`), hỗ trợ đăng xuất từng thiết bị phía server hoặc toàn bộ thiết bị (`allDevices: true`).
  - **Khóa chặt `SECURITY DEFINER` PostgreSQL (Migration `041`)**: Thu hồi quyền thực thi trực tiếp các hàm xóa vĩnh viễn nội bộ (`fn_purge_*_internal`, `fn_sku_purge_blocker`, `fn_lifecycle_sku_safe`) khỏi `PUBLIC`/`lucid_app`/`lucid_vercel`, bổ sung chốt `lucid.purge_in_progress` và cố định `search_path` cho toàn bộ routine vòng đời.
  - **Bảo vệ Edge & Ứng dụng**: Kích hoạt Vercel Firewall WAF rate-limiting cho `/api/v1/auth`, `/api/v1/orders`, `/api/v1/products`; xác thực chặt đường dẫn nội bộ `hero_banners.linkUrl` (`isSafeInternalPath`) chống XSS/Open Redirect; cô lập `storage.driver = 'local'` trong môi trường test; chặn ghi đè tắt SSL trên production nếu thiếu cờ tường minh.
- **Tối ưu Cơ sở dữ liệu & Hiệu năng Toàn hệ thống (Migration `041`)**:
  - Bao phủ **43/43 khóa ngoại** chưa có index (`0` cảnh báo `unindexed_foreign_keys` trên Supabase Performance Advisor) + **4 partial covering indexes** (`INCLUDE`) + **5 GIN trigram indexes** tiếng Việt không dấu (`pg_trgm` cô lập trong schema `extensions` + `public.fn_vi_search_norm`).
  - Tối ưu `vw_monthly_profit` thành 1 lượt quét `MATERIALIZED` CTE; viết lại `fn_update_membership_policy` theo tập hợp set-based; chạy song song toàn bộ truy vấn `getDashboardOverview`.
  - Tối ưu trang chủ từ `limit=100` xuống `GET /api/v1/products/featured?limit=12`, thêm `GET /api/v1/products/variants/search` loại bỏ N+1 20 request ở modal đổi hàng, bật `CDN-Cache-Control` cho catalog công khai và cấu hình **Vercel Schedule `r2-storage-cleanup`** (`0 * * * *`) tự động dọn ảnh R2 mồ côi.
- **Core Web Vitals, UX/Accessibility & Bảo trì (P1/P2)**:
  - Khắc phục triệt để CLS trang chủ (`0.12 → < 0.01`), loại bỏ ForcedReflow (`43 ms → 0 ms`) trong `Motion.jsx` và chuyển `.lux-shimmer` sang GPU-composited `transform`.
  - Bổ sung skip-to-content, `<Suspense>` bên trong layout, đóng tìm kiếm bằng `Escape`/click ngoài, `aria-pressed` & thông báo lý do vô hiệu nút mua/thanh toán, bản dịch tiếng Việt cho biểu đồ `OrderStatusDonut`, xem trước tổng hợp tác động xóa hàng loạt Thùng rác và debounce + `AbortController` cho tìm kiếm quản trị.
  - Tách module gọn sạch (`lifecycle.service.js`, `merchandising.service.js`, `SuggestionsManager.jsx`, `AccountProfileAndAddresses.jsx`, `utils/constants.js`), sửa hợp đồng `docs/openapi.yaml` (`1.3.0`), bổ sung `sitemap.xml`, `llms.txt`, `.prettierignore` và GitHub Actions CI (`.github/workflows/ci.yml`).

---

## LUCID v1.2.0 — Advanced Data Management, Warehouse & Selective Checkout

- **Ngày phát hành chính thức**: `2026-12-21`
- **Commit / Tag**: `0c88681cbf68e7bc53d4ffd01376acdf8137b0a6` (`main`, tag `v1.2.0`, merge `--no-ff` từ `feature/v1.2.0`)
- **Production URL**: `https://lucid-fashion-boutique.vercel.app` (Vercel `dpl_DhNezzD7ehSzQYvdzkATCmLcx5UZ` · Supabase PostgreSQL 17.12 migration `039` · Cloudflare R2 `lucid01`)

### Điểm nổi bật của bản phát hành `v1.2.0`

- **Thùng rác & Khôi phục tập trung (Migrations `037`, `039`)**: Nút Xóa trên 11 nhóm dữ liệu danh mục mặc định chuyển vào lưu trữ (`recycle_bin` bật RLS, ghi `data_lifecycle_audit`), tách biệt rõ với trạng thái tạm ngừng kinh doanh độc lập. Hỗ trợ xem trước phạm vi tác động, khôi phục đúng thứ tự phụ thuộc (cây danh mục, thương hiệu, sản phẩm, SKU), chặn sửa bản ghi đang lưu trữ, chặn khôi phục voucher/khuyến mãi hết hạn và xóa vĩnh viễn có xác nhận (tuyệt đối không phá vỡ lịch sử giao dịch hoặc tồn kho).
- **Bảo toàn Lịch sử Mua hàng & Cloudflare R2 (Migration `039`)**: Tự động chụp `brand_name_snapshot` và `image_url_snapshot` trên `order_items` cho đơn hàng mới; bảo vệ ảnh lịch sử khi dọn R2 và tự động kích hoạt dọn object không còn tham chiếu sau commit. Sản phẩm ngừng bán bị vô hiệu hóa nút mua lại nhưng đơn đang giao/COD vẫn xử lý bình thường.
- **Selective Checkout nghiêm ngặt (Migration `036`)**: Bỏ giới hạn giỏ hàng theo hạng; khách chọn từng dòng giỏ để thanh toán COD. Cả `POST /checkout/preview` và `POST /orders` bắt buộc truyền `selectedCartItemIds` hợp lệ (trả `400` nếu thiếu/rỗng/trùng, `409` nếu sai chủ sở hữu). Tiền hàng trước khuyến mãi mỗi đơn chịu hạn mức `30/40/50/70` triệu đồng theo hạng, tối đa `5` đơn `PENDING`.
- **Chi tiết Phiếu kho & Xóa Phiếu nháp (Migration `038`)**: Lưu snapshot giá vốn bình quân trước/sau khi nhập kho; giao diện chi tiết thống nhất cho phiếu nhập, phiếu xuất, phiếu kiểm kê kèm lịch sử biến động và xóa phiếu nháp an toàn.
- **Mở rộng Danh mục Thực tế & Tối ưu Hiệu năng/UI**:
  - Nạp mới `586` ảnh WebP duy nhất lên Cloudflare R2 (`lucid01`), nâng quy mô production lên **641 sản phẩm, 2.342 biến thể SKU, 684 ảnh WebP R2, 68 thương hiệu, 47 danh mục** (phiếu nhập `PN-20261221-DRIVE01` gồm `1.922` dòng / `37.885` sản vị).
  - Tối ưu `listPublicProducts` dùng `COUNT(*) OVER()` + `LATERAL` + `CDN-Cache-Control`, giảm độ trễ catalog từ **`205,3 ms` → `8,9 ms`** trên bản sao 641 sản phẩm (**23×**) và `49,6 ms` trên production.
  - Hoàn thiện UI Quản trị & Nhân viên: định dạng trục Y biểu đồ doanh thu (`180 tr`, `135 tr`...) chống cắt số, sửa ngắt chữ nút `XÓA`/`SỬA`, chống ngắt dòng số tiền/SKU và memoize bộ lọc trên phiếu kho `1.922` dòng, tối ưu sidebar thu gọn, `.admin-toolbar` và giữ bộ lọc URL.

### Kết quả kiểm chứng phát hành `v1.2.0`

- **Bộ kiểm thử tự động trên mã nguồn cố định**: **`362 / 362` PASS** (`196/196` Backend Vitest, `25/25` Frontend Vitest, `47/47` Chromium + `47/47` Firefox + `47/47` WebKit Playwright E2E gồm UAT 6 tác nhân & WCAG 2.1 AA), `0` lỗi ESLint, `0` lỗi build, `0` secret rò rỉ.
- **Cơ sở dữ liệu Production**: Áp dụng thành công `036–039` (`51/51` bảng bật RLS, `16/16` bất biến toàn vẹn = `0` vi phạm, `0` cảnh báo bảo mật Error/Warn, `0` tác vụ dọn R2 tồn đọng).
- **Xác minh trực tiếp trên Production (chỉ-đọc)**: `17/17` màn hình Storefront & Admin ở `1440×900` và `375×812` đạt `0` console error, `0` failed request, `0` ảnh vỡ, `0 px` tràn ngang; Vercel Runtime Errors = `0`.

---

## Lịch sử v1.1.3 — Stability & Database Integrity Update

- **Ngày chuẩn bị**: 2026-12-18
- **Nhánh phát triển**: `fix/v1.1.3-stability` *(tách từ `main` @ `0ac09b3eeef5b61b7191368839ba3219d6c856d9`)*

---

## 1. Điểm nổi bật

1. **Khắc phục `9/9` vấn đề kỹ thuật** từ đợt kiểm toán ngày `15/12/2026` (`LUCID-04..LUCID-12`).
2. **Đồng bộ Schema & RLS PostgreSQL (`LUCID-07` — Migration `035`)**:
   - Hợp nhất 3 hàm & 3 trigger bất biến định danh tài chính (`orders.user_id`, `payments.order_id`, `refunds.payment_id` → `409 FINANCIAL_IDENTITY_IMMUTABLE`).
   - Bật RLS trên `49/49` bảng gốc; đồng nhất `88` policy chuẩn trên local (`91` policy trên bản phục hồi Supabase sau `035`, cộng đúng 3 policy có điều kiện `lucid_vercel_*_all`).
   - Thu hồi quyền `INSERT`/`UPDATE` dư trên `schema_migrations` và 3 bảng provenance khỏi `lucid_app`/`lucid_vercel`; vá quyền `SELECT` tối thiểu của `lucid_report_reader` để đọc được `vw_customer_statistics` dưới RLS mà vẫn chặn tuyệt đối `password_hash`.
   - Không chỉnh sửa bất kỳ migration đã áp dụng nào (`001–034`).
3. **Role Provisioning Nguyên tử Toàn Cluster (`LUCID-11`)**: `setupRoles.js` bọc trọn `CREATE ROLE`, `ALTER ROLE`, `GRANT CONNECT ON DATABASE` và `001_db_roles_and_grants.sql` trong một transaction với cluster advisory lock `(8411, 1)` & `(8411, 2)` và `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`.
4. **Tối ưu Bundle & CLS (`LUCID-08`)**:
   - Entry `index-*.js`: `463.24 kB → 76.08 kB` (`19.89 kB` gzip); tổng JS khởi động `/`: `361.90 kB` (`111.53 kB` gzip), `0` cảnh báo (giữ nguyên `chunkSizeWarningLimit`).
   - `AdminDashboardAndReportsPages-*.js`: `463.33 kB → 30.41 kB` (`5.93 kB` gzip, `-93.4%`); biểu đồ Recharts (`vendor-charts`, `433.10 kB`) chỉ tải khi ADMIN mở `/admin` có dữ liệu biểu đồ.
   - Giảm CLS trang `/brands` từ `0.48491` xuống `0.00305` (mọi tuyến đo đều `< 0.03`).
5. **Ổn định Đa trình duyệt & Khả năng truy cập (`LUCID-04/05/06/10/12`, `F43`)**:
   - Khôi phục focus Modal/Drawer khi nhấn `Escape` trên WebKit/Firefox/Chromium ở cả 4 viewport `375/768/1024/1440px`.
   - Tách `pg.Pool` độc lập cho từng file E2E (`createE2ePool()`), loại bỏ hoàn toàn lỗi `Cannot use a pool after calling end on the pool`.
   - Khắc phục crash Gecko khi chạy `AxeBuilder` + `getByRole('region')` trên Firefox `159.0` bằng cách tách sibling `Page` (giữ 100% assertion và rule WCAG 2.0/2.1 A/AA).
   - Bổ sung `touch-action: none` cho bộ crop banner thương hiệu (`BrandBannerCropper.jsx`).
6. **Đồng bộ Tài liệu CSDL & Phiên bản (`LUCID-09`)**: Cập nhật toàn bộ `ERD.md`, `DATA_DICTIONARY.md`, `NORMALIZATION.md`, `database/README.md`, `DECISIONS.md`, `README.md` theo đúng **49 bảng gốc / 30 migrations**, và đồng bộ phiên bản `1.1.3` trên `package.json`, `package-lock.json`, `shared/package.json` và `docs/openapi.yaml` (`116` paths / `148` ops).

---

## 2. Yêu cầu Chủ dự án Đã Cập nhật (Không tính là lỗi kỹ thuật)

- **`LUCID-01` — `REMOVED REQUIREMENT`**: Hồ sơ nguồn gốc/giấy phép sản phẩm & ảnh là tùy chọn (giữ nguyên 3 bảng provenance và ràng buộc; chủ dự án tự quản lý quyền sử dụng hình ảnh).
- **`LUCID-02` — `OWNER MANAGED`**: Mục tiêu `5.000+` bản ghi do chủ dự án tự bổ sung (production hiện có `2.498` dòng tổng / `2.425` theo bộ lọc audit; không seed giả).
- **`LUCID-03` — `ACCEPTED CHANGE`**: Giữ nguyên `37` danh mục mở rộng (`11` danh mục lá có sản phẩm).

---

## 3. Kiểm chứng

- 326/326 lượt kiểm thử đạt, gồm Vitest backend 173/173, frontend 24/24 và Playwright 43/43 trên mỗi engine Chromium, Firefox và WebKit.
- UAT sáu tác nhân đạt 8/8 hành trình. API loopback đạt 700/700 yêu cầu, không có deadlock khi đặt đồng thời 24 đơn đảo thứ tự SKU.
- PostgreSQL 17 thu hồi quyền `EXECUTE` mặc định của `PUBLIC` theo role tạo routine. Migration 035 và setupRoles đối chiếu đầy đủ định nghĩa policy và bảo đảm quyền đọc `user_saved_vouchers` cho role báo cáo.
- Đã kiểm tra ghi, thay thế, retry và dọn ảnh trên R2 staging riêng. GitHub Secret Scanning và Push Protection đã bật. Cắt ảnh cảm ứng đạt trên ba engine giả lập, chưa kiểm chứng bằng điện thoại vật lý.
- ESLint, production build và OpenAPI 1.1.3 đạt. Gitleaks và npm audit không có phát hiện trong phạm vi kiểm tra.

## 4. Nâng cấp

Sao lưu và thử phục hồi trước khi nâng cấp. Chạy migration 035 trước khi chuyển lưu lượng sang ứng dụng mới. Bản cũ và bản mới đều đã được kiểm tra trên bản phục hồi sau migration. Xem [hướng dẫn database](database/README.md) để biết cách xử lý khi có lỗi và bảo toàn giao dịch phát sinh.

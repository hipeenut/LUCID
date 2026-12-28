# PROGRESS.md — LUCID | Nhật Ký Mốc Phát Triển Dự Án

> **Cập nhật lần cuối**: `2026-12-28` (**`v1.3.0`** — đã phát hành chính thức trên nhánh `main`, commit `5b3c504`, tag `v1.3.0`).
> **Xem câu chuyện chi tiết toàn quá trình phát triển**: [PROJECT_HISTORY.md](PROJECT_HISTORY.md).

---

## Trạng thái Tổng quan Hiện tại

| Chỉ số | Giá trị |
| --- | --- |
| **Phiên bản đang vận hành** | **`v1.3.0`** — Security Hardening, DB Optimization & Core Web Vitals Upgrade |
| **Production trực tuyến** | `https://lucid-fashion-boutique.vercel.app` (Vercel `sin1` · Supabase PostgreSQL 17.12 · Cloudflare R2 `lucid01`) |
| **Các bản phát hành** | [GitHub Releases](https://github.com/hipeenut/LUCID/releases) (`v1.0.0` → `v1.0.1` → `v1.1.0` → `v1.1.1` → `v1.1.2` → `v1.1.3` → `v1.2.0` → **`v1.3.0`**) |
| **Schema PostgreSQL (`v1.3.0`)** | **52 bảng gốc** (`490` cột, `347` `NOT NULL`), **36 migrations** (`001–014`, `020–041`), **12 views**, **68 functions**, **9 procedures**, **79 triggers**, **207 indexes** (`0` unindexed FK), **355 constraints**, **39 sequences**, **52/52 RLS** (`91` local / `96` Supabase) |
| **Quy mô danh mục Production** | **641 sản phẩm**, **2.342 biến thể SKU**, **684 ảnh WebP R2**, **68 thương hiệu**, **47 danh mục** |
| **Bộ kiểm thử tự động (`v1.3.0`)** | **100% PASS** (`208×2` Backend + `30` Frontend + `47` Playwright Chromium E2E) · Lighthouse Desktop & Mobile **A11y `100` / BP `100` / SEO `100`** · CLS **`0.0006`** · `0` runtime errors |

---

## Tóm tắt Các Mốc Phát triển từ Khởi đầu đến `v1.3.0`

| Ngày | Mốc / Phiên bản | Commit / Tag tham chiếu | Nội dung hoàn thành chính |
| --- | --- | --- | --- |
| `2026-12-02` | `T00–T05` (Phân tích & CSDL nền) | `4c3c709` | Lập kế hoạch, SRS, Use Cases, DFD, ERD 38 bảng chuẩn 3NF, Data Dictionary, OpenAPI 3.0.3, khởi tạo monorepo, migrations nền (`001–005`), seed danh mục và 3 DB roles tối thiểu quyền. |
| `2026-12-02` | `T06–T17` (Backend & SQL nâng cao) | `60b82af` | Hoàn thiện Backend Modular Monolith (Express 5 + `pg`), 32 đối tượng SQL (`006–009`), bộ kiểm thử tích hợp & concurrency `TC-01..22` (`24/24` PASS). |
| `2026-12-02` | `T18–T31` (UI, E2E & Deploy đợt 1) | `eb4d5b8`, `ae44771`, `a5f2536` | Hoàn thiện 17 màn hình Storefront & 17 màn hình Admin Backoffice, kiểm thử E2E Chromium, benchmark `EXPLAIN ANALYZE`, diễn tập backup/restore `pg_dump`/`pg_restore`, triển khai online lần đầu (Netlify + Supabase PG 17) và mở rộng 121 sản phẩm. |
| `2026-12-03` | `T32–T48` (Vercel Full-Stack & Hậu kiểm) | `5e5f650` → `69d752f` | Chuyển triển khai cùng origin sang **Vercel Full-Stack** + Vercel Blob + Supabase; thêm `010_user_saved_vouchers` & `011_product_image_primary`; gia cố `lucid-sha256-bcrypt-v1:`, CSRF hằng thời gian, login IP+email limiter, `sharp` re-encode ảnh; hoàn thiện Admin CRUD/phân trang, Modal `<dialog>` WCAG 2.1 AA và bộ Playwright E2E tái lập (`127/127` PASS). |
| `2026-12-05 – 12-06` | `v1.0.0` → `v1.0.1` (Kiểm toán & Bảo mật) | `97337e5` (`v1.0.0`), `3f64baf` (`v1.0.1`) | Hợp nhất luồng giỏ hàng (`012`), đóng `45/45` phát hiện kiểm toán (`013–014`), thiết lập vĩnh viễn `.githooks`/Gitleaks/CI secret scanning, bật CSP/`Permissions-Policy`, xác minh CA TLS 1.3 Supabase (`DB_SSL_REJECT_UNAUTHORIZED=true` + `DB_SSL_CA_BASE64`) và `SAVEPOINT` bounded retry chống trùng mã chứng từ (`v1.0.1`). |
| `2026-12-13 – 12-14` | `v1.1.0` (Mở rộng Trọng tâm CSDL & R2) | `c09d943`, `85ef922` (`v1.1.0`) | Clean rebuild từ `3f64baf`; bổ sung `020–030` (Membership 4 hạng chuẩn 3NF, giới hạn đơn hàng & trần 5 đơn `PENDING`, `flash_sales`, `hero_banners`, `recommended_products` 15 vị trí, chuyển lưu trữ sang **Cloudflare R2 `lucid01`** + outbox `storage_cleanup_jobs`, 2 view báo cáo mới, thu hồi quyền `anon`/`authenticated`); đồng bộ dữ liệu production (`82` sản phẩm kiểm định, `420` SKU). |
| `2026-12-14` | `v1.1.1` & `v1.1.2` | `e9c95aa`, `026aab7` | Cưỡng chế giới hạn giá trị giỏ tức thời (`031`), hiển thị toàn bộ thương hiệu trong spotlight và thêm bộ crop banner thương hiệu không phá hủy ảnh gốc (`032`). |
| `2026-12-14 – 12-15` | Post-`v1.1.2` UX & Hardening | `0ac09b3` | Thiết kế lại trang danh bạ thương hiệu Maison A–Z, hiển thị tên đầy đủ & hạng thành viên trên header, crop hero banner (`033`), tối ưu WebP phía client chống `413`, cải thiện hero CLS/WCAG/`robots.txt`, dọn RLS trùng (`034`). |
| `2026-12-18` | `v1.1.3` (Ổn định & Đồng bộ RLS) | `2f26100`, `1cf686d` (`v1.1.3`) | Khắc phục `9/9` lỗi kỹ thuật (`LUCID-04..LUCID-12`), bổ sung migration `035_reconcile_schema_drift_and_rls.sql` (`49/49` RLS), bọc nguyên tử `setupRoles.js` bằng cluster advisory lock, tối ưu bundle Vite 8 (`-93,4%` Dashboard), sửa khôi phục focus đa trình duyệt, đạt **`326/326` PASS** trên 3 engine. |
| `2026-12-20 – 12-21` | `v1.2.0` (Vòng đời Dữ liệu, Kho, Selective Checkout & 641 SP) | `58b3650`, `512d68b`, `20c8894`, `0c88681` (`v1.2.0`) | Triển khai migrations `036–039` (`51/51` RLS): Selective Checkout bắt buộc `selectedCartItemIds`, Thùng rác & Khôi phục tập trung (`recycle_bin`), bảo toàn snapshot lịch sử đơn hàng & ảnh R2, chi tiết phiếu kho kèm snapshot giá vốn và xóa nháp an toàn; mở rộng danh mục lên **641 SP / 2.342 SKU / 684 WebP R2** (`PN-20261221-DRIVE01`); tối ưu truy vấn catalog **23×** (`205,3 → 8,9 ms`) + `CDN-Cache-Control`, hoàn thiện UI biểu đồ/bảng Quản trị; đạt **`362/362` PASS** và phát hành chính thức lên Production (`17/17` màn hình live `0` lỗi). |
| `2026-12-26 – 12-27` | **`v1.3.0`** (Bảo mật, Tối ưu PG17 & Core Web Vitals) | `0f5cb58`, `5b3c504` (`v1.3.0`) | Triển khai migrations `040–041` (**52 bảng / 52 RLS / 36 migrations / 207 indexes / 0 unindexed FK**): cascade permanent delete bảo toàn 100% lịch sử bằng snapshot + `ON DELETE SET NULL`, `refresh_sessions` cho Refresh Token Rotation & phát hiện replay (`401 TOKEN_REVOKED`), khóa chặt `SECURITY DEFINER`, 43 FK index + 4 partial covering index + 5 GIN trigram tiếng Việt (`fn_vi_search_norm`), tối ưu `vw_monthly_profit` (`29,63 ms`), Vercel Schedule `r2-storage-cleanup`, `/products/featured` + `/products/variants/search` (`X-Vercel-Cache: HIT`), giảm CLS xuống **`0.0006`**, loại bỏ ForcedReflow (`0 ms`), Lighthouse Desktop & Mobile **A11y/BP/SEO `100/100`**, OpenAPI `1.3.0` & CI `.github/workflows/ci.yml`. |

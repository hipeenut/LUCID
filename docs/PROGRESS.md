# PROGRESS.md — LUCID | Nhật Ký Mốc Phát Triển Dự Án

> **Cập nhật lần cuối**: `2026-12-21` (**`v1.2.0`** — đã phát hành chính thức trên nhánh `main`, commit `0c88681`, tag `v1.2.0`).
> **Xem câu chuyện chi tiết toàn quá trình phát triển**: [PROJECT_HISTORY.md](PROJECT_HISTORY.md).

---

## Trạng thái Tổng quan Hiện tại

| Chỉ số | Giá trị |
| --- | --- |
| **Phiên bản đang vận hành** | **`v1.2.0`** — Advanced Data Management, Warehouse & Selective Checkout |
| **Production trực tuyến** | `https://lucid-fashion-boutique.vercel.app` (Vercel `sin1` · Supabase PostgreSQL 17.12 · Cloudflare R2 `lucid01`) |
| **Các bản phát hành** | [GitHub Releases](https://github.com/hipeenut/LUCID/releases) (`v1.0.0` → `v1.0.1` → `v1.1.0` → `v1.1.1` → `v1.1.2` → `v1.1.3` → **`v1.2.0`**) |
| **Schema PostgreSQL (`v1.2.0`)** | **51 bảng gốc** (`463` cột, `349` `NOT NULL`), **34 migrations** (`001–014`, `020–039`), **12 views**, **58 functions**, **9 procedures**, **72 triggers**, **149 indexes**, **355 constraints**, **51/51 RLS** |
| **Quy mô danh mục Production** | **641 sản phẩm**, **2.342 biến thể SKU**, **684 ảnh WebP R2**, **68 thương hiệu**, **47 danh mục** |
| **Bộ kiểm thử tự động (`v1.2.0`)** | **362 / 362 PASS** (`196` Backend + `25` Frontend + `47×3` Playwright Chromium/Firefox/WebKit) — xem [TEST_REPORT.md](TEST_REPORT.md) |

---

## Tóm tắt Các Mốc Phát triển từ Khởi đầu đến `v1.2.0`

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
| `2026-12-20 – 12-21` | **`v1.2.0`** (Vòng đời Dữ liệu, Kho, Selective Checkout & 641 SP) | `58b3650`, `512d68b`, `20c8894`, `0c88681` (`v1.2.0`) | Triển khai migrations `036–039` (`51/51` RLS): Selective Checkout bắt buộc `selectedCartItemIds`, Thùng rác & Khôi phục tập trung (`recycle_bin`), bảo toàn snapshot lịch sử đơn hàng & ảnh R2, chi tiết phiếu kho kèm snapshot giá vốn và xóa nháp an toàn; mở rộng danh mục lên **641 SP / 2.342 SKU / 684 WebP R2** (`PN-20261221-DRIVE01`); tối ưu truy vấn catalog **23×** (`205,3 → 8,9 ms`) + `CDN-Cache-Control`, hoàn thiện UI biểu đồ/bảng Quản trị; đạt **`362/362` PASS** và phát hành chính thức lên Production (`17/17` màn hình live `0` lỗi). |

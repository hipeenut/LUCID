# PROGRESS.md — LUCID | Nhật Ký Mốc Phát Triển Dự Án

> **Cập nhật lần cuối**: 2026-12-18 (`v1.1.3` — nhánh `fix/v1.1.3-stability`).
> **Lưu ý lưu trữ**: Bản nhật ký điều phối nội bộ chi tiết giai đoạn `T00–v1.0.1` đã được lưu nguyên trạng ngoài repository tại `C:/ProjectGit/LUCID-INTERNAL-ARCHIVE/PROGRESS-v1.0.1-internal.md` (không viết lại lịch sử Git).
> **Khai báo sử dụng AI (Minh bạch học thuật)**: Dự án có sử dụng trợ lý lập trình AI hỗ trợ biên soạn mã nguồn, kiểm thử, rà soát bảo mật và tài liệu kỹ thuật dưới sự định hướng, kiểm duyệt và quyết định nghiệp vụ của chủ dự án.

---

## Trạng thái Tổng quan

| Chỉ số | Giá trị |
| --- | --- |
| **Phiên bản mục tiêu** | `v1.1.3` — Stability & Database Integrity Update *(đang chuẩn bị trên `fix/v1.1.3-stability`, chưa merge `main`)* |
| **Production hiện hành** | `https://lucid-fashion-boutique.vercel.app` (Supabase PostgreSQL 17.12, Cloudflare R2 `lucid01`, commit `0ac09b3`) |
| **Tag phát hành gần nhất** | `v1.1.2` (`026aab7`) |
| **Schema PostgreSQL (`v1.1.3`)** | **49 bảng gốc** (`444` cột, `335` `NOT NULL`), **30 migrations** (`001–014`, `020–035`), **12 views**, **44 functions**, **9 procedures**, **47 triggers**, **139 indexes**, **339 constraints**, **49/49 RLS** |
| **Báo cáo kiểm thử chi tiết** | Xem [TEST_REPORT.md](TEST_REPORT.md) |

---

## Tóm tắt các Mốc Kỹ thuật Chính

| Ngày | Mốc / Phiên bản | Commit / Tag tham chiếu | Nội dung hoàn thành chính |
| --- | --- | --- | --- |
| 2026-12-02 | `T00–T05` (Gate 1 & Gate 2) | `4c3c709` | Lập kế hoạch, SRS addendum, Use Cases, DFD, ERD, Data Dictionary, 3NF, OpenAPI 3.0.3, khởi tạo monorepo, 38 bảng nền (`001–005`), seed danh mục và 3 DB roles. |
| 2026-12-02 | `T06–T17` (Gate 3) | `60b82af` | Hoàn thiện Backend Modular Monolith (Express 5 + `pg`), 32 đối tượng SQL (`006–009`), kiểm thử tích hợp & concurrency `TC-01..22`. |
| 2026-12-02 | `T18–T31` (Gate 4–6) | `eb4d5b8`, `ae44771` | Hoàn thiện 17 màn hình Storefront & 17 màn hình Admin Backoffice, kiểm thử E2E Chromium, benchmark `EXPLAIN ANALYZE`, diễn tập backup/restore `pg_dump`/`pg_restore`. |
| 2026-12-03 | `T32–T48` | `2677900` → `2cf326e` | Triển khai Vercel Full-Stack + Supabase PostgreSQL 17, thêm `010_user_saved_vouchers` & `011_product_image_primary`, gia cố `lucid-sha256-bcrypt-v1`, CSRF hằng thời gian, `sharp` re-encode ảnh, hoàn thiện Admin CRUD/phân trang và đồng bộ tài liệu. |
| 2026-12-06 | `v1.0.0` → `v1.0.1` | `97337e5`, `3f64baf` | Đóng `45/45` phát hiện kiểm toán (`013`–`014`), thiết lập `.githooks`/Gitleaks/CI secret scanning, xác minh TLS CA Supabase (`DB_SSL_REJECT_UNAUTHORIZED=true` + `DB_SSL_CA_BASE64`) và `SAVEPOINT` bounded retry chống trùng mã chứng từ. |
| 2026-12-13 – 14 | `v1.1.0` | `85ef922` (`c09d943`) | Clean rebuild từ `3f64baf`; bổ sung `020–030` (Membership 4 hạng, Strict Cart Limit theo tổng SL & SKU, Order Value Limit, giới hạn 5 đơn `PENDING`, `flash_sales`, `hero_banners`, `recommended_products` 15 slot, Cloudflare R2 `lucid01` + `storage_cleanup_jobs`, 2 view báo cáo mới, thu hồi quyền `anon`/`authenticated`). |
| 2026-12-14 | `v1.1.1` | `e9c95aa` | Cưỡng chế giới hạn giá trị giỏ tức thời (`031_strict_cart_value_limit.sql`) và cảnh báo dừng thêm khi chạm trần SL/giá trị. |
| 2026-12-14 | `v1.1.2` | `026aab7` | Hiển thị toàn bộ thương hiệu trong spotlight và thêm bộ crop banner thương hiệu không phá hủy (`032_brand_banner_crop.sql`). |
| 2026-12-15 | Post-`v1.1.2` UX & Hardening | `0ac09b3` | Thiết kế lại trang danh bạ thương hiệu Maison A–Z, hiển thị tên đầy đủ & hạng thành viên trên header, crop hero banner (`033`), tối ưu WebP phía client & thông báo 413, tắt cache `/banners`, cải thiện hero CLS/WCAG/`robots.txt`, dọn RLS trùng (`034`). |
| 2026-12-18 | `v1.1.3` *(pre-release)* | `fix/v1.1.3-stability` | Khắc phục `9/9` vấn đề kỹ thuật từ kiểm toán `2026-12-15` (`LUCID-04..LUCID-12`), cập nhật `LUCID-01` (`REMOVED REQUIREMENT`), `LUCID-02` (`OWNER MANAGED`), `LUCID-03` (`ACCEPTED CHANGE`), bổ sung migration `035_reconcile_schema_drift_and_rls.sql`, bọc nguyên tử `setupRoles.js` với cluster advisory lock, tối ưu bundle Vite 8, sửa focus trap/restore Modal đa trình duyệt, thêm `touch-action: none` cho bộ crop banner thương hiệu, đồng bộ toàn bộ tài liệu CSDL & OpenAPI `1.1.3`. Xem [TEST_REPORT.md](TEST_REPORT.md#10-kết-quả-kiểm-thử-hồi-quy--tái-kiểm-toán-v113-2026-12-18) cho số liệu kiểm chứng sau sửa. |

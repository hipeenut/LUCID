# Quá trình Hình thành & Phát triển Dự án LUCID (Từ Khởi đầu đến `v1.3.0`)

> Tài liệu tổng hợp toàn bộ hành trình thiết kế, xây dựng, kiểm thử, tối ưu và phát hành hệ thống thương mại điện tử thời trang **LUCID Fashion Boutique** từ những dòng đặc tả đầu tiên (`2026-12-02`) đến phiên bản phát hành chính thức **`v1.3.0`** (`2026-12-27`).

---

## 1. Bối cảnh & Triết lý Xây dựng Dự án

**LUCID** được khởi xướng như một đồ án trọng tâm về **Cơ sở dữ liệu Quan hệ (PostgreSQL)** kết hợp ứng dụng Web Full-Stack thực tế. Mục tiêu không chỉ dừng ở giao diện cửa hàng thời trang theo phong cách **Luxury & Minimalism**, mà trọng tâm là chứng minh các nguyên lý kỹ thuật cốt lõi trong một hệ thống bán lẻ vận hành thật:

- **SQL thuần tham số hóa (`pg`, không dùng ORM)**: Mọi ràng buộc toàn vẹn (`CHECK`, `UNIQUE`, partial unique, foreign key), nghiệp vụ kho/tài chính (`Stored Procedures`, `Functions`, `Triggers`), báo cáo (`Views` có `security_invoker`), phân quyền tối thiểu (`DB roles` + `Row Level Security`) và xử lý đồng thời (`SELECT ... FOR UPDATE`, `SAVEPOINT`, `Idempotency-Key`) đều được đặt đúng tầng PostgreSQL để chống lệch dữ liệu ở mọi điểm truy cập.
- **Kiến trúc Modular Monolith**: Tách rõ từng miền nghiệp vụ (`auth`, `users`, `catalog`, `inventory`, `promotions`, `shopping`, `orders`, `returns`, `reviews`, `reports`, `membership`), vừa dễ kiểm thử tích hợp nguyên tử trên một kết nối giao dịch, vừa gọn nhẹ khi triển khai serverless trên Vercel.
- **Kiểm chứng thực tế trước mỗi lần phát hành**: Mọi tính năng mới đều phải đi kèm migration tiến idempotent, bộ kiểm thử tự động trên PostgreSQL thật, kiểm thử đa trình duyệt Playwright và diễn tập sao lưu/phục hồi trước khi cập nhật production.

---

## 2. Bảng Tiến hóa Dự án qua Các Phiên bản

| Giai đoạn / Phiên bản | Thời gian | Commit / Tag chính | CSDL PostgreSQL | Danh mục & Hạ tầng | Kiểm thử tự động |
| --- | --- | --- | --- | --- | --- |
| **Giai đoạn 1–5 (`T00–T31`)** — Nền tảng MVP | `2026-12-02` | `4c3c709` → `a5f2536` | `38` bảng, `9` migrations (`001–009`), `10` views, `8` funcs, `8` procs | `24` SP (`118` SKU) → `121` SP (`765` SKU); Local → Netlify + Supabase PG 17 | `24` Backend + `11` Frontend + E2E thủ công |
| **Giai đoạn 6–7 (`T32–T48`)** — Hậu kiểm & Vercel Full-Stack | `2026-12-03` | `5e5f650` → `69d752f` | `39` bảng, `11` migrations (`010–011`), `uq_product_images_one_primary` | Chuyển **Vercel Full-Stack** (`sin1`) + **Vercel Blob** + Supabase | `127` tests (`85` BE + `20` FE + `22` E2E Chromium) |
| **Giai đoạn 8 (`v1.0.0` → `v1.0.1`)** — Kiểm toán Toàn diện & Bảo mật | `2026-12-05 – 12-06` | `97337e5` (`v1.0.0`), `3f64baf` (`v1.0.1`) | `39` bảng, `14` migrations (`012–014`), `9` procs, `31` triggers, `108` indexes | Bật xác minh **CA TLS 1.3** Supabase, `SAVEPOINT` doc-code retry, Git hooks/Gitleaks/CI | `177` tests (`112` BE + `22` FE + `43` đa trình duyệt + `10` UAT) |
| **Giai đoạn 9 (`v1.1.0`)** — Clean Rebuild Trọng tâm CSDL & Cloudflare R2 | `2026-12-13 – 12-14` | `c09d943`, `85ef922` (`v1.1.0`) | `49` bảng, `25` migrations (`020–030`), `12` views, `43` funcs, `47` triggers | Chuyển sang **Cloudflare R2** (`lucid01`) + outbox cleanup; nạp `82` SP kiểm định (`420` SKU, `98` WebP R2) | `177+` unit/int (`155` BE + `22` FE) + E2E đa trình duyệt |
| **Giai đoạn 10 (`v1.1.1` → `v1.1.3`)** — Ổn định, Đồng bộ Schema/RLS & UX | `2026-12-14 – 12-18` | `e9c95aa` (`v1.1.1`), `026aab7` (`v1.1.2`), `1cf686d` (`v1.1.3`) | `49` bảng, `30` migrations (`031–035`), `49/49` RLS (`88` policy chuẩn), `139` indexes | Trang Maison A–Z, crop banner thương hiệu/hero không phá hủy, tối ưu bundle Vite 8 (`-93%` Dashboard) | **`326/326` PASS** (`173` BE + `24` FE + `43×3` E2E) |
| **Giai đoạn 11 (`v1.2.0`)** — Vòng đời Dữ liệu, Thùng rác, Selective Checkout & 641 SP | `2026-12-20 – 12-21` | `58b3650`, `512d68b`, `20c8894`, `0c88681` (`v1.2.0`) | `51` bảng, `34` migrations (`036–039`), `12` views, `58` funcs, `9` procs, `72` triggers, `149` indexes, `51/51` RLS | Mở rộng danh mục thật lên `641` SP / `2.342` SKU / `684` WebP R2 (`68` thương hiệu, `47` danh mục); tối ưu catalog API 23× (`205,3 → 8,9 ms`) | `362/362` PASS (`196` BE + `25` FE + `47×3` E2E) + `17/17` Live Prod |
| **Giai đoạn 12 (`v1.3.0`)** — Gia cố Bảo mật, Tối ưu PG17 & Core Web Vitals | `2026-12-26 – 12-27` | `0f5cb58`, `5b3c504` (`v1.3.0`) | **`52` bảng**, **`36` migrations (`040–041`)**, `12` views, **`68` funcs**, `9` procs, **`79` triggers**, **`207` indexes (`0` unindexed FK)**, **`52/52` RLS (`91` local / `96` Supabase)** | Vercel Schedule `r2-storage-cleanup` mỗi giờ, `/products/featured` & `/variants/search` (`X-Vercel-Cache: HIT`), CLS **`0.0006`**, ForcedReflow **`0 ms`**, CI GitHub Actions | **`208×2` BE + `30` FE + `47` E2E PASS** + Lighthouse Desktop/Mobile **100/100/100** |

---

## 3. Chi tiết Hành trình Phát triển theo Từng Giai đoạn

### Giai đoạn 1: Phân tích Thiết kế & Đặt nền móng (`2026-12-02` — `T00–T05`)
Dự án bắt đầu bằng việc hoàn thiện toàn bộ tài liệu kỹ thuật trước khi viết mã nguồn:
- Chốt phạm vi nghiệp vụ (1 cửa hàng, 1 kho duy nhất, COD phí ship `30.000 ₫`, 5 vai trò RBAC `CUSTOMER`/`ADMIN`/`WAREHOUSE_STAFF`/`ORDER_STAFF`/`PROMOTION_STAFF`, giá vốn bình quân gia quyền di động, đổi trả 7 ngày) và 24 quyết định thiết kế (`DEC-01..DEC-24`).
- Thiết kế Use Cases (`28` UC), DFD mức 0–1, 6 máy trạng thái, hệ thống thiết kế UI Luxury & Minimalism (`#111111`, `#F6F4EF`, `#B49B72`, font `Cormorant Garamond` + `Inter`), ERD vật lý 38 bảng chuẩn hóa 3NF kèm snapshot giao dịch, Từ điển dữ liệu và hợp đồng `docs/openapi.yaml`.
- Khởi tạo monorepo `frontend/` (React 19 + Vite 8 + Tailwind CSS v4) + `backend/` (Express 5 + `pg`), bộ migration nền `001–005`, seed tái lập và 3 database roles tối thiểu quyền (`lucid_owner`, `lucid_app`, `lucid_report_reader`).

### Giai đoạn 2: Xây dựng Backend, SQL Nâng cao & Storefront/Admin (`2026-12-02` — `T06–T31`)
- **Tầng Backend & SQL (`T06–T17`)**: Triển khai đầy đủ 8 phân hệ chức năng cùng 32 đối tượng SQL nâng cao (`006–009`): 8 functions (giá vốn bình quân, tính giảm giá, kiểm tra voucher, đủ điều kiện đổi trả/đánh giá, tính hoàn tiền), 8 stored procedures (`sp_receive_stock`, `sp_issue_stock`, `sp_adjust_inventory`, `sp_create_order`, `sp_cancel_order`, `sp_confirm_delivery`, `sp_process_return`, `sp_process_refund`), 6 nhóm trigger và 10 view báo cáo.
- **Tầng Giao diện (`T18–T27`)**: Xây dựng trọn bộ 17 màn hình Storefront cho khách hàng và 17 màn hình Admin Backoffice phân quyền động theo vai trò.
- **Triển khai Online đợt 1 (`T28–T31`)**: Kiểm thử E2E trên Chromium thật, diễn tập `pg_dump`/`pg_restore`, triển khai lần đầu lên Netlify + Supabase PostgreSQL 17 (`pedlnlxjntiyilhfaium`), sau đó mở rộng danh mục demo từ `24` lên `121` sản phẩm (`765` SKU).

### Giai đoạn 3: Chuyển sang Vercel Full-Stack & Đợt Hậu kiểm Kỹ thuật (`2026-12-03` — `T32–T48`)
- **Chuyển nền tảng Production**: Do giới hạn credit của gói Netlify miễn phí, hệ thống được cấu trúc lại thành **Vercel Full-Stack cùng origin** (`vercel.json` + `api/index.mjs` tại `sin1`, `https://lucid-fashion-boutique.vercel.app`) kết nối Supabase PostgreSQL 17 và Vercel Blob, giúp cookie `HttpOnly; SameSite=Lax` + CSRF vận hành ổn định trên mọi trình duyệt.
- **Nâng cấp kỹ thuật sâu (`T32–T48`)**:
  - Khắc phục giới hạn cắt 72 byte của `bcrypt` bằng định dạng hash có phiên bản `lucid-sha256-bcrypt-v1:` bảo toàn đủ 8–128 ký tự UTF-8 (`DEC-26`).
  - Triển khai khôi phục phiên single-flight, Double-Submit CSRF so sánh hằng thời gian (`crypto.timingSafeEqual`), rate limit đăng nhập theo cặp `IP + email`, decode/re-encode ảnh tĩnh bằng `sharp` (chặn ảnh giả và WebP động).
  - Bổ sung bảng `user_saved_vouchers` (`010`, ví voucher khách hàng) và `uq_product_images_one_primary` (`011`, quản lý thứ tự & ảnh chính trong transaction).
  - Xây dựng bộ kiểm thử Playwright E2E tự động tái lập trên DB sạch `lucid_e2e` (`npm run test:e2e`), Modal `<dialog>` chuẩn WCAG 2.1 AA có vòng lặp focus `Tab`/`Shift+Tab`, và đồng bộ 100% `docs/openapi.yaml` với Express routes.

### Giai đoạn 4: Kiểm toán Cuối cùng, Gia cố Bảo mật & Phát hành `v1.0.0` → `v1.0.1` (`2026-12-05 – 12-06`)
- Hợp nhất và tinh gọn tính năng giỏ hàng (`DELETE /cart`, tự khởi tạo giỏ `ACTIVE` khi đăng ký, migration `012`).
- Thiết lập vĩnh viễn hệ thống bảo vệ bí mật mã nguồn: `.githooks/pre-commit`, `.githooks/pre-push`, `.gitleaks.toml`, `scripts/secret-scan.mjs`, GitHub Actions `.github/workflows/secret-scan.yml` và `docs/GIT_SECURITY.md`.
- Khắc phục toàn bộ `45/45` phát hiện từ đợt kiểm toán toàn diện (`013_audit_remediation.sql` & `014_audit_final_hardening.sql`):
  - Tài chính đổi trả & hoàn tiền lũy kế, khấu trừ quà tặng `BUY_X_GET_Y`, chuỗi hoàn tiền đơn thay thế, thủ tục `sp_reconcile_failed_delivery` tách `restockQty`/`damagedQty`.
  - Đồng bộ thứ tự khóa toàn cục chống deadlock, 6 trigger bất biến chứng từ kho đã chốt, `security_invoker = true` cho toàn bộ views, `search_path` cố định cho toàn bộ routines, header `Content-Security-Policy` & `Permissions-Policy`.
- **Bản vá `v1.0.1` (`3f64baf`)**: Nạp chứng chỉ gốc `Supabase Root 2021 CA` (`DB_SSL_CA_BASE64`) kích hoạt xác minh TLS 1.3 nghiêm ngặt (`DB_SSL_REJECT_UNAUTHORIZED=true`), và thêm cơ chế `insertWithDocCodeRetry` bọc `SAVEPOINT` chống trùng mã chứng từ trên 7 điểm `INSERT`.

### Giai đoạn 5: Clean Rebuild Trọng tâm CSDL & Chuyển đổi Cloudflare R2 (`2026-12-13 – 12-14` — `v1.1.0`)
Từ nền ổn định `v1.0.1` (`3f64baf`), dự án thực hiện một đợt nâng cấp lớn tập trung vào chiều sâu thiết kế cơ sở dữ liệu (`migrations 020–030`):
- **Hạng thành viên 4 bậc (`020`)**: `Thành viên` / `Bạc` / `Vàng` / `Kim cương` tính chi tiêu COD ròng trực tiếp qua `fn_membership_spending` (không lưu cột tổng dư thừa để bảo toàn 3NF) và tự động cập nhật kèm lịch sử `membership_history`.
- **Kiểm soát hạn mức đa tầng (`021–023`, `030`)**: Giới hạn giá trị đơn hàng (`30 / 40 / 50 / 70` triệu VND) và giới hạn tối đa `5` đơn `PENDING` mỗi khách hàng cưỡng chế bằng khóa dòng + partial index + trigger PostgreSQL.
- **Tách bảng nghiệp vụ Storefront (`027–029`)**: Bảng `flash_sales` độc lập (cộng dồn được với Voucher, tự hoàn quota khi hủy đơn), `hero_banners` (tối đa 10 ảnh bìa ngang `width > height`), và `recommended_products` (15 vị trí `Gợi ý cho bạn`).
- **Chuyển lưu trữ ảnh sang Cloudflare R2 (`024`)**: Sử dụng bucket `lucid01` với mẫu **Transactional Outbox (`storage_cleanup_jobs`)** tách hoàn toàn network I/O ra khỏi PostgreSQL transaction và tự động thu gom object mồ côi.
- **Bảo mật & Tối ưu SQL (`026`)**: Thu hồi 100% quyền của `anon`/`authenticated` trên `public`, bổ sung 2 view báo cáo mới và 2 chỉ mục đạt `Index Only Scan`.

### Giai đoạn 6: Ổn định Đa trình duyệt, Đồng bộ Schema/RLS & Tối ưu UX (`2026-12-14 – 12-18` — `v1.1.1` → `v1.1.3`)
- **`v1.1.1` (`031`) & `v1.1.2` (`032–033`)**: Bổ sung bộ crop banner thương hiệu và ảnh bìa trang chủ không phá hủy ảnh gốc (tỉ lệ `16:9`), thiết kế lại trang danh bạ thương hiệu **Maison A–Z**, tối ưu nén ảnh WebP phía client tránh lỗi Vercel `413 Payload Too Large`, và khắc phục CLS trang `/brands` (`0.48491` → `0.00305`).
- **`v1.1.3` (`034–035`, `1cf686d`)**:
  - Migration `035_reconcile_schema_drift_and_rls.sql` hợp nhất 3 trigger bất biến định danh tài chính (`FINANCIAL_IDENTITY_IMMUTABLE` → HTTP `409`), bật RLS toàn bộ `49/49` bảng và đồng nhất `88` policy chuẩn.
  - Bọc nguyên tử toàn bộ `setupRoles.js` trong 1 transaction với cluster advisory lock `(8411, 1)` & `(8411, 2)`.
  - Tối ưu chia nhỏ bundle Vite 8 / Rolldown (lazy-load biểu đồ Recharts `ProfitBarChart` và các trang phụ, giảm chunk Dashboard `-93,4%`, `0` cảnh báo bundle).
  - Sửa khôi phục focus Modal/Drawer trên WebKit/Firefox/Chromium ở đủ 4 viewport, tách `pg.Pool` cho từng spec E2E (`createE2ePool`), đạt **`326/326` PASS** trên 3 engine trình duyệt.

### Giai đoạn 7: Hoàn thiện Nghiệp vụ Quản trị, Thùng rác, Selective Checkout & Mở rộng 641 Sản phẩm (`2026-12-20 – 12-21` — `v1.2.0`)
Đây là cột mốc hoàn thiện toàn diện về quản trị dữ liệu, bảo toàn lịch sử giao dịch và quy mô danh mục thực tế (`migrations 036–039`, commit `0c88681`, tag `v1.2.0`):
1. **Selective Checkout nghiêm ngặt (`036`)**:
   - Bỏ giới hạn giỏ hàng theo hạng để khách thoải mái lưu giỏ lớn, đồng thời áp dụng trần `30/40/50/70` triệu đồng cho **tiền hàng trước khuyến mãi** của mỗi đơn hàng chọn mua (không tính phí ship, tối đa 5 đơn `PENDING`).
   - Bắt buộc gửi danh sách `selectedCartItemIds` hợp lệ ở cả `POST /checkout/preview` và `POST /orders` (từ chối `400` nếu thiếu/rỗng/trùng, `409` nếu sai chủ sở hữu — chấm dứt hành vi tự thanh toán toàn giỏ); chỉ xóa các dòng đã mua khi đặt hàng thành công.
2. **Thùng rác & Khôi phục tập trung + Quy tắc Xóa an toàn (`037`, `039`)**:
   - Nút Xóa mặc định trên 11 nhóm dữ liệu danh mục chuyển sang lưu trữ có lý do và ghi nhật ký `data_lifecycle_audit` + bảng `recycle_bin` (bật RLS, phân tách rõ với trạng thái tạm ngừng kinh doanh độc lập).
   - Xử lý dây chuyền theo phạm vi xem trước (thương hiệu → sản phẩm → SKU; danh mục cha → danh mục con → sản phẩm/SKU), khôi phục đúng thứ tự phụ thuộc, không tự mở đơn đã hủy hay khuyến mãi hết hạn.
   - Xóa vĩnh viễn chỉ thực hiện từ `/admin/recycle-bin` có xác nhận riêng, chặn tuyệt đối khi bản ghi còn lịch sử đơn hàng/thanh toán/kho/tồn giữ chỗ, và tự động kích hoạt dọn object R2 không còn tham chiếu sau commit.
3. **Bảo toàn Lịch sử Mua hàng (`039`)**:
   - Bổ sung `brand_name_snapshot` và `image_url_snapshot` trên `order_items` (tự động chụp qua trigger `trg_snapshot_order_catalog`), bảo vệ ảnh lịch sử khỏi tiến trình dọn R2 và vô hiệu hóa thao tác mua lại với mặt hàng đã ngừng bán. Đơn đang giao (`SHIPPING`) và thu COD vẫn vận hành bình thường kể cả khi quản trị viên ngừng bán sản phẩm/thương hiệu.
4. **Chi tiết Phiếu kho & Xóa Phiếu nháp (`038`)**:
   - Lưu snapshot giá vốn bình quân trước/sau khi nhập kho, xây dựng trang chi tiết tập trung cho Phiếu nhập / Phiếu xuất / Kiểm kê kèm lịch sử biến động và cho phép xóa phiếu nháp an toàn có kiểm soát.
5. **Mở rộng Danh mục Thực tế lên `641` Sản phẩm & Tối ưu Hiệu năng/UI**:
   - Nhập mới và chuẩn hóa `586` ảnh WebP duy nhất lên Cloudflare R2 (`lucid01`), mở rộng production lên **`641` sản phẩm, `2.342` biến thể SKU, `684` ảnh WebP R2, `68` thương hiệu, `47` danh mục** cùng phiếu nhập kho chính thức `PN-20261221-DRIVE01` (`1.922` dòng, `37.885` đơn vị).
   - Qua kiểm toán trực tiếp trên bản sao 641 sản phẩm, tối ưu truy vấn `listPublicProducts` bằng `COUNT(*) OVER()` + `LATERAL` + `CDN-Cache-Control` (giảm độ trễ từ **`205,3 ms` → `8,9 ms`**, nhanh hơn **23 lần**), khắc phục cắt chữ số trục Y `ProfitBarChart`, lỗi ngắt từ nút thao tác bảng Sản phẩm và ngắt dòng số tiền/SKU trên phiếu kho 1.922 dòng.
   - Đạt **`362/362` test tự động PASS** (`196` Backend + `25` Frontend + `47×3` Playwright Chromium/Firefox/WebKit), áp dụng `036–039` lên Supabase Production (`16/16` bất biến = `0` vi phạm, `51/51` RLS, `0` lỗi bảo mật), triển khai Vercel Production (`dpl_DhNezzD7ehSzQYvdzkATCmLcx5UZ`, `READY` trong `20s`, `0` runtime errors) và vượt qua `17/17` màn hình xác minh trực tiếp trên `https://lucid-fashion-boutique.vercel.app`.

### Giai đoạn 8: Gia cố Bảo mật, Tối ưu PostgreSQL 17 & Nâng cấp Core Web Vitals (`2026-12-26 – 12-27` — `v1.3.0`)
Xuất phát từ cuộc kiểm toán toàn hệ thống 6 trụ cột (Tính năng, Hiệu năng, UX/UI, Bảo mật, Bảo trì & Chất lượng CSDL), phiên bản **`v1.3.0`** (`migrations 040–041`, commit `5b3c504`, tag `v1.3.0`) hoàn thiện toàn bộ 3 mức độ ưu tiên P0/P1/P2:
1. **Xóa vĩnh viễn Cascade bảo toàn 100% lịch sử (`040`)**: Thêm `17` cột snapshot trên chứng từ kho, `stock_movements`, `promotion_usages`, `return_items` kèm `6` `BEFORE INSERT` triggers và chuyển `12` FK lịch sử sang `ON DELETE SET NULL`, cho phép xóa vĩnh viễn 1 chạm từ Thùng rác trong khi giữ trọn vẹn đơn hàng, sổ cái và báo cáo bán chạy.
2. **Bảo mật Phiên đăng nhập & Phòng thủ Chiều sâu (`041`)**: Bổ sung bảng `#52 refresh_sessions` (RLS, 4 indexes) cho Refresh Token Rotation & phát hiện replay (`401 TOKEN_REVOKED`), đăng xuất từng thiết bị phía server; thu hồi `EXECUTE` của các hàm purge nội bộ `SECURITY DEFINER`, cố định `search_path`, bật `helmet` `X-Frame-Options: DENY`, kiểm tra `linkUrl` nội bộ, cô lập `STORAGE_DRIVER=local` khi test và chặn tắt xác thực TLS trên Production.
3. **Tối ưu PostgreSQL 17.12 & Edge Caching (`041`)**: Bổ sung **43 FK indexes** (đưa `unindexed_foreign_keys` từ `43 → 0`), **4 partial covering `INCLUDE` indexes**, `fn_vi_search_norm` + `extensions.pg_trgm` + **5 GIN trigram indexes** (`1,467 ms`), tối ưu `vw_monthly_profit` (`29,63 ms`, 4 `Index Only Scan`) và `fn_update_membership_policy` (set-based CTE); cung cấp `/products/featured` và `/products/variants/search` với `CDN-Cache-Control` (`X-Vercel-Cache: HIT`) cùng Vercel Schedule `r2-storage-cleanup` chạy mỗi giờ.
4. **Core Web Vitals, Kiến trúc & CI/CD**: Giảm CLS trang chủ Production xuống **`0.0006`** (từ `0.1177`), triệt tiêu ForcedReflow (`43 ms → 0 ms`), chuyển shimmer sang GPU `transform`, đạt Lighthouse Desktop & Mobile **A11y `100` / BP `100` / SEO `100`**; tách module sạch (`lifecycle.service.js`, `merchandising.service.js`, `SuggestionsManager.jsx`, `AccountProfileAndAddresses.jsx`, `utils/constants.js`), chuẩn hóa `docs/openapi.yaml` (`1.3.0`), bổ sung `sitemap.xml`, `llms.txt` và `.github/workflows/ci.yml`; triển khai Vercel `dpl_6auux8qV1E7kJ74i3oxSTLuGuuw4` (`READY` trong `21,9s`, `0` runtime errors).

---

## 4. Liên kết Tài liệu Chi tiết

- Đặc tả & thiết kế hệ thống: [SRS.md](SRS.md) · [PLAN.md](PLAN.md) · [DECISIONS.md](DECISIONS.md) · [use-cases.md](use-cases.md) · [dfd.md](dfd.md) · [state-machines.md](state-machines.md)
- Thiết kế CSDL & API: [ERD.md](ERD.md) · [DATA_DICTIONARY.md](DATA_DICTIONARY.md) · [NORMALIZATION.md](NORMALIZATION.md) · [openapi.yaml](openapi.yaml) · [database/README.md](../database/README.md)
- Kiểm thử, hiệu năng & vận hành: [TEST_REPORT.md](TEST_REPORT.md) · [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md) · [SECURITY.md](SECURITY.md) · [GIT_SECURITY.md](GIT_SECURITY.md) · [DEPLOYMENT.md](DEPLOYMENT.md) · [FINAL_REPORT.md](FINAL_REPORT.md)

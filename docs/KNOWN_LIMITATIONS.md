# LUCID — Giới hạn Phạm vi & Định hướng Mở rộng (Known Limitations)

## 1. Giới hạn cố ý theo Phạm vi SRS đã phê duyệt (In-Scope Boundaries)
Các hạng mục sau đây **không nằm trong phạm vi phiên bản hiện tại** theo `docs/SRS.md` & `docs/DECISIONS.md`:
- **Thanh toán**: Chỉ hỗ trợ thanh toán tiền mặt khi nhận hàng (**COD**); hoàn tiền cho yêu cầu trả hàng là **hoàn tiền mô phỏng** ghi nhận sổ sách (`refunds`), chưa tích hợp cổng thanh toán trực tuyến (VNPay, MoMo, Stripe).
- **Kho vận & Vận chuyển**: Mô hình một cửa hàng, một kho duy nhất; phí giao hàng tiêu chuẩn cố định `30.000 ₫` (miễn phí khi đạt chương trình `FREE_SHIPPING`); chưa tích hợp API hãng vận chuyển ngoài (GHN, GHTK, Viettel Post).
- **Kinh doanh & Tiện ích mở rộng**: Không triển khai đa nhà bán hàng (Marketplace), không tích điểm đổi quà hay khung chat thời gian thực; từ `v1.1.0` đã bổ sung hệ thống 4 hạng thành viên (Thành viên / Bạc / Vàng / Kim cương) dựa trên chi tiêu COD ròng để quản lý hạn mức đơn hàng.

## 2. Lưu ý Vận hành Môi trường Cloud Miễn phí & Hiện trạng Thực tế
- **Bản phát hành `v1.0.1` (`2026-12-06` — Final Security & Reliability Patch)**: Đã đóng hoàn toàn 2 giới hạn cuối cùng từ báo cáo kiểm toán (`M-04` và `L-02` → **`45 / 45 FIXED & VERIFIED`**):
  - **`M-04` (Đã khắc phục hoàn toàn)**: Đã nạp chứng chỉ CA chính thức `prod-ca-2021.crt` (`Supabase Root 2021 CA`, serial `6CBC4CA1DEB63F692D0A2024C67289C2D13D54F6`) qua `DB_SSL_CA_BASE64`, làm sạch `sslmode` xung đột trong `pg` 8.23 (`env.js`/`migrate.js`), xác minh trước trên Vercel Preview (`dpl_HbNtLrbk9MKv59xuBUr4Xcv6B9y5`, `/api/v1/ready` `200 OK`) và kích hoạt **`DB_SSL_REJECT_UNAUTHORIZED=true`** trên **Vercel Production**.
  - **`L-02` (Đã khắc phục hoàn toàn)**: Bổ sung `insertWithDocCodeRetry` bảo vệ bằng PostgreSQL `SAVEPOINT` (giới hạn `5` lần thử → `409 DOC_CODE_GENERATION_FAILED`) chỉ retry đúng tên constraint `UNIQUE` của mã chứng từ trên đủ 7 điểm `INSERT`, không retry xung đột khóa khác (`uq_orders_user_idempotency`) và không nhân đôi hiệu ứng phụ trong transaction (`doc_code_retry.test.js` `5/5 PASS`).
- **Rate-limiter trong bộ nhớ Serverless**: `authRateLimiter`, `loginAccountLimiter` (`IP + email`), `refreshLimiter` (`60 req/15p/IP`) và `changePasswordLimiter` (`10 req/15p/IP`) lưu bộ đếm trong bộ nhớ tiến trình Express; trên môi trường Vercel Serverless có thể đặt lại khi cold-start hoặc tách độc lập giữa các instance song song (phù hợp quy mô đồ án; khi vận hành production lưu lượng lớn nên chuyển sang Upstash Redis hoặc Vercel Firewall WAF).
- **Khôi phục tài khoản hash bcrypt cũ `> 72` byte UTF-8 (`DEC-26`)**: Các mật khẩu mới dùng `lucid-sha256-bcrypt-v1:` bảo toàn đủ 8–128 ký tự; các hash bcrypt thuần cũ có mật khẩu `<= 72` byte vẫn đăng nhập bình thường. Nếu tồn tại tài khoản cũ đặt mật khẩu `> 72` byte UTF-8, hệ thống trả mã lỗi tường minh `LEGACY_PASSWORD_RECOVERY_REQUIRED` và cần quản trị viên hỗ trợ đặt lại mật khẩu vì SRS không có luồng quên mật khẩu qua email công khai.
- **Trình duyệt kiểm thử E2E & kiểm chứng live**: Bộ Playwright E2E tự động đã kiểm chứng **đa trình duyệt** gồm **Chromium (`29/29 PASS`)**, **Firefox `159.0` (`7/7 PASS`)** và **WebKit `27.2` (`7/7 PASS`)** cùng bộ UAT 6 tác nhân (`10/10 PASS`) trên CSDL test cục bộ tách biệt (`lucid_test` & `lucid_e2e`). Kiểm chứng trực tuyến sau phát hành trên `https://lucid-fashion-boutique.vercel.app` luôn thực hiện ở chế độ **chỉ đọc** (và thử các ranh giới `400`/`401`/`403` không ghi dữ liệu) để tuyệt đối không tạo dữ liệu rác hay biến đổi giao dịch trong CSDL production.
- **GitHub Native Secret Scanning & Push Protection**: Repository công khai `hipeenut/LUCID` duy trì đồng thời 3 lớp bảo vệ: local Git hooks (`.githooks/pre-commit`, `.githooks/pre-push`), GitHub Actions CI (`.github/workflows/secret-scan.yml`) và cài đặt Native Secret Scanning & Push Protection trên GitHub Repository Settings.
- **Trạng thái Netlify dự phòng**: Bản Netlify cũ (`https://lucid-fashion-boutique.netlify.app`) trước đây từng gặp giới hạn credit gói miễn phí và hiện chỉ còn giữ cấu hình `netlify.toml` làm phương án dự phòng; kênh phát hành chính thức là **Vercel**.
- **Supabase Performance Info Lints**: 8 chỉ mục FK nóng đã được bổ sung ở migration `013` (`108` indexes); các cột `actor_id` / audit phụ còn lại không ảnh hưởng tải đồ án và sẽ bổ sung dần khi số bản ghi đạt hàng trăm nghìn dòng.

## 3. Khuyến nghị Mở rộng Sau Nghiệm thu (Post-MVP Roadmap)
1. **Thông báo Email giao dịch & Quên mật khẩu**: Tích hợp SMTP / Resend gửi email xác nhận đơn hàng COD, cập nhật trạng thái đổi trả và quy trình đặt lại mật khẩu có token hết hạn ngắn.
2. **Tích hợp vận chuyển & thanh toán mở rộng**: Mở rộng bảng `payments.method` và adapter giao vận khi nâng cấp sang phiên bản 2.0.
3. **Rate limiting phân tán**: Di chuyển bộ đếm rate-limit đăng nhập/refresh sang Upstash Redis hoặc Vercel Firewall khi vận hành nhiều instance serverless song song.


---

## 4. Hiện trạng & Lưu ý Vận hành Phiên bản `v1.2.0` (`2026-12-21`)
- **Trạng thái Production hiện hành**: Toàn bộ tính năng `v1.1.0` → `v1.2.0` (`migrations 001–014`, `020–039`, `51/51` RLS, Thùng rác & Khôi phục, Snapshot lịch sử đơn hàng, Chi tiết phiếu kho, Selective Checkout nghiêm ngặt) đã được triển khai chính thức trên `https://lucid-fashion-boutique.vercel.app` với **641 sản phẩm / 2.342 SKU / 684 ảnh WebP** trên Cloudflare R2 (`lucid01`).
- **Public URL Cloudflare R2 (`r2.dev` vs Custom Domain)**:
  - Bucket `lucid01` đang phân phối ảnh qua public endpoint `r2.dev` phù hợp quy mô đồ án học thuật. Khi mở rộng sang vận hành thương mại có lưu lượng lớn, nên gắn Custom Domain trên Cloudflare để tối ưu bộ nhớ đệm và không phụ thuộc giới hạn lưu lượng `r2.dev`.
- **Kiểm thử thao tác cảm ứng trên thiết bị vật lý**:
  - Bộ crop banner thương hiệu & hero (`touch-action: none`) đã được kiểm thử tự động bằng `PointerEvent` cảm ứng giả lập trên cả 3 engine Chromium, Firefox và WebKit (`390×844`, `hasTouch: true`), chưa kiểm thử trực tiếp trên điện thoại vật lý.
- **Snapshot đơn hàng cũ trước `v1.2.0`**:
  - Các dòng đơn phát sinh từ `v1.2.0` trở đi tự động lưu `brand_name_snapshot` và `image_url_snapshot` qua trigger `trg_snapshot_order_catalog`; các dòng đơn lịch sử trước `v1.2.0` không bị suy diễn/bịa lại dữ liệu ảnh cũ và hiển thị rõ thông tin gốc đã lưu.

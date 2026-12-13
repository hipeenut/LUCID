# LUCID — Giới hạn Phạm vi & Định hướng Mở rộng (Known Limitations)

## 1. Giới hạn cố ý theo Phạm vi SRS đã phê duyệt (In-Scope Boundaries)
Các hạng mục sau đây **không nằm trong phạm vi phiên bản hiện tại** theo `docs/SRS.md` & `docs/DECISIONS.md`:
- **Thanh toán**: Chỉ hỗ trợ thanh toán tiền mặt khi nhận hàng (**COD**); hoàn tiền cho yêu cầu trả hàng là **hoàn tiền mô phỏng** ghi nhận sổ sách (`refunds`), chưa tích hợp cổng thanh toán trực tuyến (VNPay, MoMo, Stripe).
- **Kho vận & Vận chuyển**: Mô hình một cửa hàng, một kho duy nhất; phí giao hàng tiêu chuẩn cố định `30.000 ₫` (miễn phí khi đạt chương trình `FREE_SHIPPING`); chưa tích hợp API hãng vận chuyển ngoài (GHN, GHTK, Viettel Post).
- **Kinh doanh & Hội viên**: Không triển khai đa nhà bán hàng (Marketplace), không tích điểm/hạng thành viên loyalty, không có khung chat thời gian thực.

## 2. Lưu ý Vận hành Môi trường Cloud Miễn phí & Hiện trạng Thực tế
- **Bản phát hành `v1.0.1` (`2026-12-06` — Final Security & Reliability Patch)**: Đã đóng hoàn toàn 2 giới hạn cuối cùng từ báo cáo kiểm toán (`M-04` và `L-02` → **`45 / 45 FIXED & VERIFIED`**):
  - **`M-04` (Đã khắc phục hoàn toàn)**: Đã nạp chứng chỉ CA chính thức `prod-ca-2021.crt` (`Supabase Root 2021 CA`, serial `6CBC4CA1DEB63F692D0A2024C67289C2D13D54F6`) qua `DB_SSL_CA_BASE64`, làm sạch `sslmode` xung đột trong `pg` 8.23 (`env.js`/`migrate.js`), xác minh trước trên Vercel Preview (`dpl_HbNtLrbk9MKv59xuBUr4Xcv6B9y5`, `/api/v1/ready` `200 OK`) và kích hoạt **`DB_SSL_REJECT_UNAUTHORIZED=true`** trên **Vercel Production**.
  - **`L-02` (Đã khắc phục hoàn toàn)**: Bổ sung `insertWithDocCodeRetry` bảo vệ bằng PostgreSQL `SAVEPOINT` (giới hạn `5` lần thử → `409 DOC_CODE_GENERATION_FAILED`) chỉ retry đúng tên constraint `UNIQUE` của mã chứng từ trên đủ 7 điểm `INSERT`, không retry xung đột khóa khác (`uq_orders_user_idempotency`) và không nhân đôi hiệu ứng phụ trong transaction (`doc_code_retry.test.js` `5/5 PASS`).
- **Rate-limiter trong bộ nhớ Serverless**: `authRateLimiter`, `loginAccountLimiter` (`IP + email`), `refreshLimiter` (`60 req/15p/IP`) và `changePasswordLimiter` (`10 req/15p/IP`) lưu bộ đếm trong bộ nhớ tiến trình Express; trên môi trường Vercel Serverless có thể đặt lại khi cold-start hoặc tách độc lập giữa các instance song song (phù hợp quy mô đồ án; khi vận hành production lưu lượng lớn nên chuyển sang Upstash Redis hoặc Vercel Firewall WAF).
- **Khôi phục tài khoản hash bcrypt cũ `> 72` byte UTF-8 (`DEC-26`)**: Các mật khẩu mới dùng `lucid-sha256-bcrypt-v1:` bảo toàn đủ 8–128 ký tự; các hash bcrypt thuần cũ có mật khẩu `<= 72` byte vẫn đăng nhập bình thường. Nếu tồn tại tài khoản cũ đặt mật khẩu `> 72` byte UTF-8, hệ thống trả mã lỗi tường minh `LEGACY_PASSWORD_RECOVERY_REQUIRED` và cần quản trị viên hỗ trợ đặt lại mật khẩu vì SRS không có luồng quên mật khẩu qua email công khai.
- **Trình duyệt kiểm thử E2E & kiểm chứng live**: Bộ Playwright E2E tự động đã kiểm chứng **đa trình duyệt** gồm **Chromium (`29/29 PASS`)**, **Firefox `159.0` (`7/7 PASS`)** và **WebKit `27.2` (`7/7 PASS`)** cùng bộ UAT 6 tác nhân (`10/10 PASS`) trên CSDL test cục bộ tách biệt (`lucid_test` & `lucid_e2e`). Kiểm chứng trực tuyến sau phát hành trên `https://lucid-fashion-boutique.vercel.app` luôn thực hiện ở chế độ **chỉ đọc** (và thử các ranh giới `400`/`401`/`403` không ghi dữ liệu) để tuyệt đối không tạo dữ liệu rác hay biến đổi giao dịch trong CSDL production.
- **GitHub Native Secret Scanning & Push Protection**: Repository công khai `iamhailam/LUCID` đã kích hoạt và vượt qua GitHub Actions `Secret Scanning & Git Security` (`.github/workflows/secret-scan.yml`) cùng local Git hooks (`.githooks/pre-commit`, `.githooks/pre-push`); riêng cài đặt native GitHub **Secret Scanning & Push Protection** trên tab `Settings → Code security` yêu cầu xác thực tài khoản chủ sở hữu repository xác nhận thủ công (do môi trường agent không đăng nhập `gh auth`).
- **Trạng thái Netlify dự phòng**: Bản Netlify cũ (`https://lucid-fashion-boutique.netlify.app`) trước đây từng gặp giới hạn credit gói miễn phí và hiện chỉ còn giữ cấu hình `netlify.toml` làm phương án dự phòng; kênh phát hành chính thức là **Vercel**.
- **Supabase Performance Info Lints**: 8 chỉ mục FK nóng đã được bổ sung ở migration `013` (`108` indexes); các cột `actor_id` / audit phụ còn lại không ảnh hưởng tải đồ án và sẽ bổ sung dần khi số bản ghi đạt hàng trăm nghìn dòng.

## 3. Khuyến nghị Mở rộng Sau Nghiệm thu (Post-MVP Roadmap)
1. **Thông báo Email giao dịch & Quên mật khẩu**: Tích hợp SMTP / Resend gửi email xác nhận đơn hàng COD, cập nhật trạng thái đổi trả và quy trình đặt lại mật khẩu có token hết hạn ngắn.
2. **Tích hợp vận chuyển & thanh toán mở rộng**: Mở rộng bảng `payments.method` và adapter giao vận khi nâng cấp sang phiên bản 2.0.
3. **Rate limiting phân tán**: Di chuyển bộ đếm rate-limit đăng nhập/refresh sang Upstash Redis hoặc Vercel Firewall khi vận hành nhiều instance serverless song song.


---

## 4. Cập nhật Giới hạn & Hiện trạng Phiên bản `v1.1.0` (`2026-12-13`)
- **Mở rộng phạm vi đã hoàn tất trên Staging**: Hệ thống **Hạng thành viên 4 bậc** (`Thành viên` / `Bạc` / `Vàng` / `Kim cương`), **Strict Cart Limit** (`30/40/50/60` SKU), **Order Value Limit** (`30/40/50/70` triệu VND), **Tối đa 5 đơn `PENDING`**, tích hợp **Cloudflare R2** (`lucid01`) và bộ dữ liệu thực tế CC BY 4.0 (`649` SP / `695` ảnh WebP / `6.968` bản ghi nghiệp vụ) đã hoàn thiện và vượt qua kiểm thử đầy đủ trên staging/local (không bổ sung hệ thống điểm thưởng loyalty ngoài yêu cầu).
- **Trạng thái Cutover Production (Chờ xác nhận riêng của chủ dự án)**:
  - Supabase production (`lucid-fashion`), Cloudflare R2 prefix cũ `products/` (`2.000` objects đã sao lưu đủ SHA-256) và Vercel production (`https://lucid-fashion-boutique.vercel.app`) hiện **chưa thực hiện thao tác phá hủy/reset hay triển khai `v1.1.0`** nhằm tuyệt đối không làm mất hoặc trống dữ liệu trước khi chủ dự án duyệt kế hoạch cutover.
- **Public URL Cloudflare R2 (`r2.dev` vs Custom Domain)**:
  - Tài khoản Cloudflare hiện tại có `0` zone `ACTIVE` (chưa gắn custom domain cho bucket `lucid01`). Staging sử dụng URL công khai `r2.dev` (được phép phục vụ demo học thuật nhưng có giới hạn lưu lượng của Cloudflare; khi vận hành production thực tế khuyến nghị gắn Custom Domain thuộc sở hữu dự án mà không tự phát sinh chi phí).
- **Dữ liệu mô phỏng được gắn nhãn minh bạch**:
  - Thông tin sản phẩm & ảnh đến từ hai nguồn CC BY 4.0 (`Zenodo/Wargön v3` và `Amazon Berkeley Objects`) có truy vết đầy đủ; giá bán VND (`catalog_price_basis = 'SIMULATED_VND'`, hiển thị nhãn **Giá mô phỏng**), nhà cung cấp, giá nhập, tồn kho và giao dịch thử nghiệm staging là dữ liệu mô phỏng phục vụ đồ án CSDL. Một số nhãn màu gốc từ ABO giữ nguyên mã màu nguồn (ví dụ `69155#black`, `V038`, `grijs`) để tránh bịa đặt thuộc tính.
- **GitHub Native Secret Scanning & Push Protection**:
  - Local Git hooks và GitHub Actions `secret-scan.yml` hoạt động đầy đủ (`0` secrets); cài đặt native Secret Scanning, Push Protection và Branch Protection cho `main` trên GitHub cần chủ sở hữu repo kích hoạt trực tiếp trên giao diện Settings.

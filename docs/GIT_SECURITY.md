# LUCID — Git & GitHub Secret Protection Policy

> Tài liệu bảo mật Git lâu dài của dự án LUCID (duy trì từ `v1.0.0` đến `v1.2.0`). Toàn bộ cơ chế quét bí mật hoạt động tự động trên máy cục bộ và CI trước mọi commit/push.

## 1. Phân loại Thông tin Bí mật vs Cấu hình Công khai

### 1.1. Tuyệt đối KHÔNG BAO GIỜ commit hoặc push lên Git/GitHub
- File `.env` chứa giá trị thật (`.env`, `backend/.env`, `frontend/.env`, `.env.local`, `.env.*.local`).
- Chuỗi kết nối cơ sở dữ liệu chứa mật khẩu (`DATABASE_URL`, `postgresql://<user>:<password>@<host>:5432/<db>`, `postgres://...`).
- Mật khẩu PostgreSQL (`DB_PASSWORD`, `TEST_DB_PASSWORD`, `DB_APP_PASSWORD`, `DB_OWNER_PASSWORD`, `DB_REPORT_PASSWORD`, `POSTGRES_PASSWORD`).
- Khóa bí mật dịch vụ Cloud: Supabase `service_role` / `sb_secret_*`, Vercel Access Token, `BLOB_READ_WRITE_TOKEN`, GitHub PAT (`ghp_*`, `github_pat_*`), Cloudinary `CLOUDINARY_API_SECRET` / `cloudinary://...`.
- Khóa ký JWT & phiên: `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, cookie phiên `lucid_access_token` / `lucid_refresh_token`.
- Private keys & chứng chỉ: `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.jks`, `id_rsa`, `id_ed25519`.
- Tệp xác thực & trạng thái phiên trình duyệt: `*credentials*.json`, `*service-account*.json`, `storageState*.json`, `playwright/.auth/`, `cookies*.json`, `*.har`.
- Mật khẩu tài khoản kiểm thử hoặc production (`SEED_DEMO_PASSWORD`), bản sao lưu/dump CSDL (`*.dump`, `*.sql.bak`, `*.backup`), file log hoặc ảnh chụp màn hình/trace làm lộ thông tin xác thực, tệp cấu hình cục bộ chứa khóa/token bí mật (`*.secret.json`, `*.local.json`).

### 1.2. Cấu hình Công khai Được Phép Lưu Trong Repository
- `.env.example`, `backend/.env.example`, `frontend/.env.example`: **chỉ** chứa tên biến và giá trị minh họa an toàn (`change_me_*`, `replace_with_*`, `<project_ref>`).
- URL công khai (`https://lucid-fashion-boutique.vercel.app`), cấu hình build/deploy không chứa secret (`vercel.json`, `netlify.toml`, `render.yaml`, `docker-compose.yml`).
- Lưu ý: Supabase publishable/anon key (nếu sau này sử dụng ở client) chỉ được xem là công khai khi toàn bộ bảng đã bật RLS đúng chuẩn; kiến trúc hiện tại của LUCID truy cập Supabase qua Backend Express nên **không cần** đặt khóa Supabase ở frontend.

## 2. Cơ chế Bảo vệ Tự động Đã Triển khai

| Lớp bảo vệ | Tệp cấu hình | Phạm vi chặn |
| --- | --- | --- |
| **Git Ignore** | `.gitignore` | Ngăn theo dõi `.env*` (trừ `*.env.example`), khóa riêng, JSON xác thực, `storageState`, `*.dump`, `*.log`, `backend/uploads/*`, `.vercel/`, `.supabase/`, `test-results/`, `playwright-report/`. |
| **Gitleaks Policy** | `.gitleaks.toml` | Mở rộng bộ quy tắc chuẩn Gitleaks với các quy tắc riêng của LUCID (PostgreSQL URI, Supabase secret, Vercel Blob token, Cloudinary secret, JWT/DB/seed secret, cookie JWT). |
| **Standalone Scanner** | `scripts/secret-scan.mjs` | Chạy đồng thời bộ kiểm tra tên file cấm + regex bí mật (không phụ thuộc bên thứ ba, luôn ẩn giá trị bí mật) và gọi `gitleaks` khi có sẵn trên máy. |
| **Git Pre-Commit Hook** | `.githooks/pre-commit` | Tự động chạy `node scripts/secret-scan.mjs --staged` trước mọi lệnh `git commit`. |
| **Git Pre-Push Hook** | `.githooks/pre-push` | Tự động chạy `node scripts/secret-scan.mjs --push` trên các commit chuẩn bị đẩy và toàn bộ file đang track trước mọi lệnh `git push`. |
| **GitHub Actions CI** | `.github/workflows/secret-scan.yml` | Chạy tự động trên mọi `push` và `pull_request` bằng cả `scripts/secret-scan.mjs --repo` và `gitleaks/gitleaks-action@v2` (`fetch-depth: 0`). |

### Kích hoạt Git Hooks trên máy mới
```powershell
npm run security:hooks:install
npm run security:scan
```

### Bật GitHub Secret Scanning & Push Protection (Khuyến nghị bắt buộc trên GitHub UI)
Vì repository `hipeenut/LUCID` là **public**, cần duy trì bật cả hai tính năng miễn phí tại:
`GitHub → Settings → Code security and analysis → Secret scanning (Enabled) + Push protection (Enabled)`.

## 3. Quy trình Chuẩn Bắt buộc Trước Mọi Lần Commit & Push

```text
CHECK GIT STATUS → REVIEW DIFF → REVIEW STAGED FILES → SECRET SCAN → TEST → COMMIT → PRE-PUSH CHECK → PUSH → VERIFY
```

- Không xem `.gitignore` là đủ để bảo vệ file đã từng được Git theo dõi (`git ls-files` phải luôn được kiểm tra).
- Tuyệt đối không dùng `--no-verify` hoặc vô hiệu hóa secret scanning chỉ để commit/push thành công.

## 4. Quy trình Ứng phó Khi Phát hiện Lộ Secret

1. **Dừng ngay** thao tác commit hoặc push.
2. **Xác định loại thông tin bị lộ** (tuyệt đối không dán giá trị secret thật vào báo cáo, chat, issue hoặc log).
3. **Loại bỏ secret** khỏi staged/working tree (chuyển sang `.env` local bị ignore hoặc secret store của Vercel/Supabase).
4. **Kiểm tra lịch sử Git**: chạy `npm run security:scan` và `gitleaks git --redact --no-banner`.
5. **Nếu secret từng bị đẩy lên remote công khai**: lập tức **thu hồi (revoke) và xoay vòng (rotate)** mật khẩu/token/key tương ứng trên Supabase, Vercel, Cloudinary hoặc GitHub; kiểm tra ảnh hưởng tới biến môi trường production trước khi cập nhật.
6. **Không tự ý rewrite Git history hoặc `git push --force`** khi chưa có sự đồng ý và kế hoạch phối hợp rõ ràng của chủ repository.

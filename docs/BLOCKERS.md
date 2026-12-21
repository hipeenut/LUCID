# LUCID — Nhật ký Trở ngại Hạ tầng (Blockers)

Nhật ký ghi nhận các trở ngại về hạ tầng hoặc tài khoản dịch vụ bên ngoài phát sinh trong quá trình phát triển và triển khai dự án.

## Danh sách Trở ngại

| Mã | Mốc / Giai đoạn | Trạng thái | Mô tả trở ngại | Phương án xử lý đã hoàn tất |
|---|---|---|---|---|
| `BLK-01` | `T30` (Triển khai online đợt 1) | **RESOLVED** (`2026-12-02`) | Chờ thiết lập kết nối dịch vụ cloud công khai cho đợt triển khai đầu tiên. | Hoàn tất triển khai full-stack đợt 1 trên Netlify + Supabase PostgreSQL 17 (`pedlnlxjntiyilhfaium`), sau đó chuyển chính thức sang **Vercel Full-Stack** (`https://lucid-fashion-boutique.vercel.app`) từ `2026-12-03` và **Cloudflare R2 (`lucid01`)** từ `v1.1.0`. |
| `BLK-02` | `v1.1.3` (Kiểm thử ghi/xóa R2 thực `F08`) | **RESOLVED** (`2026-12-18`) | Trước khi có bucket staging riêng, không ghi/xóa thử nghiệm trên bucket production `lucid01`. | Thiết lập bucket staging cô lập (`lucid-v113-staging`) với prefix thử nghiệm riêng; kiểm thử đầy đủ upload, thay ảnh, bảo vệ ảnh tham chiếu, retry/backoff và cleanup trong `v1.1.3` và `v1.2.0`. |

> [!TIP]
> Tính đến bản phát hành chính thức **`v1.2.0` (`2026-12-21`)**, dự án có **`0` trở ngại còn mở**; toàn bộ hạ tầng Supabase (`039`), Cloudflare R2 (`lucid01`) và Vercel Production (`https://lucid-fashion-boutique.vercel.app`) đang vận hành ổn định.

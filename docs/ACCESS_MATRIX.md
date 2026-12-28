# ACCESS_MATRIX.md — LUCID | Ma Trận Phân Quyền RBAC, Ownership & Quyền CSDL

> **Ngày lập**: 2026-12-02 | **Task nguồn**: `T01`
> **Nguồn sự thật**: [SRS.md](SRS.md) §2.1 & §9.3, [DECISIONS.md](DECISIONS.md) (`DEC-06`, `DEC-20`).
> **Nguyên tắc vàng**: Mọi kiểm tra xác thực, vai trò (`RBAC`) và quyền sở hữu (`Ownership`) bắt buộc thực thi **tại Backend Express** và bổ trợ bởi **3 DB roles** ở PostgreSQL. Việc ẩn/hiện menu ở Frontend chỉ mang tính trải nghiệm người dùng, **không thay thế bảo vệ ở Server**.
> **Đồng bộ `v1.3.0` (`2026-12-28`)**: Schema **52 bảng** (`36` migrations `001–014`, `020–041`) đều bật RLS (**`52/52`**, `91` policy chuẩn trên local / `96` policy trên Supabase sau migration `041`, cộng thêm `5` policy `lucid_vercel_*`: `flash_sales`, `hero_banners`, `recommended_products`, `data_lifecycle_audit`, `recycle_bin`). Bảng `refresh_sessions` (`041`) bật RLS và cấp quyền `SELECT/INSERT/UPDATE/DELETE` riêng cho `lucid_app` (từ chối hoàn toàn `lucid_report_reader`, `anon`, `authenticated`). Đã thu hồi quyền `EXECUTE` trên các hàm xóa vĩnh viễn nội bộ `SECURITY DEFINER` (`fn_purge_variant_internal`, `fn_purge_product_internal`, `fn_sku_purge_blocker`, `fn_lifecycle_sku_safe`) khỏi `PUBLIC`/`lucid_app`/`lucid_vercel`/`lucid_report_reader`, cũng như thu hồi `INSERT`/`UPDATE` dư trên `schema_migrations` và 3 bảng provenance khỏi `lucid_app`/`lucid_vercel`. `setupRoles.js` chạy nguyên tử trong một transaction với cluster advisory lock `(8411, 1)` và `(8411, 2)`.

---

## 1. Pipeline Kiểm tra Quyền tại Backend

```mermaid
flowchart LR
  REQ["HTTP Request"] --> RL["Rate Limit & CORS"]
  RL --> AUTH["authenticate\n(Verify JWT + users.status = ACTIVE\n+ token_version khớp DB)"]
  AUTH --> CSRF["CSRF Double-Submit\n(với mutation dùng Cookie)"]
  CSRF --> RBAC["requireRoles(...)\n(Kiểm tra user_roles)"]
  RBAC --> OWN["requireOwnership\n(user_id === req.user.userId\ncho dữ liệu cá nhân)"]
  OWN --> DTO["Explicit SELECT / DTO\n(Chặn rò rỉ password_hash,\naverage_cost, unit_cost)"]
```

- **Mã lỗi chuẩn hóa**:
  - `401 UNAUTHORIZED`: Chưa đăng nhập, token sai/hết hạn, hoặc `token_version` đã thay đổi (do đổi mật khẩu/khóa tài khoản/đăng xuất).
  - `403 FORBIDDEN`: Đã đăng nhập nhưng thiếu vai trò phù hợp, tài khoản bị khóa (`LOCKED`), vi phạm ownership (IDOR), hoặc thiếu/sai CSRF token.
  - `404 NOT_FOUND`: Tài nguyên không tồn tại (có thể trả `403` hoặc `404` nhất quán theo hợp đồng `openapi.yaml` ở `T02` để chống dò ID).

---

## 2. Ma trận Phân quyền Chi tiết theo Tài nguyên & Hành động (API Level)

**Ký hiệu**:
- `✅` = Được phép toàn phần.
- `OWN` = Chỉ được phép trên tài nguyên thuộc sở hữu của chính user (`resource.user_id = req.user.userId`).
- `R` = Chỉ đọc (`GET`), không được tạo/sửa/xóa.
- `❌` = Bị từ chối (`401` với `GUEST`, `403` với vai trò đã đăng nhập).

### 2.1. Xác thực, Tài khoản & Hồ sơ (`FR-01`)

| Tài nguyên / Hành động | `GUEST` | `CUSTOMER` | `WAREHOUSE_STAFF` | `ORDER_STAFF` | `PROMOTION_STAFF` | `ADMIN` | Quy tắc bổ sung |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | --- |
| Đăng ký (`POST /auth/register`) | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | Hardcode chỉ gán vai trò `CUSTOMER` |
| Đăng nhập / Refresh / Đăng xuất | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | Rate limit đăng nhập; `logout` xóa cookie |
| Xem/Sửa hồ sơ mình, Đổi mật khẩu | ❌ | `OWN` | `OWN` | `OWN` | `OWN` | `OWN` | Đổi MK tăng `token_version` |
| CRUD Sổ địa chỉ cá nhân (`/addresses`) | ❌ | `OWN` | ❌ | ❌ | ❌ | ❌ | Kiểm `addresses.user_id = userId` |
| Xem danh sách khách hàng (`/admin/customers`) | ❌ | ❌ | ❌ | `R` *(theo đơn)* | ❌ | ✅ | Không trả `password_hash` |
| CRUD Nhân viên, gán vai trò, khóa/mở khóa (`/admin/users`) | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | Không tự khóa/gỡ `ADMIN` cuối cùng |

### 2.2. Sản phẩm & Catalog (`FR-02`)

| Tài nguyên / Hành động | `GUEST` | `CUSTOMER` | `WAREHOUSE_STAFF` | `ORDER_STAFF` | `PROMOTION_STAFF` | `ADMIN` | Quy tắc bổ sung |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | --- |
| Xem catalog công khai (`/products`, `/categories`, `/brands`, `/flash-sales`) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | Chỉ trả `ACTIVE`; **cấm trả giá vốn** |
| Xem danh sách SP/SKU trong Admin (`/admin/products`, `/variants`) | ❌ | ❌ | `R` | `R` | `R` | ✅ | Chỉ `WAREHOUSE_STAFF` & `ADMIN` thấy `average_cost` |
| CRUD Danh mục, Thương hiệu, Màu, Size, Sản phẩm, Biến thể, Ảnh | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | Tạo SKU tự tạo `inventory`; soft deactivate |

### 2.3. Kho hàng & Giá vốn (`FR-03`)

| Tài nguyên / Hành động | `GUEST` | `CUSTOMER` | `WAREHOUSE_STAFF` | `ORDER_STAFF` | `PROMOTION_STAFF` | `ADMIN` | Quy tắc bổ sung |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | --- |
| CRUD Nhà cung cấp (`/admin/suppliers`) | ❌ | ❌ | ✅ | ❌ | ❌ | ✅ | Soft deactivate nếu đã có phiếu nhập |
| Xem tồn kho chi tiết (`on_hand`/`reserved`/`available`/`average_cost`), lịch sử `stock_movements`, chỉnh ngưỡng cảnh báo | ❌ | ❌ | ✅ | ❌ | ❌ | ✅ | Giá vốn tuyệt đối không lộ sang `CUSTOMER`/`ORDER_STAFF`/`PROMOTION_STAFF` |
| Lập & Chốt phiếu Nhập kho (`DRAFT → POSTED`) | ❌ | ❌ | ✅ | ❌ | ❌ | ✅ | Sau `POSTED` bất biến với mọi vai trò |
| Lập & Chốt phiếu Xuất kho (Theo đơn `PACKING` & Ngoài đơn) | ❌ | ❌ | ✅ | ❌ | ❌ | ✅ | **Tách nhiệm vụ**: `ORDER_STAFF` đóng gói, `WAREHOUSE_STAFF` xuất kho |
| Kiểm kê & Duyệt điều chỉnh tồn kho (`stock_checks`) | ❌ | ❌ | ✅ | ❌ | ❌ | ✅ | Kiểm stale count & `counted_qty >= reserved` |
| Nhận & Kiểm tra hàng trả (`RECEIVED → INSPECTED`) & Đối soát hàng hoàn giao thất bại (`reconcile-return`) | ❌ | ❌ | ✅ | ❌ | ❌ | ✅ | Chỉ kho mới được cộng `on_hand` hàng đạt |

### 2.4. Mua sắm, Giỏ hàng & Khuyến mãi (`FR-04`, `FR-05`)

| Tài nguyên / Hành động | `GUEST` | `CUSTOMER` | `WAREHOUSE_STAFF` | `ORDER_STAFF` | `PROMOTION_STAFF` | `ADMIN` | Quy tắc bổ sung |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | --- |
| Yêu thích (`/wishlists`), Giỏ hàng (`/cart`), Preview (`/checkout/preview`), Đặt đơn COD (`POST /orders`) | ❌ | `OWN` | ❌ | ❌ | ❌ | ❌ | Bắt buộc tài khoản `CUSTOMER` (nếu nhân viên muốn mua thử dùng tài khoản khách riêng) |
| Xem danh sách KM & Voucher trong Admin | ❌ | ❌ | ❌ | `R` | ✅ | ✅ | — |
| CRUD 5 loại KM, phạm vi SKU, quà tặng, mã Voucher, Bật/Tắt | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ | Chặn xóa nếu đã có `promotion_usages` |

### 2.5. Đơn hàng, COD, Đổi trả & Đánh giá (`FR-06`, `FR-07`)

| Tài nguyên / Hành động | `GUEST` | `CUSTOMER` | `WAREHOUSE_STAFF` | `ORDER_STAFF` | `PROMOTION_STAFF` | `ADMIN` | Quy tắc bổ sung |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | --- |
| Xem danh sách & chi tiết đơn hàng cá nhân (`/orders`) | ❌ | `OWN` | ❌ | ❌ | ❌ | ❌ | Không trả `unit_cost` |
| Khách tự hủy đơn (`PENDING`/`CONFIRMED`) | ❌ | `OWN` | ❌ | ❌ | ❌ | ❌ | Bị chặn nếu đơn đã từ `PACKING` trở đi |
| Xem danh sách & chi tiết đơn hàng Admin (`/admin/orders`) | ❌ | ❌ | `R` *(để xuất/nhận hoàn)* | ✅ | ❌ | ✅ | `ORDER_STAFF` không xem `unit_cost`/`average_cost` |
| Xác nhận (`CONFIRMED`), Đóng gói (`PACKING`), Giao hàng (`SHIPPING`), Đã giao (`DELIVERED`), Giao thất bại (`DELIVERY_FAILED`), Giao lại | ❌ | ❌ | ❌ | ✅ | ❌ | ✅ | `PACKING → SHIPPING` yêu cầu đã có phiếu xuất `POSTED` từ kho |
| Xác nhận thu COD & Hoàn thành (`COMPLETED`) | ❌ | ❌ | ❌ | ✅ | ❌ | ✅ | Idempotent, chỉ khi đơn đã `DELIVERED` |
| Nhân viên hủy đơn (`PENDING`/`CONFIRMED`/`PACKING` trước xuất, hoặc `DELIVERY_FAILED` sau đối soát kho) | ❌ | ❌ | ❌ | ✅ | ❌ | ✅ | Bắt buộc ghi lý do; `DELIVERY_FAILED` yêu cầu `return_reconciled_at IS NOT NULL` |
| Khách gửi yêu cầu Đổi/Trả (≤ 7 ngày) & xem tiến độ (`/returns`) | ❌ | `OWN` | ❌ | ❌ | ❌ | ❌ | Kiểm ownership + hạn 7 ngày + SL còn lại |
| Duyệt / Từ chối đổi trả (`APPROVED`/`REJECTED`), Hoàn tiền mô phỏng (`refunds`), Tạo đơn thay thế (`EXCHANGE`) | ❌ | ❌ | ❌ | ✅ | ❌ | ✅ | Hoàn tiền & tạo đơn thay thế chỉ sau khi kho `INSPECTED` |
| Tạo / Sửa đánh giá sản phẩm (`/reviews`) | ❌ | `OWN` | ❌ | ❌ | ❌ | ❌ | Chỉ khi đơn `DELIVERED`/`COMPLETED` & 1 review/`order_item` |
| Ẩn / Khôi phục đánh giá vi phạm (`/admin/reviews/:id/status`) | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | Không xóa vật lý |

### 2.6. Báo cáo & Thống kê (`FR-08`)

| Nhóm Báo cáo (`/api/v1/admin/reports/*`) | `CUSTOMER` | `WAREHOUSE_STAFF` | `ORDER_STAFF` | `PROMOTION_STAFF` | `ADMIN` |
| --- | :---: | :---: | :---: | :---: | :---: |
| Doanh thu ngày/tháng/năm (`revenue`) | ❌ | ❌ | ❌ | ❌ | ✅ |
| Lợi nhuận gộp & COGS (`profit`) | ❌ | ❌ | ❌ | ❌ | ✅ |
| Sản phẩm bán chạy (`best-sellers`) | ❌ | ❌ | ❌ | ❌ | ✅ |
| Thống kê khách hàng (`customers`) | ❌ | ❌ | ❌ | ❌ | ✅ |
| Tồn kho, giá trị tồn & cảnh báo tồn thấp (`inventory`, `low-stock`) | ❌ | ✅ | ❌ | ❌ | ✅ |
| Hiệu quả khuyến mãi (`promotions`) | ❌ | ❌ | ❌ | ✅ | ✅ |
| Thống kê trạng thái đơn hàng (`order-status`) | ❌ | ❌ | ✅ | ❌ | ✅ |

---

## 3. Ranh giới Dữ liệu Nhạy cảm (Field-Level Visibility)

| Trường dữ liệu nhạy cảm | Ai được phép thấy? | Ai bị cấm tuyệt đối? |
| --- | --- | --- |
| `users.password_hash`, `users.token_version` | **Không một API nào được trả về** (chỉ dùng nội bộ Server) | Tất cả (`GUEST`, `CUSTOMER`, mọi Staff & `ADMIN`) |
| `inventory.average_cost`, `stock_receipt_items.unit_cost`, `stock_issue_items.unit_cost`, `order_items.unit_cost`, `stock_movements.cost` | Chỉ `WAREHOUSE_STAFF` và `ADMIN` (qua endpoint nội bộ kho/báo cáo lợi nhuận) | `GUEST`, `CUSTOMER`, `ORDER_STAFF`, `PROMOTION_STAFF` |
| Dữ liệu cá nhân người khác (`addresses`, `carts`, `orders`, `returns`, `wishlists`) | Chỉ chính chủ (`OWN`) hoặc nhân viên có nghiệp vụ liên quan (`ORDER_STAFF`/`ADMIN`) | Mọi `CUSTOMER` khác (`TC-15` IDOR) |
| Stack trace, tên ràng buộc SQL nội bộ, biến môi trường `.env` | Chỉ log máy chủ cục bộ (đã redact secret) | Mọi phản hồi HTTP API |

---

## 4. Ma trận Phân quyền Tầng Cơ sở Dữ liệu (3 DB Roles — SRS §9.3)

| DB Role | Vai trò sử dụng | Quyền Schema / DDL (`CREATE`/`ALTER`/`DROP`) | Quyền Bảng (`SELECT`/`INSERT`/`UPDATE`/`DELETE`) | Quyền `Views` & `Functions`/`Procedures` |
| --- | --- | :---: | --- | --- |
| `lucid_owner` | Chỉ dùng khi chạy migration (`T04`) & quản trị DBA | ✅ (chủ sở hữu schema `public` / các bảng LUCID) | ✅ Toàn quyền sở hữu | ✅ Toàn quyền tạo/sửa |
| `lucid_app` | Tài khoản kết nối chính của Backend Express (`pg.Pool`) | ❌ (`REVOKE CREATE ON SCHEMA public`) | `SELECT`, `INSERT`, `UPDATE` trên bảng nghiệp vụ; `DELETE` chỉ cấp có giới hạn trên bảng nháp/tạm/phiên (`cart_items`, `wishlists`, `addresses`, `user_saved_vouchers`, `product_images`, `refresh_sessions`, dòng chứng từ `DRAFT` kèm trigger chặn sửa/xóa sau khi chốt); `SELECT`-only trên `recycle_bin` và `data_lifecycle_audit` (mọi lưu trữ/khôi phục/xóa vĩnh viễn đi qua `fn_recycle`/`fn_delete_lifecycle`); **thu hồi `DELETE` trên toàn bộ bảng lịch sử/kế toán và 11 bảng danh mục lưu trữ** | `SELECT` trên **12 Views** (`security_invoker = true`); `EXECUTE` trên các Functions/Procedures công khai (đã thu hồi `EXECUTE` khỏi `fn_purge_*_internal`, `fn_sku_purge_blocker`, `fn_lifecycle_sku_safe`) |
| `lucid_report_reader` | Tài khoản chỉ đọc phục vụ báo cáo / kiểm tra an toàn | ❌ | Chỉ `SELECT` các bảng báo cáo & cột không nhạy cảm của `users` (`user_id, full_name, email, status`) — **tuyệt đối từ chối `password_hash`, `token_version`, `phone`, `refresh_sessions`, `addresses`, `schema_migrations` và mọi quyền ghi/xóa** | Chỉ **`SELECT` trên 12 Views báo cáo** (`REVOKE INSERT, UPDATE, DELETE, TRUNCATE`; **thu hồi `EXECUTE` trên toàn bộ Functions/Procedures**) |


---

## Phụ lục v1.1.0 — Ma trận Phân quyền cho Thành viên, Giới hạn Giỏ/Đơn & Báo cáo Mới (`2026-12-13`)

| Endpoint / Màn hình mới (`v1.1.0`) | Guest | Customer | Warehouse Staff | Order Staff | Promotion Staff | Admin |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| `GET /api/v1/membership/me` & `/membership/me/history` (`/account/membership`) | `401` | **Own only** | `403` | `403` | `403` | `403` |
| `GET /api/v1/orders/pending-capacity` | `401` | **Own only** | `403` | `403` | `403` | `403` |
| `GET /api/v1/admin/membership/tiers` & `PATCH .../tiers/:code` (`/admin/membership`) | `401` | `403` | `403` | `403` | `403` | **RW** |
| `GET /api/v1/admin/membership/customers` & `.../:userId/history` | `401` | `403` | `403` | `403` | `403` | **R** |
| `GET /api/v1/admin/reports/membership` (Tab *Hạng thành viên*) | `401` | `403` | `403` | `403` | `403` | **R** |
| `GET /api/v1/admin/reports/pending-orders` (Tab *Đơn chờ xác nhận*) | `401` | `403` | `403` | **R** | `403` | **R** |
| `GET /api/v1/admin/reports/customers?tier=...` | `401` | `403` | `403` | `403` | `403` | **R** |
| `PATCH /api/v1/admin/images/:imageId` (`writeRateLimiter` + R2 cleanup) | `401` | `403` | `403` | `403` | `403` | **RW** |
| PostgreSQL `anon` / `authenticated` trên `public.*` (Migration `026`) | **0 grants** | **0 grants** | **0 grants** | **0 grants** | **0 grants** | **0 grants** |
| PostgreSQL `lucid_report_reader` trên 12 views (`security_invoker`) | — | — | — | — | — | **Read-only 12 views** (`users.password_hash` bị chặn) |
# Bổ sung v1.2.0

| Nghiệp vụ | Admin | Warehouse Staff | Promotion Staff | Order Staff | Customer |
| --- | --- | --- | --- | --- | --- | --- |
| Xem/xử lý vòng đời catalog và tài khoản | Có | — | — | — | — |
| Xem/xóa/lưu trữ khuyến mãi, voucher, Flash Sale, đề xuất | Có | — | Có | — | — |
| Xem toàn bộ trạng thái phiếu kho; xóa nháp và nhà cung cấp | Có | Có | — | — | — |
| Xử lý đơn đã đóng gói cần đối soát | Có | Theo quyền kho | — | Có | — |
| Preview, đặt hàng từ dòng giỏ của mình | — | — | — | — | Có |

Các endpoint vòng đời xác thực actor và RBAC tại Express; thao tác xóa dựa trên routine PostgreSQL có kiểm tra actor. `data_lifecycle_audit` bật RLS, runtime chỉ đọc audit qua grants/policy hiện hành.

### Thùng rác và khôi phục

| Vai trò | Xem, lưu trữ, khôi phục và xóa vĩnh viễn |
| --- | --- |
| ADMIN | Tất cả 11 nhóm hỗ trợ |
| WAREHOUSE_STAFF | Chỉ nhà cung cấp |
| PROMOTION_STAFF | Khuyến mãi, voucher và Flash Sale |
| ORDER_STAFF, CUSTOMER, khách vãng lai | Không có quyền |

Áp dụng cho từng bản ghi và lô. Mỗi nhóm nhận tối đa 100 ID duy nhất. RLS giới hạn bảng cho runtime chỉ đọc. Express kiểm tra vai trò mỗi lần đọc và ghi. Hàm ghi kiểm tra lại actor đang hoạt động. Không cấp quyền xóa trực tiếp 11 bảng cho runtime.

---

## Phụ lục `v1.3.0` — Phiên Đăng nhập, Endpoint Công khai mới & Ranh giới `SECURITY DEFINER` (`2026-12-27`)

| Endpoint / Tài nguyên mới (`v1.3.0`) | Guest | Customer | Staff / Admin | Quy tắc bảo mật bổ sung |
| --- | :---: | :---: | :---: | --- |
| `POST /api/v1/auth/refresh` & `POST /api/v1/auth/logout` (`{ allDevices?: boolean }`) | Cookie phiên | `OWN` | `OWN` | Xoay vòng phiên trong `public.refresh_sessions` (hash SHA-256); tái sử dụng token cũ thu hồi cả `family_id` và trả `401 TOKEN_REVOKED`; đăng xuất 1 thiết bị không cắt phiên thiết bị khác trừ khi truyền `allDevices: true`. |
| `GET /api/v1/products/featured` & `GET /api/v1/products/variants/search` | ✅ | ✅ | ✅ | Giới hạn `publicReadRateLimiter`; trả `CDN-Cache-Control: public, s-maxage=30, stale-while-revalidate=60`; **tuyệt đối không trả `averageCost`/`unitCost`**. |
| `api/storage-cleanup.mjs` (Vercel Schedule `r2-storage-cleanup`) | `❌` | `❌` | Hệ thống Vercel (`schedule/v1beta`) | Chỉ chạy theo lịch trình nội bộ Vercel (mỗi giờ `0 * * * *`, `Asia/Ho_Chi_Minh`), không công khai cho trình duyệt. |
| `public.refresh_sessions` & `fn_purge_*_internal` | `0 grants` | `0 grants` | `lucid_app` chỉ thao tác `refresh_sessions` | `lucid_report_reader` bị chặn hoàn toàn `refresh_sessions`; `fn_purge_variant_internal`, `fn_purge_product_internal`, `fn_sku_purge_blocker`, `fn_lifecycle_sku_safe` bị thu hồi `EXECUTE` khỏi mọi role ngoài owner và chặn gọi trực tiếp bằng guard `lucid.purge_in_progress`. |

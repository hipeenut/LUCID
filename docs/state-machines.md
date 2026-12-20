# state-machines.md — LUCID | Đặc Tả Máy Trạng Thái Toàn Hệ Thống

> **Ngày lập**: 2026-12-02 | **Task nguồn**: `T01`
> **Nguồn sự thật**: [SRS.md](SRS.md) §3.2, §4.2, §5.1, [DECISIONS.md](DECISIONS.md) (`DEC-03`, `DEC-05`, `DEC-14`–`DEC-19`).
> **Mục đích**: Làm chuẩn duy nhất cho mọi `CHECK (status IN ...)`, trigger `trg_validate_order_transition` / `trg_validate_return`, kiểm tra trạng thái ở Service và ẩn/hiện nút hành động trên UI — bảo đảm **0 mâu thuẫn với quy tắc kho & COD**.
> **Đồng bộ `v1.1.3` (`2026-12-18`)**: Migration `035` hợp nhất 3 trigger bất biến định danh tài chính (`trg_membership_order_identity` trên `orders.user_id`, `trg_membership_payment_identity` trên `payments.order_id`, `trg_membership_refund_identity` trên `refunds.payment_id`), từ chối thay đổi khóa sở hữu bằng lỗi `FINANCIAL_IDENTITY_IMMUTABLE` (HTTP `409`).

---

## 1. Máy trạng thái Đơn hàng (`orders.status`)

```mermaid
stateDiagram-v2
  [*] --> PENDING: Đặt đơn COD (giữ reserved)

  PENDING --> CONFIRMED: ORDER_STAFF / ADMIN xác nhận
  PENDING --> CANCELLED: CUSTOMER / ORDER_STAFF / ADMIN hủy\n(giải phóng reserved + lượt KM)

  CONFIRMED --> PACKING: ORDER_STAFF / ADMIN đóng gói\n(khách hết quyền tự hủy)
  CONFIRMED --> CANCELLED: CUSTOMER / ORDER_STAFF / ADMIN hủy\n(giải phóng reserved + lượt KM)

  PACKING --> SHIPPING: ORDER_STAFF / ADMIN giao hàng\n[Guard: đã có phiếu xuất kho POSTED]\n(attempt_count + 1)
  PACKING --> CANCELLED: ORDER_STAFF / ADMIN hủy có lý do\n[Guard: CHƯA xuất kho]\n(giải phóng reserved + lượt KM)

  SHIPPING --> DELIVERED: ORDER_STAFF / ADMIN xác nhận đã giao\n(ghi delivered_at)
  SHIPPING --> DELIVERY_FAILED: ORDER_STAFF / ADMIN ghi nhận giao thất bại\n(KHÔNG cộng kho)

  DELIVERY_FAILED --> SHIPPING: ORDER_STAFF / ADMIN giao lại\n[Guard: attempt_count < 3]
  DELIVERY_FAILED --> CANCELLED: ORDER_STAFF / ADMIN hủy có lý do\n[Guard: kho đã đối soát return_reconciled_at]\n(giải phóng lượt KM)

  DELIVERED --> COMPLETED: ORDER_STAFF / ADMIN xác nhận thu COD\n(payments = COLLECTED)

  COMPLETED --> [*]
  CANCELLED --> [*]
```

### Bảng chuyển đổi hợp lệ của Đơn hàng (`orders.status`)

| Từ → Sang | Vai trò được phép | Điều kiện bảo vệ (Guard) | Tác động Kho (`on_hand` / `reserved`) | Tác động Thanh toán & KM | Mã lỗi nếu vi phạm |
| --- | --- | --- | --- | --- | --- |
| `[*] → PENDING` | `CUSTOMER` | Giỏ & địa chỉ hợp lệ, đủ `available` (cả quà), đủ quota | `reserved += qty`, `on_hand` giữ nguyên | Tạo `payments (COD, PENDING)`; tiêu quota KM (`APPLIED`) | `409 INSUFFICIENT_STOCK` / `GIFT_OUT_OF_STOCK` / `VOUCHER_LIMIT_EXCEEDED` |
| `PENDING → CONFIRMED` | `ORDER_STAFF`, `ADMIN` | Đơn ở `PENDING` | Không đổi | Không đổi | `409 INVALID_STATUS_TRANSITION` |
| `PENDING → CANCELLED` | `CUSTOMER` *(own)*, `ORDER_STAFF`, `ADMIN` | Chưa xuất kho; nhân viên bắt buộc nhập lý do | `reserved -= qty`, `on_hand` giữ nguyên (1 lần) | `payments → CANCELLED`; `promotion_usages → RELEASED` (1 lần) | `409 ORDER_ALREADY_CANCELLED` / `403` |
| `CONFIRMED → PACKING` | `ORDER_STAFF`, `ADMIN` | Đơn ở `CONFIRMED` | Không đổi | Không đổi | `409 INVALID_STATUS_TRANSITION` |
| `CONFIRMED → CANCELLED` | `CUSTOMER` *(own)*, `ORDER_STAFF`, `ADMIN` | Chưa xuất kho | `reserved -= qty` (1 lần) | `payments → CANCELLED`; `promotion_usages → RELEASED` (1 lần) | `409 INVALID_STATUS_TRANSITION` |
| *(Sự kiện trong `PACKING`)* **Xuất kho đơn** | `WAREHOUSE_STAFF`, `ADMIN` | Đơn ở `PACKING` & chưa có `stock_issues (POSTED)` | **`on_hand -= qty` VÀ `reserved -= qty`** + snapshot `order_items.unit_cost` | Không đổi | `409 ORDER_ALREADY_ISSUED` |
| `PACKING → CANCELLED` | `ORDER_STAFF`, `ADMIN` | **Chưa có phiếu xuất `POSTED`** + bắt buộc lý do *(khách bị cấm)* | `reserved -= qty` (1 lần) | `payments → CANCELLED`; `promotion_usages → RELEASED` (1 lần) | `403` (khách) / `409 ORDER_ALREADY_ISSUED` |
| `PACKING → SHIPPING` | `ORDER_STAFF`, `ADMIN` | **Đã có phiếu xuất `POSTED`** cho đơn hàng | Không đổi (đã trừ lúc xuất kho) | Tăng `delivery_attempt_count += 1` | `409 STOCK_NOT_ISSUED` |
| `SHIPPING → DELIVERED` | `ORDER_STAFF`, `ADMIN` | Đơn ở `SHIPPING` | Không đổi | Ghi `delivered_at = NOW()` (mở cửa sổ đổi trả 7 ngày) | `409 INVALID_STATUS_TRANSITION` |
| `SHIPPING → DELIVERY_FAILED` | `ORDER_STAFF`, `ADMIN` | Bắt buộc ghi lý do giao thất bại | **KHÔNG thay đổi tồn kho** | Không đổi | `400 REASON_REQUIRED` |
| `DELIVERY_FAILED → SHIPPING` | `ORDER_STAFF`, `ADMIN` | `delivery_attempt_count < 3` (`DEC-18`) | Không đổi | Tăng `delivery_attempt_count += 1` | `409 MAX_DELIVERY_ATTEMPTS_EXCEEDED` |
| *(Sự kiện trong `DELIVERY_FAILED`)* **Đối soát hàng hoàn** | `WAREHOUSE_STAFF`, `ADMIN` | Đơn ở `DELIVERY_FAILED` & `return_reconciled_at IS NULL` | `on_hand += restock_qty` theo `unit_cost` gốc + tính lại `avg_cost`; ghi `return_reconciled_at` | Không đổi | `409 ALREADY_RECONCILED` |
| `DELIVERY_FAILED → CANCELLED` | `ORDER_STAFF`, `ADMIN` | **`return_reconciled_at IS NOT NULL`** + bắt buộc lý do | Không đổi (kho đã cộng phần đạt ở bước đối soát) | `payments → CANCELLED`; `promotion_usages → RELEASED` (1 lần) | `409 RETURN_NOT_RECONCILED` |
| `DELIVERED → COMPLETED` | `ORDER_STAFF`, `ADMIN` | `payments.status = 'PENDING'` (hoặc `0 đ` đơn đổi ngang giá) | Không đổi | `payments → COLLECTED`, ghi `collected_at` & `confirmed_by` (ghi nhận doanh thu) | `409 PAYMENT_ALREADY_COLLECTED` |

> **Chặn tuyệt đối**: Không cho phép chuyển ngược trạng thái (`COMPLETED → *`, `CANCELLED → *`, `DELIVERED → CANCELLED`, `SHIPPING → CANCELLED` trực tiếp). Mọi chuyển đổi đều ghi đúng **1 dòng** `order_status_history`.

---

## 2. Máy trạng thái Chứng từ Kho (`stock_receipts`, `stock_issues`, `stock_checks`)

```mermaid
stateDiagram-v2
  state "Phiếu Nhập (stock_receipts) & Xuất (stock_issues)" as DOC {
    [*] --> DRAFT: WAREHOUSE_STAFF / ADMIN tạo nháp
    DRAFT --> DRAFT: Sửa dòng/số lượng khi còn nháp
    DRAFT --> POSTED: Chốt chứng từ (ACID + khóa SKU ASC)\n[Bất biến sau khi POSTED]
    DRAFT --> CANCELLED: Hủy phiếu nháp (không ảnh hưởng tồn)
    POSTED --> [*]
    CANCELLED --> [*]
  }

  state "Phiếu Kiểm kê (stock_checks)" as CHK {
    [*] --> CHK_DRAFT: Tạo kiểm kê (chụp expected_qty)
    CHK_DRAFT --> CHK_APPROVED: Duyệt điều chỉnh\n[Guard: không stale count & counted_qty >= reserved]
    CHK_DRAFT --> CHK_CANCELLED: Hủy phiếu nháp
    CHK_APPROVED --> [*]
    CHK_CANCELLED --> [*]
  }
```

- **Quy tắc bất biến chứng từ (`BR-18`)**:
  - `stock_receipts` / `stock_issues` khi đã `POSTED`: cấm `UPDATE`/`DELETE` header lẫn items; gọi `/post` lần 2 trả `409 ALREADY_POSTED` (idempotent guard).
  - `stock_issues` có 2 loại rõ ràng:
    - `ORDER_FULFILLMENT` (`order_id IS NOT NULL`): giảm đồng thời `on_hand` và `reserved`; chỉ tồn tại tối đa 1 phiếu `POSTED` cho mỗi `order_id` (partial unique index).
    - `MANUAL_OUT` (`order_id IS NULL`): giảm `on_hand` từ `available`, giữ nguyên `reserved`, bắt buộc ghi lý do.
  - `stock_checks` khi duyệt (`APPROVED`): khóa `inventory` tăng dần, kiểm tra `inventory.quantity_on_hand = expected_qty` (nếu lệch báo `409 STALE_STOCK_COUNT`) và `counted_qty >= inventory.quantity_reserved` (nếu thấp hơn báo `409 ADJUSTMENT_BELOW_RESERVED`).

---

## 3. Máy trạng thái Thanh toán COD (`payments.status`)

```mermaid
stateDiagram-v2
  [*] --> PENDING: Tạo cùng đơn hàng (method = COD)
  PENDING --> COLLECTED: ORDER_STAFF / ADMIN xác nhận thu COD\n[Guard: đơn đã DELIVERED]
  PENDING --> CANCELLED: Đơn hàng bị CANCELLED trước khi thu COD
  COLLECTED --> PARTIALLY_REFUNDED: Hoàn tiền một phần\n(0 < total_refunded < amount)
  COLLECTED --> REFUNDED: Hoàn tiền toàn bộ\n(total_refunded = amount)
  PARTIALLY_REFUNDED --> PARTIALLY_REFUNDED: Hoàn tiền bổ sung (vẫn < amount)
  PARTIALLY_REFUNDED --> REFUNDED: Hoàn nốt phần còn lại (= amount)
  CANCELLED --> [*]
  REFUNDED --> [*]
```

- **Bất biến thanh toán**:
  - `method` luôn là `'COD'`.
  - Đơn thay thế đổi ngang giá (không thu thêm tiền, `amount = 0`): khi đơn thay thế đạt `DELIVERED`, xác nhận hoàn tất chuyển `payments` từ `PENDING → COLLECTED` với `amount = 0` và `orders → COMPLETED`.
  - Mọi thao tác hoàn tiền phải thỏa `SUM(refunds.amount WHERE status = 'COMPLETED') <= payments.amount` (`BR-47`).

---

## 4. Máy trạng thái Đổi trả (`returns.status`)

```mermaid
stateDiagram-v2
  [*] --> REQUESTED: CUSTOMER gửi yêu cầu\n[Guard: <= 7 ngày từ delivered_at,\nSL không vượt SL đã mua còn lại]
  REQUESTED --> APPROVED: ORDER_STAFF / ADMIN duyệt\n(xác định is_store_fault)
  REQUESTED --> REJECTED: ORDER_STAFF / ADMIN từ chối (có lý do)\n(giải phóng SL để khách có thể khiếu nại/tạo lại nếu còn hạn)
  APPROVED --> RECEIVED: WAREHOUSE_STAFF / ADMIN xác nhận đã nhận hàng trả
  RECEIVED --> INSPECTED: WAREHOUSE_STAFF / ADMIN kiểm tra chất lượng\n(GOOD: restock theo unit_cost gốc;\nDEFECTIVE_STORE / DAMAGED_BY_CUSTOMER: restock = 0)
  INSPECTED --> RESOLVED: ORDER_STAFF / ADMIN chốt xử lý:\n- RETURN: tạo refunds COMPLETED\n- EXCHANGE: tạo đơn thay thế + xử lý chênh lệch
  REJECTED --> [*]
  RESOLVED --> [*]
```

### Quy tắc kiểm soát trong từng bước Đổi trả
- `REQUESTED → APPROVED`: Nhân viên xác nhận yêu cầu hợp lệ và gắn cờ `is_store_fault` (`true`/`false`) làm căn cứ hoàn phí ship (`DEC-14`) và miễn phí ship đơn đổi (`DEC-17`).
- `RECEIVED → INSPECTED`: Kho bắt buộc ghi rõ cho từng `return_item`: `condition` (`GOOD` | `DEFECTIVE_STORE` | `DAMAGED_BY_CUSTOMER`), `accepted_qty`, `restock_qty` với ràng buộc:
  - Nếu `condition = 'GOOD'`: `0 <= restock_qty <= accepted_qty <= quantity` (mặc định `restock_qty = accepted_qty`), nhập kho ngay theo `order_items.unit_cost` gốc.
  - Nếu `condition = 'DEFECTIVE_STORE'`: `restock_qty = 0`, `accepted_qty <= quantity` (vẫn hoàn tiền, không tăng tồn).
  - Nếu `condition = 'DAMAGED_BY_CUSTOMER'`: `restock_qty = 0`, `accepted_qty = 0` (không tăng tồn, không hoàn tiền).
- `INSPECTED → RESOLVED`:
  - Nếu toàn bộ dòng đều `DAMAGED_BY_CUSTOMER` (`accepted_qty = 0`): đóng yêu cầu `RESOLVED` với `refund_amount = 0` (không tạo `refunds` hay đơn thay thế).
  - Nếu `type = 'RETURN'` và `total_refund > 0`: tạo bản ghi `refunds (status = 'COMPLETED')` trong transaction, cập nhật `payments.status` (`PARTIALLY_REFUNDED` / `REFUNDED`).
  - Nếu `type = 'EXCHANGE'` và `accepted_qty > 0`: tạo đơn thay thế liên kết (`replacement_for_order_id`, `exchange_credit_amount`), giữ `reserved` cho SKU mới; nếu rẻ hơn tạo thêm `refunds` hoàn dư (`DEC-17`).

---

## 5. Máy trạng thái Hoàn tiền (`refunds.status`) & Lượt Khuyến mãi (`promotion_usages.status`)

```mermaid
stateDiagram-v2
  state "Hoàn tiền mô phỏng (refunds)" as RF {
    [*] --> RF_PENDING: Khởi tạo bản ghi hoàn tiền
    RF_PENDING --> RF_COMPLETED: sp_process_refund xác nhận\n(ghi processed_by, refunded_at)
    RF_COMPLETED --> [*]
  }

  state "Lượt sử dụng KM (promotion_usages)" as PU {
    [*] --> APPLIED: Ghi nhận khi sp_create_order thành công
    APPLIED --> RELEASED: Đơn hủy hợp lệ (giải phóng quota đúng 1 lần)
    RELEASED --> [*]
  }
```

- **Chống hoàn tiền/giải phóng lặp**:
  - Mỗi `return_id` chỉ có tối đa 1 bản ghi `refunds` trạng thái `COMPLETED` (`UNIQUE` trên `(return_id)` hoặc kiểm trạng thái `returns.status = 'INSPECTED'` dưới khóa `FOR UPDATE`).
  - `promotion_usages` chỉ chuyển `APPLIED → RELEASED` đúng 1 lần; chỉ trừ bộ đếm `usage_count`/`quantity_used` cho đúng các dòng chuyển trạng thái từ `APPLIED` sang `RELEASED` (`TC-20`).

---

## 6. Sơ đồ Phối hợp Tách Nhiệm vụ (`ORDER_STAFF` ↔ `WAREHOUSE_STAFF`)

```mermaid
sequenceDiagram
  actor OS as ORDER_STAFF
  actor WS as WAREHOUSE_STAFF
  participant SYS as LUCID Backend + PostgreSQL

  Note over OS,SYS: 1. Phối hợp Xuất kho đơn hàng (chống trừ kho 2 lần)
  OS->>SYS: PATCH /admin/orders/:id/status (PENDING -> CONFIRMED -> PACKING)
  WS->>SYS: POST /admin/orders/:id/issue-stock (sp_issue_stock)
  SYS-->>WS: stock_issues = POSTED, on_hand -= qty, reserved -= qty, unit_cost snapshot
  OS->>SYS: PATCH /admin/orders/:id/status (PACKING -> SHIPPING)
  SYS-->>OS: Kiểm có stock_issues POSTED -> OK, delivery_attempt_count = 1

  Note over OS,SYS: 2. Phối hợp Giao hàng thất bại (chống cộng kho ảo)
  OS->>SYS: PATCH /admin/orders/:id/status (SHIPPING -> DELIVERY_FAILED)
  SYS-->>OS: Ghi lý do, KHÔNG thay đổi inventory
  WS->>SYS: POST /admin/orders/:id/reconcile-return (nhận & kiểm hàng hoàn)
  SYS-->>WS: Nhập hàng đạt theo unit_cost gốc, ghi return_reconciled_at = NOW()
  OS->>SYS: POST /admin/orders/:id/cancel (DELIVERY_FAILED -> CANCELLED)
  SYS-->>OS: Kiểm return_reconciled_at IS NOT NULL -> OK, giải phóng lượt KM 1 lần
```


---

## Phụ lục v1.1.0 — Máy Trạng thái Hạng Thành Viên & Hàng đợi Dọn dẹp R2 (`2026-12-13`)

### 1. Chuyển trạng thái Hạng Thành Viên (`customer_memberships.tier_id`)
```mermaid
stateDiagram-v2
  [*] --> MEMBER : Khởi tạo (0 đ)
  MEMBER --> SILVER : fn_membership_spending >= 10M
  SILVER --> GOLD : fn_membership_spending >= 30M
  GOLD --> DIAMOND : fn_membership_spending >= 70M
  DIAMOND --> GOLD : Hoàn tiền / Chính sách tăng ngưỡng (< 70M)
  GOLD --> SILVER : Hoàn tiền / Chính sách tăng ngưỡng (< 30M)
  SILVER --> MEMBER : Hoàn tiền / Chính sách tăng ngưỡng (< 10M)
  MEMBER --> GOLD : 1 đơn lớn >= 30M
  MEMBER --> DIAMOND : 1 đơn lớn >= 70M
```
- Mọi chuyển trạng thái được bảo vệ bởi `SELECT ... FROM users FOR UPDATE`, tính chi tiêu độc lập từ `fn_membership_spending(user_id)` và ghi 1 bản ghi bất biến vào `membership_history`.

### 2. Vòng đời Hàng đợi Bù trừ R2 (`storage_cleanup_jobs`)
```mermaid
stateDiagram-v2
  [*] --> RESERVED : reserveR2Upload() trước khi PutObject
  RESERVED --> COMPLETED : finishR2Upload() cùng TX ghi product_images
  RESERVED --> PENDING_CLEANUP : Lỗi TX DB / thay ảnh / xóa ảnh (scheduleImmediateR2Cleanup)
  PENDING_CLEANUP --> COMPLETED : R2 DeleteObject thành công hoặc object còn tham chiếu trong product_images
  PENDING_CLEANUP --> PENDING_CLEANUP : Lỗi mạng R2 -> tăng attempts & lùi next_attempt_at
```
# Bổ sung v1.2.0

- Khi catalog chuyển sang `INACTIVE`, các đơn `PENDING` hoặc `CONFIRMED` đủ điều kiện hủy thông qua `sp_cancel_order`, giải phóng giữ chỗ, quota và slot pending. `PACKING` và đơn có nghĩa vụ tài chính đặc biệt được ghi `staff_review`. Đơn `SHIPPING`, `DELIVERED`, `COMPLETED` giữ lịch sử.
- Khôi phục catalog kiểm tra trạng thái cha và các tham chiếu SKU. Không chuyển đơn `CANCELLED` về `PENDING`.
- Chứng từ kho `DRAFT` chưa ghi sổ có thể xóa theo quy tắc kho; chứng từ đã ghi sổ được bảo toàn và tiếp tục điều chỉnh qua quy trình hiện hành.

### Thùng rác (039)

```mermaid
stateDiagram-v2
  Active --> Paused: Tạm ngừng
  Paused --> Active: Kích hoạt hợp lệ
  Active --> Archived: Lưu trữ có lý do
  Paused --> Archived: Lưu trữ có lý do
  Archived --> Paused: Trước đó đã tạm ngừng
  Archived --> Active: Đủ điều kiện và trước đó hoạt động
  Archived --> Deleted: Xác nhận riêng và không còn ràng buộc
```

Archived được nhận biết bằng bản ghi thùng rác. Chương trình nháp quay về DRAFT, chương trình hết hạn bị chặn. R2 kiểm tra thêm snapshot dòng đơn kể cả khi ảnh đã rời thư viện.

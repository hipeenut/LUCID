# dfd.md — LUCID | Sơ Đồ Luồng Dữ Liệu (DFD Mức 0 & Mức 1)

> **Ngày lập**: 2026-12-02 | **Task nguồn**: `T01`
> **Nguồn sự thật**: [SRS.md](SRS.md), [DECISIONS.md](DECISIONS.md) (Gate 1 đã phê duyệt), [use-cases.md](use-cases.md).
> **Trọng tâm**: Minh họa rõ luồng dữ liệu giữa các tác nhân và các kho dữ liệu cốt lõi **Kho hàng – Khuyến mãi – Đơn hàng – Đổi trả – Báo cáo**, đảm bảo toàn vẹn tồn kho và không double count.

---

## 1. DFD Mức 0 — Sơ đồ Ngữ cảnh (Context Diagram)

```mermaid
flowchart LR
  GUEST["Khách vãng lai (GUEST)"]
  CUST["Khách hàng (CUSTOMER)"]
  ADMIN["Quản trị viên (ADMIN)"]
  WH["Nhân viên Kho (WAREHOUSE_STAFF)"]
  ORD["Nhân viên Đơn hàng (ORDER_STAFF)"]
  PRO["Nhân viên Khuyến mãi (PROMOTION_STAFF)"]
  IMG["Lưu trữ Ảnh (Local / Cloudinary)"]

  SYS(("HỆ THỐNG TMĐT LUCID\n(Storefront + Admin + PostgreSQL)"))

  GUEST -- "Tìm kiếm, lọc SP, đăng ký/đăng nhập" --> SYS
  SYS -- "Catalog active, chi tiết SKU, đánh giá" --> GUEST

  CUST -- "Hồ sơ, địa chỉ, giỏ, voucher, đặt COD, hủy, đổi trả, review" --> SYS
  SYS -- "Preview giá/KM, xác nhận đơn, timeline, hoàn tiền" --> CUST

  ADMIN -- "CRUD Catalog/SKU/Ảnh, nhân sự/RBAC, ẩn review, lọc báo cáo" --> SYS
  SYS -- "Dashboard KPI, 7 báo cáo tổng hợp, trạng thái hệ thống" --> ADMIN

  WH -- "NCC, phiếu nhập/xuất, kiểm kê, kiểm tra hàng trả/hoàn" --> SYS
  SYS -- "Tồn SKU, giá vốn bình quân, cảnh báo tồn thấp, báo cáo kho" --> WH

  ORD -- "Xác nhận, đóng gói, giao hàng, thu COD, hủy, duyệt/hoàn tiền/đổi" --> SYS
  SYS -- "Danh sách đơn, phiếu đổi trả, trạng thái đối soát kho, báo cáo đơn" --> ORD

  PRO -- "Cấu hình 5 loại KM, scope SKU, quà tặng, mã voucher" --> SYS
  SYS -- "Thống kê lượt dùng, báo cáo hiệu quả khuyến mãi" --> PRO

  SYS -- "Upload ảnh hợp lệ (UUID)" --> IMG
  IMG -- "URL ảnh sản phẩm" --> SYS
```

---

## 2. DFD Mức 1 — Luồng Liên thông Tổng thể (Kho – Khuyến mãi – Đơn hàng – Đổi trả – Báo cáo)

```mermaid
flowchart TD
  %% Tác nhân ngoài
  CUST["Khách hàng"]
  WH["Nhân viên Kho"]
  ORD["Nhân viên Đơn hàng"]
  PRO["Nhân viên Khuyến mãi"]
  ADMIN["Quản trị viên"]

  %% Kho dữ liệu
  D1[("D1: Users, Roles, Addresses")]
  D2[("D2: Catalog & Product Variants")]
  D3[("D3: Inventory, Receipts, Issues, Checks, Movements")]
  D4[("D4: Promotions, Products, Gifts, Vouchers, Usages")]
  D5[("D5: Carts, Orders, Order Items, Payments, History")]
  D6[("D6: Returns, Return Items, Refunds, Reviews")]

  %% Tiến trình mức 1
  P1(["1.0 Xác thực & Phân quyền"])
  P2(["2.0 Quản lý Catalog & SKU"])
  P3(["3.0 Quản lý Kho & Giá vốn"])
  P4(["4.0 Quản lý KM & Pricing Engine"])
  P5(["5.0 Giỏ hàng & Đặt đơn COD"])
  P6(["6.0 Xử lý Đơn, Xuất kho & Thu COD"])
  P7(["7.0 Đổi trả, Hoàn tiền & Đánh giá"])
  P8(["8.0 Tổng hợp Báo cáo & Views"])

  %% Luồng dữ liệu
  CUST -- "Đăng nhập, hồ sơ, địa chỉ" --> P1
  ADMIN -- "Quản trị nhân sự & RBAC" --> P1
  P1 <--> D1

  ADMIN -- "CRUD danh mục, thương hiệu, SP, SKU, ảnh" --> P2
  P2 <--> D2
  P2 -- "Tạo bản ghi tồn 1-1 cho SKU mới" --> D3

  WH -- "Phiếu nhập/xuất ngoài đơn, kiểm kê" --> P3
  D2 -- "Thông tin SKU active" --> P3
  P3 <--> D3

  PRO -- "Cấu hình 5 loại KM & Voucher" --> P4
  D2 -- "SKU & giá bán" --> P4
  P4 <--> D4

  CUST -- "Giỏ hàng, mã voucher, đặt đơn COD" --> P5
  D1 -- "Địa chỉ nhận hàng" --> P5
  D2 -- "Giá & trạng thái active" --> P5
  D3 -- "Kiểm available & giữ reserved" --> P5
  D4 -- "Tính ưu đãi/quà & tiêu quota" --> P5
  P5 -- "Snapshot đơn, items, COD pending" --> D5
  P5 -- "Ghi promotion_usages" --> D4
  P5 -- "Ghi stock_movements (reserve)" --> D3

  ORD -- "Xác nhận, đóng gói, giao, thu COD, hủy" --> P6
  WH -- "Xuất kho đơn & đối soát hàng hoàn" --> P6
  P6 <--> D5
  P6 -- "Giảm on_hand+reserved / hoàn tồn & snapshot unit_cost" --> D3
  P6 -- "Giải phóng lượt KM khi hủy" --> D4

  CUST -- "Yêu cầu đổi trả <=7 ngày & đánh giá" --> P7
  ORD -- "Duyệt, hoàn tiền, tạo đơn thay thế" --> P7
  WH -- "Nhận & kiểm tra hàng trả (GOOD/DEFECTIVE/DAMAGED)" --> P7
  D5 -- "Dữ liệu đơn gốc, unit_cost, COD đã thu" --> P7
  P7 <--> D6
  P7 -- "Nhập lại hàng GOOD theo unit_cost gốc" --> D3
  P7 -- "Tạo đơn thay thế liên kết" --> D5

  D2 --> P8
  D3 --> P8
  D4 --> P8
  D5 --> P8
  D6 --> P8
  P8 -- "7 nhóm báo cáo (Asia/Ho_Chi_Minh)" --> ADMIN
  P8 -- "Báo cáo kho" --> WH
  P8 -- "Báo cáo trạng thái đơn" --> ORD
  P8 -- "Báo cáo khuyến mãi" --> PRO
```

---

## 3. Phân rã Chi tiết 3 Luồng Cốt lõi (Kho – Khuyến mãi – Đơn hàng)

### 3.1. Luồng Kho hàng & Giá vốn bình quân gia quyền di động (`3.0`)

```mermaid
flowchart LR
  SUP["Nhà cung cấp"] --> R1(["3.1 Lập phiếu nhập DRAFT"])
  R1 --> R2(["3.2 Chốt nhập kho\nsp_receive_stock"])
  R2 -- "Khóa inventory ASC +\nfn_calculate_average_cost" --> INV[("inventory\non_hand, reserved, avg_cost")]
  R2 -- "Ghi nhận delta_on_hand + unit_cost" --> MOV[("stock_movements")]

  INV --> C1(["3.3 Kiểm kê\nchụp expected_qty"])
  C1 --> C2(["3.4 Duyệt điều chỉnh\nsp_adjust_inventory"])
  C2 -- "Kiểm stale count &\ncounted_qty >= reserved" --> INV
  C2 -- "Ghi lý do & người duyệt" --> MOV

  INV --> O1(["3.5 Xuất kho ngoài đơn\nsp_issue_stock"])
  O1 -- "Chỉ trừ available,\nkhông chạm reserved" --> INV
  O1 --> MOV

  INV --> LOW(["3.6 Cảnh báo tồn thấp\nvw_low_stock"])
```

### 3.2. Luồng Khuyến mãi, Pricing Engine & Đặt đơn COD chống Oversell (`4.0` → `5.0`)

```mermaid
sequenceDiagram
  actor C as Khách hàng (Storefront)
  participant API as Express Pricing & Order Service
  participant DB as PostgreSQL (withTransaction 1 client)

  Note over C,DB: Bước A — Checkout Preview (Read-only, không giữ tồn/quota)
  C->>API: POST /checkout/preview (address_id, voucher_code)
  API->>DB: Đọc active cart, SKU prices, inventory.available, 5 loại KM
  API->>API: Tính giá bằng decimal.js (DEC-09..13):\nGiá gốc -> 1 KM trực tiếp/dòng -> Voucher (Largest Remainder) -> Ship 30k -> Freeship
  API-->>C: Breakdown đầy đủ + cảnh báo hết quà/hết hạn + expected_total

  Note over C,DB: Bước B — Tạo đơn COD nguyên tử (ACID + Concurrency Control)
  C->>API: POST /orders (Idempotency-Key, address_id, voucher_code, expected_total)
  API->>DB: BEGIN (1 pg client duy nhất)
  API->>DB: Kiểm tra UNIQUE(user_id, idempotency_key)
  API->>DB: Tính lại giá/KM từ DB; nếu lệch expected_total -> ROLLBACK & 409 PRICE_CHANGED
  API->>DB: SELECT ... FOR UPDATE inventory ORDER BY variant_id ASC (gồm cả SKU quà)
  API->>DB: SELECT ... FOR UPDATE promotions/promotion_products/vouchers ORDER BY id ASC
  alt Thiếu tồn / Hết quà / Hết lượt voucher / Lỗi giữa chừng
    API->>DB: ROLLBACK toàn bộ
    API-->>C: 409 CONFLICT (mã lỗi cụ thể, không đổi tồn/giỏ/quota)
  else Hợp lệ 100%
    API->>DB: CALL sp_create_order (tăng reserved, snapshot orders/items, payments COD PENDING, promotion_usages, order_status_history, clear cart)
    API->>DB: COMMIT
    API-->>C: 201 Created (order snapshot thực)
  end
```

### 3.3. Luồng Xuất kho Đơn hàng, Giao hàng COD, Đổi trả & Báo cáo (`6.0` → `8.0`)

```mermaid
flowchart LR
  O1["Đơn PACKING\n(đã giữ reserved)"] --> W1(["6.1 Kho xuất đơn\nsp_issue_stock"])
  W1 -- "Giảm đồng thời on_hand & reserved\n+ snapshot order_items.unit_cost" --> INV[("inventory &\nstock_movements")]
  W1 --> O2["Đơn SHIPPING"]
  O2 -- "Giao thành công" --> O3["Đơn DELIVERED\n(ghi delivered_at)"]
  O2 -- "Giao thất bại" --> F1["DELIVERY_FAILED\n(KHÔNG cộng tồn)"]
  F1 -- "Giao lại <= 3 lần" --> O2
  F1 -- "Kho nhận & đối soát\nreturn_reconciled_at" --> C1["CANCELLED\n(nhập hàng đạt theo unit_cost gốc)"]

  O3 -- "Xác nhận COD COLLECTED\n(sp_confirm_delivery)" --> O4["Đơn COMPLETED"]
  O4 -- "Doanh thu hàng hóa + COGS" --> RPT[("8.0 Views Báo cáo\nAsia/Ho_Chi_Minh")]

  O3 -- "Đổi/Trả <= 7 ngày" --> RT1(["7.1 Duyệt -> Kho nhận & kiểm tra"])
  RT1 -- "GOOD: restock theo unit_cost gốc" --> INV
  RT1 -- "DEFECTIVE_STORE: restock=0" --> RF1(["7.2 Hoàn tiền / Đơn thay thế"])
  RT1 -- "GOOD" --> RF1
  RF1 -- "Trừ doanh thu theo ngày hoàn,\nđảo COGS chỉ hàng restock,\ntrừ exchange_credit" --> RPT
```

---

## 4. Từ điển Các Luồng Dữ liệu Trọng yếu (Data Flow Dictionary)

| Mã luồng | Tên luồng dữ liệu | Từ → Đến | Thành phần dữ liệu chính | Kiểm soát toàn vẹn |
| --- | --- | --- | --- | --- |
| `DF-01` | Yêu cầu nhập kho | `WAREHOUSE_STAFF` → `P3` → `D3` | `supplier_id`, `items[{variant_id, qty, unit_cost}]`, `actor_id` | Khóa `inventory ASC`, `qty > 0`, `unit_cost >= 0`, tính `avg_cost` `NUMERIC(15,4)` |
| `DF-02` | Preview tính giá | `CUSTOMER` → `P4` → `CUSTOMER` | `cart_items`, `voucher_code` → `subtotal`, `direct_discount`, `voucher_discount`, `gifts`, `shipping_fee`, `shipping_discount`, `total_amount` | Read-only, không giữ tồn/quota, phân bổ Largest Remainder (`DEC-13`) |
| `DF-03` | Lệnh đặt đơn COD | `CUSTOMER` → `P5` → `D3/D4/D5` | `idempotency_key`, `address_id`, `voucher_code`, `expected_total` → `order_snapshot`, `reserved_delta`, `usage_record` | 1 tx/1 client, khóa `inventory ASC` + quota, `ROLLBACK` khi lỗi (`TC-05`, `TC-16`) |
| `DF-04` | Lệnh xuất kho theo đơn | `WAREHOUSE_STAFF` → `P6` → `D3/D5` | `order_id`, `actor_id` → `stock_issue (POSTED)`, `delta_on_hand = -qty`, `delta_reserved = -qty`, `order_items.unit_cost` | Chống xuất lặp (`TC-07`, `TC-19`), không trừ 2 lần |
| `DF-05` | Xác nhận thu COD | `ORDER_STAFF` → `P6` → `D5` | `order_id`, `actor_id` → `payments.status = COLLECTED`, `collected_at`, `orders.status = COMPLETED` | Idempotent, bắt buộc đơn đã `DELIVERED` |
| `DF-06` | Đối soát hàng hoàn giao thất bại | `WAREHOUSE_STAFF` → `P6` → `D3/D5` | `order_id`, `items[{order_item_id, restock_qty, damaged_qty}]` → `stock_movements`, `orders.return_reconciled_at` | Bắt buộc trước khi `ORDER_STAFF` hủy `DELIVERY_FAILED → CANCELLED` (`DEC-18`) |
| `DF-07` | Kiểm tra & giải quyết đổi trả | `WAREHOUSE_STAFF` + `ORDER_STAFF` → `P7` → `D3/D5/D6` | `return_id`, `condition`, `accepted_qty`, `restock_qty`, `is_store_fault` → `refunds` / `replacement_order` | `restock_qty = 0` nếu không đạt (`TC-13`), tổng hoàn `<= payments.amount` (`TC-21`), trừ `exchange_credit` (`DEC-17`) |
| `DF-08` | Dữ liệu báo cáo tài chính | `D2..D6` → `P8` → `ADMIN/Staff` | Khoảng thời gian `from..to` (`Asia/Ho_Chi_Minh`) → Doanh thu thuần, phí ship, hoàn tiền, COGS ròng, lợi nhuận gộp | Pre-aggregation bằng CTE tránh JOIN double count, dùng `order_items.unit_cost` snapshot (`TC-17`, `TC-18`) |


---

## Phụ lục v1.1.0 — Luồng Dữ liệu Mới (`DFD Level 1` — Membership, Strict Limits, R2 Outbox & ETL, `2026-12-13`)

```mermaid
flowchart LR
  C[Customer] -->|Add/Update Cart| P1["P1: Cart Guard (trg_cart_items_sku_limit)"]
  P1 -->|Lock & Check 30/40/50/60 SKU| D1[(carts / cart_items / membership_tiers)]
  C -->|Checkout / Create Order| P2["P2: Order & Pending Guard (FOR UPDATE users + inventory)"]
  P2 -->|Check <= 5 PENDING & <= 30/40/50/70M| D2[(orders / order_items / inventory)]
  OS[Order Staff] -->|Confirm COD / Resolve Refund| P3["P3: Membership Sync (fn_membership_spending)"]
  P3 -->|Upgrade / Downgrade| D3[(customer_memberships / membership_history)]
  A[Admin] -->|Upload / Replace Image| P4["P4: R2 Storage Pipeline (Outbox)"]
  P4 -->|1. Reserve intent| D4[(storage_cleanup_jobs)]
  P4 -->|2. S3 Put outside TX| R2[(Cloudflare R2 lucid01)]
  P4 -->|3. Commit DB & Mark Done| D5[(product_images / image_provenance)]
  A -->|View Reports| P5["P5: Reporting Views (security_invoker)"]
  D2 --> P5
  D3 --> P5
```

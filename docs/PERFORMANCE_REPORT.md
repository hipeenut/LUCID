# LUCID — Báo Cáo Kiểm Thử Hiệu Năng & `EXPLAIN ANALYZE` (`T39.1`)

- **Ngày thực hiện**: `2026-12-03`
- **Môi trường kiểm thử**: Local Windows + Node.js `v26.13.0` + PostgreSQL `16.16` cục bộ trên database kiểm thử tách biệt **`lucid_test`** (`DB_POOL_MAX = 10`, Express 5 chạy in-process trên `127.0.0.1`).
- **Quy mô dữ liệu test**: `121` sản phẩm, `765` biến thể SKU, `16` thương hiệu, `9` danh mục, nhiều đơn hàng/phiếu kho/khuyến mãi phát sinh từ bộ kiểm thử tích hợp.
- **Lưu ý phạm vi**: Tuyệt đối **không** chạy load test vào hệ thống production công khai. Kết quả dưới đây phản ánh hiệu năng cục bộ (không bao gồm độ trễ mạng Internet hay cold-start của Vercel Serverless Functions / giới hạn kết nối của gói Supabase Free).

---

## 1. Kết quả Load Test 8 Kịch bản Đồng thời (Tổng `818` Requests)

| # | Kịch bản kiểm thử | VUs (Đồng thời) | Tổng req | Thông lượng (req/s) | Avg (ms) | P50 (ms) | P95 (ms) | P99 (ms) | Lỗi 5xx | Kết quả HTTP |
| --- | --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | --- |
| 1 | Xem catalog (`GET /products?limit=24`) | 15 | 150 | 516.1 | 28.58 | 21.54 | 108.95 | 139.04 | 0.00% | `150 × 200` |
| 2 | Tìm kiếm (`GET /products?search=áo thun`) | 15 | 150 | 689.0 | 21.15 | 20.65 | 27.65 | 29.37 | 0.00% | `150 × 200` |
| 3 | Chi tiết sản phẩm (`GET /products/:slug`) | 15 | 150 | 636.7 | 23.00 | 21.91 | 30.13 | 37.24 | 0.00% | `150 × 200` |
| 4 | Xem giỏ hàng (`GET /cart`) | 10 | 100 | 886.3 | 11.00 | 10.03 | 22.89 | 25.95 | 0.00% | `100 × 200` |
| 5 | Checkout preview (`POST /checkout/preview`) | 10 | 100 | 488.1 | 20.09 | 19.65 | 26.90 | 29.80 | 0.00% | `100 × 200` |
| 6 | **Đặt hàng đồng thời** (`8` khách tranh `3` tồn cuối) | 8 | 8 | 76.2 | 73.37 | 65.99 | 103.96 | 103.96 | 0.00% | **`3 × 201`, `5 × 409`** |
| 7 | Báo cáo doanh thu (`GET /admin/reports/revenue`) | 10 | 80 | 986.6 | 9.92 | 8.79 | 20.60 | 26.67 | 0.00% | `80 × 200` |
| 8 | Báo cáo tồn kho (`GET /admin/reports/inventory`) | 10 | 80 | 253.3 | 38.02 | 37.95 | 45.94 | 51.00 | 0.00% | `80 × 200` |

- **Trạng thái Database Connection Pool**: `totalCount = 10`, `idleCount = 10`, `waitingCount = 0` sau toàn bộ 8 kịch bản (không xảy ra rò rỉ kết nối hay cạn pool).
- **Kiểm chứng tồn kho sau kịch bản tranh chấp #6**: `quantity_on_hand = 3`, `quantity_reserved = 3`, `quantity_available = 0` — đúng `3` đơn thắng (`201`) và `5` đơn bị từ chối sạch (`409`), **0 oversell**.

---

## 2. Phân tích Kế hoạch Truy vấn (`EXPLAIN ANALYZE` trên `lucid_test`)

| Truy vấn cốt lõi | Planning Time | Execution Time | Top Plan Node | Nhận xét |
| --- | :---: | :---: | --- | --- |
| Danh sách sản phẩm công khai (`LIMIT 24`) | `0.316 ms` | **`0.096 ms`** | `Limit` | Đáp ứng tức thời |
| Tìm kiếm sản phẩm theo từ khóa (`LIMIT 24`) | `0.150 ms` | **`0.258 ms`** | `Limit` | Nhanh trên tập 121 SP; khi >100k SP nên cân nhắc `pg_trgm` GIN index |
| View báo cáo doanh thu ngày (`vw_daily_revenue`) | `0.797 ms` | **`0.429 ms`** | `Merge Join` | Tách CTE chống double-count, thực thi <1 ms |
| View tổng hợp tồn kho (`vw_inventory_summary`, `LIMIT 50`) | `3.876 ms` | **`0.317 ms`** | `Limit` | Phản hồi nhanh cho màn hình kho |
| Lịch sử đơn hàng theo khách (`orders WHERE user_id = ...`) | `0.156 ms` | **`0.049 ms`** | `Limit` | Sử dụng index theo `user_id` hiệu quả |

- **Kết luận tối ưu**: Toàn bộ P99 cục bộ đều dưới **`140 ms`** (mục tiêu NFR-01 `< 2,000 ms`) và mọi `EXPLAIN ANALYZE` đều `< 1 ms`. Không cần bổ sung index dư thừa trên quy mô hiện tại.

---

## 3. Giới hạn & Lưu ý Hạ tầng Production
1. Kết quả trên đo trên `127.0.0.1` với PostgreSQL cục bộ; trên môi trường cloud (Vercel `sin1` ↔ Supabase `ap-southeast-1`), mỗi truy vấn mạng phát sinh thêm khoảng `20–40 ms` RTT và có thể gặp cold-start ở request đầu tiên sau thời gian nghỉ.
2. Trên kiến trúc serverless (`VERCEL=1`), mỗi instance giữ pool tối đa `DB_POOL_MAX = 5` và gọi `attachDatabasePool(pool)` (`@vercel/functions`) để giải phóng kết nối nhàn rỗi trước khi container tạm dừng.
3. Bộ đếm rate-limiter auth hiện lưu trong bộ nhớ tiến trình Express (xem thêm [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)).


---

## 4. Benchmark Hiệu Năng & `EXPLAIN (ANALYZE, BUFFERS)` Phiên bản `v1.1.0` trên Dataset `6.968` Dòng (`2026-12-13`)

- **Môi trường kiểm thử**: PostgreSQL `17.12` cục bộ (`127.0.0.1:55442`), database staging **`lucid_test_t10_stage`** (`6.968` bản ghi nghiệp vụ, `649` sản phẩm, `649` SKU, `695` ảnh WebP R2, `151` thương hiệu, `9` danh mục, `168` đơn hàng, `1.267` stock movements), kết nối qua role hạn quyền **`lucid_app`** (`DB_POOL_MAX = 10`).
- **Tối ưu bổ sung tại Migration `026`**:
  1. `idx_orders_completed_customer` (`ON orders (user_id) WHERE status = 'COMPLETED'`): Chuyển truy vấn đếm/tổng hợp đơn hoàn thành sang **`Index Only Scan`** (`0.004–0.021 ms`, `2` shared hit blocks, `0` disk reads).
  2. `idx_product_images_product_primary_order` (`ON product_images (product_id, is_primary DESC, sort_order ASC, image_id ASC) INCLUDE (image_url)`): Covering index chuyển truy vấn lấy ảnh chính trong `vw_product_catalog` sang **`Index Only Scan`** (`0.005–0.014 ms`, `3` shared hit blocks, `0` disk reads — loại bỏ heap fetch trên bảng `product_images`).

### 4.1. Kế hoạch Thực thi (`EXPLAIN (ANALYZE, BUFFERS)` — Warm Cache trên `6.968` dòng)
| Truy vấn | Planning (ms) | Execution (ms) | Shared Hits / Reads | Plan chính |
| --- | :---: | :---: | :---: | --- |
| Primary image lookup (`INCLUDE (image_url)`) | `0.133` | **`0.028`** | `3 / 0` | `Limit → Index Only Scan` (`idx_product_images_product_primary_order`) |
| Completed orders by customer | `0.158` | **`0.041`** | `2 / 0` | `Aggregate → Index Only Scan` (`idx_orders_completed_customer`) |
| Pending orders capacity (`status = 'PENDING'`) | `0.072` | **`0.019`** | `2 / 0` | `Aggregate → Index Only Scan` (`idx_orders_user_pending`) |
| Exact SKU + inventory lookup | `0.112` | **`0.028`** | `6 / 0` | `Nested Loop → Index Scan` (`product_variants_sku_key` + `inventory_pkey`) |
| Catalog category + price filter (`LIMIT 20`) | `1.120` | **`2.207`** | — | `Limit → Sort → Hash Join` (`vw_product_catalog`) |

### 4.2. Độ trễ HTTP API (30 mẫu/endpoint + Burst 40 request đồng thời qua `lucid_app`)
| Endpoint (`100% HTTP 200`, `0%` lỗi) | P50 (ms) | P95 (ms) | Payload (bytes) |
| --- | :---: | :---: | ---: |
| `GET /api/v1/health` | `0.67` | `1.64` | `76` |
| `GET /api/v1/categories` | `1.06` | `1.65` | `802` |
| `GET /api/v1/products?page=1&limit=20` | `5.31` | `6.28` | `11,071` |
| `GET /api/v1/products?category=ao-thun&minPrice=150000&maxPrice=1500000` | `8.01` | `9.75` | `10,409` |
| `GET /api/v1/products?search=shirt&limit=20` *(Vietnamese accent folding)* | `35.04` | `36.73` | `601` |
| `GET /api/v1/products/:slug` | `3.77` | `20.49` | `1,756` |
| `GET /api/v1/membership/me` | `3.13` | `3.99` | `264` |
| `GET /api/v1/cart` | `4.62` | `6.28` | `39` |
| `GET /api/v1/orders/pending-capacity` | `1.36` | `2.00` | `45` |
| `GET /api/v1/admin/dashboard` | `16.79` | `24.27` | `13,996` |
| `GET /api/v1/admin/reports/inventory` | `9.42` | `9.84` | `45,778` |
| `GET /api/v1/admin/reports/revenue` | `2.34` | `2.90` | `571` |
| `GET /api/v1/admin/reports/profit` | `5.64` | `7.32` | `375` |
| `GET /api/v1/admin/reports/customers` | `5.48` | `6.72` | `5,585` |
| `GET /api/v1/admin/reports/membership` | `5.53` | `6.43` | `6,439` |
| `GET /api/v1/admin/reports/pending-orders` | `2.33` | `4.40` | `8,695` |
| **Concurrent Read Burst (40 parallel mixed reqs)** | **`107.82`** | **`185.44`** | **`0 / 40` errors (`0.00%`), wall `196.81 ms`** |

- **Pool & Memory sau tải**: `totalCount = 10`, `idleCount = 10`, `waitingCount = 0` (**0 connection leak**), `heapUsed = 42.23 MB`.
- **Đánh giá ngưỡng đề xuất cho đồ án**: Mọi truy vấn đơn mục tiêu `< 50 ms` P95 (thực đạt `1.64–36.73 ms`), burst đồng thời `< 500 ms` P95 (thực đạt `185.44 ms`) → **ĐẠT** vượt xa ngưỡng NFR `< 2.000 ms`.

---

## 5. Tối ưu Hiệu năng `v1.2.0` trên Dataset Thực tế `641` Sản phẩm / `2.342` SKU (`2026-12-21`)

- **Bối cảnh**: Sau khi mở rộng danh mục production lên `641` sản phẩm, `2.342` biến thể SKU, `684` ảnh WebP R2, `68` thương hiệu và `47` danh mục, kiểm thử đo trực tiếp trên bản sao PostgreSQL 17.12 (`lucid_test_v120_prod641`) phát hiện `GET /api/v1/products?page=1&limit=24` mất **`205,3 ms`** do `listPublicProducts` thực thi CTE tổng hợp `variant_summary` (JOIN toàn bộ `2.342` SKU × `inventory`) lặp lại 2 lần tuần tự (`COUNT` + `DATA`) và thiếu header `CDN-Cache-Control`.
- **Giải pháp (`20c8894`)**:
  - Hợp nhất truy vấn bằng cửa sổ `COUNT(*) OVER()::int`, đẩy phép tổng hợp biến thể/tồn kho vào `LATERAL` để chỉ tính trên đúng `12–24` bản ghi thuộc trang hiện tại (với thứ tự `newest`/`name_asc`) hoặc trì hoãn JOIN `inventory` sau `LIMIT` (với `price_asc`/`price_desc`), giữ fallback đếm tổng chính xác khi `offset > 0` rơi vào trang rỗng.
  - Bổ sung header chuẩn `CDN-Cache-Control: public, s-maxage=30, stale-while-revalidate=240` cho các tuyến catalog công khai để khai thác Vercel Edge CDN.
  - Memoize bộ lọc tìm kiếm bảng chi tiết phiếu kho `1.922` dòng (`AdminStockDocumentDetailPage`) bằng `useMemo`.
- **Kết quả đo thực tế Trước vs Sau**:

| Endpoint / Tuyến đo | Trước tối ưu (Bản sao 641 SP) | Sau tối ưu (Bản sao 641 SP) | Production Live (`https://lucid-fashion-boutique.vercel.app`) |
| --- | :---: | :---: | :---: |
| `GET /api/v1/products?page=1&limit=24` | `205,3 ms` | **`8,9 ms` (nhanh 23×)** | **`49,6 ms`** (`x-vercel-cache: STALE`, `total = 641`) |
| `GET /api/v1/products?sort=name_asc&limit=24` | — | **`8,5 ms`** | — |
| `GET /api/v1/products?sort=price_asc&limit=12` | — | — | **`48,4 ms`** |
| `GET /api/v1/products?category=...` | — | **`2,9 ms`** | — |
| `GET /api/v1/products?brand=...` | — | **`9,6 ms`** | — |
| `GET /api/v1/products?search=...` | — | **`27,0 ms`** | — |
| `GET /api/v1/categories` (`47` danh mục) | — | — | **`44,9 ms`** |
| `GET /api/v1/brands` (`68` thương hiệu) | — | — | **`65,4 ms`** |
| `GET /api/v1/products/:slug` (`13` ảnh R2) | — | — | **`50,8 ms`** |
| `GET /api/v1/ready` (Supabase PG 17) | — | — | **`116,9 ms`** (DB latency `22 ms`) |
| `GET /api/v1/admin/stock-receipts/15` (`1.922` SKU) | — | — | **`510,6 ms`** |

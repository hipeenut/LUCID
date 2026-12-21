# TASKS.md — LUCID | Bảng Quản Lý Nhiệm Vụ & Tiêu Chí Nghiệm Thu (`T00–v1.2.0`)

> **Ngày lập**: 2026-12-02 | **Cập nhật lần cuối**: 2026-12-21 (Hoàn tất và phát hành chính thức **`v1.2.0`**).
> - **Giai đoạn nền tảng `T00–T31` (`32 / 32`)**: Hoàn tất `DONE`.
> - **Giai đoạn hậu kiểm & phát hành Vercel Full-Stack `T32–T48`**: Hoàn tất `DONE`.
> - **Giai đoạn kiểm toán cuối & bảo mật `v1.0.0` → `v1.0.1` (`2026-12-06`)**: Hoàn tất `DONE` (`45/45` phát hiện đóng, `013–014`, TLS CA Supabase, `SAVEPOINT` doc-code retry, Git secret scanning).
> - **Giai đoạn mở rộng trọng tâm CSDL & ổn định `v1.1.0` → `v1.1.3` (`2026-12-13 – 12-18`)**: Hoàn tất `DONE` (`020–035`, Membership 4 hạng, Cloudflare R2 `lucid01`, Flash Sale/Banner/Crop, `49/49` RLS, `326/326` PASS).
> - **Giai đoạn hoàn thiện quản trị, thùng rác, selective checkout & mở rộng 641 sản phẩm `v1.2.0` (`2026-12-20 – 12-21`)**: Hoàn tất `DONE` & **ĐÃ PHÁT HÀNH PRODUCTION** (`036–039`, `51/51` RLS, `362/362` PASS, commit `0c88681`, tag `v1.2.0`).
> **Quy ước trạng thái**:
> - `TODO`: Chưa bắt đầu (chờ hoàn tất phụ thuộc và được Project Owner giao task).
> - `IN_PROGRESS`: Đang triển khai.
> - `WAITING_APPROVAL`: Đã hoàn tất sản phẩm của task, đang dừng tại cổng phê duyệt của Project Owner.
> - `BLOCKED`: Thiếu điều kiện tiên quyết hoặc còn lỗi Critical/High chưa xử lý.
> - `DONE`: Đã đạt đủ Acceptance Criteria, kiểm thử PASS có bằng chứng, cập nhật tài liệu và được nghiệm thu.

---

## 1. Bảng tổng hợp 6 Cổng Phê duyệt (Approval Gates)

| Cổng | Vị trí | Nội dung cần xác minh / phê duyệt | Trạng thái |
| --- | --- | --- | --- |
| **Gate 1** | Sau `T00` (trước `T01`) | Phê duyệt bộ chính sách nghiệp vụ đang mở `DEC-09` → `DEC-24` trong [DECISIONS.md](DECISIONS.md). | `DONE` (`2026-12-02`) |
| **Gate 2** | Sau `T02` (trước `T03`) | Phê duyệt ERD 38 bảng, chuẩn hóa 3NF, Data Dictionary, ma trận SQL & hợp đồng `openapi.yaml`. | `DONE` (`2026-12-02`) |
| **Gate 3** | Sau `T17` (trước `T18`) | Nghiệm thu toàn bộ Backend (0 lỗi Critical/High, `24/24` tests, `TC-01..22` + concurrency PASS — [BACKEND_QA.md](BACKEND_QA.md)). | `DONE` (`2026-12-02`) |
| **Gate 4** | Sau `T29` (trước `T30`) | Duyệt Release Candidate (E2E/Security/Performance/Backup-Restore PASS — [E2E_REPORT.md](E2E_REPORT.md), [SECURITY.md](SECURITY.md), [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md)). | `DONE` (`2026-12-02`) |
| **Gate 5** | Sau `T30` (trước `T31`) | Xác minh URL HTTPS thật online và kết quả Smoke Test 5 vai trò. | `DONE` (`2026-12-02` Netlify; `2026-12-03` Vercel `https://lucid-fashion-boutique.vercel.app`) |
| **Gate 6** | Sau `T31` | Nghiệm thu cuối cùng toàn bộ đồ án, báo cáo và kịch bản bảo vệ ([FINAL_REPORT.md](FINAL_REPORT.md), [TEST_REPORT.md](TEST_REPORT.md), [DEMO_SCRIPT.md](DEMO_SCRIPT.md)). | `DONE` (`2026-12-02`) |

---

## 2. Bảng theo dõi tổng quan (`T00–T31`)

| ID | Nhiệm vụ | Giai đoạn | Phụ thuộc | Cổng duyệt | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| `T00` | Khởi động dự án và lập kế hoạch | P1 · Thiết kế | Không | Gate 1 | `DONE` |
| `T01` | Phân tích hệ thống và thiết kế UX/Use Case | P1 · Thiết kế | `T00` + Gate 1 | — | `DONE` |
| `T02` | ERD vật lý, 3NF, từ điển dữ liệu và hợp đồng API | P1 · Thiết kế | `T01` | Gate 2 | `DONE` |
| `T03` | Khởi tạo repository và môi trường local | P2 · Hạ tầng & DB | `T02` + Gate 2 | — | `DONE` |
| `T04` | Tạo schema PostgreSQL và ràng buộc | P2 · Hạ tầng & DB | `T03` | — | `DONE` |
| `T05` | Dữ liệu mẫu, role DB và truy vấn cơ bản | P2 · Hạ tầng & DB | `T04` | — | `DONE` |
| `T06` | Nền tảng API, middleware, chuẩn lỗi và kiểm thử | P3 · Backend | `T05` | — | `DONE` |
| `T07` | Đăng ký, đăng nhập, JWT và RBAC | P3 · Backend | `T06` | — | `DONE` |
| `T08` | Catalog sản phẩm và hình ảnh | P3 · Backend | `T07` | — | `DONE` |
| `T09` | Nhà cung cấp, nhập kho và giá vốn | P3 · Backend | `T08` | — | `DONE` |
| `T10` | Xuất kho, kiểm kê, tồn và cảnh báo | P3 · Backend | `T09` | — | `DONE` |
| `T11` | Quản lý khuyến mãi và voucher | P3 · Backend | `T10` | — | `DONE` |
| `T12` | Pricing engine, giỏ hàng và checkout preview | P3 · Backend | `T11` | — | `DONE` |
| `T13` | Tạo đơn COD và giữ tồn trong transaction | P3 · Backend | `T12` | — | `DONE` |
| `T14` | Vòng đời đơn, xuất hàng, thu COD và hủy | P3 · Backend | `T13` | — | `DONE` |
| `T15` | Đổi trả, hoàn tiền, đơn thay thế và đánh giá | P3 · Backend | `T14` | — | `DONE` |
| `T16` | Views, Functions, Procedures, Triggers và báo cáo | P3 · Backend | `T15` | — | `DONE` |
| `T17` | Kiểm thử và rà soát toàn bộ Backend | P3 · Backend | `T16` | Gate 3 | `DONE` |
| `T18` | Frontend foundation và Design System LUCID | P4 · Frontend | `T17` + Gate 3 | — | `DONE` |
| `T19` | Storefront: trang chủ, catalog và chi tiết | P4 · Frontend | `T18` | — | `DONE` |
| `T20` | Storefront: tài khoản, địa chỉ và yêu thích | P4 · Frontend | `T19` | — | `DONE` |
| `T21` | Storefront: giỏ, checkout và đặt hàng | P4 · Frontend | `T20` | — | `DONE` |
| `T22` | Storefront: theo dõi đơn, đổi trả và review | P4 · Frontend | `T21` | — | `DONE` |
| `T23` | Admin shell, tài khoản và catalog | P4 · Frontend | `T22` | — | `DONE` |
| `T24` | Admin: nhà cung cấp và quản lý kho | P4 · Frontend | `T23` | — | `DONE` |
| `T25` | Admin: khuyến mãi và voucher | P4 · Frontend | `T24` | — | `DONE` |
| `T26` | Admin: xử lý đơn và đổi trả | P4 · Frontend | `T25` | — | `DONE` |
| `T27` | Dashboard và toàn bộ báo cáo | P4 · Frontend | `T26` | — | `DONE` |
| `T28` | Kiểm thử E2E và hoàn thiện UI/UX | P5 · QA & Deploy | `T27` | — | `DONE` |
| `T29` | Security, performance, backup và release candidate | P5 · QA & Deploy | `T28` | Gate 4 | `DONE` |
| `T30` | Triển khai online và smoke test | P5 · QA & Deploy | `T29` + Gate 4 | Gate 5 | `DONE` |
| `T31` | Nghiệm thu cuối, tài liệu và bảo vệ đồ án | P5 · QA & Deploy | `T29` | Gate 6 | `DONE` |
| `T32` | Khắc phục xác thực, khôi phục phiên, bcrypt >72B, CSRF & rate limit refresh | P6 · Post-Audit | Baseline `f962ae0` | — | `DONE` |
| `T33` | Validate ngày lịch dương cho 7 báo cáo & decode ảnh thực qua Sharp | P6 · Post-Audit | `T32` | — | `DONE` |
| `T34` | Hoàn thiện Admin CRUD (Danh mục, Thương hiệu, NCC, Khuyến mãi, Giá SKU) | P6 · Post-Audit | `T33` | — | `DONE` |
| `T35` | Quản lý thứ tự/ảnh chính gallery (`011`) & phân trang đầy đủ 6 danh sách Admin | P6 · Post-Audit | `T34` | — | `DONE` |
| `T36` | Rà soát UI/UX, Responsive `375/768/1024/1440`, Modal Focus Trap & WCAG 2.1 AA | P6 · Post-Audit | `T35` | — | `DONE` |
| `T37` | Bộ kiểm thử E2E Playwright tự động tái lập được (`npm run test:e2e`, 16 kịch bản) | P6 · Post-Audit | `T36` | — | `DONE` |
| `T38` | Migration từ sạch (`001–011`), toàn vẹn 15 bất biến, concurrency & `pg_dump/pg_restore` | P6 · Post-Audit | `T37` | — | `DONE` |
| `T39` | Tải cục bộ 8 kịch bản + `EXPLAIN ANALYZE`, test cấu hình deploy & live read-only smoke | P6 · Post-Audit | `T38` | — | `DONE` |
| `T40` | Đồng bộ toàn diện DB Docs (39 bảng), OpenAPI (121 ops) & tài liệu quản trị | P6 · Post-Audit | `T39` | — | `DONE` |
| `T41` | Independent Final Audit: hồi quy toàn hệ thống, review độc lập & báo cáo cuối | P6 · Post-Audit | `T40` | Final Audit | `DONE` |
| `T43` | Khắc phục toàn bộ 2 Medium (`NEW-M01..M02`) & 4 Low (`NEW-L01..L04`) từ kiểm toán độc lập `349bc64` | P7 · Closure & Release | Audit `349bc64` | — | `DONE` |
| `T44` | Gia cố bảo mật: CSRF constant-time, rate limit IP+email đăng nhập thất bại (`DEC-20`), khớp định dạng `sharp` | P7 · Closure & Release | `T43` | — | `DONE` |
| `T45` | Hoàn thiện Admin SRS UI/API: Màu sắc & Kích cỡ, Danh mục cha (`parentId`), lọc trạng thái KM & phân trang/lọc Voucher | P7 · Closure & Release | `T44` | — | `DONE` |
| `T46` | Bổ sung regression test Backend (`85` tests) & mở rộng Playwright E2E (`22` kịch bản gồm `EXCHANGE`, `DELIVERY_FAILED`, `Stock Check`, `BUY_X_GET_Y`, concurrent 401, Modal wrap-around) | P7 · Closure & Release | `T45` | — | `DONE` |
| `T47` | Xác minh toàn hệ thống cục bộ + phát hành Production (Supabase `011` + GitHub `main` + Vercel) + kiểm chứng live chỉ đọc | P7 · Closure & Release | `T46` | Release | `DONE` |
| `T48` | Đồng bộ toàn bộ OpenAPI (`121` ops), tài liệu kỹ thuật, tiến độ, truy vết & báo cáo nghiệm thu cuối | P7 · Closure & Release | `T47` | Final Sign-off | `DONE` |

---

## 3. Chi tiết Subtask & Tiêu chí Nghiệm thu từng Task

### Giai đoạn 1 — Phân tích & Thiết kế (`T00–T02`, chỉ lập tài liệu)

#### `T00` — Khởi động dự án và lập kế hoạch (`DONE`)
- **Phụ thuộc**: Không.
- **Subtasks**:
  - [x] `T00.1`: Đọc tài liệu đặc tả (`SRS.md`, `README.md`); kiểm tra công cụ local (Node, npm, Git, PostgreSQL/psql/pgAdmin, Docker) và phiên bản thư viện ổn định.
  - [x] `T00.2`: Phân tích mục tiêu, phạm vi, 8 FR, 10 NFR, 5 vai trò, 53 BR, 36 bảng nền, 34 nhóm màn hình, phụ thuộc module, rủi ro và chính sách còn mở.
  - [x] `T00.3`: Tạo `docs/PLAN.md`, `docs/TASKS.md`, `docs/PROGRESS.md`, `docs/DECISIONS.md`, `docs/RISKS.md`, `docs/traceability.md`; chưa viết code ứng dụng.
- **Tiêu chí nghiệm thu**:
  - [x] Có kế hoạch tổng thể (`PLAN.md`) có WBS/subtasks và biểu đồ phụ thuộc `T00–T31`.
  - [x] Có bảng nhiệm vụ (`TASKS.md`) kèm phụ thuộc, trạng thái, tiêu chí nghiệm thu.
  - [x] Có ma trận truy vết (`traceability.md`) bao phủ `8 FR`, `53 BR`, `10 NFR`, `TC-01..18+`.
  - [x] Có sổ quyết định (`DECISIONS.md`) kèm mặc định rõ ràng cho mọi chính sách đang mở và sổ rủi ro (`RISKS.md`).
  - [x] Có hướng dẫn cài đặt môi trường Windows cho người mới; dừng tại **Gate 1** chờ Project Owner duyệt chính sách.

#### `T01` — Phân tích hệ thống và thiết kế UX/Use Case (`DONE`)
- **Phụ thuộc**: `T00` + **Gate 1** (đã duyệt `DEC-09..24` ngày `2026-12-02`).
- **Đầu ra**: `docs/use-cases.md`, `docs/dfd.md`, `docs/state-machines.md`, `docs/UI_SPEC.md`, `docs/ACCESS_MATRIX.md`.
- **Subtasks**:
  - [x] `T01.1`: Đặc tả 28 Use Case (`UC-01..28`) cho 6 actor + Ma trận phân quyền 5 vai trò/ownership/3 DB roles (`ACCESS_MATRIX.md`).
  - [x] `T01.2`: DFD mức 0 & mức 1 cho luồng Kho–KM–Đơn–Đổi trả–Báo cáo (`dfd.md`) + 6 máy trạng thái & phối hợp `ORDER_STAFF`/`WAREHOUSE_STAFF` (`state-machines.md`).
  - [x] `T01.3`: Design System LUCID (`#111111`/`#F6F4EF`/`#FFFFFF`/`#B49B72`/`#858585` + WCAG AA), Sitemap 17+17 nhóm màn hình (`SF-01..17`, `AD-01..17`) và Wireframe điều hướng (`UI_SPEC.md`).
- **Tiêu chí nghiệm thu**:
  - [x] Mọi luồng SRS có actor, transition, quyền, ngoại lệ và màn hình tương ứng; không có mâu thuẫn với quy tắc kho/COD và `DECISIONS.md`; toàn bộ 15 sơ đồ Mermaid đúng cú pháp và render được.

#### `T02` — ERD vật lý, 3NF, từ điển dữ liệu và hợp đồng API (`DONE`)
- **Phụ thuộc**: `T01` (`DONE`).
- **Đầu ra**: `docs/ERD.md`, `docs/DATA_DICTIONARY.md`, `docs/NORMALIZATION.md`, `docs/openapi.yaml`.
- **Subtasks**:
  - [x] `T02.1`: Thiết kế ERD vật lý 36 bảng nền (5 sơ đồ Mermaid `erDiagram`) + đề xuất 2 bảng bổ sung có giải trình (`#37 schema_migrations`, `#38 return_status_history`) & chứng minh 1NF→2NF→3NF + 8 ngoại lệ snapshot (`NORMALIZATION.md`).
  - [x] `T02.2`: Từ điển dữ liệu đầy đủ cột/kiểu/PK/FK/ON DELETE/UNIQUE/Partial UNIQUE/CHECK (`DATA_DICTIONARY.md`), chiến lược Index, thứ tự khóa chống deadlock và ma trận trách nhiệm 10 Views / 8 Functions / 8 Procedures / 6 nhóm Triggers / Backend Service chống double write (`ERD.md`).
  - [x] `T02.3`: Hợp đồng REST API OpenAPI 3.0.3 (`docs/openapi.yaml` — 84 paths, 106 operations, 33 components, 205 `$ref` hợp lệ, chuẩn lỗi/pagination/`BIGINT` string/VND/RBAC/ownership/Idempotency-Key).
- **Tiêu chí nghiệm thu**:
  - [x] ERD/DDL plan khớp mọi nghiệp vụ, giữ trọn 36 bảng nền SRS (+ 2 bảng đề xuất minh bạch trình duyệt); 3NF và denormalization có giải thích đầy đủ; hợp đồng `openapi.yaml` đã kiểm tra cấu trúc & 0 lỗi `$ref`.
  - [x] **Gate 2**: Project Owner đã phê duyệt (`2026-12-02`, giữ cả `#37 schema_migrations` và `#38 return_status_history`).

---

### Giai đoạn 2 — Khởi tạo Repository & Cơ sở dữ liệu (`T03–T05`)

#### `T03` — Khởi tạo repository và môi trường local (`DONE`)
- **Phụ thuộc**: `T02` + **Gate 2** (`DONE`).
- **Tiêu chí nghiệm thu**:
  - [x] `npm install`, `npm run lint`, `npm run build`, `npm test` PASS (0 lỗi, 0 vulnerabilities).
  - [x] Khởi chạy PostgreSQL 16.16 chính thức (EnterpriseDB) cục bộ, tạo `lucid_dev` & `lucid_test`; `GET /api/v1/health` = `200 OK` và `GET /api/v1/ready` = `200 OK` trên kết nối PostgreSQL thật (dùng role `lucid_app`).
  - [x] `README.md` và `scripts/pg-local.ps1` hỗ trợ chạy Windows PowerShell.

#### `T04` — Tạo schema PostgreSQL và ràng buộc (`DONE`)
- **Phụ thuộc**: `T03` (`DONE`).
- **Tiêu chí nghiệm thu**:
  - [x] 5 migration SQL (`001`–`005`) tạo đủ **38 bảng** (36 bảng nghiệp vụ nền + `schema_migrations` + `return_status_history`), 24 index, 19 triggers `trg_update_timestamp`, chạy idempotent trên cả `lucid_test` & `lucid_dev`.
  - [x] `backend/tests/schema.test.js` PASS (3/3): duplicate email/SKU/triple/active cart, generated `quantity_available`, `reserved <= on_hand`, FK `ON DELETE RESTRICT` và `ROLLBACK`.

#### `T05` — Dữ liệu mẫu, role DB và truy vấn cơ bản (`DONE`)
- **Phụ thuộc**: `T04` (`DONE`).
- **Tiêu chí nghiệm thu**:
  - [x] `backend/src/db/seed.js` chạy idempotent tạo đủ 5 roles, 9 danh mục, 6 thương hiệu, 8 màu, 15 size, 24 sản phẩm, 118 SKU kèm 1–1 `inventory` (`on_hand=0`, không fake audit), 4 NCC, 6 tài khoản demo 5 vai trò băm `bcrypt` từ env cục bộ.
  - [x] 3 DB roles (`lucid_owner`, `lucid_app`, `lucid_report_reader`) với `GRANT`/`REVOKE` tối thiểu; `backend/tests/seed_and_roles.test.js` PASS (3/3).

---

### Giai đoạn 3 — Backend Modular Monolith (`T06–T17`)

#### `T06` — Nền tảng API, middleware, chuẩn lỗi và kiểm thử (`DONE`)
- **Phụ thuộc**: `T05`.
- **Subtasks**: `T06.1` Tách `app` factory khỏi `server`, cấu trúc 5 tầng & `withTransaction(client)`; `T06.2` Helmet, CORS allowlist, rate limit, Pino redact logger, Zod validation, chuẩn error/pagination/BIGINT string/decimal; `T06.3` Vitest + Supertest chạy với `lucid_test`.
- **Tiêu chí nghiệm thu**: [x] Test tự động PASS cho `/health`, malformed JSON, invalid input, error mapping và transaction rollback (dữ liệu DB không thay đổi sau rollback); không lộ secret/stack trace.

#### `T07` — Đăng ký, đăng nhập, JWT và RBAC (`DONE`)
- **Phụ thuộc**: `T06`.
- **Subtasks**: `T07.1` Register/Login/Refresh/Logout/Me/Change-password (`bcrypt`, JWT + HttpOnly Cookie + CSRF + `token_version`, rate limit, email chuẩn hóa); `T07.2` Middleware `authenticate`/`requireRoles`/`requireOwnership` + CRUD nhân viên/vai trò/khóa tài khoản; `T07.3` Test 5 roles, 401/403, IDOR, chống leo thang quyền.
- **Tiêu chí nghiệm thu**: [x] Đủ 5 vai trò; đăng ký public không thể tự gán quyền staff/admin; tài khoản bị khóa lập tức bị từ chối; `password_hash` không bao giờ trả về API; toàn bộ test DB thật PASS. *(Đã gia cố thêm ở `T32`).*

#### `T08` — Catalog sản phẩm và hình ảnh (`DONE`)
- **Phụ thuộc**: `T07`.
- **Subtasks**: `T08.1` Admin CRUD danh mục, thương hiệu, màu, size (S–XL, 36–45, One Size), sản phẩm, biến thể (tạo kèm `inventory` trong transaction, chặn xóa vật lý có giao dịch); `T08.2` `StorageAdapter` upload ảnh (kiểm MIME thực, max 5MB, tên UUID); `T08.3` Public `/products` (search/filter/sort/pagination) & `/products/:slug`.
- **Tiêu chí nghiệm thu**: [x] Public chỉ trả sản phẩm/biến thể `ACTIVE`, không lộ giá vốn; test role, duplicate SKU/(product,color,size), upload file sai định dạng bị từ chối, filter/pagination PASS. *(Đã gia cố decode ảnh thực bằng `sharp` ở `T33` & quản lý thứ tự/ảnh chính ở `T35`).*

#### `T09` — Nhà cung cấp, nhập kho và giá vốn (`DONE`)
- **Phụ thuộc**: `T08`.
- **Subtasks**: `T09.1` CRUD nhà cung cấp & phiếu nhập `DRAFT`; `T09.2` `fn_calculate_average_cost`, `sp_receive_stock`, chốt `POSTED` (khóa SKU tăng dần, chống post lặp, bất biến sau post, ghi `stock_movements`); `T09.3` Tồn đầu kỳ dữ liệu demo qua phiếu nhập thật + test concurrent receipt.
- **Tiêu chí nghiệm thu**: [x] Test đúng công thức `100×150.000 + 50×180.000 = 160.000`, lỗi 1 dòng rollback toàn phiếu, post lặp không cộng 2 lần, phiếu `POSTED` không sửa/xóa được, quyền `WAREHOUSE_STAFF`/`ADMIN` đúng.

#### `T10` — Xuất kho, kiểm kê, tồn và cảnh báo (`DONE`)
- **Phụ thuộc**: `T09`.
- **Subtasks**: `T10.1` Phiếu xuất ngoài đơn + `sp_issue_stock` (chỉ trừ `available`, giữ nguyên `reserved`, snapshot giá vốn); `T10.2` Kiểm kê `stock_checks` + `sp_adjust_inventory` (chống stale count, cấm `on_hand < reserved`); `T10.3` API tồn kho, lịch sử `stock_movements`, ngưỡng cảnh báo, views `vw_inventory_summary` & `vw_low_stock`.
- **Tiêu chí nghiệm thu**: [x] Xuất ngoài đơn không xâm phạm `reserved`; kiểm kê từ chối nếu tồn thay đổi hoặc dưới `reserved`; post lặp không trừ hai lần; audit đầy đủ.

#### `T11` — Quản lý khuyến mãi và voucher (`DONE`)
- **Phụ thuộc**: `T10`.
- **Subtasks**: `T11.1` Admin CRUD 5 loại KM (`PERCENTAGE`, `FLASH_SALE`, `BUY_X_GET_Y`, `VOUCHER`, `FREE_SHIPPING`), scope SKU, quota Flash Sale, quà tặng, mã voucher; `T11.2` Validation theo type (`start_at < end_at`, trùng code, chặn xóa khi đã có usage); `T11.3` Test RBAC (`PROMOTION_STAFF`/`ADMIN`) và cấu hình DB thật.
- **Tiêu chí nghiệm thu**: [x] Cấu hình đủ 5 loại từ DB; từ chối điều kiện/thời gian sai hoặc trùng mã voucher; chương trình đã có usage lịch sử không bị xóa vật lý. *(Đã bổ sung form chỉnh sửa đầy đủ bảo vệ lịch sử ở `T34`).*

#### `T12` — Pricing engine, giỏ hàng và checkout preview (`DONE`)
- **Phụ thuộc**: `T11`.
- **Subtasks**: `T12.1` API địa chỉ, wishlist, giỏ hàng (1 active cart/user); `T12.2` SQL functions (`fn_get_available_stock`, `fn_validate_voucher`, `fn_calculate_discount`, `fn_calculate_order_total`) + Pricing Engine (`decimal.js`, `DEC-09..13`); `T12.3` `POST /checkout/preview` (không giữ tồn/quota) + test case chuẩn `1.000.000 − 200.000 − 80.000 + 30.000 − 30.000 = 720.000 đ`.
- **Tiêu chí nghiệm thu**: [x] Giỏ cách ly theo user; preview tính đúng 5 loại KM, phân bổ voucher chính xác 0 đ sai lệch, xử lý đúng hết hạn/hết quà/không đủ ngưỡng; bỏ qua mọi giá/tổng tiền do client gửi.

#### `T13` — Tạo đơn COD và giữ tồn trong transaction (`DONE`)
- **Phụ thuộc**: `T12`.
- **Subtasks**: `T13.1` `sp_create_order` & `POST /orders` (tính lại trong transaction, khóa SKU + quà + quota tăng dần, giữ `reserved`, tạo snapshot, payment COD chưa thu, usages, history, xóa giỏ); `T13.2` `idempotency_key` & xử lý lệch giá preview (`409`); `T13.3` Test concurrency thực tế + injected failure rollback.
- **Tiêu chí nghiệm thu**: [x] 2 khách mua 4 khi tồn 5 chỉ 1 người thắng (`TC-05`); tranh chấp lượt voucher/Flash Sale cuối hoặc quà cuối chỉ 1 giao dịch hợp lệ thành công; retry cùng `idempotency_key` không nhân đôi đơn; lỗi giữa chừng rollback 100% (`TC-16`).

#### `T14` — Vòng đời đơn, xuất hàng, thu COD và hủy (`DONE`)
- **Phụ thuộc**: `T13`.
- **Subtasks**: `T14.1` API danh sách/chi tiết đơn theo ownership + trigger validate transition & ghi `order_status_history`; `T14.2` Xuất kho liên kết đơn (giảm đồng thời `on_hand` & `reserved`, snapshot `unit_cost`) + `sp_confirm_delivery` (giao hàng, `DELIVERY_FAILED`, giao lại ≤ 3 lần, thu COD idempotent, `COMPLETED`); `T14.3` `sp_cancel_order` (trước `PACKING`, tại `PACKING` trước xuất, sau đối soát kho `DELIVERY_FAILED`).
- **Tiêu chí nghiệm thu**: [x] Mọi transition hợp lệ/sai được kiểm thử; hủy lặp/đồng thời (`T38`), xuất lặp (`TC-07`), thu COD lặp không gây biến động lần 2; `DELIVERY_FAILED` không tự cộng kho trước khi đối soát; `unit_cost` snapshot chính xác.

#### `T15` — Đổi trả, hoàn tiền, đơn thay thế và đánh giá (`DONE`)
- **Phụ thuộc**: `T14`.
- **Subtasks**: `T15.1` `fn_check_return_eligibility`, `fn_calculate_refund`, `sp_process_return`, `sp_process_refund`, `trg_validate_return`; API trả hàng trong 7 ngày, khóa chống vượt SL/tiền; `T15.2` Kho nhận/kiểm tra (`GOOD`/`DEFECTIVE_STORE`/`DAMAGED_BY_CUSTOMER`), restock theo giá vốn gốc, thu hồi/khấu trừ quà, hoàn ship có điều kiện, tạo đơn thay thế không double count; `T15.3` `fn_check_review_eligibility`, `trg_validate_review`, API review 1–5 sao (tạo/sửa/Admin ẩn).
- **Tiêu chí nghiệm thu**: [x] Pass `TC-12` (quá 7 ngày bị chặn), `TC-13` (hàng lỗi không tăng tồn), `TC-14` (chưa nhận không review), partial nhiều yêu cầu, refund không vượt COD/không đúp, đổi thiếu tồn bị chặn, review unique & ownership đúng.

#### `T16` — Views, Functions, Procedures, Triggers và báo cáo (`DONE`)
- **Phụ thuộc**: `T15`.
- **Subtasks**: `T16.1` Đối chiếu hoàn đủ 10 Views, 8 Functions, 8 Procedures, 6 nhóm Triggers không trùng lặp; `T16.2` Index có kiểm chứng `EXPLAIN ANALYZE` + `GRANT` least privilege; `T16.3` 7 API báo cáo `/api/v1/admin/reports/*` theo `DEC-19` + đối chiếu fixture tính tay.
- **Tiêu chí nghiệm thu**: [x] 100% đối tượng SQL chạy được và có test; số liệu 7 báo cáo khớp chính xác fixture tính tay; không double count; pass `TC-17` & `TC-18`. *(Đã gia cố validation ngày lịch dương trả `400` ở `T33`).*

#### `T17` — Kiểm thử và rà soát toàn bộ Backend (`DONE`)
- **Phụ thuộc**: `T16`.
- **Đầu ra**: `docs/BACKEND_QA.md`.
- **Subtasks**: `T17.1` Fresh migration + seed + chạy toàn bộ SQL/API tests trên `lucid_test`, đối chiếu `openapi.yaml`; `T17.2` Audit `TC-01..18`, RBAC/IDOR, SQLi, rate limit, concurrency, idempotency, DB roles; `T17.3` Lập báo cáo QA và sửa hết lỗi Critical/High.
- **Tiêu chí nghiệm thu**: [x] **Gate 3** — 0 lỗi Critical/High, toàn bộ test core PASS có bằng chứng.

---

### Giai đoạn 4 — Frontend Storefront & Admin (`T18–T27`)

#### `T18` — Frontend foundation và Design System LUCID (`DONE`)
- **Phụ thuộc**: `T17` + **Gate 3**.
- **Subtasks**: `T18.1` Router, Layouts Storefront/Admin, API client (Cookie/CSRF/refresh), AuthContext, ProtectedRoute; `T18.2` Design Tokens LUCID (`#111111`, `#F6F4EF`, `#FFFFFF`, `#B49B72`, serif + Inter) & UI components tái sử dụng; `T18.3` Kiểm responsive 375/768/1440, keyboard focus và gọi `/health` thật.
- **Tiêu chí nghiệm thu**: [x] `npm run build` PASS; component có đủ loading/empty/error/success, label & keyboard focus; gọi API thật thành công; không dùng tài sản Gucci. *(Đã gia cố khôi phục phiên ở `T32` và native `<dialog>` focus trap ở `T36`).*

#### `T19` — Storefront: trang chủ, catalog và chi tiết (`DONE`)
- **Phụ thuộc**: `T18`.
- **Subtasks**: `T19.1` Trang chủ (kèm `BrandBannerSlider`), Nam/Nữ, Danh mục, Thương hiệu, Flash Sale (đã khử trùng); `T19.2` Tìm kiếm tiếng Việt chuẩn hóa, lọc, sắp xếp, phân trang qua API thật + tự cuộn lên đầu trang; `T19.3` Chi tiết sản phẩm (ảnh lazy-load, chọn màu/size đổi SKU/giá/tồn, xem đánh giá).
- **Tiêu chí nghiệm thu**: [x] 100% dữ liệu từ API thật; chọn biến thể cập nhật giá/tồn đúng; không tràn ngang 375/768/1024/1440; 0 console error.

#### `T20` — Storefront: tài khoản, địa chỉ, ví voucher và yêu thích (`DONE`)
- **Phụ thuộc**: `T19`.
- **Subtasks**: `T20.1` Đăng nhập, đăng ký, đăng xuất, auth redirect giữ `intended path`; `T20.2` Hồ sơ, đổi mật khẩu, CRUD địa chỉ, ví Voucher đã lưu (`/account/vouchers`); `T20.3` Wishlist đồng bộ DB + xử lý 401/403 rõ ràng.
- **Tiêu chí nghiệm thu**: [x] Toàn bộ thay đổi lưu vào PostgreSQL; reload trình duyệt giữ & khôi phục phiên hợp lệ đúng `DEC-20`/`DEC-26`; người dùng không xem được dữ liệu người khác.

#### `T21` — Storefront: giỏ, checkout và đặt hàng (`DONE`)
- **Phụ thuộc**: `T20`.
- **Subtasks**: `T21.1` Giỏ hàng (cập nhật/xóa, kiểm tra tồn); `T21.2` Checkout (địa chỉ, combobox voucher đã lưu / nhập mã, breakdown preview server, báo khi giá/tồn/quà đổi); `T21.3` Đặt đơn COD có submit lock + `idempotency_key` & trang thành công lấy dữ liệu đơn thật.
- **Tiêu chí nghiệm thu**: [x] E2E trình duyệt `SP → giỏ → voucher → COD → order DB` PASS; thiếu tồn hiển thị lỗi tiếng Việt rõ; double click không tạo 2 đơn.

#### `T22` — Storefront: theo dõi đơn, đổi trả và review (`DONE`)
- **Phụ thuộc**: `T21`.
- **Subtasks**: `T22.1` Lịch sử/chi tiết đơn (snapshot), timeline trạng thái, hủy đơn hợp lệ; `T22.2` Form đổi/trả (chọn dòng/SL/lý do) & theo dõi hoàn tiền; `T22.3` Viết/sửa đánh giá 1–5 sao khi đủ điều kiện.
- **Tiêu chí nghiệm thu**: [x] Thao tác lưu API thật; khách không truy cập được đơn người khác; kiểm thử trình duyệt hủy hợp lệ/không hợp lệ, đổi trả quá 7 ngày, đánh giá chưa nhận hàng bị từ chối rõ ràng.

#### `T23` — Admin shell, tài khoản và catalog (`DONE`)
- **Phụ thuộc**: `T22`.
- **Subtasks**: `T23.1` Admin Shell/Sidebar theo 5 vai trò + route guard; `T23.2` CRUD danh mục, thương hiệu, sản phẩm, SKU, ảnh (đã bổ sung đầy đủ modal sửa & quản lý thứ tự/ảnh chính ở `T34–T35`); `T23.3` Quản lý khách hàng, nhân viên, vai trò, khóa/mở khóa, ẩn đánh giá.
- **Tiêu chí nghiệm thu**: [x] 5 vai trò đăng nhập thấy đúng menu được phép; API vẫn chặn vượt quyền; CRUD sản phẩm/SKU/ảnh phản ánh ngay trên storefront.

#### `T24` — Admin: nhà cung cấp và quản lý kho (`DONE`)
- **Phụ thuộc**: `T23`.
- **Subtasks**: `T24.1` Nhà cung cấp (đã bổ sung sửa đầy đủ ở `T34`), bảng tồn kho (`on_hand`/`reserved`/`available`/`average_cost`), ngưỡng cảnh báo & lọc tồn thấp; `T24.2` Phiếu nhập & phiếu xuất (`DRAFT → POSTED` có modal xác nhận, phân trang ở `T35`); `T24.3` Kiểm kê/điều chỉnh tồn (phân trang ở `T35`) & lịch sử `stock_movements`.
- **Tiêu chí nghiệm thu**: [x] E2E nhập kho → cập nhật giá vốn → xuất → kiểm kê → low stock chạy DB thật; phiếu `POSTED` không cho chỉnh sửa; lỗi stale count hiển thị rõ; định dạng VND chuẩn.

#### `T25` — Admin: khuyến mãi và voucher (`DONE`)
- **Phụ thuộc**: `T24`.
- **Subtasks**: `T25.1` Form động tạo & sửa (`T34`) cho 5 loại KM, chọn SKU/quà, thời hạn múi giờ VN, min/max/limit/priority, khóa thông số tài chính khi đã có lịch sử sử dụng; `T25.2` Quản lý Voucher, bật/tắt, phân trang (`T35`) & xem thống kê usage thật.
- **Tiêu chí nghiệm thu**: [x] Tạo/sửa được cả 5 loại; chương trình mới áp dụng ngay tại checkout thật; không sửa/xóa lịch sử usages; quyền `PROMOTION_STAFF`/`ADMIN` đúng.

#### `T26` — Admin: xử lý đơn và đổi trả (`DONE`)
- **Phụ thuộc**: `T25`.
- **Subtasks**: `T26.1` Bảng đơn phân trang (`T35`), lọc trạng thái, chi tiết snapshot & history, nút thao tác tách đúng quyền `ORDER_STAFF` vs `WAREHOUSE_STAFF`; `T26.2` Duyệt/từ chối đổi trả, kho nhận/kiểm tra `condition`, hoàn tiền mô phỏng, tạo đơn thay thế.
- **Tiêu chí nghiệm thu**: [x] Browser E2E `ORDER_STAFF` + `WAREHOUSE_STAFF` phối hợp trọn vòng đời đơn & đổi trả; hàng và tiền DB khớp tuyệt đối; không hiển thị nút sai transition hoặc sai quyền.

#### `T27` — Dashboard và toàn bộ báo cáo (`DONE`)
- **Phụ thuộc**: `T26`.
- **Subtasks**: `T27.1` Dashboard KPI thật + biểu đồ Recharts (doanh thu, lợi nhuận gộp, trạng thái đơn); `T27.2` 7 báo cáo chi tiết (lọc ngày lịch dương hợp lệ `Asia/Ho_Chi_Minh`, tách doanh thu hàng hóa/ship/refund/COGS, phân quyền theo vai trò).
- **Tiêu chí nghiệm thu**: [x] Số liệu trên UI khớp 100% với SQL fixture; không hardcode KPI; biểu đồ và bảng responsive sạch; phân quyền xem báo cáo đúng.

---

### Giai đoạn 5 — E2E QA, Bảo mật, Triển khai & Bảo vệ (`T28–T31`)

#### `T28` — Kiểm thử E2E và hoàn thiện UI/UX (`DONE`)
- **Phụ thuộc**: `T27`.
- **Đầu ra**: `docs/E2E_REPORT.md` + bộ Playwright E2E tự động nâng cấp ở `T37`.
- **Tiêu chí nghiệm thu**: [x] 0 lỗi Critical/High; E2E core PASS có bằng chứng; `build`/`lint` sạch.

#### `T29` — Security, performance, backup và release candidate (`DONE`)
- **Phụ thuộc**: `T28`.
- **Đầu ra**: `docs/SECURITY.md`, `docs/RELEASE_CHECKLIST.md` (và `docs/PERFORMANCE_REPORT.md` bổ sung ở `T39`).
- **Tiêu chí nghiệm thu**: [x] 0 secret rò rỉ, 0 lỗi bảo mật Critical/High; backup & restore kiểm chứng thực tế; số đo hiệu năng thật (< 2s); **Gate 4 = DONE**.

#### `T30` — Triển khai online và smoke test (`DONE` — Gate 5 PASS)
- **Phụ thuộc**: `T29` + **Gate 4**.
- **URL Production HTTPS hiện hành (`2026-12-03`)**: **`https://lucid-fashion-boutique.vercel.app`** (Vercel Full-Stack `sin1` · Project `prj_h9YdwktAY2gmA71LntJC1gIQgNba` · Deploy `dpl_DWgukCreBsFXWX4oTDYKqJ4ouwsH` · Vercel Blob `lucid-product-uploads` · Supabase PostgreSQL 17.12 `LUCID` / `pedlnlxjntiyilhfaium`).
- **URL Netlify trước đó (`2026-12-02`)**: `https://lucid-fashion-boutique.netlify.app` (Site `23263fca-45c6-4dc1-821d-a4edf6ee6ece`).
- **Bằng chứng Smoke Test HTTPS thật**: Xem [TEST_REPORT.md](TEST_REPORT.md) và [DEPLOYMENT.md](DEPLOYMENT.md).

#### `T31` — Nghiệm thu cuối, tài liệu và bảo vệ đồ án (`DONE`)
- **Phụ thuộc**: `T30` + **Gate 5**.
- **Đầu ra**: `docs/FINAL_REPORT.md`, `docs/DEMO_SCRIPT.md`, `docs/KNOWN_LIMITATIONS.md`, cập nhật `README.md`.
- **Tiêu chí nghiệm thu**: [x] Hoàn tất bàn giao đợt 1 (`Gate 6`); mở tiếp giai đoạn hậu kiểm `T32–T41` theo yêu cầu Project Owner ngày `2026-12-03`.

---

### Giai đoạn 6 — Hậu kiểm Khắc phục & Hoàn thiện Sản phẩm (`T32–T41`, từ `checkpoint/pre-remediation-f962ae0`)

> **Phạm vi triển khai**: Thực hiện thay đổi mã nguồn và kiểm thử trên các CSDL test riêng biệt (`lucid_test`, `lucid_e2e`, DB tạm `T38`) trước khi chốt kết quả kiểm toán cục bộ.

#### `T32` — Khắc phục Xác thực & Bảo mật (`DONE`)
- [x] `T32.1`: Khôi phục phiên single-flight khi access token hết hạn nhưng refresh token còn hiệu lực (`AuthContext.jsx`, `apiClient.js`, `GET /auth/session`), không chuyển về `/login` sớm, không lặp vô hạn.
- [x] `T32.2`: Băm mật khẩu có phiên bản `lucid-sha256-bcrypt-v1:` bảo toàn đủ 8–128 ký tự UTF-8/Unicode không cắt 72 byte; tương thích legacy `<= 72B` và trả `LEGACY_PASSWORD_RECOVERY_REQUIRED` khi `> 72B` (`password.js`, `DEC-26`).
- [x] `T32.3`: Double-Submit CSRF + rate limit `60 req/15p/IP` trên `POST /auth/refresh` (cookie flow); 15 test Backend + 4 test Frontend PASS.

#### `T33` — Validation Đầu vào & Upload Ảnh Thực (`DONE`)
- [x] `T33.1`: Validation ngày lịch dương `YYYY-MM-DD` (kể cả năm nhuận) và `from <= to` trên toàn bộ 7 endpoint `/admin/reports/*` → `HTTP 400` (`shared/dateRange.js`).
- [x] `T33.2`: Decode và tái mã hóa ảnh tĩnh JPEG/PNG/WebP bằng `sharp` (`<= 5 MiB`, `<= 16M px`, `<= 8192 px/cạnh`), chặn ảnh giả/cắt cụt trước khi gọi storage; 14 test Backend PASS.

#### `T34` — Hoàn thiện Chức năng Admin CRUD (`DONE`)
- [x] `T34.1–T34.5`: Form sửa đầy đủ cho Danh mục, Thương hiệu, Nhà cung cấp (`ReferenceManager.jsx`), Khuyến mãi 5 loại có khóa thông số tài chính khi đã có lịch sử (`PromotionEditor.jsx`) và sửa giá bán SKU (bảo toàn snapshot `order_items`); sửa tìm kiếm sản phẩm tiếng Việt/thương hiệu trong `listAdminProducts()`.

#### `T35` — Quản lý Gallery Ảnh Sản phẩm & Phân trang Admin (`DONE`)
- [x] `T35.1`: Migration `011_product_image_primary.sql` (`uq_product_images_one_primary`), API `PATCH /admin/products/:productId/images` cập nhật thứ tự & ảnh chính trong transaction, upload nhiều ảnh & tự chọn ảnh chính thay thế khi xóa.
- [x] `T35.2`: Phân trang đầy đủ backend + UI (`page`, `limit`, `total`, `totalPages`, tìm kiếm, lọc, trả `400` khi sai trang, trần `limit <= 100`) trên Phiếu nhập, Phiếu xuất, Kiểm kê, Khuyến mãi, Đơn hàng, Đổi trả.

#### `T36` — UI/UX, Responsive, Modal Focus Trap & Accessibility (`DONE`)
- [x] Nâng cấp `Modal` (`UIKit.jsx`) sang native `<dialog>.showModal()` có `aria-labelledby`, `aria-modal`, Esc đóng, nền inert, giữ focus `Tab`/`Shift+Tab` và trả focus về nút mở.
- [x] Kiểm chứng `0` tràn ngang ở `375px`/`768px`/`1024px`/`1440px`, `0` lỗi console/network và `0` vi phạm `axe-core` WCAG 2.0/2.1 A/AA.

#### `T37` — Bộ Kiểm thử E2E Playwright Tự động Tái lập (`DONE`)
- [x] Xây dựng `npm run test:e2e` (`frontend/playwright.config.js`, `scripts/e2e-server.mjs`, `frontend/e2e/{helpers,product.spec,workflow.spec}.js`) tái tạo DB sạch `lucid_e2e` mỗi lần chạy; **16/16 kịch bản PASS** (Storefront, Admin CRUD/Gallery/Promo/Pagination, 5 vai trò UI+API, luồng liên module đối chiếu PostgreSQL).

#### `T38` — PostgreSQL Migration Sạch, Toàn vẹn, Concurrency & Backup/Restore (`DONE`)
- [x] Fresh migration `11/11` + idempotent rerun (`0` applied/`11` skipped), đối chiếu exact catalog (`39` bảng, `10` views, `15` functions, `8` procedures, `25` triggers, `98` indexes, `258` constraints), kiểm 15 bất biến toàn vẹn (`0` vi phạm), bổ sung test hủy đơn đồng thời (`[200, 409]`), diễn tập `pg_dump -Fc` / `pg_restore --no-owner` (`0` sai khác trên 39/39 bảng) & cập nhật `database/README.md`.

#### `T39` — Hiệu năng Cục bộ, Test Cấu hình Deploy & Live Read-Only Smoke (`DONE`)
- [x] Load test 8 kịch bản (`818` requests, `0.00%` 5xx, P95 `20.60–108.95ms`, tranh chấp 8 khách / 3 tồn = `3 × 201` + `5 × 409`, `0` oversell) + `EXPLAIN ANALYZE` (`0.049–0.429ms`) trong [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md).
- [x] Test cấu hình Vercel/Netlify/serverless (`frontend/tests/vercel.test.js` 9/9, `backend/tests/deployment_config.test.js` 4/4) & Read-Only HTTPS Smoke (`GET` 6/6 paths `200 OK` trên Vercel và Netlify).

#### `T40` — Đồng bộ Toàn diện Tài liệu (`DONE`)
- [x] Đồng bộ 39 bảng & 11 migrations trên `ERD.md`, `DATA_DICTIONARY.md`, `NORMALIZATION.md`, `README.md`.
- [x] Đồng bộ 100% 121 Express routes vào `docs/openapi.yaml` (`97` paths, `121` ops, `282` `$ref`, `0` missing/extra/broken, strict `js-yaml` parse `OK`).
- [x] Giải quyết mâu thuẫn `DEC-25/DEC-26`, bảng tổng quan vs chi tiết `TASKS.md`, cập nhật `PLAN.md`, `DEPLOYMENT.md`, `KNOWN_LIMITATIONS.md`, `REMEDIATION.md`, `PROGRESS.md`.

#### `T41` — Independent Final Audit & Báo cáo Nghiệm thu Cuối (`DONE`)
- [x] Chạy lại toàn bộ hồi quy sau sửa lỗi cuối: `npm run lint` (PASS), `backend` Vitest **78/78 PASS** (13 suites trên `lucid_test`), `frontend` Vitest **20/20 PASS** (5 suites), `npm run build` (`841ms`), `npm run test:e2e` **16/16 PASS** (`1.9m` trên `lucid_e2e`), `npm audit --omit=dev` (`0` vuln), secret scan (`0` hits), `SwaggerParser.validate('docs/openapi.yaml')` (**121/121** routes PASS).
- [x] Đợt rà soát độc lập `git diff checkpoint/pre-remediation-f962ae0..HEAD` phát hiện `H-01`, `M-01..M-03`, `L-01..L-05` → sửa triệt để 9/9 mục kèm test hồi quy → tái kiểm chốt **`PASS`** (`0` Critical/High/Medium).
- [x] Cập nhật hoàn chỉnh `docs/traceability.md`, `docs/TEST_REPORT.md`, `docs/FINAL_REPORT.md`, `docs/TASKS.md`, `docs/REMEDIATION.md`, `docs/PROGRESS.md` và tạo commit cục bộ sạch.

---

### Giai đoạn 7 — Khắc phục Sau Kiểm toán Độc lập `349bc64` & Phát hành Production (`T43–T48`)

> **Phạm vi**: Khắc phục toàn bộ lỗi còn lại từ báo cáo kiểm toán tại commit `349bc64`, hoàn thiện các mục Admin UI theo SRS, bổ sung E2E/regression cho các luồng chưa có kiểm thử tự động, và phát hành chính thức lên Supabase + GitHub + Vercel. Không dùng DB production để ghi dữ liệu kiểm thử.

#### `T43` — Khắc phục 2 Lỗi Medium & 4 Lỗi Low (`DONE`)
- [x] `NEW-M01` (Medium): Chặn `PATCH /admin/promotions/:id` chuyển ngược khuyến mãi ngoài `DRAFT` về `DRAFT` (`409 INVALID_PROMOTION_STATUS_TRANSITION`) và ẩn tùy chọn `DRAFT` trên `PromotionEditor.jsx` khi chỉnh sửa bản ghi ngoài `DRAFT`.
- [x] `NEW-M02` (Medium): Cho phép xóa trắng về `null` trên các trường tùy chọn (`promotions.description`, `users.phone`, `products.description`, `stock_receipts.note`, xác nhận lại `categories.parent_id`) bằng `hasOwnProperty` + `CASE WHEN`.
- [x] `NEW-L01` (Low): Validate nghiêm ngặt query `limit` là số nguyên `1..100` trên `GET /admin/reports/best-sellers` (`400 VALIDATION_ERROR`).
- [x] `NEW-L02` (Low): Bổ sung vòng lặp focus `Tab` / `Shift+Tab` tuần hoàn trong `Modal` (`UIKit.jsx`) và kiểm chứng liên tiếp trong Playwright.
- [x] `NEW-L03` (Low): Chuẩn hóa `repoRoot` trong `scripts/e2e-server.mjs` qua `fileURLToPath(import.meta.url)` để chạy độc lập khỏi CWD.
- [x] `NEW-L04` (Low): Chuyển so sánh CSRF token sang `crypto.timingSafeEqual` (`timingSafeStringEqual` trong `csrf.middleware.js`, dùng chung cho `auth.middleware.js`).

#### `T44` — Gia cố Bảo mật còn tồn tại (`DONE`)
- [x] Bổ sung `createLoginAccountRateLimiter` (`IP + email` chuẩn hóa lowercase/trim, `skipSuccessfulRequests: true`, `10` lần thất bại / 15 phút) trên `POST /auth/login` theo `DEC-20`.
- [x] Siết khớp chặt định dạng ảnh decode của `sharp` (`meta.format === expectedSharpFormat`) với magic bytes phát hiện trước đó trong `storage.service.js`, kèm test ảnh động WebP 2 khung hình trả `400`.

#### `T45` — Hoàn thiện Chức năng Admin Còn thiếu theo SRS (`DONE`)
- [x] Giao diện thêm **Màu sắc** (`POST /admin/colors`) và **Kích cỡ** (`POST /admin/sizes`) trực tiếp bằng Modal trên `/admin/variants` (`AdminCatalogPages.jsx`).
- [x] Chọn **Danh mục cha (`parentId`)** và đưa về danh mục gốc (`null`) trong `/admin/categories` (`ReferenceManager.jsx` + `AdminCatalogPages.jsx`).
- [x] Bộ lọc **Trạng thái chương trình** trên `/admin/promotions` (`AdminPromotionsAndUsersPages.jsx`).
- [x] Phân trang, tìm kiếm và lọc trạng thái (`ACTIVE`/`PAUSED`/`EXPIRED`) đầy đủ backend + UI trên `GET /admin/vouchers` & `/admin/vouchers`.

#### `T46` — Mở rộng Regression Tests & Playwright E2E (`DONE`)
- [x] Backend Vitest tăng từ `78` lên **`85 / 85 PASS`** (`13` suites trên `lucid_test`): phủ `timingSafeStringEqual`, login IP+email rate limit, `best-sellers` limit validation, animated WebP 2-frame rejection, promotion `DRAFT` guard, nullable clear 5 thực thể, Colors/Sizes CRUD + RBAC, Admin Vouchers multi-page pagination/search/status.
- [x] Playwright Chromium E2E tăng từ `16` lên **`22 / 22 PASS`** (`lucid_e2e`): bổ sung Modal circular `Tab`/`Shift+Tab` wrap-around, real Chromium concurrent 401 single-flight refresh (3 request song song trên `/account/returns` → đúng 1 `POST /auth/refresh`), Admin SRS UI (`parentId`, Colors/Sizes, Promo status filter, Vouchers filter), và 4 luồng nghiệp vụ giao diện mới đối chiếu PostgreSQL (`EXCHANGE` tạo đơn thay thế, `DELIVERY_FAILED → đối soát kho → hủy`, `Stock Check` tạo & duyệt phiếu, `BUY_X_GET_Y` tặng quà checkout).

#### `T47` — Xác minh Toàn hệ thống, Phát hành Production & Kiểm chứng Trực tuyến (`DONE`)
- [x] Cục bộ: `npm run lint` (`0` lỗi), `backend` Vitest `85/85 PASS`, `frontend` Vitest `20/20 PASS`, `npm run build` (`777ms`), `npm run test:e2e` `22/22 PASS`, `npm audit --omit=dev` (`0` vuln), secret scan (`0` hits), `T38` fresh migration `001–011` + 15 invariants (`0`) + `pg_dump`/`pg_restore` (`0` diff/39 bảng), OpenAPI `121/121` parity.
- [x] Supabase Production (`pedlnlxjntiyilhfaium`): Áp dụng migration `011_product_image_primary` (`uq_product_images_one_primary`), xác nhận `get_advisors(security)` = **`0` lints**.
- [x] GitHub + Vercel Production: Đẩy commit `2cf326e` lên `origin/main` → Vercel Deploy **`dpl_8p2kbmeY4xf8Nh3qWzeWX4gwGknH`** đạt **`READY`** (`https://lucid-fashion-boutique.vercel.app`, `sharp` Linux x64 chạy ổn định, `get_runtime_errors` = **0 lỗi**).
- [x] Kiểm chứng trực tuyến chỉ đọc (0 ghi dữ liệu lên production): `21/21` HTTPS API/security/SPA checks `PASS` + Headless Chromium QA trên `10` route (`1440px` & `375px`) đạt `0` console error, `0` failed request, `0` ảnh vỡ, `0` tràn ngang.

#### `T48` — Đồng bộ Toàn bộ Tài liệu, OpenAPI, Tiến độ & Báo cáo Nghiệm thu (`DONE`)
- [x] Đồng bộ `docs/openapi.yaml` (`97` paths, `121` ops, `289` `$ref`), `docs/TASKS.md`, `docs/PLAN.md`, `docs/DECISIONS.md`, `docs/DEPLOYMENT.md`, `docs/KNOWN_LIMITATIONS.md`, `docs/traceability.md` (`NFR-09 = VERIFIED`), `docs/TEST_REPORT.md` (§10), `docs/FINAL_REPORT.md`, `docs/PROGRESS.md` và `README.md`.


#### Khôi phục thêm hàng vào giỏ (2026-12-05)

- [x] Xác định từ log Vercel lỗi thiếu hàm `fn_upsert_cart_item` và view `vw_cart_details` trên production.
- [x] Khôi phục tương thích API giỏ hàng với schema trước migration và kiểm thử trên `lucid_test` sạch.


#### Phạm vi giỏ hàng trên nền `69d752f`

- [x] Đăng ký tạo đúng một giỏ `ACTIVE` trống cùng giao dịch với tài khoản khách hàng.
- [x] Khách xóa toàn bộ giỏ trong một thao tác qua nút trên Storefront và `DELETE /cart`.
- [x] Khôi phục luồng đơn COD và lịch sử đơn của `69d752f`. Dọn đối tượng SQL của bản thử nghiệm bằng migration `012` trên các DB đã cài.

---

### Giai đoạn 8 — Khắc phục Kiểm toán Cuối cùng & Gia cố Bảo mật `v1.0.0` (`2026-12-06` — `DONE`)

> **Nguồn yêu cầu**: Báo cáo kiểm toán toàn diện commit `aa4dd1b` và đợt gia cố bảo mật `v1.0.0` → `v1.0.1` (`2026-12-06`).

#### `P0` — Toàn vẹn Tài chính Đổi trả, Quà tặng & Tín dụng Đổi hàng (`C-01..C-03` — `DONE`)
- [x] `C-01`: Hợp nhất thuật toán tính hoàn tiền lũy kế tại `fn_calculate_refund` (sắp theo `(inspected_at, return_id)`) loại bỏ hoàn vượt `line_total` khi trả nhiều đợt.
- [x] `C-02`: Bổ sung `fn_calculate_return_gift_deduction` tự động khấu trừ giá trị tham chiếu quà `BUY_X_GET_Y` theo `DEC-15` khi khách không trả đủ quà mất quyền hưởng.
- [x] `C-03`: Chặn đổi trả khi COD chưa thu (`fn_check_return_eligibility` + `orders.routes`), khóa hoàn phí vận chuyển trong `sp_process_refund`, phân bổ hoàn tiền ngược chuỗi đơn gốc (`cancelled_replacement_order_id`), tự động hoàn tín dụng đổi hàng khi nhân viên hủy đơn thay thế (`sp_cancel_order`), chặn khách tự hủy đơn thay thế và đồng nhất `vw_monthly_profit` / `vw_customer_statistics`.

#### `P1` — Bảo mật, Concurrency, PostgreSQL & UI/Accessibility (`H-01..H-18` — `DONE`)
- [x] `H-01..H-09`: Sửa `sort=name_asc/name_desc`; đồng bộ thứ tự khóa chuẩn `inventory -> promotions -> promotion_products -> vouchers` (`H-02`); tách `paid_qty`/`gift_qty` & `expectedGiftCount` (`H-04`); thay direct inventory update bằng `sp_reconcile_failed_delivery` hỗ trợ `restockQty`/`damagedQty` (`H-05`); khóa nguyên tử quota/vouchers (`H-03`, `H-06`, `H-07`); chống HTTP Parameter Pollution & kiểm tra trạng thái active product/category/brand (`H-08`, `H-09`).
- [x] `H-10..H-12`: 6 trigger bất biến chứng từ kho đã chốt, kiểm khớp 1-1 `stock_issue_items` vs `order_items`, siết quyền `lucid_app`/`lucid_vercel`/`lucid_report_reader` & thu hồi `EXECUTE` của `anon`/`authenticated` trên Supabase.
- [x] `H-13..H-18`: Nâng `ToastContext` lên Top Layer `popover="manual"` trên `<dialog>`; tự động đăng xuất khi `401`/`403 ACCOUNT_LOCKED`; xóa giỏ cục bộ ngay khi đổi tài khoản; loại bỏ 100% `<Link><Button>` bằng `ButtonLink`; lưu `skuCache` trên phiếu kho; bổ sung `aria-label` icon mobile.

#### `P2 & P3` — Gia cố Phụ trợ, Migrations `013–014`, Kiểm thử Đa trình duyệt & Tài liệu (`M-01..M-16`, `L-01..L-08` — `DONE`)
- [x] `M-01..M-16` & `L-01..L-08`: Gỡ `accessToken` khỏi `AuthContext`; gắn `changePasswordLimiter`; bảo vệ Admin cuối cùng (`LAST_ADMIN_PROTECTED`); căn chỉnh RBAC báo cáo; `security_invoker = true` cho 10/10 views & `search_path` cho 22 functions + 9 procedures; +8 FK indexes (`108` indexes); `Content-Security-Policy` & `Permissions-Policy` trong `vercel.json`; `Drawer` bẫy focus & `ConfirmDialog` cho thao tác phá hủy; `ON DELETE SET NULL (variant_id)`, ẩn `database.name` ở `/ready` khi production, lọc `product_status = ACTIVE` ở `vw_low_stock`, đồng bộ OpenAPI & toàn bộ tài liệu.
- [x] **Xác minh thực tế**: `npm run security:scan` (`0` secrets), `npm run lint` (`0` lỗi), `npm run build` (`1.10s`), `npm audit --omit=dev` (`0` vuln), Backend `107/107 PASS`, Frontend `22/22 PASS`, Playwright Chromium `29/29 PASS` + Firefox `7/7 PASS` + WebKit `7/7 PASS`, `db_audit.mjs` (`13/13` role checks, `16/16` invariants, `39/39` backup/restore), `10/10` 6-actor real-browser UAT và Supabase production `013a..013e` (`0` security advisors).


---

## Bảng Nhiệm vụ Mở rộng `v1.1.0` (`T01–T13` — Cập nhật `2026-12-13`)

| Task | Nội dung | Migrations / Đầu ra | Trạng thái |
| :---: | --- | --- | :---: |
| `T01`–`T03` | Clean Rebuild `3f64baf`, Schema Reconciliation, Backup/Restore PG 17.12 & `rehearseReset.js` | `rehearseReset.js`, backup DPAPI ngoài repo | **DONE** |
| `T04`–`T07` | Membership 4 hạng, Strict Cart Limit (`30/40/50/60`), Order Value Limit (`30/40/50/70M`), Max 5 `PENDING` | `020`–`023` + API + UI + concurrency tests | **DONE** |
| `T08` | Cloudflare R2 (`lucid01`) thay Vercel Blob + `storage_cleanup_jobs` + backup `2,000` ảnh cũ | `024` + `r2.service.js` + `storageCleanup.service.js` | **DONE** |
| `T09`–`T10` | Pilot 50 SP & ETL staging `649` SP / `695` ảnh WebP R2 / `6,968` dòng nghiệp vụ (CC BY 4.0) | `025` + `catalog-t10/` + `catalog-review.html` | **DONE** |
| `T11` | SQL Views báo cáo mới, Covering/Partial Indexes, Thu hồi quyền `anon`/`authenticated`, Benchmark | `026` + `001_db_roles_and_grants.sql` + `perf_benchmark.json` | **DONE** |
| `T12` | Full Audit, Remediation (3H/10M/3L + 3M/5L Re-Audit + exact decimal fix), 6-Actor UAT, Cross-Browser, Docs Sync | `152/152` BE + `22/22` FE + E2E + `LUCID-V110-FINAL-AUDIT/` | **DONE** |
| `T13` | Production Cutover `v1.1.0` (Đồng bộ Supabase `020–030`, nạp danh mục thực tế lên R2 `lucid01`, Deploy Vercel, Tag `v1.1.0`) | `85ef922` (`2026-12-14`) | **DONE** |

---

## Bảng Nhiệm vụ Ổn định `v1.1.1–v1.1.3` & Phát hành `v1.2.0` (`2026-12-14 – 2026-12-21`)

| Phiên bản / Nhóm | Nội dung hoàn thành | Migrations / Đầu ra | Trạng thái |
| :---: | --- | --- | :---: |
| `v1.1.1` – `v1.1.2` | Giới hạn giá trị giỏ tức thời, toàn bộ thương hiệu trong spotlight, crop banner thương hiệu/hero không phá hủy (`16:9`), trang danh bạ Maison A–Z, tối ưu WebP client | `031`–`034`, `e9c95aa`, `026aab7`, `0ac09b3` | **DONE** |
| `v1.1.3` | Khắc phục `9/9` lỗi kỹ thuật (`LUCID-04..12`), đồng bộ `49/49` RLS & trigger bất biến tài chính, bọc nguyên tử `setupRoles.js`, tối ưu bundle Vite 8, `326/326` PASS đa trình duyệt | `035`, `1cf686d` (tag `v1.1.3`) | **DONE** |
| `v1.2.0` (Core) | Selective Checkout bắt buộc `selectedCartItemIds`, Thùng rác & Khôi phục tập trung (`recycle_bin`), bảo toàn snapshot lịch sử đơn & ảnh R2, chi tiết phiếu kho kèm snapshot giá vốn & xóa nháp, tối ưu UI Admin & Nhân viên | `036`–`039`, `58b3650`, `512d68b` | **DONE** |
| `v1.2.0` (Catalog 641 SP & Perf/UI) | Nhập `586` ảnh WebP duy nhất lên R2 `lucid01` (nâng tổng production lên `641` SP / `2.342` SKU / `684` WebP R2 / phiếu nhập `PN-20261221-DRIVE01` `1.922` dòng); tối ưu truy vấn catalog **23×** (`205,3 → 8,9 ms`) + `CDN-Cache-Control`; sửa biểu đồ `ProfitBarChart`, bảng Sản phẩm & bảng chi tiết phiếu kho | `20c8894` | **DONE** |
| `v1.2.0` (Release) | Chạy hồi quy `362/362` PASS (`196` BE + `25` FE + `47×3` E2E), áp dụng `036–039` lên Supabase Production (`16/16` bất biến = `0` vi phạm, `51/51` RLS), merge `main`, tag `v1.2.0`, deploy Vercel `dpl_DhNezzD7ehSzQYvdzkATCmLcx5UZ` & xác minh `17/17` màn hình live `0` lỗi | `0c88681` (tag `v1.2.0`) | **DONE** |

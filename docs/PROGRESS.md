# PROGRESS.md — LUCID | Nhật Ký Tiến Độ Dự Án

> **Quy tắc cập nhật**: Ghi trung thực ngày, mã task, file đã tạo/sửa, lệnh đã chạy, kết quả (`PASS` / `FAIL` / `NOT RUN`), blocker hiện tại và bước tiếp theo sau mỗi task. Không đánh dấu `PASS` nếu chưa thực sự chạy kiểm tra.

---

## Trạng thái Tổng quan

| Chỉ số | Giá trị hiện tại |
| --- | --- |
| **Giai đoạn hiện tại** | **PHÁT HÀNH CHÍNH THỨC `v1.0.1` — SECURITY & RELIABILITY PATCH (`2026-12-06`)** |
| **Task gần nhất** | `2026-12-06` — Hoàn tất **Final Security & Reliability Patch `v1.0.1`** đóng dứt điểm 2 giới hạn cuối (`M-04` xác minh chứng chỉ CA TLS Supabase `DB_SSL_REJECT_UNAUTHORIZED=true` + `DB_SSL_CA_BASE64` kiểm chứng trước trên Preview `dpl_HbNtLrbk9MKv59xuBUr4Xcv6B9y5`; `L-02` `SAVEPOINT` bounded retry chống trùng mã chứng từ trên 7 điểm `INSERT` + `5/5` test PostgreSQL thật) → đạt **`45/45 FIXED & VERIFIED`**, **`112/112` Backend + `22/22` Frontend PASS** |
| **Số task `DONE`** | **`48 / 48` + `45 / 45` Audit Remediation (`v1.0.0` → `v1.0.1` Feature Freeze)** |
| **Blocker hiện tại** | **Không có** *(chỉ khuyến nghị chủ sở hữu repo xác nhận bật native GitHub Secret Scanning & Push Protection trong Settings UI)* |
| **URL Production HTTPS** | **`https://lucid-fashion-boutique.vercel.app`** (Supabase `LUCID` `pedlnlxjntiyilhfaium` `0` security lints; Vercel bật `DB_SSL_REJECT_UNAUTHORIZED=true` + `DB_SSL_CA_BASE64`; đồng bộ phát hành `v1.0.1` qua GitHub → Vercel) |

---

## Nhật ký Chi tiết theo Task

### `[2026-12-02]` — `T00`: Khởi động dự án và lập kế hoạch
- **Trạng thái**: `WAITING_APPROVAL` (Hoàn tất 100% tài liệu đầu ra của `T00`; dừng tại **Gate 1** chờ Project Owner phê duyệt `DEC-09..DEC-24`).
- **Vai trò đảm nhận**: Project Manager + Business Analyst + Software Architect.
- **File nguồn đã đọc**:
  - `AGENTS.md`
  - `docs/SRS.md`
  - `README.md`
  - Toàn bộ `prompts/T00.md` → `prompts/T31.md`, `FIX.md`, `NEXT.md`, `RESUME.md`, `REVIEW.md`, `SKILLS.md`
- **File đã tạo mới (6 file tài liệu — không viết mã nguồn ứng dụng)**:
  1. `docs/PLAN.md` — Phân tích mục tiêu/phạm vi, 8 FR, 10 NFR, 5 vai trò, 53 BR, kiến trúc 3 tầng, 36 bảng & 34 màn hình, WBS/subtasks + biểu đồ phụ thuộc `T00–T31`, đề xuất thư viện/Skills/MCP và hướng dẫn cài đặt Windows.
  2. `docs/TASKS.md` — Task board 32 nhiệm vụ (`T00–T31`), 6 cổng phê duyệt, phân rã subtask và tiêu chí nghiệm thu khớp Starter Kit.
  3. `docs/DECISIONS.md` — 8 quyết định đã chốt (`DEC-01..DEC-08`) + 16 quyết định mở kèm phương án mặc định đề xuất (`DEC-09..DEC-24`).
  4. `docs/RISKS.md` — 25 rủi ro kỹ thuật, CSDL/concurrency, tài chính/báo cáo, bảo mật và triển khai kèm phương án phòng ngừa.
  5. `docs/traceability.md` — Ma trận truy vết đầy đủ `8 FR`, `53 BR`, `10 NFR`, `TC-01..TC-22`, 36 bảng, 32 đối tượng SQL và 34 nhóm màn hình.
  6. `docs/PROGRESS.md` — File nhật ký tiến độ này.
- **Lệnh kiểm tra đã chạy & Kết quả**:
  | Lệnh / Kiểm tra | Kết quả | Ghi chú thực tế |
  | --- | --- | --- |
  | Kiểm tra cấu trúc workspace & `git status -sb` | `PASS` (đã ghi nhận hiện trạng) | Chưa có `.git` (sẽ khởi tạo ở `T03`); mới có Starter Kit. |
  | Kiểm tra công cụ Windows (`node`, `npm`, `git`, `psql`, `pg_dump`, `docker`, `PostgreSQL`/`pgAdmin` dirs & services) | `PASS` (đã ghi nhận hiện trạng) | Đã cài: `Node v26.13.0`, `npm 11.20.0`, `Git 2.56.0`, `Docker 29.9.3`. **Chưa cài**: `PostgreSQL`, `psql`, `pg_dump`, `pgAdmin 4`. |
  | Tra cứu phiên bản ổn định 21 thư viện cốt lõi qua `npm view <pkg> version` | `PASS` | Đã ghi nhận phiên bản thực tế ngày `2026-12-02` vào `docs/PLAN.md` §8.1 (React 19.3.1, Vite 8.4.1, Tailwind 4.3.5, Express 5.3.0, pg 8.23.1, Zod 4.6.7...). |
  | Kiểm tra chéo 6 tài liệu (tồn tại file, phủ đủ `T00–T31`, `FR-01..08`, `BR-01..53`, `NFR-01..10`, `TC-01..22`, `DEC-01..24`, liên kết nội bộ, không tạo code) | `PASS` | Xem kết quả xác minh ở báo cáo `T00` (chạy kiểm tra tự động bằng script PowerShell đọc-chỉ). |
  | Test ứng dụng / SQL / E2E (`TC-01..22`) | `NOT RUN` | Ngoài phạm vi `T00` (chỉ lập tài liệu, chưa viết code/schema). |
- **Blocker / Điểm mở cần chú ý**:
  1. **Gate 1 (Chặn `T01`)**: Cần Project Owner xem và phê duyệt (hoặc chỉnh sửa) các đề xuất `DEC-09` → `DEC-24` trong `docs/DECISIONS.md`.
  2. **Môi trường CSDL (Chặn từ `T03–T04`)**: Cần cài đặt `PostgreSQL 16/17 + pgAdmin 4` trên Windows (hoặc xác nhận dùng Docker Desktop) theo hướng dẫn trong `docs/PLAN.md` §9.
  3. **Tương thích Node (`DEC-24`)**: Máy đang cài `Node v26.13.0`; sẽ kiểm tra thực tế với `bcrypt` ở `T03`.
- **Bước tiếp theo**:
  - Dừng lại tại **Gate 1** chờ Project Owner kiểm duyệt 6 tài liệu và phản hồi quyết định `DEC-09..DEC-24`.
  - Sau khi được duyệt: giao nhiệm vụ **`T01` — Phân tích hệ thống và thiết kế UX/Use Case** (hoặc tùy chọn chạy `prompts/SKILLS.md`).

---

### `[2026-12-02]` — `SKILLS` *(Tùy chọn)*: Cấu hình Workspace Skills & Đánh giá năng lực Antigravity IDE
- **Trạng thái**: `DONE` (Không thay đổi trạng thái **Gate 1** của `T00` — vẫn đang chờ Project Owner duyệt `DEC-09..DEC-24` trước khi sang `T01`).
- **Vai trò đảm nhận**: AI Agent Configuration Engineer.
- **Khả năng Antigravity đã xác minh**: CLI `agy 1.5.22`, Antigravity IDE Windows; hỗ trợ Rules (`AGENTS.md`), Workspace Skills (`.agents/skills/<name>/SKILL.md`, Progressive Disclosure), MCP (`Stdio` & `Streamable HTTP`, đã có sẵn `context7`, `chrome-devtools`, `playwright`), Browser subagent, Terminal PowerShell và Subagents (`self`, `research`, `browser`, `define_subagent`, `run_workflow`).
- **File đã tạo mới (4 Workspace Skills)**:
  1. `.agents/skills/lucid-db-review/SKILL.md`
  2. `.agents/skills/lucid-api-review/SKILL.md`
  3. `.agents/skills/lucid-ui-review/SKILL.md`
  4. `.agents/skills/lucid-release-qa/SKILL.md`
- **Đánh giá MCP & Bảo mật**:
  - Không cài đặt thêm MCP ngoài ở bước này; cảnh báo **KHÔNG cài `@modelcontextprotocol/server-postgres`** vì đã bị lưu trữ/ngừng bảo trì (`modelcontextprotocol/servers-archived`) và tồn tại lỗ hổng vượt qua chế độ chỉ đọc (`COMMIT; DROP...`).
  - Khuyến nghị ưu tiên công cụ cục bộ (`psql`, `pg_dump`, `pgAdmin 4`, `git`, `vitest`, `playwright`) + MCP đã có sẵn (`context7`, `chrome-devtools`, `playwright`).
- **Kết quả kiểm tra**: Validation cấu trúc thư mục, YAML frontmatter (`name`/`description`), kích thước và quét secret cho cả 4 `SKILL.md` đạt `PASS` (0 lỗi).
- **Bước tiếp theo**: Chờ Project Owner duyệt **Gate 1** (`DEC-09..DEC-24` trong `docs/DECISIONS.md`) rồi giao **`T01`**.

---

### `[2026-12-02]` — Chốt **Gate 1** (`T00 = DONE`) & Hoàn thành **`T01`**: Phân tích hệ thống và thiết kế UX/Use Case
- **Trạng thái**: **`T00 = DONE`** (Project Owner đã phê duyệt toàn bộ mặc định `DEC-09` → `DEC-24`, trong đó `DEC-21` hỗ trợ cả cài trực tiếp PostgreSQL 16/17 + pgAdmin 4 và `docker-compose.yml` dự phòng) & **`T01 = DONE`**.
- **Vai trò đảm nhận**: Business Analyst + UX Architect.
- **File đã tạo mới (5 file tài liệu `T01` — không viết mã nguồn ứng dụng)**:
  1. `docs/use-cases.md` — Đặc tả đầy đủ 28 Use Case (`UC-01` → `UC-28`) cho 6 actor (happy path, exception + HTTP status, quyền, hậu điều kiện, ánh xạ `BR`/`DEC`/`SF`/`AD`) + sơ đồ Mermaid tổng quan.
  2. `docs/ACCESS_MATRIX.md` — Pipeline xác thực/RBAC/ownership, ma trận phân quyền chi tiết 5 vai trò + `GUEST`, ranh giới dữ liệu nhạy cảm (ẩn `password_hash`, `average_cost`/`unit_cost`) và ma trận 3 DB roles (`lucid_owner`, `lucid_app`, `lucid_report_reader`).
  3. `docs/dfd.md` — DFD mức 0 (Context), DFD mức 1 tổng thể, 3 luồng chi tiết Kho–KM–Đơn–Đổi trả–Báo cáo (gồm sequence concurrency chống oversell) và bảng Data Flow Dictionary (`DF-01` → `DF-08`).
  4. `docs/state-machines.md` — 6 máy trạng thái chuẩn (Đơn hàng, Chứng từ kho nhập/xuất/kiểm kê, Thanh toán COD, Đổi trả, Hoàn tiền & Lượt KM, Sequence tách nhiệm vụ `ORDER_STAFF` ↔ `WAREHOUSE_STAFF`) không mâu thuẫn quy tắc kho/COD.
  5. `docs/UI_SPEC.md` — Design System LUCID (Luxury & Minimalism, màu SRS + chuẩn tương phản WCAG AA 4.5:1, typography, components), Sitemap đủ 34 nhóm màn hình (`SF-01..17`, `AD-01..17`), sơ đồ điều hướng, wireframe chi tiết và checklist responsive `375`/`768`/`1440` (0 tài sản Gucci).
- **File quản trị đã cập nhật**: `docs/DECISIONS.md` (chốt Gate 1), `docs/TASKS.md`, `docs/traceability.md`, `docs/PROGRESS.md`.
- **Lệnh kiểm tra đã chạy & Kết quả**:
  | Kiểm tra | Kết quả | Ghi chú |
  | --- | --- | --- |
  | Tra cứu khuyến nghị UI/UX qua `ui-ux-pro-max/scripts/search.py` | `PASS` | Bổ sung quy chuẩn tương phản WCAG AA 4.5:1, touch target 44×44px, `prefers-reduced-motion` cho `UI_SPEC.md`. |
  | Script kiểm tra chéo 5 file `T01` (tồn tại, `UC-01..28`, `SF-01..17`, `AD-01..17`, 6 actor, 3 DB roles, toàn bộ trạng thái đơn/đổi trả/kiểm tra, 5 mã màu LUCID, cú pháp Mermaid hợp lệ, 0 broken links, 0 app code) | `PASS` | 0 lỗi (`ALL T01 CHECKS PASSED`). |
  | Kiểm thử chạy mã nguồn / SQL / E2E | `NOT RUN` | Ngoài phạm vi `T01` (giai đoạn thiết kế tài liệu). |
- **Blocker**: Không có blocker cho `T02`. *(Lưu ý chuẩn bị PostgreSQL / Docker trước khi bước vào `T03`).*
- **Bước tiếp theo**: Dừng chờ Project Owner nghiệm thu `T01` và giao nhiệm vụ **`T02` — ERD vật lý, 3NF, từ điển dữ liệu và hợp đồng API**.

---

### `[2026-12-02]` — `T02`: ERD vật lý, 3NF, từ điển dữ liệu và hợp đồng API
- **Trạng thái**: `WAITING_APPROVAL` (Hoàn tất 100% 4 tài liệu đầu ra của `T02`; **chưa tạo app/migration SQL**, dừng tại **Gate 2** chờ Project Owner phê duyệt thiết kế CSDL & OpenAPI trước `T03–T04`).
- **Vai trò đảm nhận**: Database Architect + API Architect.
- **Skills đã áp dụng**: `supabase-postgres-best-practices`, `lucid-db-review`, `lucid-api-review`.
- **File đã tạo mới (4 file tài liệu `T02`)**:
  1. `docs/ERD.md` — 5 sơ đồ Mermaid `erDiagram` phủ đủ 36 bảng nền + 2 bảng đề xuất (`#37 schema_migrations`, `#38 return_status_history`), tổng hợp quan hệ 1–1/1–N/N–N, chiến lược 29 Index, thiết kế transaction & thứ tự khóa chống deadlock, và ma trận trách nhiệm 10 Views / 8 Functions / 8 Procedures / 6 nhóm Triggers / Service chống double write.
  2. `docs/DATA_DICTIONARY.md` — Thứ tự migration theo FK và bảng đặc tả chi tiết từng cột/kiểu/NULL/DEFAULT/PK/FK/ON DELETE/UNIQUE/Partial UNIQUE/CHECK cho đủ 36 bảng nền + 2 bảng đề xuất.
  3. `docs/NORMALIZATION.md` — Chứng minh chuẩn hóa 1NF → 2NF → 3NF cho toàn bộ 6 nhóm nghiệp vụ và giải trình 8 điểm snapshot/denormalization có chủ đích kèm cơ chế chống update anomaly.
  4. `docs/openapi.yaml` — Hợp đồng OpenAPI 3.0.3 đầy đủ cho `/api/v1` (84 paths, 106 operations, 33 components, 205 `$ref`, chuẩn Cookie+CSRF/Bearer, `BIGINT` string, VND `MoneyVnd`, `Idempotency-Key`, `x-roles`/`x-ownership`, `ErrorResponse` không lộ stack/giá vốn).
- **Lệnh kiểm tra đã chạy & Kết quả**:
  | Kiểm tra | Kết quả | Chi tiết |
  | --- | --- | --- |
  | Kiểm tra phủ đủ 36 bảng SRS + 2 bảng đề xuất + 32 đối tượng SQL + 5 Mermaid `erDiagram` + liên kết nội bộ + 0 app/migration code | `PASS` | 0 lỗi (`ALL T02 CHECKS PASSED`). |
  | Kiểm tra tĩnh `docs/openapi.yaml` bằng Node.js (indentation, không tab, không trùng path, toàn bộ 205 `$ref` hợp lệ, 0 thuộc tính `passwordHash`/`averageCost`/`unitCost` trong public/customer schema) | `PASS` | `openapi: 3.0.3`, 84 paths, 106 operations, 33 components, 205 `$ref` hợp lệ, `PUBLIC_SCHEMA_PROP_LEAKS: 0`. |
  | Parse OpenAPI bằng PyYAML | `NOT RUN` | Môi trường Python chưa cài gói `PyYAML` (đã thay thế bằng script kiểm tra tĩnh Node.js và sẽ kiểm thêm bằng validator/Swagger khi khởi tạo backend ở `T06`). |
  | Chạy migration SQL thật trên PostgreSQL | `NOT RUN` | Thuộc phạm vi `T04`, chỉ thực hiện sau khi **Gate 2** được phê duyệt và PostgreSQL sẵn sàng. |
- **Blocker / Cổng chờ**:
  1. **Gate 2**: Chờ Project Owner phê duyệt thiết kế 36 bảng (+ 2 bảng đề xuất `#37 schema_migrations`, `#38 return_status_history`) và `docs/openapi.yaml`.
  2. **Chuẩn bị cho `T03`**: Cài PostgreSQL 16/17 + pgAdmin 4 hoặc bật Docker Desktop trước khi bắt đầu `T03`.
- **Bước tiếp theo**: Dừng tại **Gate 2**, chờ Project Owner duyệt `T02` rồi giao **`T03` — Khởi tạo repository và môi trường local**.

---

### `[2026-12-02]` — Chốt **Gate 2** (`T02 = DONE`) & Triển khai **`T03`**: Khởi tạo repository và môi trường local
- **Trạng thái**: **`T02 = DONE`** (Project Owner duyệt Gate 2, giữ đủ 36 bảng nền + `#37 schema_migrations` + `#38 return_status_history`) & **`T03 = BLOCKED`** *(100% mã nguồn khởi tạo, lockfile, build, lint, unit/API test và `/health` đã `PASS`; còn duy nhất bước xác minh kết nối PostgreSQL thật `/ready = 200 OK` đang chờ người dùng bật PostgreSQL local hoặc Docker Desktop)*.
- **Vai trò đảm nhận**: Fullstack Engineer.
- **File đã tạo mới / chỉnh sửa**:
  - Gốc dự án: `.gitignore`, `.env.example`, `.prettierrc.json`, `package.json`, `docker-compose.yml`, `README.md`, `scripts/check-env.ps1` + khởi tạo Git nhánh `main`.
  - Backend (`backend/`): `package.json`, `package-lock.json`, `.env.example`, `eslint.config.js`, `src/config/{env.js,db.js}`, `src/controllers/health.controller.js`, `src/routes/{health.routes.js,index.js}`, `src/middlewares/error.middleware.js`, `src/app.js`, `src/server.js`, `tests/health.test.js`, khung thư mục `services/`, `repositories/`, `uploads/`.
  - Frontend (`frontend/`): `package.json`, `package-lock.json`, `.env.example`, `vite.config.js` (Tailwind v4 + proxy `/api`), `eslint.config.js`, `index.html`, `src/{main.jsx,App.jsx,index.css}`, `src/routes/AppRoutes.jsx`, `src/pages/SystemStatusPage.jsx`, `src/services/apiClient.js`, `tests/apiClient.test.js`, khung thư mục `components/`, `layouts/`, `contexts/`.
  - Database (`database/`): `README.md`, `init/01-create-test-db.sql`, khung thư mục `migrations/`, `seed/`, `views/`, `functions/`, `procedures/`, `triggers/`, `indexes/`, `permissions/`, `tests/`.
  - Tài liệu quản trị cập nhật: `docs/DECISIONS.md` (chốt `DEC-23`), `docs/TASKS.md`, `docs/PROGRESS.md`, `docs/traceability.md`.
- **Lệnh kiểm thử đã chạy & Kết quả thực tế**:
  | Lệnh | Kết quả | Chi tiết |
  | --- | :---: | --- |
  | `npm --prefix backend install` & `npm --prefix frontend install` | `PASS` | Backend 217 pkgs (0 vulns), Frontend 173 pkgs (0 vulns), tạo đủ `package-lock.json`, tương thích tốt `Node v26.13.0`. |
  | `npm --prefix backend run lint` & `npm --prefix frontend run lint` | `PASS` | ESLint 10 chạy sạch, 0 lỗi, 0 cảnh báo. |
  | `npm --prefix frontend run build` | `PASS` | Vite 8.4.1 + Tailwind v4.3.5 build sạch trong 197ms (`dist/`). |
  | `npm --prefix backend test` & `npm --prefix frontend test` | `PASS` | Backend: `4/4` tests PASS (Supertest `/health`, `/ready 200`, `/ready 503` không lộ password/stack, `404`). Frontend: `2/2` tests PASS. |
  | Live server `GET http://localhost:4000/api/v1/health` | `PASS` | Trả `200 OK` (`{"status":"ok","service":"lucid-api",...}`). |
  | Live server `GET http://localhost:4000/api/v1/ready` (không có DB) | `PASS` *(hành vi lỗi an toàn)* | Trả `503` `{"code":"DATABASE_UNAVAILABLE",...}`, không lộ secret/stack trace. |
  | Live server `GET http://localhost:4000/api/v1/ready` kết nối PostgreSQL thật (`200 OK`) | `BLOCKED` (`NOT RUN`) | Máy Windows chưa cài PostgreSQL (`psql`/`service` không có) và Docker Desktop Engine đang tắt. |
- **Bước tiếp theo**:
  1. Người dùng cài PostgreSQL 16/17 + pgAdmin 4 **hoặc** mở Docker Desktop và chạy `npm run db:up` + tạo `backend/.env`.
  2. Chạy lại kiểm tra `GET http://localhost:4000/api/v1/ready` đạt `200 OK` để chốt **`T03 = DONE`**, sau đó giao **`T04` — Tạo schema PostgreSQL và ràng buộc**.


---

### `[2026-12-02]` — Full Autonomous Milestone (`T03–T29`, `T30 Prep`, `T31 Final Audit`)
- **Trạng thái**: **`T03–T29 = DONE`**, **`T30 = BLOCKED (BLK-01)`** (đã xong toàn bộ cấu hình cloud), **`T31 = DONE`**.
- **Các mốc Git commit sạch đã hoàn tất**:
  1. `4c3c709`: `T00–T05` — Tài liệu thiết kế, 4 Skills, Monorepo, PostgreSQL 16.16 local, 38 bảng (`001–005`), Seed 24 SP/118 SKU & 3 DB roles.
  2. `60b82af`: `T06–T17` — Toàn bộ Backend Modular Monolith (10 modules), 32 đối tượng SQL (`006–009`), `seedDemoOps.js` & Gate 3 **24/24 Vitest + Supertest PASS** phủ đủ `TC-01..22` (bao gồm concurrency `TC-05`, `TC-22`).
  3. `eb4d5b8`: `T18–T27` — Frontend Foundation, Design System Luxury & Minimalism, trọn bộ 17 màn hình Storefront (`SF-01..17`) & 17 màn hình Admin Backoffice (`AD-01..17`) với Recharts và RBAC 5 vai trò.
  4. `ae44771`: `T28` — Kiểm thử E2E trình duyệt Chromium thật (Playwright MCP), sửa 6 lỗi phát hiện thực tế (bao gồm thay ảnh không logo bên thứ ba & tối ưu badge COD), xác nhận `0` tràn ngang ở `1440`/`768`/`375` (`docs/E2E_REPORT.md`).
  5. Final commit (`T29–T31`): Security & `npm audit` (`0 vulnerabilities`, `0 secrets`), API benchmark (`6.4–45.7ms`), `EXPLAIN ANALYZE` (`0.036–2.062ms`), diễn tập `pg_dump`/`pg_restore` thành công sang DB sạch (`38` bảng, `10` views, `8` procedures), cấu hình `render.yaml`, `frontend/vercel.json`, Cloudinary adapter, `docs/DEPLOYMENT.md`, `docs/BLOCKERS.md`, `docs/FINAL_REPORT.md`, `docs/TEST_REPORT.md`, `docs/DEMO_SCRIPT.md`, `docs/KNOWN_LIMITATIONS.md`.

### `[2026-12-02]` — `T30`: Kiểm thử cấu hình phát hành HTTPS

- Dùng rewrite cùng origin trên Vercel cho phiên và checkout. API ngăn cache phản hồi, yêu cầu JWT secret riêng biệt và xác thực TLS PostgreSQL khi chạy production. Render dùng Node 24 tại Singapore.
- `npm run lint`, `npm run build` và `npm test` đạt. PostgreSQL mới có TLS áp dụng 9 migration, seed 24 sản phẩm và 118 SKU. Chromium đăng nhập đủ 5 vai trò khi chặn cookie bên thứ ba, làm mới phiên và hoàn tất luồng voucher, xuất kho và thu COD. [TEST_REPORT.md](TEST_REPORT.md#3-kiểm-thử-chuẩn-bị-triển-khai-t30)
- Gate 5 chờ quyền triển khai và cấu hình dịch vụ. Hướng dẫn mới có các bước khởi tạo demo và tiêu chí smoke test trên URL thật. [DEPLOYMENT.md](DEPLOYMENT.md) · [BLOCKERS.md](BLOCKERS.md)

### `[2026-12-02]` — `T30`: Duyệt gói demo và phát hành mã nguồn

- Project Owner đã duyệt gói miễn phí. `git push origin main` thành công và `git ls-remote` xác nhận commit phát hành `477bae4` đã có trên GitHub.
- Trên Neon tạm, TLS, 9 migration, chạy lại migration và seed danh mục đạt. Seed vận hành chưa đạt trong lần thử và kết nối bị reset khi chạy lại. Trên Cloudinary tạm, adapter tải được PNG nhưng CDN trả HTTP `401` khi tải lại. [TEST_REPORT.md](TEST_REPORT.md#4-kiểm-thử-với-nhà-cung-cấp-cloud-t30)
- Gate 5 còn chờ xác thực để tạo dịch vụ Render/Vercel cho bản demo và chạy lại các thao tác cần xác minh trên URL công khai. [BLOCKERS.md](BLOCKERS.md)

### `[2026-12-02]` — `T30`: Sửa lỗi `destination` khi Vercel Import

- Vercel đã đọc được repository và thư mục `frontend`. Đã chuyển rewrite động sang lúc build để form Import đọc được cấu hình SPA tĩnh. Bộ phân tích cấu hình của Vercel, lint, 9 bài test frontend và build đều đạt. Còn xác minh lại form Import và URL công khai. [TEST_REPORT.md](TEST_REPORT.md#kiểm-tra-hồi-quy-vercel-import)

### `[2026-12-02]` — Hoàn thiện UI, bỏ chữ thừa & Triển khai Production HTTPS (`T30 = DONE`, Gate 5 PASS)

- **Dọn dẹp chữ thừa & tối ưu bundle**:
  - Loại bỏ toàn bộ chuỗi kỹ thuật nội bộ / dữ liệu mẫu thừa (`SEED_DEMO_PASSWORD` box ở `/login`, `[Mẫu]`/`(Mẫu)`/`(Khách Mẫu)`, `Server Preview`, tên SQL view/procedure/trigger nội bộ) trên Storefront, Admin và seed scripts (`seed.js`, `seedDemoOps.js`), giữ lại đúng 1 dòng ghi chú tinh tế ở footer tuân thủ `AGENTS.md`.
  - Tách lazy-load toàn bộ màn hình Admin trong `frontend/src/routes/AppRoutes.jsx` → Vite build sạch `0` cảnh báo chunk size (Storefront main bundle giảm còn `396 kB` / `114.9 kB` gzip).
  - Chuyển sang `bcryptjs` (pure JS chuẩn bcrypt cost 12, không lỗi native binary khi build cross-OS), bổ sung hỗ trợ `DATABASE_URL` + `@netlify/blobs` (`STORAGE_DRIVER=netlify-blobs`) + `netlify/functions/api.mjs` + `netlify.toml`.
- **Cơ sở dữ liệu Supabase (Organization `LUCID`)**:
  - Khởi tạo project `lucid-fashion` (`pedlnlxjntiyilhfaium`, Singapore `ap-southeast-1`, PostgreSQL 17.12).
  - Áp dụng đầy đủ 38 bảng, 24 indexes, 8 functions, 8 stored procedures, 6 nhóm trigger, 10 views (`security_invoker = true`), khóa RLS toàn bộ 38 bảng, khóa `search_path` cho toàn bộ 23 routine (`get_advisors(security)` = **0 lỗi, 0 cảnh báo**).
  - Seed đủ 24 sản phẩm, 118 SKU, 6 tài khoản mẫu (5 vai trò), phiếu nhập kho khai trương `RCP-DEMO-INIT-001` qua `sp_receive_stock` (`3,122` sản phẩm tồn thực) và 5 khuyến mãi đang hoạt động (`LUCID10`, Flash Sale 25%, Mua X tặng Y, Freeship 1.5M, Giảm 15%).
- **Hosting Production HTTPS trên Netlify**:
  - Site: **`https://lucid-fashion-boutique.netlify.app`** (Site ID `23263fca-45c6-4dc1-821d-a4edf6ee6ece`, Deploy ID `6b103d86185bd5ef6e2ececc`, public access).
  - Smoke test thực tế trên HTTPS đạt `100% PASS` (chi tiết tại [TEST_REPORT.md](TEST_REPORT.md#5-triển-khai-production-https--smoke-test-trực-tiếp-t30--gate-5-pass)).
- **Trạng thái cuối**: **`T00–T31 = 32 / 32 DONE`**, **`BLK-01 = RESOLVED`**.

---

### `[2026-12-02]` — Mở rộng 121 sản phẩm đa thương hiệu & Nâng cấp giao diện Storefront theo bố cục Editorial Luxury

- **Mở rộng danh mục sản phẩm (`backend/src/db/catalogExpansion.js`, `backend/src/db/seed.js`, `backend/src/db/seedDemoOps.js`)**:
  - Giữ nguyên 6 thương hiệu & 24 sản phẩm/118 SKU đầu kỳ, bổ sung 10 thương hiệu quốc tế (`Nike`, `Adidas`, `The North Face`, `New Balance`, `Ralph Lauren`, `Lacoste`, `Carhartt WIP`, `Prada`, `Hugo Boss`, `Burberry`) và 97 sản phẩm mới → tổng **`121` sản phẩm**, **`765` SKU** trên cả local `lucid_dev` lẫn Supabase production (`pedlnlxjntiyilhfaium`).
  - Mọi URL ảnh đều kiểm chứng HTTP `200` + kiểm tra trực quan (`DummyJSON CDN`, `Wikimedia Commons`, `Unsplash`); nhập kho bổ sung idempotent 647 biến thể mới qua stored procedure `sp_receive_stock`.
  - Cập nhật `backend/tests/seed_and_roles.test.js` (`brands_cnt >= 6`) đảm bảo tương thích bộ kiểm thử hồi quy.
- **Nâng cấp thiết kế & bố cục Storefront (`frontend/src/pages/storefront/HomePage.jsx`, `frontend/src/layouts/StorefrontLayout.jsx`)**:
  - Tuân thủ tuyệt đối `AGENTS.md` (không sao chép logo/ảnh Gucci); tái cấu trúc `HomePage.jsx` theo nhịp editorial tối giản sang trọng: Full-bleed Hero tỷ lệ chuẩn với dual CTA (`Mua sắm Nữ` / `Mua sắm Nam`), lưới 4 cột ảnh studio `Curated Edit`, danh mục nhanh 9 nhóm, banner chiến dịch `Streetwear & Outerwear Edit`, `Thiết kế nổi bật` cân bằng đa danh mục, khối 16 thương hiệu và Footer obsidian tối cùng wordmark `LUCID`.
- **Xác minh thực tế sau chỉnh sửa cuối**:
  - Backend Lint (`0` lỗi) + Vitest (`24/24 PASS`); Frontend Lint (`0` lỗi) + Vite build (`822ms`) + Vitest (`9/9 PASS`).
  - Headless Chrome CDP (`1440px` & `375px` mobile full-page, `/products`, `/products?brand=nike`, PDP): `0` ảnh lỗi (`brokenCount = 0`).
  - Live Supabase API (`https://lucid-fashion-boutique.netlify.app/api/v1/products?limit=1`): trả `total = 121`, `inStock = true` (`totalAvailable = 28`).
  - Đã deploy bản giao diện Storefront mới trực tiếp lên Netlify production (**Deploy ID `6b10538d547b5cbe904a8702`**) và chụp kiểm chứng trực tiếp trên `https://lucid-fashion-boutique.netlify.app/` (`1440px` & `375px`, `brokenCount = 0`).

---

### `[2026-12-03]` — 10 Cải tiến UX Storefront, Ví Voucher Khách Hàng & Sẵn sàng Chuyển đổi Deploy Full-Stack sang Vercel

- **10 hạng mục đã thực hiện**:
  1. **Tự động cuộn lên đầu trang**: Thêm `frontend/src/components/ScrollToTop.jsx` (gắn trong `App.jsx` theo `pathname + search`) và `window.scrollTo({ top: 0, behavior: 'smooth' })` trong `Pagination` (`UIKit.jsx`).
  2. **Chống lặp sản phẩm Flash Sale**: Nhóm theo `(promotion_id, product_id)` trong `listActiveFlashSales()` (`catalog.service.js`), hiển thị thương hiệu & số phiên bản ưu đãi; cập nhật `seedDemoOps.js` trên cả `lucid_dev` và Supabase `LUCID` gắn 8+ sản phẩm đa thương hiệu (Prada, Lacoste, Burberry, The North Face, New Balance, Adidas, Nike, Solaire...).
  3. **Xóa thanh banner thông báo đầu trang**: Gỡ thanh đen `"Miễn phí vận chuyển cho đơn từ..."` khỏi `StorefrontLayout.jsx`.
  4. **Thêm mục `Trang chủ` bên trái `Bộ sưu tập`**: Cập nhật `NAV_LINKS` trong `StorefrontLayout.jsx`.
  5. **Sửa tìm kiếm từ khóa `"áo thun"`**: Bỏ điều kiện khớp rộng `OR LOWER(c.name) LIKE $1` và chuẩn hóa tìm kiếm tiếng Việt không phụ thuộc `LC_CTYPE` (`sqlViLower`/`sqlViFold` trong `catalog.service.js`); chuyển `solaire-brown-wool-cardigan` sang danh mục `ao-khoac` trên local + Supabase.
  6. **Cập nhật thông tin `Boutique & Liên hệ`**: `ĐC: 22/115/1 Bùi Xương Trạch, Khương Đình, Hà Nội`, `Mở cửa: 24/7`, `Email: lam75dcht21338@st.utt.edu.vn`.
  7. **Chuẩn hóa thông báo lỗi mạng**: Cập nhật `apiClient.js` trả chính xác `"Lỗi mạng. Vui lòng thử lại !"`.
  8. **Ví Voucher đã lưu & Combobox tại Thanh toán**:
     - Thêm migration `database/migrations/010_user_saved_vouchers.sql` (`user_saved_vouchers` + index + RLS + quyền `lucid_app`/`lucid_report_reader`) và áp dụng lên local `lucid_dev`/`lucid_test` lẫn Supabase `pedlnlxjntiyilhfaium` (`Security Advisors = 0 lints`).
     - Bổ sung 4 API khách hàng: `GET /vouchers/saved`, `GET /vouchers/available`, `POST /vouchers/saved`, `DELETE /vouchers/saved/:voucherId` + seed sẵn `LUCID10`, `WELCOME50K`, `LUCID15`.
     - Thêm tab & màn hình **Voucher đã lưu** (`/account/vouchers`) trong `AccountPages.jsx` và **Combobox `"Chọn voucher đã lưu"`** trong `CheckoutAndSuccessPages.jsx`.
  9. **Banner Slider các thương hiệu thời trang**: Thay thế banner tĩnh `Streetwear & Outerwear Edit` trong `HomePage.jsx` bằng `BrandBannerSlider` tương tác 7 slide (Nike, Adidas, The North Face, Prada, Burberry, Ralph Lauren & Lacoste, New Balance & Hugo Boss) có auto-play (tạm dừng khi hover/focus), nút trước/sau và thanh chọn nhanh từng thương hiệu.
  10. **Cấu hình Deploy Full-Stack trên Vercel**: Tạo root `vercel.json` + `api/index.mjs` (Express Serverless Function phục vụ `/api/*` & `/uploads/*` cùng origin với `frontend/dist`), cập nhật `backend/src/config/env.js` (tự nhận diện `VERCEL`, tự thêm `VERCEL_URL`/`VERCEL_BRANCH_URL`/`VERCEL_PROJECT_PRODUCTION_URL` vào CORS), bổ sung `STORAGE_DRIVER=supabase` + lazy-load `@netlify/blobs` trong `storage.service.js`, và tắt rewrite `/.netlify/images` khi chạy trên Vercel trong `frontend/src/utils/imageUrl.js`.
- **Xác minh thực tế**:
  - `npm --prefix backend run lint` (`0` lỗi) & `npm --prefix backend test` (**8 suites, `27 / 27` PASS**).
  - `npm --prefix frontend run lint` (`0` lỗi), `npm --prefix frontend run build` (`2,835` modules, `882ms`), `npm --prefix frontend test` (**4 suites, `12 / 12` PASS**).
  - `node -e "import('./api/index.mjs')..."` xác nhận `VERCEL_HANDLER_TYPE=function`.
  - Supabase `get_advisors(security)` = **`0` lints**.
  - Playwright Chromium kiểm chứng thực tế toàn bộ luồng Desktop (`1440px`) + Mobile (`375px`): `0` console error, `0` page error, `0` tràn ngang, `0` ảnh vỡ, chụp kiểm chứng đủ 7 màn hình.
- **Trạng thái Vercel Deploy (`DONE` — `2026-12-03`)**:
  - Đã tạo và liên kết GitHub `iamhailam/LUCID` với Vercel Project **`lucid-fashion-boutique`** (`prj_h9YdwktAY2gmA71LntJC1gIQgNba`, team `Hailam1206`, Node `24.x`, Serverless region Singapore `sin1`, Production public & Preview SSO-protected).
  - Đã tạo & gắn **Vercel Blob store** `lucid-product-uploads` (`store_fPMzrh7mkVpNp7KZ`, region `sin1`, `STORAGE_DRIVER=vercel-blob`), tích hợp `attachDatabasePool(pool)` (`@vercel/functions`) và cấp role hạn quyền `lucid_vercel` (thừa hưởng `lucid_app`) kết nối Supavisor `:6543` trên Supabase `LUCID`.
  - **Live Production URL**: **`https://lucid-fashion-boutique.vercel.app`** (Deployment `dpl_DWgukCreBsFXWX4oTDYKqJ4ouwsH`, commit `87c5d19`, state **`READY`**, `0` runtime errors).
  - Smoke test trực tiếp trên HTTPS Vercel đạt **100% PASS** (`ready = 31ms`, `121` sản phẩm, `5` áo thun khớp sạch, `10/10` Flash Sale độc nhất, 5/5 vai trò đăng nhập `200 OK` + 3 cookies, `savedVouchers = ["WELCOME50K", "LUCID10"]`, Vercel Blob `POST 201 → GET 200 image/png → DELETE 204`, Playwright Desktop `1440px` + Mobile `375px` `0` console error / `0` ảnh vỡ / `0` tràn ngang).


## 2026-12-03 — Post-audit T32–T41

Theo yêu cầu mới của Project Owner, mở lại giai đoạn hoàn thiện sản phẩm. Kết quả cũ là lịch sử; chưa nghiệm thu thay đổi mới. Xem [REMEDIATION.md](REMEDIATION.md). Checkpoint: `checkpoint/pre-remediation-f962ae0`. Không push/deploy, không T42.


### `[2026-12-03]` — Post-audit Remediation `T32–T40` (`DONE` cục bộ; chờ `T41` Independent Final Audit)
- **Commit `2677900` (`T32` & `T33`)**: Khôi phục phiên single-flight (`AuthContext.jsx`, `apiClient.js`), password hashing `lucid-sha256-bcrypt-v1:` bảo toàn đủ 8–128 ký tự UTF-8 (`password.js`, `DEC-26`), CSRF + rate limit `60 req/15p/IP` cho `/auth/refresh`, validation ngày lịch dương thực cho 7 báo cáo (`shared/dateRange.js` → `400`), decode & tái mã hóa ảnh tĩnh bằng `sharp` (`storage.service.js`).
- **Commit `cd6aaaf` (`T34`, `T35`, `T36`, `T37`)**:
  - `T34`: Hoàn thiện modal chỉnh sửa Admin cho Danh mục, Thương hiệu, Nhà cung cấp (`ReferenceManager.jsx`), Khuyến mãi 5 loại khóa điều kiện tài chính nếu đã có usage (`PromotionEditor.jsx`) và giá bán SKU (bảo toàn snapshot `order_items`); sửa tìm kiếm tiếng Việt/thương hiệu trong `listAdminProducts()`.
  - `T35`: Migration `011_product_image_primary.sql` (`uq_product_images_one_primary`), `PATCH /admin/products/:productId/images` reorder + primary trong transaction, multi-upload; phân trang đầy đủ backend + UI trên 6 danh sách Admin (phiếu nhập/xuất/kiểm kê, khuyến mãi, đơn hàng, đổi trả).
  - `T36`: `Modal` chuyển sang native `<dialog>.showModal()` (focus trap/restore, Esc, inert background), `0` tràn ngang ở `375`/`768`/`1024`/`1440px`, `0` lỗi `axe-core` WCAG 2.0/2.1 A/AA.
  - `T37`: Bộ Playwright E2E tái lập (`npm run test:e2e`, `scripts/e2e-server.mjs` tạo DB sạch `lucid_e2e`, 16 kịch bản trong `frontend/e2e/`).
- **Commit `8705ddd` (`T38`)**: Fresh migration `11/11` + idempotent rerun, kiểm chứng exact catalog (`39` bảng, `10` views, `15` functions, `8` procedures, `25` triggers, `98` indexes, `258` constraints), `0` vi phạm trên 15 bất biến toàn vẹn, thêm test hủy đơn đồng thời (`[200, 409]`), diễn tập `pg_dump -Fc` / `pg_restore --no-owner` (`0` sai khác trên 39/39 bảng) và cập nhật `database/README.md`.
- **Commit `14b4710` (`T39`)**: Load test cục bộ 8 kịch bản (`818` reqs, `0.00%` 5xx, P95 `20.60–108.95ms`, tranh chấp 8 khách/3 tồn = `3 × 201` + `5 × 409`, `0` oversell) + `EXPLAIN ANALYZE` (`0.049–0.429ms`) trong [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md); bổ sung test cấu hình Vercel/Netlify (`frontend/tests/vercel.test.js` 9/9, `backend/tests/deployment_config.test.js` 4/4); read-only HTTPS smoke test (`GET` 6/6 paths `200 OK`) trên Vercel & Netlify.
- **T40 (`2026-12-03`)**: Đồng bộ 39 bảng + 11 migrations (`ERD.md`, `DATA_DICTIONARY.md`, `NORMALIZATION.md`, `README.md`), đồng bộ 100% 121 Express routes vào `docs/openapi.yaml` (`97` paths, `121` ops, `282` `$ref`, `0` missing/extra/broken, strict `js-yaml` parse `OK`), chốt `DEC-26` (gỡ trùng `DEC-25`), đồng bộ trạng thái `TASKS.md`, `PLAN.md`, `DEPLOYMENT.md`, `KNOWN_LIMITATIONS.md`, `REMEDIATION.md`.
- **T41 (`2026-12-03` — `DONE`, Independent Gate `PASS`)**:
  - Subagent `Independent QA & Code Auditor` rà soát độc lập toàn bộ `git diff checkpoint/pre-remediation-f962ae0..HEAD` & 15 mục hậu kiểm; đợt 1 phát hiện **0 Critical, 1 High (`H-01`), 3 Medium (`M-01..M-03`), 5 Low (`L-01..L-05`)**.
  - Đã sửa triệt để 9/9 phát hiện (gắn `${where}`/`params` cho 3 danh sách kho `inventory.service.js`; bảo toàn SKU khi chuyển `PERCENTAGE ↔ FLASH_SALE` & chặn `voucherCode` sai loại ở `promotions.service.js`; đặt validate ngày báo cáo sau `authenticate`/`requireRoles`; áp dụng `shared/dateRange.js` cho `/admin/orders` + map PG `22008 → 400`; cho phép xóa trắng trường tùy chọn Brand/Supplier; sửa dropdown trạng thái & `checkedAt` ở `AdminInventoryPages.jsx`; dọn state `logout()` trong `finally`; thêm `"sharp"` vào `netlify.toml`; sửa 5 tên file migration & chi tiết `openapi.yaml`/docs).
  - Chạy lại toàn bộ hồi quy sau sửa cuối: `npm run lint` (`0` lỗi), `backend` Vitest **78/78 PASS** (`13` suites, `41.51s`), `frontend` Vitest **20/20 PASS** (`5` suites, `311ms`), `npm run build` (`2,838` modules, `841ms`), `npm run test:e2e` **16/16 PASS** (`1.9m` trên `lucid_e2e`), `npm audit --omit=dev` (`0` vuln), secret scan (`0` hits), `SwaggerParser.validate('docs/openapi.yaml')` **PASS** (`121/121` routes).
  - Independent Auditor tái kiểm và chốt **`Gate Verdict: PASS`** (`0` Critical/High/Medium). Cập nhật hoàn chỉnh `docs/traceability.md`, `docs/TEST_REPORT.md`, `docs/FINAL_REPORT.md`, `docs/TASKS.md`, `docs/REMEDIATION.md`, `docs/PROGRESS.md`.
- **Trạng thái bàn giao**: Đã bàn giao xong `T41` và chuyển sang giai đoạn đóng kiểm toán `349bc64` & phát hành production `T43–T48`.

---

### `[2026-12-03]` — Đóng Kiểm toán Độc lập `349bc64` & Phát hành Production (`T43–T48` — `DONE`)
- **Commit `2cf326e` (`T43–T46` — đã đẩy lên `origin/main`)**:
  - `T43`: Sửa toàn bộ 2 Medium (`NEW-M01` chặn hạ trạng thái khuyến mãi về `DRAFT`; `NEW-M02` cho phép xóa trắng về `null` trên `promotions.description`, `users.phone`, `products.description`, `stock_receipts.note`) và 4 Low (`NEW-L01` validate `best-sellers` `limit 1..100`; `NEW-L02` vòng lặp `Tab`/`Shift+Tab` tuần hoàn trong `Modal`; `NEW-L03` `repoRoot` trong `scripts/e2e-server.mjs`; `NEW-L04` `timingSafeStringEqual` dùng `crypto.timingSafeEqual` cho CSRF).
  - `T44`: Gia cố `POST /auth/login` với `createLoginAccountRateLimiter` (`IP + email` chuẩn hóa, `skipSuccessfulRequests: true`, `10` lần/15 phút theo `DEC-20`); siết khớp chặt `meta.format === expectedSharpFormat` trong `storage.service.js` kèm test từ chối WebP động 2 khung hình.
  - `T45`: Hoàn thiện Admin SRS UI/API — thêm Màu sắc & Kích cỡ bằng Modal trên `/admin/variants`, chọn Danh mục cha (`parentId`) & đưa về gốc trên `/admin/categories`, bộ lọc trạng thái trên `/admin/promotions`, phân trang + tìm kiếm + lọc trạng thái (`ACTIVE`/`PAUSED`/`EXPIRED`) đầy đủ backend & UI cho `/admin/vouchers`.
  - `T46`: Mở rộng kiểm thử tự động lên **`127 / 127 PASS`**: Backend Vitest **`85 / 85 PASS`** (`13` suites, `45.08s` trên `lucid_test`), Frontend Vitest **`20 / 20 PASS`** (`5` suites, `301ms`), Playwright Chromium E2E **`22 / 22 PASS`** (`2.2m` trên `lucid_e2e`, bổ sung circular Modal trap, real Chromium concurrent 401 refresh, Admin SRS UI, `EXCHANGE`, `DELIVERY_FAILED → đối soát → hủy`, `Stock Check`, `BUY_X_GET_Y`).
- **Phát hành Production & Kiểm chứng Trực tuyến (`T47`)**:
  - Xác minh lại toàn bộ cục bộ: `npm run lint` (`0` lỗi), `npm run build` (`777ms`), `npm audit --omit=dev` (`0` vuln), secret scan (`0` hits), `validate_openapi.mjs` (`121/121` routes, `289` `$ref`, `0` lỗi), `run_t38_audit.mjs` (fresh migration `001–011`, `15/15` invariants `0`, `pg_dump`/`pg_restore` `0` diff trên 39/39 bảng).
  - Supabase Production (`pedlnlxjntiyilhfaium`): Áp dụng migration `011_product_image_primary` (`uq_product_images_one_primary`), xác nhận `get_advisors(security)` = **`0` lints**.
  - Vercel Production (`prj_h9YdwktAY2gmA71LntJC1gIQgNba`): Deployment **`dpl_8p2kbmeY4xf8Nh3qWzeWX4gwGknH`** (`2cf326e`) đạt **`READY`** tại **`https://lucid-fashion-boutique.vercel.app`** (`sharp` Linux x64 chạy ổn định, `get_runtime_errors` = **`0` lỗi**).
  - Kiểm chứng live chỉ đọc (`0` ghi dữ liệu vào production): `21 / 21` HTTPS API/security/SPA checks `PASS` + Headless Chromium `10 / 10` routes (`1440px` & `375px`) đạt `0` console error, `0` failed request, `0` ảnh vỡ, `0` tràn ngang.
- **Đồng bộ Tài liệu (`T48`)**: Cập nhật hoàn chỉnh `docs/openapi.yaml`, `docs/TASKS.md`, `docs/PLAN.md`, `docs/DECISIONS.md`, `docs/DEPLOYMENT.md`, `docs/KNOWN_LIMITATIONS.md`, `docs/traceability.md` (`NFR-09 = VERIFIED`), `docs/TEST_REPORT.md` (§10), `docs/FINAL_REPORT.md`, `docs/PROGRESS.md` và `README.md`. Giữ nguyên 100% `AGENTS.md`, `prompts/`, `.agents/`.


### 2026-12-05 — Khôi phục thêm hàng vào giỏ

Bản merge `0b5f6fc` đã lên Vercel khi DB production còn thiếu các đối tượng SQL mới. Sửa `GET /cart` và `POST /cart/items` để hỗ trợ schema hiện có. Đã chạy lint và kiểm thử cục bộ trên `lucid_test` sạch, 87 bài backend và 20 bài frontend đạt. [Báo cáo kiểm thử](TEST_REPORT.md#khôi-phục-giỏ-hàng-ngày-2026-12-05)


### 2026-12-05 — Chốt phạm vi giỏ hàng trên nền `69d752f`

Khôi phục luồng COD và lịch sử đơn của `69d752f`. Bổ sung nút xóa toàn bộ giỏ có xác nhận và tạo giỏ trống khi đăng ký khách hàng. Đăng ký và quản lý giỏ dùng các bảng có sẵn. Migration `012` xử lý các đối tượng SQL của bản thử nghiệm trên cơ sở dữ liệu đã cài.

---

### `[2026-12-06]` — Final Audit Remediation & Security Hardening (`v1.0.0` — `DONE`)

- **Bảo mật Git & GitHub (vĩnh viễn, độc lập với tài liệu AI)**:
  - Push commit `d7c565b` lên `origin/main` (`.gitignore`, `.gitleaks.toml`, `scripts/secret-scan.mjs`, `.githooks/pre-commit`, `.githooks/pre-push`, `.github/workflows/secret-scan.yml`, `docs/GIT_SECURITY.md`).
  - GitHub Actions run `47638143931` (`Secret Scanning & Git Security`) đạt `conclusion: success`; `npm run security:scan` đạt `PASS (0 secrets)`.
- **PostgreSQL Migration `013_audit_remediation.sql` & Supabase Production (`pedlnlxjntiyilhfaium`)**:
  - Giữ nguyên `001..012`, tạo mới `database/migrations/013_audit_remediation.sql` và cập nhật `database/permissions/001_db_roles_and_grants.sql` + `setupRoles.js` + `migrate.js`.
  - Đã áp dụng lên Supabase production (`013a..013e` + `014_audit_final_hardening`, bao gồm thu hồi `EXECUTE` trên routine công khai khỏi `anon`/`authenticated`): `get_advisors(security)` = **`0` lints**, schema khớp 100% local (`38` bảng nghiệp vụ + `schema_migrations`, `10` views `security_invoker`, `22` functions, `9` procedures, `31` triggers, `108` indexes), `0` giao dịch lịch sử bị ảnh hưởng hay chỉnh sửa.
- **Backend, Frontend & Security Headers**:
  - Khắc phục toàn bộ `C-01..C-03`, `H-01..H-18`, `M-01..M-16`, `L-01..L-08` (chi tiết `DEC-28` trong `docs/DECISIONS.md`).
- **Kết quả kiểm thử xác minh thực tế**:
  - `npm run lint` (`0` lỗi/cảnh báo) · `npm run build` (`1.10s`) · `npm audit --omit=dev` (`0` vulns) · `npm run security:scan` (`0` secrets).
  - Backend Vitest (`lucid_test`): **`14` suites, `107 / 107` PASS** · Frontend Vitest: **`5` suites, `22 / 22` PASS**.
  - Playwright E2E đa trình duyệt (`lucid_e2e`): **Chromium `29 / 29` PASS**, **Firefox `159.0` `7 / 7` PASS**, **WebKit `27.2` `7 / 7` PASS**.
  - PostgreSQL `db_audit.mjs`: **`13 / 13` role checks PASS**, **`16 / 16` bất biến = `0`**, `pg_dump`/`pg_restore` khớp **`39 / 39` bảng (`0` diff)**.
  - UAT 6 tác nhân (`uat_all_actors.mjs`): **`10 / 10` PASS** đối chiếu trực tiếp PostgreSQL; OpenAPI `SwaggerParser.validate` (`97` paths / `122` ops) PASS.

---

### `[2026-12-06]` — Final Security & Reliability Patch (`v1.0.1` — `M-04` & `L-02`, `DONE`)

- **Phạm vi**: Đóng hoàn toàn 2 phát hiện giới hạn còn lại từ báo cáo kiểm toán `v1.0.0` (`M-04` và `L-02`), giữ nguyên 100% phạm vi SRS, giao diện, kiến trúc, schema DB và tag `v1.0.0` (`97337e5`).
- **`M-04` — Xác minh chứng chỉ CA TLS kết nối Supabase Supavisor**:
  - Xác thực chứng chỉ gốc chính thức `prod-ca-2021.crt` (`Supabase Root 2021 CA`, hiệu lực tới `2031-04-26`, lưu ngoài repository) qua handshake TLS 1.3 trực tiếp với `aws-0` & `aws-1-ap-southeast-1.pooler.supabase.com:6543` (`rejectUnauthorized: true`, `authorizationError: null`).
  - Sửa lỗi `pg` 8.23 ghi đè `ssl.ca` khi URL chứa `?sslmode=` bằng `sanitizeConnectionStringForExplicitSsl()` trong `backend/src/config/env.js` và `backend/src/db/migrate.js` (kèm test đơn vị trong `backend/tests/deployment_config.test.js`).
  - Nạp `DB_SSL_CA_BASE64` & `DB_SSL_REJECT_UNAUTHORIZED=true` trên Vercel Preview trước, triển khai thử nhánh tạm lên Preview **`dpl_HbNtLrbk9MKv59xuBUr4Xcv6B9y5`** và xác minh thực tế `GET /api/v1/ready` = `200 OK` (`database.status: connected`, `latencyMs: 47`) và `GET /api/v1/products` = `200 OK` (`total: 121`), sau đó mới nâng lên Vercel Production và xóa nhánh tạm.
- **`L-02` — Retry có giới hạn bằng `SAVEPOINT` khi trùng mã chứng từ**:
  - Triển khai `DOC_CODE_CONSTRAINTS` và `insertWithDocCodeRetry` trong `backend/src/utils/sql.js` dùng `SAVEPOINT` / `ROLLBACK TO SAVEPOINT` / `RELEASE SAVEPOINT`, tối đa `5` lần thử → `409 DOC_CODE_GENERATION_FAILED`, chỉ retry đúng mã lỗi `23505` khớp tên constraint mã chứng từ.
  - Tích hợp tại đủ 7 điểm `INSERT` chứng từ (`inventory.service.js`, `orders.service.js`, `returns.service.js`) và bổ sung bộ kiểm thử hồi quy PostgreSQL thật `backend/tests/doc_code_retry.test.js` (`5/5 PASS`).
- **Kết quả kiểm thử hồi quy cục bộ sau chỉnh sửa cuối (`cc95904`)**:
  - `npm run lint` (`0` lỗi/cảnh báo) · `npm run build` (`2,838` modules, `1.18s`) · `npm run security:scan` (`202` tệp + `gitleaks`, `0` secrets).
  - Backend Vitest trên `lucid_test` dựng sạch (`14/14` migrations): **`15` suites, `112 / 112` PASS** (`52.87s`) · Frontend Vitest: **`5` suites, `22 / 22` PASS** (`328ms`).


---

## Nhật ký Tiến độ `v1.1.0` (`2026-12-13` — Independent System Audit, Remediation & Staging Acceptance)
- **Hoàn tất `T01–T12`** trên nhánh `feature/v1.1.0-clean-rebuild` (khởi tạo sạch từ `3f64baf`):
  - Kiểm toán độc lập toàn bộ kiến trúc PostgreSQL, backend, frontend, dataset T10 (`649` SP / `695` ảnh WebP / `6,968` dòng nghiệp vụ), Cloudflare R2 (`695/695` khớp tuyệt đối), bảo mật và hiệu năng.
  - Ban hành migration **`026_v110_reporting_security_hardening.sql`** đóng triệt để `BUG-H01` (2 view báo cáo mới + đồng bộ `vw_customer_statistics`), `BUG-H02` (thu hồi 100% quyền `anon`/`authenticated` & thu hẹp trigger nội bộ), `BUG-M02` (chặn `UPDATE` vượt hạn mức & `NULL`), `V110-24` (2 index `Index Only Scan`).
  - Khắc phục toàn bộ lỗi phát hiện ở lượt kiểm toán chính (`3` High, `10` Medium, `3` Low) và lượt **Independent Re-Audit** độc lập (`3` Medium, `5` Low + lỗi làm tròn `.75` trong tổng hợp báo cáo `reports.service.js`).
  - Xác minh toàn bộ bộ kiểm thử sau lượt sửa cuối: `npm run lint` (`0` lỗi), `vite build` (`974 ms`), OpenAPI `1.1.0` (`106` paths), `22/22` Frontend Vitest, **`152/152` Backend Vitest**, **`18/18` bất biến PostgreSQL (`0` vi phạm)** trên cả `lucid_test_t10_stage` và `lucid_restore_t10_provenance`, diễn tập `rehearseReset.js` đạt 100%, Playwright E2E + 6-Actor UAT + Cross-browser và `npm run security:scan` (`0` secrets).
- **Trạng thái chờ `T13`**: Mọi tác vụ phá hủy/cutover production (reset Supabase, xóa `2,000` ảnh R2 cũ, deploy Vercel, tạo tag `v1.1.0`) được giữ nguyên an toàn chờ xác nhận chính thức từ chủ dự án.

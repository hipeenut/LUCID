# Post-audit remediation T32–T41

Baseline: `f962ae0`, checkpoint branch `checkpoint/pre-remediation-f962ae0`.
Scope: Post-audit remediation cycle `T32–T41` (2026-12-03) verified on isolated local test databases prior to production release in `T43–T48`.

| Task | Scope | Dependency | Status |
| --- | --- | --- | --- |
| T32 | Session recovery, versioned password hashing, refresh CSRF/rate limit | Baseline audit | DONE |
| T33 | Calendar date/range validation, decoded image validation | T32 | DONE |
| T34 | Admin CRUD and SKU pricing | T33 | DONE |
| T35 | Primary image/order management, pagination | T34 | DONE |
| T36 | Responsive, keyboard, modal focus, browser errors | T35 | DONE |
| T37 | Reproducible Playwright customer/admin/5-role/business E2E | T36 | DONE |
| T38 | Fresh migration, integrity, concurrency, backup/restore | T37 | DONE |
| T39 | Local performance, deployment config tests, read-only live smoke | T38 | DONE |
| T40 | Schema/OpenAPI/SRS traceability/document synchronization | T39 | DONE |
| T41 | Independent review, full regression and final evidence | T40 | DONE (Independent Gate PASS) |

Each task follows reproduce → implement → test → review → verify → document.
Historical PASS results do not certify changed source. Task completion requires new evidence.

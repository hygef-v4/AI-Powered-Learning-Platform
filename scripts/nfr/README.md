# Script system test NFR (Report 5.4)

Script dùng để chạy các case Performance (TC-PERF-xxx) và Security (TC-SEC-xxx) trong Report 5.4 trên stack Docker cô lập
`systest`. Không chạy load test hay active scan vào staging/production; riêng `zap052.mjs` là baseline thụ động, ẩn danh
lên staging.

## Công cụ

| Công cụ | Dùng cho |
| --- | --- |
| [k6](https://k6.io) (bản đã dùng: v2.4.0) | Load test có ngưỡng p95 / tỷ lệ lỗi: TC-PERF-001…005, 008, 009, 015; rate limit TC-SEC-004, 048, 049 |
| Node.js ≥ 22 (`fetch` sẵn có) | Đo một thao tác, kiểm quyền, lan truyền, job nền và phần còn lại |
| Chrome qua DevTools Protocol (`cdp.mjs`) | Case cần trình duyệt: realtime, autosave, XSS, CSP |
| OWASP ZAP 2.17.0 | TC-SEC-052 (baseline staging), TC-SEC-053 (active scan systest) |

## Cấu trúc

```text
scripts/nfr/
├── state.mjs              # đường dẫn tới file riêng của stack (NFR_STATE_DIR), K6_BIN
├── common.mjs, cdp.mjs    # đăng nhập, gọi API, mở Chrome, đọc Mailpit
├── setup-fixtures.mjs     # tài khoản admin/sm/t/sv, môn SWD392, lớp SE-ST1
├── seed-load-accounts.mjs # 1.000 sinh viên load0001…load1000
├── load-setup.mjs         # môn, lớp LOAD200, quiz 200 câu, 30 bài; đo TC-PERF-013
├── perfNNN*.mjs, secNNN*.mjs, sec-batch*.mjs, zap05*.mjs, kan252-retest.mjs
├── k6/                    # script k6 và trình chạy run-*.mjs
└── systest/               # compose override, stack.env.example, e2e-env.ps1
```

File riêng của từng stack (mật khẩu, id sinh ra) **không nằm trong git**, mặc định ở `.tmp/systemtest/`:

| File | Tạo bởi |
| --- | --- |
| `stack.env` | Chép từ `systest/stack.env.example` rồi điền secret |
| `fixtures.json` | `setup-fixtures.mjs` |
| `load-ids.json` | `load-setup.mjs` |
| `routes.json` | `node scripts/nfr/routes.mjs > .tmp/systemtest/routes.json` |
| `r2-perf011-ids.json` | `seed-r2-perf011.mjs` |

Đổi thư mục bằng biến `NFR_STATE_DIR`. Nếu `k6` không có trong PATH, đặt `K6_BIN` (ví dụ `$env:K6_BIN = 'E:\k6\k6.exe'`).

## Chuẩn bị (một lần cho mỗi stack)

Chạy từ thư mục gốc repo, PowerShell:

```powershell
# 1. Cấu hình
New-Item -ItemType Directory -Force .tmp/systemtest | Out-Null
Copy-Item scripts/nfr/systest/stack.env.example .tmp/systemtest/stack.env   # rồi điền các giá trị <random>

# 2. Dựng stack (image platform-backend:systest, platform-frontend:systest)
$C = 'docker compose -p systest -f infra/docker-compose.yml -f infra/docker-compose.local.yml -f scripts/nfr/systest/compose.override.yml --env-file .tmp/systemtest/stack.env'
Invoke-Expression "$C up -d --build --wait"

# 3. Nạp biến cho script (không in giá trị)
. scripts/nfr/systest/e2e-env.ps1

# 4. Dữ liệu
node scripts/nfr/setup-fixtures.mjs
node scripts/nfr/seed-load-accounts.mjs
node scripts/nfr/load-setup.mjs "<thư mục bằng chứng>"
node scripts/nfr/routes.mjs > .tmp/systemtest/routes.json
```

`load-setup.mjs` chạy tiếp được nếu bị ngắt (đọc lại `load-ids.json`). Khi dựng lại stack bằng `down -v`, xóa
`load-ids.json` trước, vì id cũ không còn và mã môn `LDT500` sẽ được tạo lại.

Địa chỉ: app `http://localhost:49088`, Mailpit `http://localhost:49025`, backend `http://localhost:49080/health`.

## Chạy case

**k6** (ghi `k6-summary.json`, `k6-output.txt` đã che mật khẩu, `docker.json` với CPU/RAM và restart/OOM):

```powershell
node scripts/nfr/k6/run-k6.mjs scripts/nfr/k6/perf008-admin-dashboard.js "<thư mục bằng chứng>"
node scripts/nfr/k6/run-perf015.mjs "<thư mục bằng chứng>"
node scripts/nfr/k6/run-sec049.mjs ip "<thư mục bằng chứng>"
```

Chạy rút gọn để demo (ghi đè kịch bản trong script, mở dashboard ở `http://127.0.0.1:5665`):

```powershell
$env:K6_WEB_DASHBOARD = "true"
k6 run --vus 20 --duration 1m -e TEST_ACCOUNT_PASSWORD=$env:TEST_ACCOUNT_PASSWORD -e ADMIN_EMAIL=$env:U01_BOOTSTRAP_ADMIN_EMAIL scripts/nfr/k6/perf008-admin-dashboard.js
```

Stack vừa khởi động thì chạy một lần làm nóng trước khi lấy số.

**Node**: `node scripts/nfr/<script>.mjs "<thư mục bằng chứng>"`. Tham số riêng ghi ở dòng `Usage` đầu mỗi file.

## Bảng case → script

| Case | Script |
| --- | --- |
| TC-PERF-001 | `k6/perf001-mixed.js` |
| TC-PERF-002 | `k6/perf002-auth.js`, `k6/perf002-capacity.js`, `perf002-bcrypt.mjs` |
| TC-PERF-003 | `k6/perf003-quiz.js` |
| TC-PERF-004 | `k6/perf004-assignment.js` |
| TC-PERF-005 | `k6/perf005-group.js` |
| TC-PERF-006 | `perf006.mjs` |
| TC-PERF-007 | `perf007.mjs` |
| TC-PERF-008 | `k6/perf008-admin-dashboard.js`, `perf008b.mjs` (nguồn chậm) |
| TC-PERF-009 | `k6/perf009-gradebook.js` |
| TC-PERF-010 | `perf010.mjs` |
| TC-PERF-011 | `perf011.mjs` (vòng 1), `seed-r2-perf011.mjs` + `perf011-r2.mjs` (retest) |
| TC-PERF-012 | `perf012.mjs` |
| TC-PERF-013 | `load-setup.mjs` (vòng 1), `perf013-enroll.mjs` (đo lại ghi danh) |
| TC-PERF-014 | `perf014.mjs` |
| TC-PERF-015 | `k6/run-perf015.mjs` + `k6/perf015-mcp-rate.js` |
| TC-PERF-016 | `perf016.mjs`, `perf016b.mjs` |
| TC-PERF-017, 022 | `perf017-022.mjs` (cần `systest/envchange.override.yml`) |
| TC-PERF-019 | `perf019.mjs`, `perf019-leave.mjs` |
| TC-PERF-020 | `perf020.mjs` |
| TC-PERF-021 | `perf021.mjs` |
| TC-SEC (API, DB) | `sec-batch1.mjs`, `sec-batch2.mjs`, `sec-batch3.mjs` (truyền id case để chạy riêng) |
| TC-SEC-004, 048, 049 | `k6/run-sec004.mjs`, `k6/sec048-login-rate-limit.js`, `k6/run-sec049.mjs` |
| TC-SEC-005 (b) và case cần chờ | `sec-timers.mjs` (~16 phút) |
| TC-SEC-011 | `sec011.mjs` (cần `systest/envchange.override.yml`) |
| TC-SEC-022 | `sec022.mjs` |
| TC-SEC-035 | `sec035.mjs`, `sec035b.mjs`, `sec035c.mjs` |
| TC-SEC-036 | `sec036.mjs`, `sec036-retest.mjs` |
| TC-SEC-041, 042 | `sec041-042.mjs` |
| TC-SEC-052 | `zap052.mjs` (ZAP daemon, staging, chỉ thụ động) |
| TC-SEC-053 | `zap053.mjs` (ZAP daemon 127.0.0.1:8090, chỉ systest); `kan252-retest.mjs` |

Case không có script (làm tay trên trình duyệt, Postman hoặc VPS, ví dụ TC-SEC-051 backup production) ghi cách làm trong
Report 5.4. Bằng chứng các vòng chạy lưu trên Drive, không lưu trong repo.

## Lưu ý an toàn

- Script không in mật khẩu, cookie hay token; `run-k6.mjs` che mật khẩu trong `k6-output.txt`.
- Chỉ dùng khóa AI giả trên systest.
- `cdp.mjs` chỉ mở URL loopback; `setup-fixtures.mjs` từ chối chạy ngoài `localhost:49088`.

# Báo cáo kiểm thử API, Bảo mật & Fuzzing (W4 — QA-W4-)

- **Ngày kiểm thử:** 2026-12-02
- **Môi trường:** Frontend `http://localhost:3000`, Backend `http://localhost:8080`, Mailpit `http://localhost:8025` (code đã sửa)
- **Tiền tố dữ liệu thử nghiệm:** `QA-W4-`
- **Công cụ:** script Node (fetch) trong `.tmp/QA-W4-/` (lib.js, matrix.js, wmatrix.js, fuzz.js, t4–t7.js, mcp.js, rl.js, q.js, xss.js). Không in/lưu mật khẩu, cookie, token.
- **Tài khoản dùng:** admin, u05.manager, u05.teacher, u05.student (s1), u05.student2 (s2). Không đổi mật khẩu, không thu hồi phiên, không đổi cài đặt toàn cục.
- **Sự kiện môi trường:** backend :8080 bị restart bởi coordinator giữa phiên (ECONNREFUSED một lúc, Mailpit bị xoá sạch); không phải lỗi sản phẩm. Các case sau restart đã chạy lại.
- **Dữ liệu đã tạo và đã dọn:** 2 thông báo `QA-W4 ma`/`QA-W4 plain`, 1 assignment nháp `QA-W4 <img…>`, các MCP credential thử (đã xoá), các tệp upload (hết hạn tự động).

## Tóm tắt

| Mức độ | Số lượng |
|---|---|
| Critical | 0 |
| High | 0 |
| Medium | 2 |
| Low | 4 |

Kết luận chính: phân quyền theo vai trò và theo lớp/môn (IDOR) **đạt** trên toàn bộ ~100 endpoint GET và các endpoint ghi quản trị đã thử; CSRF, JWT, CORS, MCP, upload (chặn MIME giả/SVG/exe) đạt. Lỗi còn lại tập trung ở xử lý ký tự NUL (500), bộ giới hạn đăng nhập theo IP, và kiểm tra nội dung tệp/HTML ở mức nông.

---

## Danh sách lỗi phát hiện

### [W4-01] Giới hạn đăng nhập theo IP chặn cả đăng nhập đúng của mọi người dùng chung IP, không có 429/Retry-After
- **Mức độ:** Medium
- **Vai trò / API:** Ẩn danh — `POST /api/v1/auth/login`
- **Bước tái hiện:**
  1. Gọi `GET /api/v1/me/profile` để lấy cookie XSRF, rồi gửi `POST /api/v1/auth/login` (header `X-XSRF-TOKEN`) 60 lần với `{"email":"qa-w4-a@school.test","password":"wrong<i>"}` (30 lần) và `{"email":"qa-w4-nobody@school.test",...}` (30 lần) trong < 5 phút từ cùng IP.
  2. Ngay sau đó đăng nhập bằng tài khoản dùng chung `u05.student@school.test` với mật khẩu đúng.
- **Kết quả mong đợi:** Chỉ nguồn tấn công bị chậm/chặn bằng 429 kèm `Retry-After`; không làm hỏng đăng nhập hợp lệ của người khác (hoặc ít nhất phản hồi phân biệt được).
- **Kết quả thực tế:** Đăng nhập đúng trả `401 "Email hoặc mật khẩu không đúng, hoặc tài khoản chưa sẵn sàng."` giống hệt lỗi sai mật khẩu, cho đến khi hết cửa sổ 5 phút (cấu hình `login-per-ip=30`, `login-ip-window=5m`). Sau ~5 phút đăng nhập lại bình thường (200). Không có 429 hay header nào cho biết đã bị giới hạn. Lưu ý: cả lần đăng nhập email không tồn tại cũng bị tính vào hạn mức theo IP, nên một client duy nhất sau reverse proxy/NAT (mọi người trong trường dùng chung IP) có thể khoá đăng nhập của cả lớp.
- **Bằng chứng:** `.tmp/QA-W4-/rl.js` (30×401 + 30×401, rồi login hợp lệ = 401); đoạn mã `AuthService.login` → `throttle.loginAllowed` ném `createAuthFailedError()`. Trong lúc thử, các tester khác dùng chung stack có thể đã thấy lỗi đăng nhập ~5 phút (đã nhắc ở đây để loại trừ khỏi báo cáo lỗi của họ).

### [W4-02] Ký tự NUL (`%00`) trong tham số tìm kiếm `q` gây 500/503 và lộ cấu trúc lỗi mặc định của Spring
- **Mức độ:** Medium
- **Vai trò / API:** admin — `GET /api/v1/admin/accounts?q=%00`; manager — `GET /api/v1/manager/classes?q=%00`; teacher — `GET /api/v1/teaching/classes?q=%00`
- **Bước tái hiện:** đăng nhập đúng vai trò, gọi các URL trên.
- **Kết quả mong đợi:** `400` (ProblemDetail) hoặc coi như chuỗi rỗng; không lỗi máy chủ.
- **Kết quả thực tế:**
  - admin/accounts: `500 {"timestamp":"2026-12-01T19:28:33.344+00:00","status":500,"error":"Internal Server Error","path":"/api/v1/admin/accounts"}` (định dạng mặc định Spring, khác ProblemDetail chuẩn của hệ thống).
  - manager/classes và teaching/classes: `503 {"code":"ACADEMICS_DEPENDENCY_UNAVAILABLE","detail":"Không thể hoàn thành yêu cầu. Hãy thử lại sau"}` (lỗi DB do NUL bị báo nhầm là lỗi phụ thuộc).
  - Các payload SQL/NoSQL/độ dài 5000/unicode khác (`' OR 1=1--`, `"; DROP TABLE`, `{"$ne":null}`, `q[$ne]=1`, UNION, sort lạ, page/size âm hoặc quá lớn) không gây 5xx và không rò rỉ dữ liệu (`q=' OR 1=1--` trả 0 kết quả; `size=100000` bị cắt còn 50).
- **Bằng chứng:** `.tmp/QA-W4-/q.js` (25 biến thể × 7 endpoint danh sách).

### [W4-03] Tên tệp chứa ký tự NUL khi upload gây 500 (JSON mặc định của Spring)
- **Mức độ:** Low
- **Vai trò / API:** teacher — `POST /api/v1/files` (multipart, `purpose=DOCUMENT_IMAGE`)
- **Bước tái hiện:** gửi tệp PNG hợp lệ với `filename="QA-W4-g.png\u0000.exe"`, `Content-Type: image/png`.
- **Kết quả mong đợi:** `400`/`415` ProblemDetail (tên tệp không hợp lệ) hoặc làm sạch tên.
- **Kết quả thực tế:** `500 {"timestamp":"…","status":500,"error":"Internal Server Error","path":"/api/v1/files"}`.
- **Bằng chứng:** `.tmp/QA-W4-/t6.js`, case "nullbyte".

### [W4-04] Upload chỉ kiểm tra "magic bytes": PDF hỏng, PNG cụt, DOCX không phải zip vẫn được nhận (201)
- **Mức độ:** Low
- **Vai trò / API:** teacher — `POST /api/v1/files`
- **Bước tái hiện:** (a) `purpose=MATERIAL`, nội dung `%PDF-1.4\n1 0 obj <</Type/Catalog/Pages 99 0 R>> endobj garbage`, tên `QA-W4-bad.pdf`; (b) `purpose=MATERIAL`, nội dung `PK\x03\x04` + 100 ký tự `0`, tên `QA-W4-bad.docx`; (c) `purpose=DOCUMENT_IMAGE`, PNG bị cắt còn 30 byte.
- **Kết quả mong đợi:** từ chối (422/415) vì tệp không phân tích được; hoặc ít nhất đánh dấu lỗi ở bước xử lý.
- **Kết quả thực tế:** cả ba trả `201` kèm `fileRef`. Các case liên quan khác đạt: exe đổi đuôi `.png` → 415, HTML/SVG giả PNG → 415, PNG tên `.pdf` → 415, tệp rỗng → 400 `FILE_EMPTY`, PNG 6 MB → 413 `FILE_TOO_LARGE`, tên 5000 ký tự → 413. Tên `../../x.png` và `..\..\x.png` được nhận nhưng tên được làm sạch (`originalFileName` = `QA-W4-trav.png`), `fileRef` có chữ ký (sửa `ownerAccountId` → `FILE_REF_INVALID`). Content-Type `text/html` với nội dung PNG được nhận (chấp nhận được vì dựa vào nội dung).
- **Bằng chứng:** `.tmp/QA-W4-/t6.js`, `t7.js`.

### [W4-05] Tiêu đề bài tập lưu nguyên HTML (`<img onerror>`), trong khi tiêu đề thông báo bị từ chối
- **Mức độ:** Low
- **Vai trò / API:** teacher — `POST /api/v1/classes/{classId}/assignments`
- **Bước tái hiện:** body `{"submissionMode":"INDIVIDUAL","gradingMode":"PRACTICE","diagramEnabled":false,"title":"QA-W4 <img src=x onerror=alert(1)>"}` trên lớp `QA-R2-C1`; sau đó `GET /api/v1/assignments/{id}`.
- **Kết quả mong đợi:** xử lý nhất quán với thông báo: từ chối `ANNOUNCEMENT_INVALID` kiểu "phải là văn bản thuần", hoặc loại bỏ thẻ HTML.
- **Kết quả thực tế:** `201`, `title` đọc lại = `"QA-W4 <img src=x onerror=alert(1)>"`. Thông báo cùng payload: tiêu đề → `400 ANNOUNCEMENT_INVALID "Tiêu đề phải là văn bản thuần"`; nội dung thông báo bị làm sạch (`"QA-W4"`). Frontend không dùng `dangerouslySetInnerHTML` cho nội dung người dùng (chỉ script theme và JSON-LD), CSP có nonce, nên chưa thấy thực thi script; rủi ro nằm ở nơi tiêu thụ khác (xuất DOCX, email, MCP, thông báo). Chưa xem hiển thị UI theo từng vai trò (xem bảng, BLOCKED một phần).
- **Bằng chứng:** `.tmp/QA-W4-/xss.js`.

### [W4-06] Kiểm tra dữ liệu (400) chạy trước kiểm tra quyền trên nhiều endpoint ghi quản trị
- **Mức độ:** Low
- **Vai trò / API:** student/teacher/manager — `POST /api/v1/manager/classes` (và ~100 endpoint ghi khác khi body sai: `PUT /admin/accounts/{id}/role`, `/status`, `PATCH /admin/subjects/{id}`, …)
- **Bước tái hiện:** học sinh gửi `POST /api/v1/manager/classes` với body `{}`; sau đó với body hợp lệ.
- **Kết quả mong đợi:** `403 ROLE_DENIED` ngay, không phụ thuộc body.
- **Kết quả thực tế:** body sai → `400 INVALID_REQUEST` cho cả học sinh/giảng viên (cho phép người không có quyền dò cấu trúc DTO); body hợp lệ → `403 ROLE_DENIED` đúng. Không có leo quyền thật sự.
- **Bằng chứng:** `.tmp/QA-W4-/wmatrix.log`, `t4.js`, `t5.js`.

---

## Bảng PASS/FAIL/BLOCKED

| # | Hạng mục | Kết quả | Ghi chú |
|---|---|---|---|
| 1 | Ẩn danh gọi toàn bộ endpoint GET/ghi | PASS | 401 (ghi không CSRF: 403 `CSRF_INVALID`) |
| 2 | Ma trận vai trò trên ~110 GET (anon/s1/s2/teacher/manager/admin) | PASS | student → 403 trên `/teaching`, `/manager`, `/admin`; admin 403 trên `/me/classes` |
| 3 | IDOR lớp: s1 (không thuộc lớp) → dữ liệu lớp `QA-R2-C1` (class, announcements, assignments, gradebook, groups, quizzes, materials) | PASS | 404 (không lộ tồn tại) |
| 4 | IDOR teacher → lớp của manager (`641f1fa4…`) | PASS | 404 |
| 5 | IDOR s2 → lớp không thuộc s2 | PASS | 404 |
| 6 | `GET /materials/{id}` học liệu SUBJECT bởi s1 | PASS | s1 học môn SWR392 trong lớp U05-A nên được phép (đã đối chiếu) |
| 7 | IDOR attempts/submissions/grades/group-docs/evaluations bằng id của người khác | BLOCKED | Không có attempt/group-doc dữ liệu nạp sẵn truy cập được; `attempts/mine` cần tham số classId; chỉ kiểm bằng id không tồn tại (404 đồng nhất) |
| 8 | Leo quyền ghi: student/teacher/manager gọi `/admin/accounts`, `/role`, `/status`, `/admin/subjects`, `/manager/classes` với body hợp lệ | PASS | 403 |
| 9 | Student/teacher đăng thông báo ở lớp không dạy / không thuộc | PASS | 404 |
| 10 | Mass assignment: `PATCH /me/profile` với `role`/`status`/`email` | PASS | 400 (`StrictRequest`) |
| 11 | Mass assignment: tạo thông báo với `authorId/classId/status/createdAt` | PASS | Trường lạ bị bỏ qua, `classId`/`createdBy` không đổi |
| 12 | Mass assignment ở assignments/quizzes/grades/evaluations | BLOCKED | Chưa dựng bộ dữ liệu nháp riêng đủ để thử trên đối tượng thật |
| 13 | CSRF thiếu/sai header trên ghi | PASS | 403 `CSRF_INVALID` |
| 14 | JWT: alg none, đổi claim role, chữ ký sai, hết hạn, rác, rỗng, `Authorization: Bearer` | PASS | tất cả 401 |
| 15 | Cờ cookie | PASS (lưu ý) | `access_token` HttpOnly, SameSite=Lax, Path=/api; `refresh_token` HttpOnly, SameSite=Strict, Path=/api/v1/auth; `XSRF-TOKEN` không HttpOnly (double-submit). Không có `Secure` vì localhost HTTP, cần kiểm lại ở môi trường HTTPS |
| 16 | CORS với Origin lạ | PASS | Không có `Access-Control-Allow-*`; preflight 403; `/mcp` với Origin lạ 403 |
| 17 | Tái sử dụng refresh token (tài khoản QA-W4) | BLOCKED | Hai tài khoản `qa-w4-a/b` ở trạng thái PENDING, kích hoạt cần OTP qua Mailpit (Mailpit bị xoá khi restart); không dùng tài khoản dùng chung |
| 18 | Open redirect (`next`, `redirect`, `returnUrl`) | PASS | `resolveSafeNextPath` chặn `//`, `\`, ký tự điều khiển, khác origin |
| 19 | SQL/NoSQL injection trong q/sort/filter/page/size | PASS (trừ NUL) | không 5xx, không rò rỉ; `%00` xem W4-02 |
| 20 | XSS lưu trữ: thông báo (tiêu đề/nội dung) | PASS | tiêu đề bị từ chối, nội dung bị làm sạch |
| 21 | XSS lưu trữ: tiêu đề bài tập | FAIL | W4-05 (Low) |
| 22 | XSS ở mô tả/rubric/bình luận/tên nhóm/tên tệp và xem trên UI theo vai trò khác | BLOCKED | Chưa tạo/duyệt UI cho các trường này; tên tệp XSS lưu nguyên trong `originalFileName` (API trả JSON) |
| 23 | Upload: sai MIME/đuôi, SVG/HTML/exe giả, rỗng, quá cỡ, tên dài, path traversal | PASS | W4-04 cho tệp hỏng; `fileRef` có chữ ký |
| 24 | Upload: tên tệp NUL | FAIL | W4-03 |
| 25 | Upload: tệp PDF/ảnh/DOCX hỏng | FAIL | W4-04 |
| 26 | Student upload `MATERIAL` | PASS | 403 `FILE_UPLOAD_FORBIDDEN`; `DOCUMENT_IMAGE` được phép (đúng chính sách) |
| 27 | Tải tệp bởi người dùng khác | BLOCKED | Token tải sinh từ `POST /materials/{id}/download-token`; chưa kiểm chéo; `files/download/{token}` với token rỗng/sai → 404 |
| 28 | Fuzz thân JSON (null, mảng, chuỗi, số, kiểu sai, 300 KB chuỗi, NUL, surrogate lẻ, số âm/rất lớn, trường thừa) trên ~160 endpoint ghi × 4 vai trò (5.508 request, id không tồn tại) | PASS | không có 5xx |
| 29 | Fuzz phân trang (page/size âm, 0, quá lớn, không phải số) | PASS | 400 hoặc bị cắt (size tối đa 50) |
| 30 | Actuator / OpenAPI / swagger / h2-console | PASS | 404/401, chỉ `/health` công khai (`status`, `groups`) |
| 31 | Rò rỉ stack trace/chi tiết nội bộ | PASS (trừ 500 mặc định) | Chỉ W4-02/W4-03 trả JSON mặc định Spring (không có stack trace) |
| 32 | `/mcp`: không credential, Bearer sai, Basic | PASS | 401 `WWW-Authenticate: Bearer realm="mcp"`; GET → 405 |
| 33 | `/mcp`: phạm vi công cụ theo vai trò và quyền READ_ONLY/READ_WRITE | PASS | Học sinh chỉ 3–4 tool; credential chỉ đọc không gọi được tool ghi ("Không có tool này"); admin không tạo được credential (404) |
| 34 | Giới hạn tần suất đăng nhập (tài khoản QA-W4) | FAIL (một phần) | Có giới hạn 30 lần/5 phút theo IP nhưng im lặng và ảnh hưởng người khác (W4-01); khoá tài khoản 5 lần sai chưa kiểm vì `qa-w4-*` đang PENDING |
| 35 | Giới hạn OTP (reset/kích hoạt) | BLOCKED | 15 yêu cầu OTP đều 202, 15 verify sai đều 400; không phân biệt được throttle với thiết kế chống dò email vì Mailpit/backend bị restart làm mất số liệu thư |
| 36 | Dò tên người dùng qua đăng nhập | PASS | thông báo lỗi giống nhau cho email không tồn tại và sai mật khẩu |

## Top phát hiện
1. [W4-01] Giới hạn đăng nhập theo IP im lặng, chặn đăng nhập đúng của mọi người dùng chung IP (Medium)
2. [W4-02] `q=%00` gây 500/503 trên admin/accounts, manager/classes, teaching/classes (Medium)
3. [W4-03] Tên tệp NUL khi upload gây 500 (Low)
4. [W4-04] Upload nhận PDF/PNG/DOCX hỏng (Low)
5. [W4-05] Tiêu đề bài tập lưu HTML thô, không nhất quán với thông báo (Low)

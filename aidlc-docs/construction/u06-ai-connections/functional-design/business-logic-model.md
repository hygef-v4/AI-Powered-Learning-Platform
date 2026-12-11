# U06 AI Connections — business-logic-model

**Source delta 2026-11-07 (`f68a6ec5`):** PERSONAL/INSTITUTIONAL hỗ trợ nhiều key/provider và ACTIVE/DISABLED/REVOKED; CRUD/test/status theo connection ID. API key chỉ ghi từ 2026-11-11 (D15). AiTaskService tự chọn nguồn khi caller để trống: shared nếu có quyền/đủ quota, rồi personal. ConnectionOrder: CLAUDE → OPENAI → GEMINI, model catalog, createdAt, id. Worker retry cùng key với lỗi tạm 429/503/529 (đợi 2 s, 5 s), sau đó xét key kế tiếp; settlement usage/quota giữ riêng REJECTED/UNKNOWN. UNKNOWN vẫn có thể phát sinh chi phí và không tự hoàn reserved usage. Redelivery guard và fallback trong một task là hai trường hợp khác nhau. Các mô tả lịch sử “không tự đổi nguồn/không retry” bên dưới không thay quy tắc source hiện hành này.


**AS-BUILT sync 2026-10-30:** [as-built-baseline.md](../code/as-built-baseline.md); source-observed, không phải fresh test/runtime acceptance.


> Current source baseline 2026-10-30, staging@794a4053; ownership theo unit-of-work hiện hành. Có implementation source; chưa chạy lại runtime acceptance trong đợt sync. Ước lượng và kết quả có ngày cũ giữ theo phạm vi lịch sử.

**Primary UC:** 31, 32, 33; hỗ trợ 14, 15. **Primary stories:** US-AIC-001, US-AIC-002, US-AIC-003, US-AIC-004, US-AIG-001, US-AIG-002, US-AIG-003. **Requirements:** FR-012, FR-021, FR-033, FR-034, FR-035, FR-036, FR-037.

Nguồn: [Inception catalog](../../../inception/requirements/use-cases.md), [stories](../../../inception/user-stories/stories.md), [requirements](../../../inception/requirements/requirements.md).

## 1. Truy vết

| Luồng | UC | Màn |
|---|---|---|
| F1 Thêm hoặc thay API cá nhân | UC 31 | AI Connection (tab API cá nhân) |
| F2 Kiểm tra API cá nhân | UC 31 | AI Connection |
| F3 Thu hồi API cá nhân | UC 31 | AI Connection |
| F4 Tạo credential MCP | UC 32 | AI Connection (tab MCP Agent) |
| F5 Thu hồi credential MCP | UC 32 | AI Connection |
| F6 Agent gọi tool MCP | UC 32 | - |
| F7 Xem lịch sử sử dụng | UC 33 | AI Usage History |
| F8 Cấu hình API chung | UC 14, 15 | Setting List, Setting Detail (phần API AI của trường) |
| F9 Cấu hình quota | UC 14, 15 | Setting Detail (phần quota AI giảng viên) |
| F10 Tổng hợp usage API chung | UC 33 (Admin) | Setting Detail (phần quota AI giảng viên) |
| F11 Chọn nguồn và gửi task AI | UC của U07–U10 | Popup chọn nguồn AI |
| F12 Worker chạy task | - | - |
| F13 Dọn task quá hạn | - | - |
| F14 Tóm tắt cho Setting List | UC 14 | Setting List |

## 2. API cá nhân (Student, Teacher, Subject Manager)

### F1 - Thêm hoặc thay API cá nhân (UC 31)
1. Mở AI Connection từ menu tài khoản, tab API cá nhân; frontend gọi `GET /api/v1/me/ai-connections` và `GET /api/v1/ai/providers` (provider và model cho phép).
2. Bấm Thêm để POST `/api/v1/me/ai-connections` với provider/key/model; mỗi provider có nhiều key. Thay một key dùng PUT `/api/v1/me/ai-connections/{id}` với version; đổi model không cần nhập lại key. Công tắc dùng PUT `/{id}/status` với enabled/version. Khóa đã lưu chỉ dùng phía server (D15).
3. Kiểm người gọi là Student, Teacher hoặc Subject Manager đang `ACTIVE`, provider hợp lệ, model nằm trong danh sách cho phép, key đúng định dạng cơ bản (BR-U06-01, 02).
4. Mã hóa key, lưu kết nối `PERSONAL` `ACTIVE` với 4 ký tự cuối; thay thì ghi đè bản mã, tăng `version`, xóa kết quả kiểm tra cũ (BR-U06-03, 06).
5. Ghi audit `AI_CONNECTION_CHANGED`; trả kết nối dạng che, gợi ý bấm Kiểm tra.

### F2 - Kiểm tra API cá nhân (UC 31)
1. Bấm Kiểm tra; UI báo có thể phát sinh chi phí nhỏ trên key; frontend gọi `POST /api/v1/me/ai-connections/{id}:test`.
2. Kiểm chủ sở hữu và kết nối `ACTIVE`; giải mã key trong bộ nhớ.
3. Gửi yêu cầu tổng hợp cố định, tối đa 5 token ra, timeout 20 giây (BR-U06-04).
4. Lưu kết quả (`OK` hoặc lỗi đã làm sạch: key sai, hết hạn mức phía provider, model không hỗ trợ, không kết nối được) và thời điểm; có usage thì ghi bản ghi loại `CONNECTION_TEST`.
5. Ghi audit `AI_CONNECTION_TESTED`; trả kết quả.

### F3 - Thu hồi API cá nhân (UC 31)
1. Bấm Thu hồi, xác nhận; frontend gọi `DELETE /api/v1/me/ai-connections/{id}`.
2. Kiểm chủ sở hữu; xóa bản mã, chuyển `REVOKED`; ghi audit `AI_CONNECTION_CHANGED`.
3. Worker xét các key ACTIVE kế tiếp theo ConnectionOrder khi key đang dùng không còn hợp lệ; settlement/fallback giữ accounting và quyền actor. Task đã gửi tuân theo xử lý kết quả hiện hành, không hủy lời gọi provider đã phát đi (BR-U06-05).

## 3. MCP (Student, Teacher, Subject Manager; Admin bị từ chối)

### F4 - Tạo credential MCP (UC 32)
1. Mở tab MCP Agent; frontend gọi `GET /api/v1/me/mcp-credentials`.
2. Bấm Tạo, nhập nhãn (tên agent), chọn quyền `READ_ONLY` hoặc `READ_WRITE` và hạn 7, 30 hoặc 90 ngày; frontend gọi `POST /api/v1/me/mcp-credentials`.
3. Kiểm role Student, Teacher hoặc Subject Manager đang `ACTIVE`; Admin bị từ chối; chưa có quá 5 credential còn hiệu lực (BR-U06-30).
4. Sinh token ngẫu nhiên 256 bit; lưu bản băm, 4 ký tự cuối và hạn (BR-U06-31).
5. Ghi audit `MCP_CREDENTIAL_CREATED`; trả token một lần khi tạo, kèm địa chỉ `/mcp` và hướng dẫn cho từng ứng dụng agent đã kiểm chứng (BR-U06-50). Không có thao tác xem lại token.

### F5 - Thu hồi credential MCP (UC 32)
1. Bấm Thu hồi, xác nhận; frontend gọi `DELETE /api/v1/me/mcp-credentials/{id}`.
2. Kiểm chủ sở hữu; ghi `revokedAt`; ghi audit `MCP_REVOKED`.
3. Lời gọi tool tiếp theo dùng token này bị từ chối.

### F6 - Agent gọi tool MCP (UC 32)
1. Agent gửi `POST /mcp` (JSON-RPC `initialize`, `tools/list`, `tools/call`) kèm `Authorization: Bearer`.
2. Băm token, tìm credential; không có, đã thu hồi hoặc hết hạn thì trả `401`.
3. Dựng actor từ tài khoản của credential (BR-U06-33).
4. `tools/list`: trả các tool đăng ký qua `IMcpToolProvider` mà role của actor được dùng; credential `READ_ONLY` chỉ thấy tool đọc.
5. `tools/call`: kiểm giới hạn 60 lời gọi mỗi phút; tìm tool; tool ghi cần `READ_WRITE`; kiểm tham số theo schema, không quá 64 KB.
6. Gọi `IMcpToolProvider.call` của unit sở hữu; unit này gọi `IAuthorization.authorize` với actor (U01 kiểm `ACTIVE`, role, phạm vi lớp hoặc môn) và kiểm `expectedVersion` khi ghi.
7. Cắt kết quả không quá 256 KB; ghi usage nguồn `MCP` (tên tool, kết quả; token `UNAVAILABLE` hoặc `EXTERNALLY_REPORTED`); cập nhật `lastUsedAt`; ghi audit `MCP_TOOL_CALLED`.
8. Bị từ chối thì trả lỗi JSON-RPC không lộ dữ liệu và ghi audit `ACCESS_DENIED`.

## 4. Lịch sử sử dụng

### F7 - Xem lịch sử sử dụng (UC 33)
1. Từ AI Connection mở AI Usage History; frontend gọi `GET /api/v1/me/ai-usage` kèm khoảng thời gian, nguồn, trang (tối đa 100 dòng).
2. Chỉ trả bản ghi của người gọi.
3. Mỗi dòng: thời điểm, nguồn, provider và model, loại task hoặc tên tool, trạng thái, token vào và ra kèm nhãn số liệu; không có số thì hiện "Không có số liệu", không hiện 0 (BR-U06-40).
4. Teacher, Subject Manager có thẻ quota chung còn lại hôm nay (`GET /api/v1/ai/sources`).

## 5. Admin (qua Settings của U03)

### F8 - Cấu hình API chung (UC 14, 15)
1. Admin GET `/api/v1/admin/ai/connections` lấy danh sách masked. Nhiều key/provider.
2. Thêm: POST `/api/v1/admin/ai/connections` với provider/apiKey/model; sửa PUT `/api/v1/admin/ai/connections/{id}` theo SaveCommand/version.
3. Test draft chưa lưu: POST `/api/v1/admin/ai/connections:test`; test key đã lưu: POST `/api/v1/admin/ai/connections/{id}:test`, synthetic payload, usage SHARED.
4. Bật/tắt PUT `/api/v1/admin/ai/connections/{id}/status` với enabled/version; revoke DELETE `/api/v1/admin/ai/connections/{id}`.
5. Không có endpoint đọc lại key (bỏ GET `.../{id}/key` của Admin và cá nhân ngày 2026-11-11, đóng D15). Sửa khóa chỉ nhập khóa mới; để trống là giữ khóa cũ.
6. Provider selection ưu tiên ACTIVE, created_at rồi id; task dùng trạng thái/quota hiện hành.

### F9 - Cấu hình quota (UC 14, 15)
1. Bấm phần "Quota AI giảng viên" mở `TeacherQuotaPanel`; panel gọi `GET /api/v1/admin/ai/quota-policy` và `GET /api/v1/admin/ai/teacher-quotas?q=`.
2. Đặt mức mặc định mỗi ngày và trần ngày toàn hệ thống: `PUT /api/v1/admin/ai/quota-policy` kèm `version`; số nguyên không âm.
3. Đặt mức riêng: tìm giảng viên qua `IAccountLookup.findAccounts` (role `TEACHER`, `SUBJECT_MANAGER`), gọi `PUT /api/v1/admin/ai/teacher-quotas/{accountId}` chỉ với `dayTokens` (không có version/CAS trong DTO hiện tại); bỏ mức riêng: `DELETE` để về mặc định.
4. Kiểm Admin; người được đặt phải là Teacher hoặc Subject Manager. Global quota-policy có version/CAS; teacher override hiện không có version/CAS, không hứa 409 cho stale override.
5. Ghi audit `QUOTA_CHANGED` (trước, sau); mức mới áp cho lần giữ chỗ tiếp theo, không thu hồi phần đã dùng.

### F10 - Tổng hợp usage API chung (UC 33, Admin)
1. Trong `TeacherQuotaPanel`, tab Usage gọi `GET /api/v1/admin/ai/usage-summary` kèm khoảng thời gian.
2. Trả tổng theo giảng viên (đã dùng hôm nay, mức áp dụng), theo ngày, theo provider và model; chỉ nguồn `SHARED`, không nội dung, không key (BR-U06-41).

## 6. Task AI cho unit khác

### F11 - Chọn nguồn và gửi task AI
1. Ở màn của unit gọi, caller có thể mở `AiSourcePicker` để chọn nguồn rõ hoặc gửi automatic mode không kèm source. Picker đọc `GET /api/v1/ai/sources`, hiển thị nguồn available và lý do không dùng được.
2. Picker tự gửi preferred source nếu đang available; nếu không thì cho người dùng chọn. Với automatic mode, backend chọn shared nếu có quyền/đủ quota ước tính, rồi personal ACTIVE theo ConnectionOrder. Thông tin chi phí/quota phụ thuộc màn gọi, không được suy ra mọi màn đều mở picker (BR-U06-10, 27).
3. Frontend gọi API của unit gọi; unit này kiểm quyền trên đích, dựng prompt tối thiểu, gọi `IAiTask.submit` kèm `requestRef` (BR-U06-20).
4. U06 kiểm `requestRef`: trùng dấu vân tay thì trả task cũ, khác thì `409` (BR-U06-21).
5. Kiểm nguồn: `SHARED` chỉ Teacher, Subject Manager `ACTIVE` và kết nối chung `ACTIVE`; `PERSONAL` đúng chủ và `ACTIVE`; người gọi có ít hơn 3 task đơn lẻ đang chờ hoặc chạy. Mục của lô gửi bằng `IAiTask.submitBatchItem`, đếm riêng, tối đa 200 (BR-U06-11, 17).
6. `SHARED`: giữ chỗ quota (BR-U06-13); không đủ thì từ chối, báo thời điểm có cửa sổ mới.
7. Tạo task `QUEUED`, lưu prompt; sau commit gửi job `AI_TASK` qua `IJob` với `idempotencyKey` là `taskId`.
8. Trả `taskId`; `AiTaskStatus` hỏi `GET /api/v1/ai/tasks/{id}` mỗi 2 giây tới khi task kết thúc. Người gửi có thể hủy khi còn `QUEUED` (BR-U06-26).

### F12 - Worker chạy task
1. Worker nhận `AI_TASK` trên queue `jobs.ai`; khóa dòng task.
   - Mục của lô chỉ chạy khi còn một trong 2 chỗ dành cho lô; hết chỗ thì bỏ message, task vẫn `QUEUED`. Xong một mục thì worker gọi mục lô chờ lâu nhất mà nó chưa gọi; mục đang chờ thử lại không bị gọi trùng.
   - API chung của provider hết chỗ: task chờ trong worker, vẫn `QUEUED` và còn hủy được; chờ quá một cửa sổ gọi thì mới tính là một lần thử lại (BR-U06-17).
2. Task `READY` chưa chuyển cho handler: chỉ chạy lại bước 8. Task `RUNNING` (đã có mốc gửi, chưa có kết quả): chuyển `UNKNOWN`, tính giữ chỗ là đã dùng, không gọi provider. Trạng thái khác `QUEUED`: bỏ qua (BR-U06-22).
3. Kết nối không còn `ACTIVE`: `FAILED`, giải phóng giữ chỗ.
4. Ghi mốc gửi (`RUNNING`, `dispatchedAt`), commit.
5. Giải mã key, gọi adapter của provider (timeout 120 giây) với prompt, JSON schema, `maxOutputTokens`.
6. Provider trả phản hồi: lưu kết quả và usage `PROVIDER_MEASURED`; quyết toán quota bằng token thật; đúng schema thì `READY`, sai thì `FAILED` (BR-U06-14, 23).
7. Provider từ chối không tính token: `FAILED` với lỗi đã làm sạch, giải phóng giữ chỗ. Hết giờ hoặc mất kết nối sau khi gửi: `UNKNOWN`, tính giữ chỗ là đã dùng với nhãn `ESTIMATED`.
8. `READY`: gọi `IAiTaskResultHandler.onReady` của unit gọi trong transaction riêng; handler kiểm quyền và `inputVersion` rồi áp dụng (bản nháp, phản hồi, đề xuất) hoặc trả `STALE`; U06 ghi kết quả áp dụng. `FAILED`, `UNKNOWN`: gọi `onFailed`.
9. Xóa prompt và kết quả khỏi task; giữ thông tin task và usage (BR-U06-24).

### F13 - Dọn task quá hạn
1. `IPendingSweeper`: task `QUEUED` quá 5 phút được U03 gửi lại message. Với lô chỉ gửi lại tối đa 2 mục cũ nhất và chỉ khi còn chỗ chạy, để nối lại khi chuỗi gọi bị đứt.
2. `IScheduledScanner` chạy mỗi phút: task `QUEUED` quá 30 phút (mục của lô: 12 giờ) chuyển `CANCELLED`, giải phóng giữ chỗ (chưa gửi provider).
3. Task `RUNNING` quá 10 phút chuyển `UNKNOWN`, tính giữ chỗ là đã dùng.

### F14 - Tóm tắt cho Setting List (UC 14)
1. U03 gọi `summary()` của `AiConnectionsSection` và `TeacherQuotaSection` (timeout 1 giây).
2. Trả bản tóm tắt đã che: trạng thái và model từng provider của API chung; mức mặc định, trần ngày, số giảng viên có mức riêng, hoặc "Chưa cấu hình".

## AI/MCP current flow — 2026-10-30

MCP credential dành ACTIVE Student/Teacher/Subject Manager; Admin bị từ chối. Nhiều institutional keys/provider; repository chọn ACTIVE tạo sớm nhất. Token MCP chỉ hiện một lần lúc tạo, server chỉ lưu `token_hash`/`token_hint` (D05 đóng 2026-11-23, bỏ xem lại token); API key chung và cá nhân chỉ ghi, danh sách chỉ hiện phần nhận diện đã che (D15). Staff write tools có proposal/retry/confirmation theo source, không tự finalize/publish.

Credential HTTP: GET/POST `/api/v1/me/mcp-credentials`, PATCH/DELETE `/{id}`. Popup chỉnh label và hạ quyền, không đổi token/hạn; không nâng READ_ONLY lên READ_WRITE. Negative cases: wrong owner, Admin, expired/revoked, nâng quyền và account/role đổi.

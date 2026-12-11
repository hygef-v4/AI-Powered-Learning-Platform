# U06 AI Connections — domain-entities

## Ảnh trong prompt — 2026-11-11

Thiết kế, chưa có mã. Quy tắc BR-U06-54…60.

| Đối tượng | Thay đổi |
|---|---|
| `AiPrompt` | `(system, user, images)`; constructor `(system, user)` đặt `images = []`. |
| `AiImageRef` (mới, contract) | `source`, `ref`, `mediaType`. |
| `AiImage` (mới, contract) | `mediaType`, `bytes`. |
| `IAiImageSource` (mới, contract) | `source()`, `load(ref)`. Đăng ký theo `source` như `AiTaskResultHandlerRegistry`. |
| `IProviderGateway.Request` | Thêm `images: List<AiImage>` (constructor cũ giữ, mặc định rỗng); `toString` chỉ ghi số ảnh. |
| `AiProperties.Provider` | Thêm `visionModels` (rỗng thì bằng `models`). |
| `ai_tasks.input_payload` | JSON thêm `images` (tham chiếu). Không đổi cột. |

**AS-BUILT sync 2026-10-30:** [as-built-baseline.md](../code/as-built-baseline.md); source-observed, không phải fresh test/runtime acceptance.


> Current source baseline 2026-10-30, staging@794a4053; ownership theo unit-of-work hiện hành. Có implementation source; chưa chạy lại runtime acceptance trong đợt sync. Ước lượng và kết quả có ngày cũ giữ theo phạm vi lịch sử.

**Primary UC:** 31, 32, 33; hỗ trợ 14, 15. **Primary stories:** US-AIC-001, US-AIC-002, US-AIC-003, US-AIC-004, US-AIG-001, US-AIG-002, US-AIG-003. **Requirements:** FR-012, FR-021, FR-033, FR-034, FR-035, FR-036, FR-037.

Nguồn: [Inception catalog](../../../inception/requirements/use-cases.md), [stories](../../../inception/user-stories/stories.md), [requirements](../../../inception/requirements/requirements.md).

Thiết kế độc lập công nghệ.

## 1. Tổng quan

| Entity | Loại | Lưu ở |
|---|---|---|
| `AiConnection` | Aggregate root | `ai_connections` |
| `AiTask` | Aggregate root | `ai_tasks` |
| `AiUsageRecord` | Bản ghi chỉ thêm | `ai_usage_records` |
| `AiQuotaPolicy` | Một dòng cấu hình | `ai_quota_policy` |
| `AiTeacherQuota` | Mức riêng theo giảng viên | `ai_teacher_quotas` |
| `AiQuotaWindow` | Bộ đếm theo cửa sổ | `ai_quota_windows` |
| `McpCredential` | Aggregate root | `mcp_credentials` |

U06 không sở hữu: tài khoản và role (U01), cài đặt khóa–giá trị và việc nền (U03), bài, bài làm, điểm, câu hỏi (U07–U10, U12), học liệu (U13), audit (U02).

## 2. `AiConnection`

| Thuộc tính | Kiểu | Ràng buộc |
|---|---|---|
| `id` | UUID | Khóa |
| `scope` | enum | `INSTITUTIONAL`, `PERSONAL` |
| `ownerId` | UUID | FK `accounts`; rỗng với `INSTITUTIONAL` |
| `provider` | enum | `GEMINI`, `OPENAI`, `CLAUDE` |
| `model` | chuỗi ≤ 100 | Thuộc danh sách cho phép của provider |
| `keyCiphertext`, `keyIv`, `keyVersion` | bytes, bytes, số | Không bao giờ trả qua API |
| `keyHint` | chuỗi 4 | 4 ký tự cuối |
| `status` | enum | `ACTIVE`, `DISABLED` (cả `INSTITUTIONAL` và `PERSONAL`), `REVOKED` |
| `lastTestAt`, `lastTestResult` | thời gian, chuỗi | Kết quả đã làm sạch |
| `createdAt`, `updatedAt`, `version` | | Khóa lạc quan |

PERSONAL và INSTITUTIONAL đều cho nhiều kết nối/provider; PERSONAL giới hạn theo owner. Migration `V20261105_1300` bỏ unique index PERSONAL, thay bằng index owner/provider/created_at; `V20261105_1200` hỗ trợ công tắc key cá nhân. Chỉ ACTIVE được chọn.

```mermaid
stateDiagram-v2
    [*] --> ACTIVE: Lưu key và model
    ACTIVE --> DISABLED: Owner/Admin tắt key
    DISABLED --> ACTIVE: Owner/Admin bật lại
    ACTIVE --> REVOKED: Thu hồi, xóa bản mã
    DISABLED --> REVOKED: Thu hồi, xóa bản mã
```

**Text alternative**: Kết nối tạo ra ở `ACTIVE`. Chỉ API chung có `DISABLED`, là công tắc tắt mà vẫn giữ key. Thu hồi từ `ACTIVE` hoặc `DISABLED` xóa bản mã và kết thúc kết nối; thêm lại tạo kết nối mới.

## 3. `AiTask`

| Thuộc tính | Kiểu | Ràng buộc |
|---|---|---|
| `id` | UUID | Khóa |
| `requestRef` | chuỗi ≤ 100 | Duy nhất |
| `fingerprint` | chuỗi | Băm của người gọi, loại task, đích, `inputVersion`, nguồn |
| `actorId` | UUID | Người yêu cầu |
| `source` | enum | `SHARED`, `PERSONAL` |
| `connectionId`, `provider`, `model` | | Chốt lúc tạo |
| `taskType` | chuỗi ≤ 50 | Do unit gọi đặt, phải có handler |
| `targetRef`, `inputVersion` | chuỗi, số | Đích của unit gọi |
| `state` | enum | `QUEUED`, `RUNNING`, `READY`, `FAILED`, `UNKNOWN`, `CANCELLED` |
| `inputPayload`, `outputSchema`, `resultPayload` | JSON | Xóa khi task kết thúc và đã chuyển cho handler |
| `maxOutputTokens` | số | Không quá trần model |
| `reservedTokens`, `quotaDay` | số, ngày | Chỉ với `SHARED` |
| `batch` | boolean | Mặc định `false`; `true` là mục của lô chấm AI hàng loạt (BR-U06-17) |
| `dispatchedAt`, `providerRequestId` | | Mốc gửi |
| `applyResult` | enum | `APPLIED`, `STALE`, `REJECTED` |
| `safeError` | chuỗi ≤ 500 | Không chứa key hay prompt |
| `createdAt`, `finishedAt`, `version` | | |

```mermaid
stateDiagram-v2
    [*] --> QUEUED: Unit gọi gửi task
    QUEUED --> RUNNING: Worker ghi mốc gửi
    QUEUED --> CANCELLED: Người gửi hủy hoặc chờ quá 30 phút (mục của lô là 12 giờ)
    QUEUED --> FAILED: Kết nối không còn ACTIVE
    RUNNING --> READY: Kết quả đúng schema
    RUNNING --> FAILED: Provider từ chối hoặc sai schema
    RUNNING --> UNKNOWN: Hết giờ, mất kết nối hoặc message đến lại sau cửa sổ gọi
```

**Text alternative**: Task tạo ra ở `QUEUED` sau khi đã giữ chỗ quota nếu dùng API chung. Worker ghi mốc gửi rồi mới gọi provider (`RUNNING`). Kết quả đúng schema thì `READY`; provider từ chối hoặc kết quả sai schema thì `FAILED`; không biết kết quả thì `UNKNOWN` và không gọi lại. Task chưa gửi có thể bị hủy, quá hạn hoặc thất bại vì kết nối đã tắt.

## 4. Usage và quota

| Entity | Thuộc tính chính |
|---|---|
| `AiUsageRecord` | `accountId`, `source` (`SHARED`, `PERSONAL`, `MCP`), `taskId` hoặc `mcpCredentialId`, `provider`, `model`, `taskType` hoặc `toolName`, `outcome`, `inputTokens`, `outputTokens`, `cachedTokens`, `reasoningTokens` (có thể rỗng), `provenance` (`PROVIDER_MEASURED`, `ESTIMATED`, `EXTERNALLY_REPORTED`, `UNAVAILABLE`), `createdAt` |
| `AiQuotaPolicy` | `defaultDayTokens`, `globalDayTokens` (rỗng là chưa cấu hình), `version`, `updatedBy`, `updatedAt` |
| `AiTeacherQuota` | `accountId` (khóa), `dayTokens`, `version`, `updatedBy`, `updatedAt` |
| `AiQuotaWindow` | `scopeKey` (`accountId` hoặc `GLOBAL`), `day`; `reservedTokens`, `usedTokens`; khóa `(scopeKey, day)` |

## 5. `McpCredential`

| Thuộc tính | Kiểu | Ràng buộc |
|---|---|---|
| `id` | UUID | Khóa |
| `accountId` | UUID | FK `accounts`; role Student, Teacher, Subject Manager |
| `label` | chuỗi ≤ 60 | Tên agent do người dùng đặt |
| `access` | enum | `READ_ONLY`, `READ_WRITE` |
| `tokenHash` | chuỗi | SHA-256, duy nhất |
| `tokenHint` | chuỗi 4 | 4 ký tự cuối |
| `expiresAt`, `revokedAt`, `lastUsedAt`, `createdAt` | thời gian | Hạn tối đa 90 ngày |

## 6. Contract

### Interface U06 cung cấp

| Interface | Phương thức | Dùng bởi | Dùng để |
|---|---|---|---|
| `IAiTask` | `submit(AiTaskRequest)` → `AiTaskView`, `get(taskId)`, `cancel(actor, taskId)` | U07, U08, U09, U10 | Gửi task AI theo nguồn người dùng chọn, giữ chỗ quota, chạy nền, trả trạng thái |
| `ISettingsSectionProvider` (contract của U03, U06 cài: `AiConnectionsSection`, `TeacherQuotaSection`) | `sectionKey()`, `title()`, `summary()` | U03 | Hiện phần API AI của trường và quota giảng viên trên Setting List |
| `IJobHandler` (`AI_TASK`), `IPendingSweeper`, `IScheduledScanner` (contract của U03, U06 cài) | theo U03 | U03 | Chạy task trong worker, gửi lại message bị mất, dọn task quá hạn |
| `AccountMenuEntry` (contract của U01, U06 cài) | - | U01 | Nút Kết nối AI trên thanh trên cùng cho Student, Teacher, Subject Manager |
| Component `AiSourcePicker`, `AiTaskStatus` | - | Frontend U07, U08, U09, U10 | Popup chọn nguồn AI có quota và ước tính; theo dõi trạng thái task |
| Panel `AiConnectionsPanel`, `TeacherQuotaPanel` (đăng ký vào `settingsSectionRegistry` của U03) | - | U03 | Sửa API chung, quota và xem tổng hợp usage trong Setting Detail |
| MCP server `/mcp` | `initialize`, `tools/list`, `tools/call` | Agent của người dùng | Cho agent đọc và ghi bản nháp đúng quyền |

`AiTaskRequest`: `actor`, `source` (`SHARED` hoặc `PERSONAL` kèm `provider`), `taskType`, `targetRef`, `inputVersion`, `requestRef`, `prompt` (system, user), `outputSchema`, `maxOutputTokens`. `AiTaskView`: `taskId`, `state`, `source`, `provider`, `model`, `applyResult`, `safeError`, usage tóm tắt.

### Contract U06 khai báo (unit khác cài)

| Contract | Phương thức | Unit cài | Dùng để |
|---|---|---|---|
| `IAiTaskResultHandler` | `taskType()`, `onReady(AiTaskResult)` → `APPLIED`, `STALE`, `REJECTED`; `onFailed(AiTaskFailure)` | U07 (soạn Assignment), U08 (phản hồi AI bài luyện tập, UC 41), U09 (đề xuất chấm, UC 43), U10 (soạn câu hỏi, Quiz) | Nhận kết quả task, kiểm quyền và phiên bản đích rồi áp dụng, để U06 không phụ thuộc ngược unit gọi |
| `IMcpToolProvider` | `tools()` → `McpToolDefinition` (tên, mô tả, schema tham số, loại `READ` hoặc `WRITE`, role được dùng); `call(actor, toolName, args)` → `McpToolResult` | U07, U08, U09, U10, U12, U13 | Đăng ký tool MCP trên dữ liệu của mình; tự kiểm quyền và `expectedVersion` |
| `IReferenceMaterial` | `listSelectable(actor, scopeRef)`, `extractText(actor, materialIds, maxChars)` | U13 | Cho người soạn chọn tài liệu tham khảo được phép và lấy chữ đưa vào prompt; U07, U10 gọi khi AI soạn bài, soạn câu. Chưa có U13 thì trả rỗng |

Tool giai đoạn đầu theo FR-035:

| Tool | Loại | Unit cài |
|---|---|---|
| `read_assignment_context` (đề, rubric) | READ | U07 |
| `save_assignment_draft` (`expectedVersion`) | WRITE | U07 |
| `read_own_work` | READ | U08 |
| `read_authorized_submission` (giảng viên được giao) | READ | U08 |
| `record_private_feedback` | WRITE | U08 |
| `read_authorized_group_submission` (giảng viên được giao) | READ | U12 |
| `record_grading_proposal` | WRITE | U09 |
| `read_quiz_context`, `save_quiz_draft` (`expectedVersion`) | READ, WRITE | U10 |
| `read_authorized_material` | READ | U13 |

### Interface U06 dùng

| Interface | Unit | Dùng để |
|---|---|---|
| `IAuthorization`, `IAccountLookup` | U01 | Kiểm quyền, kể cả actor từ MCP; tìm giảng viên khi đặt quota |
| `IAudit` | U02 | Audit |
| `IJob` | U03 | Gửi job `AI_TASK` |

## 7. API

| API | UC |
|---|---|
| `GET /api/v1/ai/providers` | 14, 31 |
| `GET/POST /api/v1/me/ai-connections`, `POST ...:test`, `PUT/DELETE .../{id}`, `GET .../{id}/key`, `POST .../{id}:test`, `PUT .../{id}/status` | 31; owner scope |
| `GET /api/v1/me/mcp-credentials`, `POST /api/v1/me/mcp-credentials`, `DELETE /api/v1/me/mcp-credentials/{id}` | 32 |
| `POST /mcp` | 32 |
| `GET /api/v1/me/ai-usage` | 33 |
| `GET /api/v1/ai/sources`, `GET /api/v1/ai/tasks/{id}`, `POST /api/v1/ai/tasks/{id}:cancel` | UC của U07–U10; 33 |
| `GET/POST /api/v1/admin/ai/connections`, `POST ...:test`, `PUT/DELETE .../{id}`, `GET .../{id}/key`, `POST .../{id}:test`, `PUT .../{id}/status` | 14, 15; key chung theo ID |
| `GET`, `PUT /api/v1/admin/ai/quota-policy`; `GET /api/v1/admin/ai/teacher-quotas`, `PUT`, `DELETE /api/v1/admin/ai/teacher-quotas/{accountId}` | 14, 15 |
| `GET /api/v1/admin/ai/usage-summary` | 33 |

## Credential/key schema delta — 2026-10-30

McpCredential: chỉ tokenHash/hint dùng để xác thực. Migration 27/10 từng thêm `token_ciphertext`, `token_iv`, `token_key_version` để xem lại token; migration `V20261123_1200` xóa ba cột này cùng tính năng xem lại. INSTITUTIONAL unique/provider đã bỏ, PERSONAL owner/provider giữ unique. Key kết nối AI không còn reveal (D15 đóng 2026-11-11), bản mã gắn AAD theo kết nối; list DTO vẫn masked.

Source: [McpCredentialService.java](../../../../backend/src/main/java/edu/aiplatform/ai/service/McpCredentialService.java); [AiConnectionService.java](../../../../backend/src/main/java/edu/aiplatform/ai/service/AiConnectionService.java).

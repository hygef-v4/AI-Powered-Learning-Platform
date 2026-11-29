# Ôn bảo vệ: code U04, U13, U14

Tài liệu tự ôn cho Người 4 (Vũ Hải Nam), viết từ source hiện tại trên `main` (commit `ab570e6b`, 29/11/2026). Mỗi mục: nghiệp vụ, luồng code, chỗ dễ bị hỏi. Đường dẫn bấm được để mở file.

Thứ tự đọc khuyến nghị: mục 0 (pattern chung) → U04 → U13 → U14 → mục 4 (câu hỏi) → mục 5 (giới hạn nên chủ động nói).

---

## 0. Pattern chung cả 3 unit (nắm cái này là trả lời được 50% câu hỏi)

### 0.1 Cấu trúc backend (Spring Boot, Java)

| Tầng | Vai trò | Ví dụ U04 |
|---|---|---|
| `controller` | Nhận HTTP, lấy `Actor` từ `@AuthenticationPrincipal`, parse request, gọi service | [SubjectAdminController](../../backend/src/main/java/edu/aiplatform/subjects/controller/SubjectAdminController.java) |
| `service` | Use case: kiểm quyền, transaction, gọi unit khác qua contract, audit | [SubjectCommandService](../../backend/src/main/java/edu/aiplatform/subjects/service/SubjectCommandService.java) |
| `model` | Record/class bất biến + luật nghiệp vụ (validate tên, độ dài, chuyển trạng thái) | [Subject](../../backend/src/main/java/edu/aiplatform/subjects/model/Subject.java) |
| `repository` | SQL thuần bằng `JdbcClient` (đã bỏ JPA ngày 18/11), map row → model | [SubjectRepositoryAdapter](../../backend/src/main/java/edu/aiplatform/subjects/repository/SubjectRepositoryAdapter.java) |
| `contract` | Interface công khai cho unit khác gọi (không gọi thẳng repository của unit khác) | [ISubjectQuery](../../backend/src/main/java/edu/aiplatform/subjects/contract/ISubjectQuery.java), [ISubjectClasses](../../backend/src/main/java/edu/aiplatform/subjects/contract/ISubjectClasses.java) |

Đây là kiến trúc **modular monolith**: một ứng dụng, chia module theo unit; module nói chuyện với nhau qua interface trong `contract` hoặc qua sự kiện RabbitMQ.

### 0.2 Bảo mật và phân quyền

- **Actor không bao giờ lấy từ body/query.** `Actor` (accountId, role) do U01 đặt vào SecurityContext sau khi xác thực cookie phiên HttpOnly.
- **Kiểm quyền hai lớp**: (1) kiểm role trong unit, (2) gọi `IAuthorization.authorize(actor, action, resource)` của U01 với `Actions.*` và `ResourceRef` (subject/courseClass/account). Lỗi gọi U01 → **từ chối** (503), không cho qua.
- **Phạm vi (scope)**: Chủ nhiệm môn = `subjects.manager_id`; giảng viên = `classRef.teacherId()`; sinh viên = ghi danh ACTIVE trong lớp OPEN (`IClassAccess.isActiveStudent`).
- **403 hay 404**: U04 trả `403 SUBJECT_FORBIDDEN` + ghi audit `ACCESS_DENIED` (API chỉ dành Admin). U13/U14 trả **404** (`MATERIAL_NOT_FOUND`, `ANNOUNCEMENT_NOT_FOUND`) khi không có quyền, để không lộ tài nguyên có tồn tại hay không.
- **Frontend**: [shared/api/client.ts](../../frontend/src/shared/api/client.ts) gọi cùng origin, gửi cookie, request ghi kèm header CSRF đọc từ cookie `XSRF-TOKEN`, gặp 401 thì refresh phiên một lần rồi gửi lại. Menu ẩn theo role chỉ là giao diện; quyền thật luôn do backend kiểm.

### 0.3 Đồng thời (concurrency) — câu hỏi hội đồng hay hỏi nhất

| Kỹ thuật | Dùng ở đâu | Ý nghĩa |
|---|---|---|
| **Optimistic lock (version / CAS)** | Mọi thao tác sửa ở 3 unit | Client gửi `version` đang thấy; SQL `UPDATE ... WHERE id = :id AND version = :expected`; 0 dòng bị sửa → `409 *_VERSION_CONFLICT` / `ANNOUNCEMENT_STALE`. FE hiện "dữ liệu đã đổi, tải lại". |
| **Pessimistic lock** `SELECT ... FOR NO KEY UPDATE` | U04 lưu trữ môn, đổi Chủ nhiệm, U05 tạo lớp; U14 khóa dòng email | Bắt các transaction ghi cùng một môn chạy lần lượt. `NO KEY UPDATE` (không phải `FOR UPDATE`) để không chặn insert bảng con có FK tới `subjects`. |
| **Advisory lock** `pg_advisory_xact_lock` | U13 tạo module (tránh trùng `order_no`), U14 ngân sách email trong ngày (khóa `14002000`) | Khóa logic không gắn với dòng nào, tự nhả khi transaction kết thúc. |
| **Thứ tự khóa cố định** | Reorder học liệu/module sắp theo UUID; U04 khóa tài khoản trước môn; U14 khóa ngân sách trước dòng email | Tránh deadlock. |
| **Idempotency bằng unique key** | `notifications UNIQUE(source_event_id, recipient_id, type)`, `deadline_reminders PK(assignment, class, closes_at)` + `ON CONFLICT DO NOTHING` | Sự kiện/scanner chạy lại không tạo trùng. |

### 0.4 Không xóa cứng

Môn: lưu trữ/mở lại. Học liệu: lưu trữ/khôi phục. Thông báo lớp: soft delete (`status = DELETED`). Migration `REVOKE DELETE` khỏi role `app`; chỉ bảng `notifications` được DELETE (dọn sau 180 ngày) và bảng module/quiz-link của U13.

### 0.5 Frontend (Next.js App Router, React, TypeScript)

Mỗi unit là một **feature folder** `frontend/src/features/<tên>/`: `api/` (gọi REST), `model/` (type, validate, nhãn), `hooks/`, `components/`, `pages/`, `register.ts`. Route mỏng ở `frontend/src/app/...` chỉ render page component.

`register.ts` là **slot/plugin**: feature tự đăng ký menu, tab, widget vào slot của feature khác (ví dụ U14 đăng ký chuông vào `headerWidgets`, U13 đăng ký tab Học liệu vào `teacherClassTabs`). Nhờ vậy các unit không import chéo trang của nhau.

Các hook đọc dữ liệu đều chống **race condition**: gắn `key`/`AbortController`, response cũ về muộn bị bỏ ([useSubjectRead](../../frontend/src/features/subjects/hooks/useSubjectRead.ts), [useMaterialResource](../../frontend/src/features/materials/hooks/useMaterialResource.ts)).

---

## 1. U04 Subject Administration (Quản trị môn học)

### 1.1 Nghiệp vụ

Chỉ **Admin**: xem danh sách môn (UC16), thêm môn (UC17), xem chi tiết (UC18), sửa thông tin / đổi Chủ nhiệm môn / lưu trữ – mở lại (UC19). Không xóa môn. Luật trong [business-rules.md](../construction/u04-subject-administration/functional-design/business-rules.md).

### 1.2 Bảng `subjects`

[V20260925_1000__create_subjects.sql](../../backend/src/main/resources/db/migration/subjects/V20260925_1000__create_subjects.sql): `code` unique `^[A-Z0-9-]{1,20}$`, `name` ≤ 200, `description` ≤ 2000, `status ACTIVE|ARCHIVED`, `manager_id` FK `accounts`, `version` bắt đầu 0.

**Chi tiết hay bị hỏi**: DB lưu `version` từ 0 nhưng API trả **public version = DB + 1** (môn mới có version 1). Chuyển đổi nằm ở `mapSubject` và `updateSubject` trong repository.

### 1.3 API

| Method | Đường dẫn | Service |
|---|---|---|
| GET | `/api/v1/admin/subjects?q=&status=&page=&size=` | `SubjectAdminService.listSubjects` |
| POST | `/api/v1/admin/subjects` | `SubjectCommandService.createSubject` |
| GET | `/api/v1/admin/subjects/{id}` | `SubjectAdminService.loadSubject` |
| GET | `/api/v1/admin/subjects/{id}/classes` | `SubjectAdminService.listSubjectClasses` |
| PATCH | `/api/v1/admin/subjects/{id}` (name, description, version) | `updateInformation` |
| PUT | `/api/v1/admin/subjects/{id}/manager` (managerId hoặc null, version) | `changeManager` |
| PUT | `/api/v1/admin/subjects/{id}/status` (ACTIVE/ARCHIVED, version) | `SubjectStatusService.changeStatus` |

### 1.4 Luồng từng thao tác

**Kiểm quyền chung** — [SubjectAdminAccess.requireAccess](../../backend/src/main/java/edu/aiplatform/subjects/service/SubjectAdminAccess.java): không đăng nhập → 401; role ≠ ADMIN → 403; gọi `IAuthorization` lỗi → 503; mọi lần từ chối đều ghi audit `ACCESS_DENIED`. Audit từ chối chạy `Propagation.NOT_SUPPORTED` (ngoài transaction chính) để bản ghi vẫn còn khi request rollback.

**Parse request nghiêm** — [SubjectRequests](../../backend/src/main/java/edu/aiplatform/subjects/controller/SubjectRequests.java) đọc `JsonNode` thủ công: trường lạ → 400, sai kiểu (số thay chuỗi) → 400, UUID phải đúng dạng chuẩn, `version` là số nguyên ≥ 1. Lý do: không đổi cấu hình Jackson toàn dự án mà vẫn chặn mass-assignment (ví dụ client gửi thêm `status`).

**Thêm môn** (`createSubject`, `@Transactional`):
1. Kiểm quyền → tạo `Subject.createSubject` (validate code qua [SubjectCode](../../backend/src/main/java/edu/aiplatform/subjects/model/SubjectCode.java): trim + upper-case + regex; name/description).
2. `hasSubjectWithCode` → trùng thì 409 `SUBJECT_CODE_DUPLICATE`.
3. Có managerId → `lockContact` (U01 khóa dòng tài khoản tới hết transaction) và kiểm role `SUBJECT_MANAGER` + `ACTIVE`.
4. Insert; nếu 2 request cùng mã chạy song song, bước 2 cùng qua nhưng DB unique bắt → nhận diện đúng SQLState `23505` + constraint `uk_subjects_code` → vẫn trả 409 đẹp.
5. Ghi audit `SUBJECT_<mã>_CREATED`.

**Sửa thông tin**: kiểm version → `before.updateInformation(...)`; nếu không có gì đổi thì trả nguyên (vẫn kiểm version trước, để request cũ không "thành công" nhờ trùng giá trị) → `updateSubject` CAS.

**Đổi Chủ nhiệm**: kiểm version sớm → môn ARCHIVED không gán được → khóa tài khoản manager **trước** khóa dòng môn (cùng thứ tự với U01 khi vô hiệu hóa tài khoản → tránh deadlock) → `findByIdForUpdate` → kiểm lại version/trạng thái → kiểm manager hợp lệ → CAS. `managerId = null` là gỡ Chủ nhiệm.

**Lưu trữ / mở lại** — [SubjectStatusService](../../backend/src/main/java/edu/aiplatform/subjects/service/SubjectStatusService.java), `READ_COMMITTED`, timeout 1 giây:
1. Khóa dòng môn với ngân sách thời gian ([SubjectLifecycleBudget](../../backend/src/main/java/edu/aiplatform/subjects/service/SubjectLifecycleBudget.java)); repository đặt `lock_timeout`/`statement_timeout` của PostgreSQL theo thời gian còn lại rồi trả lại giá trị cũ.
2. Lưu trữ: gọi U05 `ISubjectClasses.archiveClassesOfSubject` **trong cùng transaction** → mọi lớp DRAFT/OPEN thành ARCHIVED (giữ ghi danh). U05 lỗi/không có → 503 `SUBJECT_CLASSES_UNAVAILABLE`, rollback toàn bộ (BR-U04-04).
3. `Subject.archive` đồng thời **gỡ Chủ nhiệm** (BR-U04-11); mở lại không tự gán lại, các lớp vẫn ARCHIVED.
4. CAS + audit `SUBJECT_<mã>_ARCHIVED` / `_REOPENED`.

**Contract U04 cung cấp cho unit khác**:
- [SubjectMutationGuard.lockActive](../../backend/src/main/java/edu/aiplatform/subjects/service/SubjectMutationGuard.java): U05 gọi trước khi tạo/mở lớp; khóa cùng dòng môn nên không thể vừa lưu trữ môn vừa tạo lớp mới cho môn đó (`Propagation.MANDATORY`: bắt buộc nằm trong transaction của U05).
- [SubjectScopeService](../../backend/src/main/java/edu/aiplatform/subjects/service/SubjectScopeService.java) (cài `ISubjectScope` của U01): `isSubjectManager` đọc `manager_id` mỗi lần, **không cache** → đổi Chủ nhiệm có hiệu lực ngay request sau. `releaseManagerAssignments`: U01 vô hiệu hóa tài khoản thì gỡ người đó khỏi mọi môn (khóa theo thứ tự id).
- `ISubjectQuery` ([SubjectQueryService](../../backend/src/main/java/edu/aiplatform/subjects/service/SubjectQueryService.java)) cho U05, U07, U10, U13, U15 đọc môn và `isActive`.

**Đọc số lớp/danh sách lớp** — [SubjectClassesReader](../../backend/src/main/java/edu/aiplatform/subjects/service/SubjectClassesReader.java): gọi U05 trên thread pool riêng (4 thread, hàng đợi 16) với timeout 1 giây. Quá hạn/lỗi → trả `UNAVAILABLE`/không có số, **không giả là 0 lớp** (BR-U04-50). Đây là cách cô lập lỗi: U05 chậm không làm treo trang Admin.

**Lỗi → HTTP** — [SubjectExceptionHandler](../../backend/src/main/java/edu/aiplatform/subjects/controller/SubjectExceptionHandler.java) chỉ áp cho controller U04, trả `ProblemDetail` có `code`, kèm `fieldErrors` khi validate.

### 1.5 Frontend U04

| File | Vai trò |
|---|---|
| [api/index.ts](../../frontend/src/features/subjects/api/index.ts) | Gọi 7 API; **whitelist field** trước khi gửi (`{code, name, description, managerId}`) |
| [pages/SubjectListPage.tsx](../../frontend/src/features/subjects/pages/SubjectListPage.tsx) | Tìm kiếm debounce 300 ms, tab trạng thái, phân trang 20; giữ trang cũ mờ khi tải trang mới |
| [pages/SubjectDetailPage.tsx](../../frontend/src/features/subjects/pages/SubjectDetailPage.tsx) | Tab Thông tin / Lớp học (`?tab=`), thẻ Trạng thái, thẻ Chủ nhiệm; `key={subjectId}` để đổi môn là reset toàn bộ state |
| [hooks/useSubjectMutation.tsx](../../frontend/src/features/subjects/hooks/useSubjectMutation.tsx) | Chặn double-submit bằng `useRef`, map mã lỗi → thông điệp, 409 → nút "Tải lại dữ liệu" |
| [components/ManagerPicker.tsx](../../frontend/src/features/subjects/components/ManagerPicker.tsx) + [model/managerSearch.ts](../../frontend/src/features/subjects/model/managerSearch.ts) | Ô tìm Chủ nhiệm, gọi API tài khoản U01 lọc `role=SUBJECT_MANAGER&status=ACTIVE`; dropdown vẽ bằng portal |
| [model/validation.ts](../../frontend/src/features/subjects/model/validation.ts) | Validate giống backend (regex mã, 200/2000 ký tự) để báo sớm; backend vẫn kiểm lại |
| [register.ts](../../frontend/src/features/subjects/register.ts) | Mục menu "Môn học" chỉ cho ADMIN |

---

## 2. U13 Reference Materials (Học liệu)

### 2.1 Nghiệp vụ

- **Module** của môn (chương): Chủ nhiệm môn thêm, đổi tên, xóa, sắp xếp. Mọi học liệu bắt buộc thuộc một module của đúng môn đó. Quiz (U10) gắn vào module, mỗi Quiz tối đa một module.
- **Học liệu** có 2 phạm vi: `SUBJECT` (Chủ nhiệm môn quản lý, dùng chung mọi lớp) và `CLASS` (giảng viên lớp quản lý). 2 loại: `FILE` (tệp) hoặc `YOUTUBE_LINK`.
- Có **phiên bản** (thay tệp/link tạo version mới), **bật/tắt** (`enabled`) độc lập với **lưu trữ/khôi phục**, mô tả định dạng (`descriptionDocument` JSONB).
- Văn bản trích từ tệp được dùng làm nguồn cho AI (U06/U07) và tool MCP.

### 2.2 Bảng

[Migration](../../backend/src/main/resources/db/migration/materials/): `materials` (CHECK `scope=CLASS ⇔ class_id NOT NULL`), `material_versions` (PK `material_id, version_no`; CHECK hoặc là tệp hoặc là video, không lẫn; `extracted_text` ≤ 1 triệu ký tự), `material_modules`, `material_module_quizzes` (`UNIQUE(quiz_id)` → một Quiz một module). Migration module **backfill** "Module 1" cho học liệu cũ rồi mới đặt `module_id NOT NULL`.

### 2.3 API

| Nhóm | Đường dẫn |
|---|---|
| Môn (CNM) | `GET/POST /api/v1/subjects/{subjectId}/materials`, `PUT .../materials:reorder` |
| Lớp (GV) | `GET/POST /api/v1/classes/{classId}/materials`, `PUT .../materials:reorder` |
| Sinh viên | `GET /api/v1/me/classes/{classId}/materials?ids=` |
| Một học liệu | `GET /api/v1/materials/{id}[/view]?classId=`, `PATCH`, `POST /versions`, `/archive`, `/restore`, `/download-token` |
| Module | `GET/POST /subjects/{id}/modules`, `PUT .../modules:reorder`, `GET /classes/{id}/modules`, `GET /me/classes/{id}/modules`, `PATCH/DELETE /material-modules/{id}`, `POST/DELETE /material-modules/{id}/quizzes[/{quizId}]` |

### 2.4 Ai được làm gì — [MaterialAccessPolicy](../../backend/src/main/java/edu/aiplatform/materials/service/MaterialAccessPolicy.java)

| Vai trò | Đọc | Ghi |
|---|---|---|
| Sinh viên | Học liệu ACTIVE **và** `enabled`, của lớp OPEN mình đang ghi danh ACTIVE; chỉ phiên bản hiện hành | Không |
| Giảng viên | Học liệu của lớp mình dạy (`teacherId == actor`) + học liệu môn của môn đó | Học liệu `CLASS` của lớp mình (lớp chưa ARCHIVED) |
| Chủ nhiệm môn | Học liệu môn của môn mình quản lý | Học liệu `SUBJECT` + module (môn ACTIVE) |
| Admin | **Bị chặn** (404) | Không |

Môn ARCHIVED hoặc lớp ARCHIVED → `409 MATERIAL_SCOPE_READ_ONLY` (BR-U04-07 được U13 thực thi qua `ISubjectQuery`). Mọi phụ thuộc (U01, U04, U05) lỗi → 503 `MATERIAL_DEPENDENCY_UNAVAILABLE`, không cho qua.

### 2.5 Luồng chính — [MaterialService](../../backend/src/main/java/edu/aiplatform/materials/service/MaterialService.java)

**Tạo học liệu tệp** (2 bước):
1. FE tải tệp lên kho file U03 trước, nhận `fileRef`.
2. `POST .../materials` với `source.fileRef` → `artifact.attach(fileRef, actor, MATERIAL)` kiểm tệp đúng mục đích và **đúng chủ sở hữu** (không lấy tệp người khác) → insert material + version 1 (`text_status = PENDING`) → enqueue job `MATERIAL_TEXT_EXTRACT` với khóa dedup `material:{id}:{version}`.

**Tạo học liệu YouTube**: [YoutubeVideo.parse](../../backend/src/main/java/edu/aiplatform/materials/model/YoutubeVideo.java) chấp nhận watch, youtu.be, shorts, embed, live, m., thiếu https; từ chối playlist, host lạ, có port/user-info, 2 tham số `v`; lưu dạng chuẩn `https://www.youtube.com/watch?v=<11 ký tự>`. FE có bản sao luật này (`isValidYoutubeUrl`) để báo sớm; player dùng `youtube-nocookie.com/embed`.

**Sửa / thay phiên bản / lưu trữ / khôi phục / sắp xếp**: đều qua `requireWritableMaterial` (tìm → kiểm quyền ghi → so version) rồi `saveMaterial` CAS. Đổi `moduleId` = chuyển module (phải cùng môn). Reorder: không cho trùng id, khóa/cập nhật theo thứ tự UUID tránh deadlock.

**Xóa module** ([MaterialModuleService.deleteModule](../../backend/src/main/java/edu/aiplatform/materials/service/MaterialModuleService.java)): còn học liệu ACTIVE → 409; còn học liệu ARCHIVED → dời sang module khác của môn; là module cuối → 409 `MATERIAL_MODULE_LAST`. Quiz bị xóa ở U10 → [QuizDeletionHandler](../../backend/src/main/java/edu/aiplatform/materials/service/QuizDeletionHandler.java) gỡ link trong cùng transaction.

**Tải tệp**: `POST /download-token` → kiểm quyền đọc → U03 phát link tải có hạn. Khi link được dùng, U03 hỏi lại U13 qua [MaterialDownloadPolicy](../../backend/src/main/java/edu/aiplatform/materials/service/MaterialDownloadPolicy.java) (cài `IArtifactDownloadPolicy`), sinh viên chỉ tải được phiên bản hiện hành.

### 2.6 Trích văn bản (điểm kỹ thuật nổi bật)

- [MaterialTextExtractJobHandler](../../backend/src/main/java/edu/aiplatform/materials/service/MaterialTextExtractJobHandler.java): chỉ xử lý nếu version còn là hiện hành và còn `PENDING`; ≥ 50 ký tự/trang → `EXTRACTED`, ít hơn → `NO_TEXT` (PDF scan); lỗi tạm → retry; hết retry → `FAILED`; `findStalePending` quét lại job bị mất.
- [MaterialTextExtractor](../../backend/src/main/java/edu/aiplatform/materials/integration/MaterialTextExtractor.java): chạy parser trong **JVM con riêng** (`-Xmx256m`, timeout 120 s, tối đa 2 tiến trình song song, tệp ≤ 50 MB). [MaterialParserMain](../../backend/src/main/java/edu/aiplatform/materials/integration/MaterialParserMain.java) dùng Apache Tika cho PDF/OOXML, **tắt OCR, bỏ tài liệu nhúng**, không khởi động Spring. Lý do: tệp độc/hỏng (zip bomb, PDF dị dạng) không thể làm sập hay tràn bộ nhớ server chính.
- FE poll 5 giây khi còn học liệu `PENDING` ([outline.ts](../../frontend/src/features/materials/model/outline.ts)).

### 2.7 Học liệu làm nguồn cho AI

- [ReferenceMaterialService](../../backend/src/main/java/edu/aiplatform/materials/service/ReferenceMaterialService.java) (cài `IReferenceMaterial`): **kiểm quyền mọi id trước khi đọc chữ nào**; tối đa 10 học liệu, 1 triệu ký tự; chỉ ACTIVE + enabled.
- [MaterialMcpTools](../../backend/src/main/java/edu/aiplatform/materials/service/MaterialMcpTools.java): tool `read_authorized_material` cho agent AI đọc theo trang (`offset`, `limit` ≤ 32000), `expectedVersion` để không đọc lẫn 2 phiên bản, cắt không làm vỡ ký tự Unicode (surrogate pair), trả cờ `untrustedContent: true` (nội dung là dữ liệu, không phải lệnh → giảm prompt injection). Chỉ TEACHER, SUBJECT_MANAGER.
- [AssignmentSourceTextService](../../backend/src/main/java/edu/aiplatform/materials/service/AssignmentSourceTextService.java): U07 dùng lại parser để đọc ≤ 3 tệp nguồn (≤ 2 MB, TXT/PDF/DOCX) khi AI soạn đề.

### 2.8 Frontend U13

| File | Vai trò |
|---|---|
| [api/index.ts](../../frontend/src/features/materials/api/index.ts) | `materialApi`, `moduleApi`, `buildOutlinePaths` chọn URL theo nơi xem (môn / lớp dạy / lớp học) |
| [model/outline.ts](../../frontend/src/features/materials/model/outline.ts) | Ghép module + học liệu + quiz thành "outline"; sự kiện `module-outline-changed` để sidebar và trang cùng tải lại |
| [components/ModuleBoard.tsx](../../frontend/src/features/materials/components/ModuleBoard.tsx) | Bảng module: thu gọn, thêm/sửa/lưu trữ, sắp xếp |
| [components/MaterialDialogs.tsx](../../frontend/src/features/materials/components/MaterialDialogs.tsx) | Popup tạo/sửa học liệu hoặc Quiz; sửa có tệp mới thì gọi `/versions` trước rồi `PATCH` |
| [pages/LearningMaterialPage.tsx](../../frontend/src/features/materials/pages/LearningMaterialPage.tsx) | Trang `/materials/{id}/view`: công tắc Bật/Tắt, Sửa, Lưu trữ, Khôi phục, mục trước/sau |
| [components/MaterialPreview.tsx](../../frontend/src/features/materials/components/MaterialPreview.tsx), [DocumentViewer.tsx](../../frontend/src/features/materials/components/DocumentViewer.tsx) | Xem PDF (pdf.js), DOCX (docx-preview, gắn nonce CSP cho thẻ style), PPTX, XLSX ngay trong trang |
| [register.ts](../../frontend/src/features/materials/register.ts) | Gắn sidebar module, tab Học liệu cho giảng viên, thẻ học liệu cho sinh viên, danh sách tài liệu tham khảo ở trang bài tập |

---

## 3. U14 Announcements & Notifications (Thông báo lớp và thông báo hệ thống)

U14 gồm 2 phần: **announcements** (giảng viên đăng tin cho lớp) và **notifications** (chuông, email, nhắc hạn — nhận sự kiện từ U03, U05, U07, U09, U10, U12, U14).

### 3.1 Bảng

[V20260925_2000__create_notification_tables.sql](../../backend/src/main/resources/db/migration/notifications/V20260925_2000__create_notification_tables.sql): `announcements` (CHECK `NOT send_email OR important`), `notifications` (`UNIQUE(source_event_id, recipient_id, type)`), `email_deliveries`, `notification_preferences`, `deadline_reminders`.

### 3.2 Thông báo lớp (announcements)

API: `GET/POST /api/v1/classes/{classId}/announcements`, `PATCH/DELETE /api/v1/announcements/{id}` (kèm version), `GET /api/v1/me/announcements?classId=` (gộp mọi lớp).

[AnnouncementAccessPolicy](../../backend/src/main/java/edu/aiplatform/announcements/service/AnnouncementAccessPolicy.java): Admin bị chặn; lớp phải OPEN; **ghi** chỉ giảng viên dạy lớp đó; **đọc** sinh viên ghi danh ACTIVE hoặc giảng viên lớp. Không đủ quyền → 404.

[Announcement](../../backend/src/main/java/edu/aiplatform/announcements/model/Announcement.java) — chống XSS 2 lớp:
- Backend: tiêu đề phải là văn bản thuần (`Jsoup.isValid(..., Safelist.none())`); nội dung giữ Markdown nhưng `Jsoup.clean` bỏ mọi thẻ HTML. Đếm độ dài theo code point (emoji tính 1).
- Frontend [AnnouncementMarkdown](../../frontend/src/features/announcements/components/AnnouncementMarkdown.tsx): `react-markdown` với `skipHtml`, `rehype-sanitize`, cấm `img`, chỉ cho link `http(s)://`, `/` hoặc `#`.
- Email chỉ khi `important` (kiểm ở model, ở DB CHECK, và FE disable ô email).

[AnnouncementService.createAnnouncement](../../backend/src/main/java/edu/aiplatform/announcements/service/AnnouncementService.java): insert → `eventPublisher.publish(CLASS_ANNOUNCEMENT_POSTED)`. Sửa/xóa dùng version → 409 `ANNOUNCEMENT_STALE`; xóa là soft delete. FE đăng nhiều lớp cùng lúc bằng vòng lặp gọi POST từng lớp ([AnnouncementDialogs](../../frontend/src/features/announcements/components/AnnouncementDialogs.tsx)).

### 3.3 Đường đi của một thông báo (pipeline — học thuộc)

1. **Unit nguồn phát sự kiện** `DomainEvent(schemaVersion=1, eventId, eventType, sourceUnit, payload)` qua [EventPublisher](../../backend/src/main/java/edu/aiplatform/jobs/service/EventPublisher.java) → RabbitMQ topic exchange `platform.events`, **sau khi transaction commit** (không gửi sự kiện cho dữ liệu bị rollback).
2. **Topology** [NotificationTopology](../../backend/src/main/java/edu/aiplatform/notifications/config/NotificationTopology.java): queue `jobs.notification` bind theo từng event type; 5 tầng retry `notifications.retry.0..4` (TTL 30 s, 1, 2, 4, 8 phút, hết TTL quay lại `platform.events`); dead-letter `notifications.failed`.
3. **Listener** [NotificationEventListener](../../backend/src/main/java/edu/aiplatform/notifications/integration/NotificationEventListener.java) (chỉ chạy ở profile `worker`, ack thủ công, concurrency 1): message > 256 KB, sai schema, routing key ≠ eventType → reject (vào DLQ); event type không quan tâm → ack bỏ qua; lỗi tạm thời → gửi sang tầng retry kế tiếp (đợi publisher confirm rồi mới ack bản gốc); quá 5 lần → DLQ.
4. **Chống giả nguồn**: [NotificationEventService.SOURCES](../../backend/src/main/java/edu/aiplatform/notifications/service/NotificationEventService.java) ánh xạ event type → unit được phép phát (ví dụ `GRADE_PUBLISHED` phải từ `U09`).
5. **Chọn người nhận** [RecipientResolver](../../backend/src/main/java/edu/aiplatform/notifications/service/RecipientResolver.java): mỗi loại sự kiện có luật riêng (ví dụ thông báo lớp → sinh viên ACTIVE của lớp OPEN, bỏ tác giả; bài mở cấp môn → chia theo từng lớp OPEN, mỗi sinh viên chỉ nhận một lần). Luôn lọc lại: tài khoản ACTIVE, đúng role, còn ghi danh. Link luôn là đường dẫn nội bộ.
6. **Tạo thông báo** [NotificationService.createNotification](../../backend/src/main/java/edu/aiplatform/notifications/service/NotificationService.java): link phải bắt đầu `/` và không `//` (chống open redirect); insert `ON CONFLICT DO NOTHING` → RabbitMQ giao **at-least-once** nhưng DB chỉ có một bản (idempotent). Insert mới thì lên lịch email và đẩy SSE `notification-changed` tới kênh `notifications:account:{id}`.
7. **Realtime**: [RabbitSseHub](../../backend/src/main/java/edu/aiplatform/groupdocs/integration/RabbitSseHub.java) phát qua fanout `platform.realtime` sau commit → mọi instance API nhận và đẩy xuống `SseEmitter` của người dùng → chạy được nhiều instance.

### 3.4 Email — [EmailDeliveryService](../../backend/src/main/java/edu/aiplatform/notifications/service/EmailDeliveryService.java), [EmailCapPolicy](../../backend/src/main/java/edu/aiplatform/notifications/service/EmailCapPolicy.java)

- Trạng thái: `PENDING`, `SENT`, `FAILED`, `SKIPPED`, `DEFERRED`.
- Lúc lên lịch: người dùng tắt loại email → `SKIPPED` (riêng `BACKUP_FAILED` của Admin không tắt được); hết hạn → `SKIPPED`; còn hạn mức ngày → `PENDING` + job `EMAIL_SEND`; hết hạn mức → `DEFERRED` sang 0h hôm sau (giờ Việt Nam).
- **Hạn mức** mặc định 300 email/ngày (`U14_EMAIL_DAILY_CAP`), đếm PENDING + SENT trong ngày, dưới advisory lock để 2 worker không cùng vượt. Có độ ưu tiên (sao lưu lỗi 6 > nhắc hạn 5 > thông báo quan trọng 4 > bài mới 3 > điểm 2 > còn lại 1) khi xả hàng DEFERRED.
- Lúc gửi: khóa ngân sách → khóa dòng → kiểm lại tài khoản ACTIVE, loại email hợp role, nhắc hạn thì kiểm bài còn OPEN và hạn chưa đổi → `mail.send` → `SENT`. Lỗi SMTP → retry (transaction vẫn commit số lần thử nhờ `noRollbackFor`); hết retry → `FAILED`.
- `SENT` nghĩa là SMTP **đã nhận**, không bảo đảm tới hộp thư.

### 3.5 Nhắc hạn và dọn dẹp

- [DeadlineReminderScanner](../../backend/src/main/java/edu/aiplatform/notifications/service/DeadlineReminderScanner.java): quét bài còn ≤ 24 giờ tới hạn (quét cả cửa sổ, nên worker ngừng một lúc vẫn bắt kịp); mỗi lớp một transaction riêng (lớp lỗi không ảnh hưởng lớp khác, log không chứa dữ liệu cá nhân); `deadline_reminders` bảo đảm mỗi (bài, lớp, hạn) chỉ nhắc một lần; bài mở khi đã còn < 24 h thì `SKIPPED`; chỉ nhắc sinh viên **chưa nộp**; `eventId` sinh tất định bằng `UUID.nameUUIDFromBytes` nên chạy lại không trùng; email hết hạn đúng lúc tới hạn.
- [NotificationMaintenanceScanner](../../backend/src/main/java/edu/aiplatform/notifications/service/NotificationMaintenanceScanner.java): xả email DEFERRED, xóa thông báo cũ hơn 180 ngày.

### 3.6 API thông báo của tôi

`GET /api/v1/me/notifications?unread=&page=&size=`, `GET .../unread-count`, `POST .../{id}:read`, `POST /notifications:read-all`, `GET .../events` (SSE, header `X-Accel-Buffering: no` để proxy không giữ buffer), `GET/PUT /api/v1/me/notification-preferences`. Đọc/đánh dấu thông báo người khác → 404 + audit `ACCESS_DENIED` ([NotificationAccess](../../backend/src/main/java/edu/aiplatform/notifications/service/NotificationAccess.java)).

### 3.7 Frontend U14

| File | Vai trò |
|---|---|
| [NotificationBell.tsx](../../frontend/src/features/notifications/components/NotificationBell.tsx) | `EventSource` SSE; đứt thì kết nối lại với backoff 1 s → 30 s; chỉ poll 30 s **khi SSE đứt và tab đang hiện**; kết nối lại thì tải lại vì sự kiện lúc mất mạng không được gửi bù |
| [NotificationPopup.tsx](../../frontend/src/features/notifications/components/NotificationPopup.tsx) | Tab Tất cả/Chưa đọc, phân trang nối thêm và loại trùng, đánh dấu đã đọc, mở link đã lọc qua `sanitizeNotificationLink` |
| [EmailPreferencePanel.tsx](../../frontend/src/features/notifications/components/EmailPreferencePanel.tsx) | Bật/tắt email theo loại của role |
| [ClassAnnouncementsPage.tsx](../../frontend/src/features/announcements/pages/ClassAnnouncementsPage.tsx) | Dùng cho `/announcements` (mọi lớp, có bộ lọc lớp) và trang thông báo trong lớp (cố định một lớp) |
| [register.ts](../../frontend/src/features/notifications/register.ts) | Đăng ký chuông vào header |

---

## 4. Câu hỏi hội đồng có thể hỏi và ý trả lời

1. **Hai Admin sửa cùng một môn cùng lúc thì sao?** — Optimistic locking: ai lưu sau gửi version cũ → `UPDATE ... WHERE version = :expected` không trúng dòng nào → 409, FE yêu cầu tải lại. Không ghi đè mất dữ liệu.
2. **Vừa lưu trữ môn vừa có người tạo lớp mới cho môn đó?** — Cả hai khóa cùng dòng `subjects` (`FOR NO KEY UPDATE`): U04 khi lưu trữ, U05 qua `ISubjectMutationGuard.lockActive`. Hai bên chạy lần lượt; ai sau thấy trạng thái mới (môn ARCHIVED → U05 bị từ chối tạo lớp).
3. **Lưu trữ môn mà U05 lỗi giữa chừng?** — Cùng một transaction: U05 ném lỗi → rollback cả lớp và môn, trả 503. Không có trạng thái nửa vời.
4. **Vì sao timeout 1 giây khi lưu trữ môn?** — Không để request Admin chờ khóa vô hạn khi môn đang bị khóa bởi thao tác khác; đặt `lock_timeout` PostgreSQL theo thời gian còn lại, quá hạn trả 503 cho người dùng thử lại.
5. **Đổi Chủ nhiệm môn có hiệu lực khi nào?** — Ngay request sau, vì `isSubjectManager` đọc DB mỗi lần, không cache.
6. **Sinh viên đoán UUID học liệu của lớp khác có xem được không?** — Không. `requireReadAccess` kiểm học liệu thuộc lớp mà sinh viên đang ghi danh ACTIVE, lớp OPEN, học liệu ACTIVE + bật; không thỏa → 404 (không lộ tồn tại). Link tải cũng được U03 hỏi lại U13 khi dùng.
7. **Tệp PDF độc hại có làm sập server không?** — Trích văn bản chạy ở JVM con giới hạn 256 MB heap, timeout 120 s, tối đa 2 tiến trình, không OCR, không parse tài liệu nhúng; tiến trình hỏng chỉ làm học liệu thành `FAILED`.
8. **Chống XSS ở thông báo lớp thế nào?** — Backend bỏ HTML (Jsoup), frontend render Markdown với `skipHtml` + `rehype-sanitize` + allowlist URL + cấm ảnh. Hai lớp độc lập.
9. **RabbitMQ giao trùng sự kiện thì có thông báo trùng không?** — Không: unique `(source_event_id, recipient_id, type)` + `ON CONFLICT DO NOTHING`; email gắn 1–1 với notification (`notification_id UNIQUE`).
10. **Consumer lỗi thì sao?** — Lỗi dữ liệu → reject vào `notifications.failed`; lỗi tạm thời → 5 tầng retry có độ trễ tăng dần qua queue TTL; quá 5 lần → DLQ để kiểm tra tay.
11. **Vì sao chuông dùng SSE mà không WebSocket?** — Chỉ cần server → client một chiều; SSE chạy trên HTTP thường, trình duyệt tự gửi cookie, dễ qua proxy. Có fallback poll khi mất kết nối.
12. **Nhiều instance backend thì SSE có đúng người không?** — Sự kiện đi qua fanout `platform.realtime`, mọi instance nhận, instance nào giữ kết nối của người đó mới đẩy xuống; kênh theo accountId lấy từ phiên, không từ client.
13. **Giới hạn email để làm gì?** — Tránh vượt hạn mức nhà cung cấp SMTP và bị đánh dấu spam; email quan trọng được ưu tiên khi xả hàng đợi.
14. **Vì sao dùng JdbcClient thay JPA?** — SQL tường minh (khóa, CAS, `ON CONFLICT`, timeout) dễ kiểm soát và đọc được; nhóm chuyển ngày 18/11 giữ nguyên hành vi và API ([kết quả kiểm chứng](../construction/build-and-test/2026-11-18/2026-11-18-u04-u13-u14-jdbc-results.md)).
15. **Học liệu đưa cho AI có bị prompt injection không?** — Tool MCP đánh dấu `untrustedContent: true`, mô tả tool ghi rõ nội dung là dữ liệu không phải chỉ dẫn; quyền đọc vẫn kiểm theo người gọi; chỉ giảng viên, Chủ nhiệm môn dùng được.

---

## 5. Giới hạn và mâu thuẫn nên biết trước (chủ động nói tốt hơn bị bắt lỗi)

1. **Sự kiện gửi sau commit, chưa phải transactional outbox.** [EventPublisher](../../backend/src/main/java/edu/aiplatform/jobs/service/EventPublisher.java) gửi RabbitMQ trong callback after-commit; nếu broker lỗi đúng lúc đó, sự kiện mất (chỉ log WARN) → có thể thiếu thông báo chuông/email. Dữ liệu chính (thông báo lớp, điểm…) vẫn đúng. Hướng cải tiến: bảng outbox + relay.
2. **Email at-least-once.** Nếu SMTP đã nhận mà commit DB lỗi, lần retry có thể gửi lại; code có ghi chú điều này (cần nhà cung cấp hỗ trợ idempotency key mới exactly-once được).
3. **Tài liệu và code lệch ở BR-U04-12.** Rule ghi gỡ Chủ nhiệm khi vô hiệu hóa tài khoản "ghi audit `SUBJECT_MANAGER_CHANGED`", nhưng [SubjectScopeService.releaseManagerAssignments](../../backend/src/main/java/edu/aiplatform/subjects/service/SubjectScopeService.java) không ghi audit, và BR-U04-52 (yêu cầu 26/11) nói đổi/gỡ Chủ nhiệm không ghi audit. Trả lời: theo yêu cầu mới nhất (BR-U04-52), audit môn chỉ ghi tạo/lưu trữ/mở lại; BR-U04-12 còn câu cũ cần sửa. Nên sửa tài liệu trước buổi bảo vệ.
4. **Phân trang `hasMore`** ở thông báo lớp và chuông chạy thêm một truy vấn trang kế; danh sách lớp đọc được gọi `authorize` từng lớp. Chấp nhận được ở quy mô lớp học, có thể tối ưu bằng `limit size+1`.
5. **Listener thông báo concurrency 1** → thứ tự xử lý đơn giản, an toàn khóa, nhưng thông lượng giới hạn; tăng được khi cần vì xử lý đã idempotent.
6. **Đăng thông báo nhiều lớp** là nhiều request tuần tự từ FE, không nguyên tử: một lớp lỗi thì các lớp trước đã đăng.

---

## 6. Tự kiểm trước buổi bảo vệ

Test backend theo unit (thư mục test: [subjects](../../backend/src/test/java/edu/aiplatform/subjects) 13 file, [materials](../../backend/src/test/java/edu/aiplatform/materials) 14, [announcements](../../backend/src/test/java/edu/aiplatform/announcements) 2, [notifications](../../backend/src/test/java/edu/aiplatform/notifications) 12):

```powershell
cd backend; mvn test "-Dtest=edu/aiplatform/subjects/**/*Test,edu/aiplatform/materials/**/*Test,edu/aiplatform/announcements/**/*Test,edu/aiplatform/notifications/**/*Test"
```

Test frontend:

```powershell
cd frontend; npx vitest run tests/features/subjects tests/features/materials tests/features/announcements tests/features/notifications
```

Một số test integration cần PostgreSQL/RabbitMQ chạy sẵn; xem [build-and-test](../construction/build-and-test/) để biết môi trường.

Bài tập tự luyện: mở từng file service ở trên, che phần chú thích, tự nói lại luồng; sau đó mở test tương ứng (ví dụ `SubjectStatusTest`, `MaterialAccessPolicyTest`, `RecipientResolverTest`) xem các ca từ chối được kiểm thế nào.

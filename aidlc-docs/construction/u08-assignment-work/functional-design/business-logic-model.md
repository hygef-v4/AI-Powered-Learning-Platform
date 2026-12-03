# U08 Assignment Work — business-logic-model

**AS-BUILT sync 2026-10-30:** [as-built-baseline.md](../code/as-built-baseline.md); source-observed, không phải fresh test/runtime acceptance.


> Current source baseline 2026-10-30, staging@794a4053; ownership theo unit-of-work hiện hành. Có implementation source; chưa chạy lại runtime acceptance trong đợt sync. Ước lượng và kết quả có ngày cũ giữ theo phạm vi lịch sử.
> Cập nhật 2026-10-22 theo code hiện tại (các yêu cầu của người dùng 2026-10-21, 2026-10-22; chi tiết từng vòng trong code-summary).

**Primary UC:** 37, 38, 39, 40, 41. **Primary stories:** US-ASM-003 (phần Assignment cá nhân), US-ASM-012; dữ liệu hoạt động của US-INT-001. **Requirements:** FR-007, FR-008, FR-018, FR-030, FR-039.

Nguồn: [Inception catalog](../../../inception/requirements/use-cases.md), [stories](../../../inception/user-stories/stories.md), [requirements](../../../inception/requirements/requirements.md).

## 1. Truy vết

| Luồng | UC | Màn |
|---|---|---|
| F1 Danh sách bài của tôi | UC 37 | Student Assignments; phần Bài tập trên Student Class Detail |
| F2 Chi tiết bài | UC 38 | Assignment Detail |
| F3 Bắt đầu hoặc tiếp tục lượt | UC 39 | Assignment Detail |
| F4 Làm bài và tự lưu | UC 39 | Assignment Workspace |
| F5 Nhập, xuất DOCX | UC 39, 40 | Assignment Workspace, Submission History |
| F6 Nộp bài | UC 39 | Assignment Workspace |
| F7 Tự nộp | - | - |
| F8 Lịch sử nộp | UC 40 | Submission History |
| F9 Xin phản hồi bằng API cá nhân | UC 41 | Thẻ Góp ý AI trong Submission History |
| F10 Phản hồi qua agent MCP | UC 41 | - |
| F11 Ghi dữ liệu hoạt động | - | Assignment Workspace |
| F12 Tóm tắt và dọn dữ liệu hoạt động | UC 42 (U09) | - |
| F13 Interface cho unit khác | UC của U09, U11, U12, U14 | - |

## 2. Xem bài

### F1 - Danh sách bài của tôi (UC 37)
1. Student mở Student Assignments từ mục Bài tập trên menu bên (U08 đăng ký `NavEntry`) hoặc từ phần Bài tập trên Student Class Detail (`StudentClassSection`, lọc sẵn lớp); frontend gọi `GET /api/v1/me/assignments` kèm lớp, trạng thái.
2. Lấy các lớp `OPEN` đang ghi danh (`IClassAccess.listOpenClassesOf`), rồi bài của từng lớp (`IAssignmentQuery.listForClass`, gồm bài của môn); bỏ bài người học không được thấy (BR-U08-01).
3. Ghép trạng thái của mình: bài cá nhân từ lượt làm; bài nhóm từ `IGroupWorkStatus` (khi U12 có, chưa có thì chỉ hiện nhãn "Bài nhóm").
4. Trả danh sách lọc theo lớp, trạng thái, sắp theo hạn gần nhất; cột điểm và phân bố ẩn danh do U09 gắn qua slot `StudentAssignmentResult`.
5. Bấm bài mở Assignment Detail; nút lịch sử mở Submission History.

### F2 - Chi tiết bài (UC 38)
1. Frontend gọi `GET /api/v1/me/assignments/{assignmentId}` kèm `classId`.
2. Kiểm R5 với lớp và bài (BR-U08-01); không đạt thì "không tìm thấy".
3. Trả thông tin bài: lớp, hình thức, chế độ, số phần, `requiredDiagrams`, lịch, số lượt đã dùng và còn lại, lượt gần nhất, thông báo theo dõi, `referenceMaterialIds` để U13 hiện tài liệu gắn kèm; không có hướng dẫn, khung, rubric, tổng điểm (BR-U08-03).
4. Hiện nút Bắt đầu hoặc Tiếp tục khi đủ điều kiện; bài nhóm hiện nút của U12 (slot `GroupWorkEntry`); nút Lịch sử nộp.

## 3. Làm và nộp

### F3 - Bắt đầu hoặc tiếp tục lượt (UC 39)
1. Bấm Bắt đầu (hoặc Tiếp tục); frontend gọi `POST /api/v1/assignments/{assignmentId}/attempts` kèm `classId`.
2. Đã có lượt `IN_PROGRESS` thì trả lượt đó.
3. Khóa hàng theo (bài, người học); kiểm BR-U08-10, 11: ghi danh, bài cá nhân, `submissionWindow`, còn lượt.
4. Tạo lượt `IN_PROGRESS`: `attemptNo` kế tiếp, chụp theo BR-U08-12, nội dung bắt đầu từ khung, `deadlineAt`.
5. Mở Assignment Workspace; nếu theo dõi bật thì `useActivityTracker` bắt đầu gửi sự kiện (F11).

### F4 - Làm bài và tự lưu (UC 39)
1. Workspace dùng `DocumentEditor` của U07 ở chế độ người học (lần đầu đề hiện ra): chữ của người soạn nhạt, không sửa được; người học viết trong ruột trắng của các phần lá (đoạn, danh sách, bảng, ảnh, sơ đồ), bấm vào sơ đồ của đề trong phần để vẽ bằng Draw.io ở cột phải, điền thẳng vào bảng của đề trong phần; không thấy rubric. Định dạng chữ theo vùng bôi đen như trang soạn.
2. Mỗi 5 phút khi có thay đổi (bài lớn hơn 60.000 byte: mỗi 10 giây) hoặc khi rời trang, frontend gọi `PUT /api/v1/attempts/{attemptId}/content` kèm `contentVersion` (nén gzip).
3. Kiểm chủ lượt, `IN_PROGRESS`, chưa quá `deadlineAt` cộng 30 giây, còn ghi danh; `validateForSave` (BR-U08-14).
4. Lệch `contentVersion` thì `409`; đạt thì lưu, tăng `contentVersion`, trả "Đã lưu lúc …".
5. Ảnh tải qua U03 (`store`) và được gắn (`attach`) khi lưu.

### F5 - Nhập, xuất DOCX (UC 39, 40)
Nhập:
1. Trong Workspace bấm Nhập DOCX, chọn file ≤ 20 MB; frontend gọi `POST /api/v1/attempts/{attemptId}/docx:preview`.
2. Kiểm chủ lượt, `IN_PROGRESS`, chưa hết hạn; gọi `IDocx.importPreview` với block của người học và cờ sơ đồ; mã sơ đồ chỉ nhận khi trỏ tới đề của bài hoặc lượt của chính mình.
3. Trả bản xem trước; người học xác nhận thì chèn vào cuối phần đang chọn (không chọn thì cuối bài) và lưu như F4 bước 2–4.

Xuất:
1. Trên Workspace hoặc Submission History bấm Tải DOCX; frontend gọi `GET /api/v1/attempts/{attemptId}/export.docx`.
2. Kiểm chủ lượt, hoặc giảng viên chính của lớp ghi trên lượt; gọi `IDocx.export` (sơ đồ kèm mã `[drawio:attemptId/blockId]`).

**Delta 2026-11-10 cho F3 (BR-U08-70, 71):** kiểm "hết lượt" chỉ áp dụng cho bài `PRACTICE`; lượt mới của bài `GRADED` lấy nội dung bài nộp gần nhất còn khớp khung đề, không thì khung đề.

### F6 - Nộp bài (UC 39)
1. Bấm Nộp: popup chỉ hỏi xác nhận, không còn bảng kiểm sơ bộ (2026-11-09); xác nhận thì frontend lưu lần cuối rồi gọi `POST /api/v1/attempts/{attemptId}/submit` kèm `contentVersion`.
2. Lượt đã `SUBMITTED` thì trả lại biên nhận cũ (BR-U08-22).
3. Kiểm chủ lượt, `IN_PROGRESS`, trước `deadlineAt` cộng 30 giây, còn ghi danh, đúng `contentVersion`; không gọi `validateForSubmit` nên không còn `409 SUBMISSION_INVALID` (2026-11-09). Quá hạn thì ghi audit `SUBMIT_REJECTED`.
4. Một transaction: `SUBMITTED`, `submittedAt`, `late`, `receiptHash`, `submitMode = MANUAL`; gọi `ISubmissionListener.onSubmitted` (U09); audit `ASSIGNMENT_SUBMITTED`.
5. Trả biên nhận; trang chuyển về Assignment Detail (`/my-assignments/{assignmentId}`, kèm `classId` khi lượt có lớp).

### F7 - Tự nộp
1. `IScheduledScanner` của U08 chạy mỗi phút: lượt `IN_PROGRESS` có `deadlineAt` cộng 30 giây đã qua được nộp bằng bản đã lưu gần nhất, `submitMode = AUTO_DEADLINE`, không kiểm điều kiện nộp, ghi cảnh báo (ví dụ thiếu sơ đồ bắt buộc); gọi `onSubmitted`; audit.
2. U07 ngưng giao bài thì gọi `onRetired` của U08: trong cùng transaction nộp mọi lượt `IN_PROGRESS` của bài với `AUTO_RETIRED` như bước 1.
3. Câu lệnh nộp có điều kiện trạng thái nên chạy lại không nộp hai lần.

## 4. Lịch sử và phản hồi

### F8 - Lịch sử nộp (UC 40)
1. Từ Assignment Detail hoặc Student Assignments mở Submission History; frontend gọi `GET /api/v1/assignments/{assignmentId}/attempts/mine` kèm `classId`.
2. Trả các lượt của mình: lượt thứ, thời điểm nộp, trễ, cách nộp, nhãn "được chấm" (bài `GRADED`, lượt nộp cuối), cảnh báo khi tự nộp.
3. Chọn một lượt: `GET /api/v1/attempts/{attemptId}` trả nội dung chỉ đọc và biên nhận; điểm và nhận xét đã công bố do U09 gắn qua slot `SubmissionResultSection`.
4. Bài `PRACTICE`: thẻ Góp ý AI đọc lịch sử theo lượt đang xem (`GET /api/v1/attempts/{attemptId}/feedback`). Nút Tải DOCX (F5) ở thanh trên cùng.

### F9 - Xin phản hồi bằng API cá nhân (UC 41)
1. Trên lượt đã nộp của bài `PRACTICE`, bấm **Nhận góp ý AI** hoặc **Nhận góp ý lại** trong thẻ. Thẻ có liên kết **Kết nối AI** để quản lý khóa API cá nhân.
2. Frontend gọi `POST /api/v1/attempts/{attemptId}/feedback` với `requestRef`. Nguồn và nhà cung cấp do máy chủ xử lý.
3. Kiểm BR-U08-40, 44: chủ lượt, `SUBMITTED`, `PRACTICE`, còn ghi danh; lượt chưa có yêu cầu đang chờ; chưa quá 20 yêu cầu trong ngày.
4. Dựng prompt theo BR-U08-45 (`IAssignmentQuery.getContent`, `IDocumentModel.toPlainText`, `compactDiagramXml`; không có rubric) kèm JSON schema của phản hồi (nhận xét chung, điểm mạnh, nhận xét từng phần, gợi ý).
5. Gọi `IAiTask.submit` (loại `PRACTICE_FEEDBACK`, đích là lượt), ghi audit `PRACTICE_FEEDBACK_REQUESTED` và trả bản ghi phản hồi. Khi còn `PENDING`, thẻ đọc lại danh sách góp ý định kỳ và khóa nút yêu cầu.
6. U06 gọi `onReady`: kiểm lại chủ lượt, ghi danh, hash, schema; đạt thì lưu phản hồi `READY` kèm provenance và trả `APPLIED`, không thì trả `STALE` hoặc `REJECTED`. `onFailed` chuyển phản hồi sang `FAILED`.
7. Người học xem phản hồi; muốn thêm thì xin lại, mỗi lần là một bản trong lịch sử.

### F10 - Phản hồi qua agent MCP (UC 41)
1. Agent của người học gọi `read_own_work(attemptId)`: U08 kiểm actor là chủ lượt, lượt `SUBMITTED`, bài `PRACTICE`; trả hướng dẫn, khung, bài nộp dạng chữ và `submissionHash` (không có rubric).
2. Agent tự gọi mô hình của nó rồi gọi `record_private_feedback(attemptId, submissionHash, feedback)` (credential `READ_WRITE`).
3. U08 kiểm như F9 bước 3 (trừ yêu cầu đang chờ), hash khớp, schema đúng; lưu phản hồi `READY` nguồn MCP (nhãn agent, model nếu agent báo).
4. Giảng viên dùng `read_authorized_submission(attemptId)`: U08 kiểm actor là giảng viên chính của lớp ghi trên lượt, lượt đã nộp; trả bài nộp dạng chữ, không có dữ liệu người khác.

## 5. Dữ liệu hoạt động

### F11 - Ghi dữ liệu hoạt động
1. Lượt có chính sách bật thì `useActivityTracker` trên Workspace gửi lô sự kiện (BR-U08-51) tới `POST /api/v1/attempts/{attemptId}/activity`, tối đa 50 sự kiện mỗi lô, gửi lại khi mạng lỗi.
2. Kiểm chủ lượt, `IN_PROGRESS`, chính sách trong ảnh chụp bật, giới hạn tần suất (BR-U08-52).
3. Ghi sự kiện, bỏ trùng theo `clientEventId`, ghi giờ server.
4. U11 (lượt Quiz) và U12 (tài liệu nhóm) kiểm quyền của mình rồi gọi `IActivityWrite.record`, chạy tiếp bước 2–3 với loại công việc tương ứng.

### F12 - Tóm tắt và dọn dữ liệu hoạt động
1. U09 kiểm giảng viên được giao lớp rồi gọi `IActivityQuery.summary(workRef, accountId)`.
2. U08 ghép `HIDDEN` với `VISIBLE` theo phiên thành khoảng rời trang; khoảng không có heartbeat quá 2 phút, sự kiện lệch thứ tự, giờ client bất thường được đánh dấu "không rõ" (BR-U08-53).
3. Trả trạng thái chính sách, số lần, tổng thời gian đã biết, các khoảng và khoảng không rõ; không có kết luận.
4. Scanner xóa theo lô sự kiện có giờ server cũ hơn 1 ngày (`ActivityService.RETENTION`) (BR-U08-54).

## 6. Interface cho unit khác

### F13 - Interface cho unit khác
1. U09 đọc bài nộp theo bài và lớp, nội dung lượt, trạng thái từng sinh viên (chưa làm, đang làm, đã nộp, nộp trễ) qua `ISubmissionQuery`; cài `ISubmissionListener` để tạo dòng chờ chấm.
2. U14 lấy sinh viên chưa nộp của bài sắp hết hạn qua `listStudentsWithoutSubmission` để nhắc 24 giờ trước hạn; với bài nhóm, U08 dựa vào trạng thái nhóm từ `IGroupWorkStatus` của U12.
3. U11, U12 ghi sự kiện qua `IActivityWrite`; U12 cài `IGroupWorkStatus` và slot `GroupWorkEntry`.

## Source behavior delta — 2026-10-30

assignmentwork có start/save/submit/history, late/auto-submit, practice feedback và activity. ActivityService.RETENTION = 1 ngày; scanner xóa theo hằng này, không Settings activity.retentionDays 1–365. Theo dõi hoạt động không tự trừ điểm. Feedback Practice gắn submission/version và không vào gradebook.

[Source/API/schema/test inventory](../code/as-built-baseline.md). Các rule và test cũ trái delta này là thiết kế trước baseline; không tiếp tục áp điều kiện cũ vào AS-BUILT.

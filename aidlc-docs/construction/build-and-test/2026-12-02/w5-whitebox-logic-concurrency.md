# Báo cáo kiểm thử White-box, Logic nghiệp vụ & Đồng thời (QA-W5)

- **Ngày kiểm thử**: 2026-12-02
- **Phạm vi**: White-box đọc mã nguồn backend/frontend/migration đối chiếu quy tắc nghiệp vụ (`BR-*`), tính toán điểm, hạn nộp/múi giờ, máy trạng thái, phân quyền tầng service, kiểm tra phía frontend-only, và kiểm thử đồng thời (race condition / check-then-act) trên stack localhost (`http://localhost:8080`, `http://localhost:3000`).
- **Tiền tố dữ liệu**: `QA-W5-`
- **Ghi chú**: Chỉ ghi nhận các lỗi đã tái hiện trực tiếp trên stack đang chạy (hoặc ghi rõ `chưa tái hiện` nếu chỉ phát hiện từ đọc mã nguồn). Không lưu mật khẩu, cookie, token hay API key trong báo cáo.

---

## Danh sách lỗi

<!-- Findings will be appended incrementally below -->

### [W5-01] Race condition cho phép tạo nhiều đề xuất nhóm trùng tên trong cùng một lớp
- **Mức độ**: High
- **Vai trò / URL**: `STUDENT` — `POST /api/v1/classes/{classId}/group-proposals`
- **Vị trí mã nguồn & quy tắc vi phạm**:
  - `backend/src/main/java/edu/aiplatform/groups/service/GroupProposalService.java:81-99` (`createProposal`) và `:370-378` (`requireUniqueName`)
  - `backend/src/main/resources/db/migration/groups/V20261111_1800__group_self_formation.sql:17-36` (bảng `group_proposals` chỉ có index thường `ix_group_proposals_class_status`, không có partial unique index trên `(class_id, lower(trim(name))) WHERE status IN ('DRAFT', 'SUBMITTED')`)
  - Vi phạm **SG-02 / BR-U12-76** (`aidlc-docs/inception/requirements/2026-11-11-student-self-grouping.md:32`): *"Đề xuất có tên 1–100 ký tự, không trùng tên nhóm chính thức hay đề xuất đang hoạt động khác trong lớp (không phân biệt hoa thường)."*
- **Bước tái hiện**:
  1. Giảng viên bật đợt tự chia nhóm cho lớp `QA-W5-C1` (`classId=3f9ee0e3-42c8-437f-a375-91bce0546a5a`).
  2. Gửi đồng thời 3 request song song từ 3 sinh viên khác nhau (`u05.student`, `u05.student2`, `u05.student3`):
     - `POST /api/v1/classes/3f9ee0e3-42c8-437f-a375-91bce0546a5a/group-proposals`
     - Body: `{"name": "QA-W5-DupName"}` (SV 1 & 2) và `{"name": "qa-w5-dupname"}` (SV 3)
  3. Giảng viên gọi `GET /api/v1/classes/3f9ee0e3-42c8-437f-a375-91bce0546a5a/group-proposals`.
- **Kết quả mong đợi**: Chỉ 1 request thành công (`201`), 2 request còn lại bị từ chối với `409 GROUP_NAME_DUPLICATE`.
- **Kết quả thực tế**: Cả 3 request đều trả về `HTTP 201` và tạo ra **3 đề xuất `DRAFT` đang hoạt động trùng tên** (không phân biệt hoa thường) trong cùng lớp:
  - `0806b022-da4c-4a32-a45c-5e4b3b0d9db7` (`QA-W5-DupName`, `DRAFT`, `u05.student@school.test`)
  - `b3b84d5d-d279-4b04-ba04-12fd9ef1cf42` (`QA-W5-DupName`, `DRAFT`, `u05.student2@school.test`)
  - `50f44291-5d18-4db3-825a-fe4ac7dac61d` (`qa-w5-dupname`, `DRAFT`, `u05.student3@school.test`)
  - (Cơ chế tương tự cũng ảnh hưởng `renameProposal` tại `GroupProposalService.java:102-110` do không khóa mức lớp và không có ràng buộc unique ở DB.)
- **Bằng chứng**: Script tái hiện `.tmp/QA-W5-/test_groups.py` (TEST G1).

### [W5-02] Vượt sĩ số tối đa (`maxSize`) của đề xuất nhóm khi chấp nhận lời mời và gửi duyệt sau khi giảng viên giảm `maxSize`
- **Mức độ**: Medium
- **Vai trò / URL**: `STUDENT` — `POST /api/v1/group-proposals/{proposalId}:accept`, `POST /api/v1/group-proposals/{proposalId}:submit`
- **Vị trí mã nguồn & quy tắc vi phạm**:
  - `backend/src/main/java/edu/aiplatform/groups/service/GroupProposalService.java:168-186` (`acceptInvitation` không kiểm tra số thành viên hiện tại so với `ctx.settings().maxSize()`)
  - `backend/src/main/java/edu/aiplatform/groups/service/GroupProposalService.java:226-248` (`submitProposal` chỉ kiểm tra `members < ctx.settings().minSize()` ở dòng 235, không kiểm tra `members > ctx.settings().maxSize()`)
  - Vi phạm **SG-01 / SG-02 / SG-03** (`aidlc-docs/inception/requirements/2026-11-11-student-self-grouping.md:25,33`): quy tắc cho phép giữ *đề xuất đã gửi duyệt* khi giảng viên đổi sĩ số, nhưng đề xuất đang `DRAFT` không được phép tiếp tục nhận thêm người vượt `maxSize` rồi gửi duyệt mới.
- **Bước tái hiện**:
  1. Giảng viên bật đợt tự chia nhóm với `minSize=2, maxSize=4`.
  2. `u05.student` tạo đề xuất `QA-W5-OverMax` và mời `u05.student2`, `u05.student3` (`1 + 2 = 3 <= 4`).
  3. Giảng viên giảm `maxSize` từ `4` xuống `2` qua `PUT /api/v1/classes/{classId}/group-formation` (`{"enabled": true, "minSize": 2, "maxSize": 2, "deadline": null, "version": 1}`) → `200`.
  4. `u05.student2` gọi `POST /api/v1/group-proposals/{proposalId}:accept` → `200` (2/2 thành viên).
  5. `u05.student3` gọi `POST /api/v1/group-proposals/{proposalId}:accept`.
  6. `u05.student` gọi `POST /api/v1/group-proposals/{proposalId}:submit` với `{"version": ...}`.
- **Kết quả mong đợi**: Bước 5 bị từ chối với `409 PROPOSAL_FULL` vì đề xuất đã đủ `maxSize=2`; hoặc ít nhất bước 6 không cho gửi duyệt đề xuất `DRAFT` đang vượt `maxSize`.
- **Kết quả thực tế**:
  - Bước 5 trả về `HTTP 200`, đề xuất tăng lên **3 thành viên** trong khi `maxSize = 2`.
  - Bước 6 trả về `HTTP 200`, đề xuất chuyển sang `status: "SUBMITTED"` với 3/2 thành viên.
- **Bằng chứng**: Script tái hiện `.tmp/QA-W5-/test_groups.py` (TEST G2).

### [W5-03] Bỏ qua kiểm tra điều kiện nộp bài cá nhân ở backend (cho phép nộp bài rỗng / thiếu sơ đồ bắt buộc qua API)
- **Mức độ**: High
- **Vai trò / URL**: `STUDENT` — `POST /api/v1/attempts/{attemptId}/submit`
- **Vị trí mã nguồn & quy tắc vi phạm**:
  - `backend/src/main/java/edu/aiplatform/assignmentwork/service/AttemptService.java:206-225` (`submit` chỉ kiểm tra trạng thái bài, hạn nộp và `contentVersion`, **không gọi** `documents.validateForSubmit(...)` hay `submitIssues(...)`)
  - Trong khi đó, `AttemptService.java:458-470` (`submitIssues`) tính danh sách lỗi nộp (`SUBMISSION_EMPTY`, `REQUIRED_DIAGRAMS_MISSING`, `DIAGRAM_EMPTY`, `DIAGRAM_DISABLED`) và trả về cho frontend kèm bình luận *"Kiểm nộp (F6): cùng luật với lúc nộp, trả về cùng lượt để trang báo đúng trước khi bấm Nộp"* — dẫn đến **validation chỉ tồn tại ở frontend**.
  - Đối chiếu với bài nhóm: `GroupSubmissionService.java:92-95` gọi `validate(document, snapshot.document())` và ném `400 GROUP_DOC_SUBMIT_INVALID` khi chưa đủ điều kiện nộp; bài cá nhân thiếu bước kiểm tra tương ứng (vi phạm BR-U08-20 / F6).
- **Bước tái hiện**:
  1. Giảng viên tạo bài tập cá nhân có chấm `QA-W5-EmptySubmit` (`assignmentId=b0ab086e-9063-4b12-9f5d-778a6d233720`) với `requiredDiagrams: {"CLASS": 1}`, 1 phần khung đề, rubric 10 điểm, rồi hoàn tất và phát hành (`OPEN`).
  2. Sinh viên `u05.student` bắt đầu lượt làm bài: `POST /api/v1/assignments/b0ab086e-9063-4b12-9f5d-778a6d233720/attempts` với `{"classId": "3f9ee0e3-42c8-437f-a375-91bce0546a5a"}` → `201`, trả `attemptId=3b4b394e-ad6d-4cd6-8be5-4b0792e4545d`, `contentVersion=0`, và `submitIssues`:
     - `REQUIRED_DIAGRAMS_MISSING`: *"Cần ít nhất 1 sơ đồ CLASS, bài mới có 0"*
     - `SUBMISSION_EMPTY`: *"Bài làm chưa có nội dung của bạn"*
  3. Sinh viên gọi trực tiếp `POST /api/v1/attempts/3b4b394e-ad6d-4cd6-8be5-4b0792e4545d/submit` với body `{"contentVersion": 0}` mà không thêm bất kỳ nội dung hay sơ đồ nào.
- **Kết quả mong đợi**: Backend từ chối nộp tay với `400` và danh sách lỗi (`REQUIRED_DIAGRAMS_MISSING`, `SUBMISSION_EMPTY`), tương tự `GROUP_DOC_SUBMIT_INVALID` ở bài nhóm.
- **Kết quả thực tế**: Backend trả về `HTTP 200` và ghi nhận nộp tay thành công với 0 block, 0 sơ đồ:
  ```json
  {"attemptId": "3b4b394e-ad6d-4cd6-8be5-4b0792e4545d", "attemptNo": 1, "submitMode": "MANUAL", "late": false, "blockCount": 0, "diagramCount": 0}
  ```
- **Bằng chứng**: Script tái hiện `.tmp/QA-W5-/test_assignments_grading.py` (TEST A1).

### [W5-04] API lưu câu trả lời Quiz cho phép gửi nhiều lựa chọn cho câu hỏi chọn một (`MCQ_SINGLE`)
- **Mức độ**: Low
- **Vai trò / URL**: `STUDENT` — `PUT /api/v1/quiz-attempts/{attemptId}/answers`
- **Vị trí mã nguồn & quy tắc vi phạm**:
  - `backend/src/main/java/edu/aiplatform/quizpractice/service/QuizAttemptService.java:118-127` (`saveAnswers`)
  - `backend/src/main/java/edu/aiplatform/quizpractice/model/AttemptSnapshot.java:63-66` (`contains` chỉ kiểm tra các `optionId` có thuộc câu hỏi không, không kiểm tra loại câu `MCQ_SINGLE` chỉ được chọn tối đa 1 đáp án).
  - Ràng buộc chọn 1 đáp án của `MCQ_SINGLE` hiện chỉ có ở giao diện (radio button), backend không chặn khi gửi mảng nhiều phần tử qua API (nếu bị gửi nhầm/can thiệp sẽ lưu cả 2 lựa chọn và bị chấm 0 điểm khi nộp).
- **Bước tái hiện**:
  1. Giảng viên tạo và phát hành quiz `QA-W5-Quiz1` (`quizId=c66cfdbb-56a9-4b82-a7c1-e70c92fcc025`) có câu `MCQ_SINGLE` (đáp án đúng `A`) và `MCQ_MULTI` (đáp án đúng `A, B`).
  2. Sinh viên `u05.student` bắt đầu lượt làm bài (`POST /api/v1/quizzes/{quizId}/attempts`).
  3. Sinh viên gọi `PUT /api/v1/quiz-attempts/{attemptId}/answers` với body:
     ```json
     {"answerVersion": 0, "answers": {"<mcq_single_qid>": ["A", "B"], "<mcq_multi_qid>": ["A", "B"]}}
     ```
- **Kết quả mong đợi**: Backend từ chối với `400 ANSWER_INVALID` vì câu `MCQ_SINGLE` chỉ được chọn tối đa 1 phương án.
- **Kết quả thực tế**: Backend trả về `HTTP 200` (`{"answerVersion": 1, "savedAt": "..."}`) và lưu thành công 2 lựa chọn cho câu `MCQ_SINGLE`.
- **Bằng chứng**: Script tái hiện `.tmp/QA-W5-/test_quizzes.py` (TEST Q2).

### [W5-05] Giảng viên vẫn thay đổi điểm phạt rời trang của Quiz khi lớp đã ở trạng thái `ARCHIVED`
- **Mức độ**: Medium
- **Vai trò / URL**: `TEACHER` — `POST /api/v1/classes/{classId}/quiz-attempts/{attemptId}/penalty:decide`
- **Vị trí mã nguồn & quy tắc vi phạm**:
  - `backend/src/main/java/edu/aiplatform/quizpractice/service/TeacherQuizAttemptService.java:137-160` (`decidePenalty` chỉ gọi `access.requireClass(actor, Actions.QUIZ_CLASS_MANAGE, classId, ...)`, **không kiểm tra** `support.loadClassRef(classId).status() == ClassStatus.OPEN`).
  - Vi phạm quy tắc lớp đã lưu trữ chỉ đọc (**BR-U05 / CLASS_ARCHIVED**): toàn bộ thao tác ghi khác trên lớp `ARCHIVED` (chấm điểm bài tập `GradingAccess.java:28-31`, sửa bài tập, sửa nhóm, sửa quiz) đều bị chặn, nhưng quyết định trừ điểm quiz vẫn cho phép ghi và đổi điểm cuối của sinh viên.
- **Bước tái hiện**:
  1. Trên lớp `QA-W5-C1` (`OPEN`), sinh viên `u05.student3` làm quiz `QA-W5-Quiz1` (bật theo dõi hoạt động & gợi ý trừ 1 điểm/lần rời trang), phát sinh 1 lần rời trang (`HIDDEN` → `VISIBLE`) rồi nộp bài → điểm gốc `5.0`, `suggestedPenalty: 1.0`, `decisionPending: true`.
  2. Chủ nhiệm môn chuyển lớp `QA-W5-C1` sang trạng thái `ARCHIVED` (`PUT /api/v1/manager/classes/{classId}/status` với `{"status": "ARCHIVED", "version": ...}`) → `200`.
  3. Giảng viên gọi `POST /api/v1/classes/{classId}/quiz-attempts/{attemptId}/penalty:decide` với body:
     ```json
     {"decision": "APPLIED", "points": 1.0, "reason": "QA-W5 penalty applied while class is ARCHIVED"}
     ```
- **Kết quả mong đợi**: Backend từ chối với `409 CLASS_ARCHIVED` / `409 GRADING_CLASS_READ_ONLY` vì lớp đã lưu trữ chỉ được xem.
- **Kết quả thực tế**: Backend trả về `HTTP 200`, áp dụng phạt và sửa điểm của sinh viên từ `5.0` xuống `4.0` ngay khi lớp đang `ARCHIVED`:
  ```json
  {"score": 4.0, "penalty": {"rawScore": 5.0, "suggestedPenalty": 1.0, "penaltyPoints": 1.0, "decision": "APPLIED"}}
  ```
- **Bằng chứng**: Script tái hiện `.tmp/QA-W5-/test_quiz_penalty_archived.py` (sau kiểm thử đã mở lại lớp `QA-W5-C1` về `OPEN`).

### [W5-06] Đổi thành viên nhóm sau khi nhóm nộp tay nhưng trước khi bài đóng khiến bản chấm thành viên lệch so với danh sách nhóm thực tế
- **Mức độ**: Medium
- **Vai trò / URL**: `TEACHER` — `PUT /api/v1/classes/{classId}/groups`, `POST /api/v1/assignments/{id}/close`, `PUT /api/v1/evaluations/{id}`, `POST /api/v1/evaluations:publish`
- **Vị trí mã nguồn & quy tắc vi phạm**:
  - `backend/src/main/java/edu/aiplatform/groups/service/ClassGroupService.java:233-339` (`applyDrafts` nhả mục đang giữ và đóng SSE khi đổi thành viên, nhưng không đồng bộ lại các bản `Evaluation` loại `MEMBER` của tài liệu nhóm đã nộp)
  - `backend/src/main/java/edu/aiplatform/groupdocs/service/GroupSubmissionService.java:121-125` (`submitAutomatically` khi bài đóng thấy `document.hasSubmitted() == true` thì chỉ đóng tài liệu mà không gọi lại `evaluation.onGroupSubmitted(...)`)
  - `backend/src/main/java/edu/aiplatform/grading/service/EvaluationLifecycleService.java:99-176` (`onGroupSubmitted` chỉ chạy khi nộp mới với `hash` mới)
  - Hệ quả nghiệp vụ: nếu giảng viên điều chỉnh thành viên nhóm khi bài nhóm vẫn đang `OPEN` (sau khi trưởng nhóm đã nộp thử 1 lần) và nhóm không bấm nộp lại trước khi đóng, **sinh viên đã rời nhóm vẫn được chấm và nhận điểm của nhóm**, còn **sinh viên mới chuyển vào nhóm không có bản đánh giá và không nhận được điểm**.
- **Bước tái hiện**:
  1. Tạo nhóm `QA-W5-G1` gồm `[u05.student (trưởng nhóm), u05.student2]` và bài tập nhóm `QA-W5-GroupAsg` (`OPEN`).
  2. `u05.student` hoàn thành Part 1 và nộp tay tài liệu nhóm `POST /api/v1/group-docs/{docId}/submit` → `200` (tạo bản chấm `GROUP_DOCUMENT` và 2 bản `MEMBER` cho `student` và `student2`).
  3. Khi bài vẫn đang `OPEN`, giảng viên sửa bộ nhóm qua `PUT /api/v1/classes/{classId}/groups`: chuyển `u05.student2` ra khỏi `QA-W5-G1` và thêm `u05.student3` vào `QA-W5-G1` (`[student, student3]`) → `200`.
  4. Giảng viên đóng bài (`POST /api/v1/assignments/{id}/close` → `200`), chấm `QA-W5-G1` được `8.0` điểm (`PUT /api/v1/evaluations/{rootId}` → `200`) và công bố điểm (`POST /api/v1/evaluations:publish` → `200`).
  5. Kiểm tra `GET /api/v1/me/grades?classId={classId}` của `u05.student`, `u05.student2`, `u05.student3`.
- **Kết quả mong đợi**: Hoặc đồng bộ danh sách `MEMBER` theo thành viên hiện tại của nhóm khi bài đóng / khi đổi nhóm trước hạn, hoặc cảnh báo rõ cho giảng viên và cung cấp cơ chế cập nhật thành viên hưởng điểm.
- **Kết quả thực tế**:
  - `u05.student` (trong nhóm): `8.0`
  - `u05.student2` (đã rời nhóm trước khi bài đóng): vẫn nhận `8.0`
  - `u05.student3` (thành viên mới của nhóm trước khi bài đóng): `NO GRADE` (không có bản chấm thành viên)
- **Bằng chứng**: Script tái hiện `.tmp/QA-W5-/test_groupdocs.py` (TEST GD3).

---

## Bảng tổng hợp các ca đã kiểm thử

| Nhóm | Ca kiểm thử | Phương thức / Phạm vi | Kết quả | Ghi chú / Mã lỗi |
| --- | --- | --- | --- | --- |
| Tự chia nhóm (`groups`) | G1: Tạo đồng thời 3 đề xuất trùng tên (không phân biệt hoa thường) | 3x song song `POST /classes/{id}/group-proposals` | **FAIL** | **[W5-01]** (High) — Cả 3 đều `201`, tạo 3 đề xuất trùng tên |
| Tự chia nhóm (`groups`) | G2: Chấp nhận lời mời & gửi duyệt vượt `maxSize` sau khi GV giảm `maxSize` | `PUT /group-formation` → `POST :accept` → `POST :submit` | **FAIL** | **[W5-02]** (Medium) — Đề xuất tăng lên 3/2 và gửi duyệt `200` |
| Tự chia nhóm (`groups`) | G3: 1 SV đồng thời chấp nhận lời mời từ 2 đề xuất khác nhau | 2x song song `POST /group-proposals/{id}:accept` | **PASS** | Chỉ 1 `200`, 1 `404` (`uq_group_proposal_members_active` bảo vệ tốt) |
| Bài tập & Nộp bài (`assignmentwork`) | A1: Nộp tay bài cá nhân rỗng & thiếu sơ đồ bắt buộc qua API | `POST /attempts/{id}/submit` | **FAIL** | **[W5-03]** (High) — `200` với 0 block, 0 sơ đồ dù `submitIssues` báo lỗi |
| Bài tập & Nộp bài (`assignmentwork`) | A2: Bắt đầu đồng thời 5 lần trên bài `PRACTICE` (`maxAttempts=1`) & thử lượt 2 | 5x song song `POST /assignments/{id}/attempts` | **PASS** | Chỉ tạo 1 attempt (`pg_advisory_xact_lock`); lượt 2 trả `409 ATTEMPTS_EXHAUSTED` |
| Bài tập & Nộp bài (`assignmentwork`) | A3: Bắt đầu sau khi đóng bài; sửa lượt đã nộp | `POST /attempts`, `PUT /attempts/{id}/content` | **PASS** | Đều bị chặn `409 SUBMISSION_CLOSED` / `409 ATTEMPT_SUBMITTED` |
| Chấm điểm (`grading`) | A4a: Xem điểm chưa công bố (PENDING / DRAFT) bằng tài khoản SV | `GET /me/grades/attempts/{id}` | **PASS** | Ẩn hoàn toàn `score=null`, `feedback=null` khi chưa `PUBLISHED` |
| Chấm điểm (`grading`) | A4b: Chấm điểm đồng thời 5 request cùng `version` | 5x song song `PUT /evaluations/{id}` | **PASS** | 1x `200`, 4x `409 GRADE_VERSION_CONFLICT` |
| Chấm điểm (`grading`) | A4c: Giới hạn điểm điều chỉnh (`+100`, `-50`) & sửa điểm đã `PUBLISHED` | `PUT /evaluations/{id}` | **PASS** | Điểm được kẹp an toàn trong `[0, maxScore]`, cờ `updated=true` hiển thị đúng |
| Quiz & Luyện tập (`quizzes`, `quizpractice`) | Q1: Bắt đầu đồng thời 5 lần trên Quiz `maxAttempts=1` | 5x song song `POST /quizzes/{id}/attempts` | **PASS** | Chỉ tạo 1 attempt (`lockStart` khóa tốt) |
| Quiz & Luyện tập (`quizzes`, `quizpractice`) | Q2: Lưu nhiều lựa chọn `["A","B"]` cho câu `MCQ_SINGLE` | `PUT /quiz-attempts/{id}/answers` | **FAIL** | **[W5-04]** (Low) — Trả `200`, không kiểm tra giới hạn 1 đáp án ở backend |
| Quiz & Luyện tập (`quizzes`, `quizpractice`) | Q3: Nộp đồng thời 5 lần, ẩn điểm/đáp án khi tắt hiển thị, chặn lượt 2 | 5x `POST /quiz-attempts/{id}/submit`, `POST /attempts` | **PASS** | Idempotent `200`, ẩn đúng `score`/`correct`/`correctOptionIds`, lượt 2 trả `409 NO_ATTEMPTS_LEFT` |
| Quiz & Luyện tập (`quizzes`, `quizpractice`) | Q4: GV quyết định trừ điểm rời trang Quiz khi lớp đang `ARCHIVED` | `POST /classes/{id}/quiz-attempts/{id}/penalty:decide` | **FAIL** | **[W5-05]** (Medium) — Trả `200`, sửa điểm SV từ `5.0 → 4.0` trên lớp chỉ đọc |
| Bài nhóm (`groupdocs`, `groups`) | GD1: 2 thành viên cùng nhận (`claim`) 1 mục đồng thời | 2x song song `POST /sections/{id}:claim` | **PASS** | 1x `200`, 1x `409 SECTION_CLAIMED_BY_OTHER` |
| Bài nhóm (`groupdocs`) | GD2: Thành viên thường nộp bài nhóm; trưởng nhóm nộp bài rỗng | `POST /group-docs/{id}/submit` | **PASS** | Chặn đúng `403 GROUP_DOC_LEADER_ONLY` và `400 GROUP_DOC_SUBMIT_INVALID` |
| Bài nhóm (`groupdocs`, `grading`) | GD3: Đổi thành viên nhóm sau khi nhóm đã nộp tay, trước khi đóng bài | `PUT /groups` → `POST /close` → chấm & công bố | **FAIL** | **[W5-06]** (Medium) — SV rời nhóm vẫn được `8.0`, SV mới không có điểm |
| Nhóm (`groups`) | GD4: 2 thành viên cùng gửi yêu cầu đổi trưởng nhóm đồng thời | 2x song song `POST /groups/{id}/leader-requests` | **PASS** | 1x `201`, 1x `409` (unique index hoạt động tốt) |
| Học vụ & Đề mẫu (`academics`, `assignments`) | T1: Tạo đồng thời 3 đề mẫu môn học trùng tiêu đề | 3x song song `POST /subjects/{id}/assignments` | **PASS** | 1x `201`, 2x `409` |
| Học vụ (`academics`) | AC1: Tạo đồng thời 3 lớp trùng mã lớp | 3x song song `POST /manager/classes` | **PASS** | 1x `201`, 2x `409 CLASS_EXISTS` |
| Học vụ (`academics`) | AC2: Biên ngày bắt đầu (`1999-12-31`, `2100-01-01`) & quy tắc học kỳ `BL5` | `POST /manager/classes` | **PASS** | Chặn `400 INVALID_CLASS_START_DATE`; `2026-04-01` → `SP26-BL5` đúng BR |
| Học vụ (`academics`) | AC3: Ghi danh đồng thời 1 SV vào 2 lớp `OPEN` cùng môn | 2x song song `POST /manager/classes/{id}/enrollments` | **PASS** | 1x `RESTORED`, 1x `IN_OTHER_CLASS` (khóa tài khoản + khóa môn tốt) |
| Bài tập (`assignments`) | AC4: Sửa đồng thời thông tin bài tập cùng `version` | 5x song song `PATCH /assignments/{id}` | **PASS** | 1x `200`, 4x `409` |
| Ngân hàng câu hỏi (`quizzes`) | QB1 & QP1: Tạo đồng thời câu hỏi / đề xuất câu hỏi trùng nội dung | 3x song song `POST /questions`, `POST /question-proposals` | **PASS** | 1x `201`, 2x `409` |

---

## Phần chưa kiểm thử được trên stack thực tế (kèm lý do)

1. **Thực thi tác vụ AI thật & quyết toán quota token (`QuotaReservationService`, `GradingProposalTransactions.acceptProposal`, `PracticeFeedbackService.handleReadyResult`)**: Không sửa cấu hình kết nối AI toàn hệ thống và không gọi provider AI ngoài theo quy tắc môi trường; tuy nhiên qua đọc mã nguồn cho thấy `QuotaReservationService.reserve` khóa cửa sổ theo thứ tự `GLOBAL` rồi `accountId` (`lockWindow`), và `GradingProposalTransactions.acceptProposal` khóa `evaluationRepository.lockById(evaluationId)` và kiểm tra `status == "PENDING"` nên tránh áp dụng kết quả AI hai lần.
2. **Tự nộp theo lịch (`AutoSubmitScanner`, `GroupAutoSubmitScanner`, `QuizAutoSubmitScanner`) tại mốc quá hạn + 30 giây ân hạn**: Không đổi đồng hồ hệ thống server vì dùng chung với W1–W4; qua đọc mã nguồn các scanner đều dùng khóa `lockSubmission` + `findForUpdate` và câu lệnh cập nhật có điều kiện trạng thái `IN_PROGRESS`.
3. **Phân bố điểm (`GradeDistributionCalculator`) ngưỡng k-anonymity `n >= 20`, `bucket >= 5`**: Chỉ có 5 tài khoản sinh viên dùng chung nên không tạo đủ 20 sinh viên có điểm công bố; đọc mã nguồn tại `GradeDistributionCalculator.java:13-31` và `GradebookService.java:405-422` xác nhận đúng quy tắc lọc `PUBLISHED` và ngưỡng ẩn danh.

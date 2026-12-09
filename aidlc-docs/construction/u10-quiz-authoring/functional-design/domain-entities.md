# U10 Quiz Authoring — domain-entities

**AS-BUILT sync 2026-10-30:** [as-built-baseline.md](../code/as-built-baseline.md); source-observed, không phải fresh test/runtime acceptance.


> Current source baseline 2026-10-30, staging@794a4053; ownership theo unit-of-work hiện hành. Có implementation source; chưa chạy lại runtime acceptance trong đợt sync. Ước lượng và kết quả có ngày cũ giữ theo phạm vi lịch sử.

**Primary UC:** 46, 47, 48. **Primary stories:** US-ASM-006, US-QBK-002; phần Quiz của US-ASM-001. **Requirements:** FR-006, FR-007, FR-016, FR-017, FR-027, FR-028.

Nguồn: [Inception catalog](../../../inception/requirements/use-cases.md), [stories](../../../inception/user-stories/stories.md), [requirements](../../../inception/requirements/requirements.md).

Thiết kế độc lập công nghệ.

## 1. Tổng quan

| Entity | Loại | Lưu ở |
|---|---|---|
| `Question` | Aggregate root, một dòng là một phiên bản câu (ngân hàng hoặc câu riêng của Quiz) | `questions` |
| `Quiz` | Aggregate root, một dòng là một version của Quiz | `quizzes` |
| `QuizItem` | Câu trong Quiz (ghim phiên bản) | `quiz_items` |
| `QuizAiDraft` | Đề xuất câu từ AI hoặc MCP | `quiz_ai_drafts` |

U10 không sở hữu: lượt làm Quiz và kết quả (U11), tài liệu tham khảo (U13), môn, lớp (U04, U05), kết nối AI (U06).

## 2. `Question`

| Thuộc tính | Kiểu | Ràng buộc |
|---|---|---|
| `id`, `lineageId`, `versionNo` | | Duy nhất (`lineageId`, `versionNo`) |
| `scope` | enum | `BANK` (có `subjectId`), `QUIZ` (có `quizId`, câu riêng) |
| `type` | enum | `MCQ_SINGLE`, `MCQ_MULTI` |
| `stem`, `explanation` | markdown ≤ 20.000 | |
| `options` | danh sách | 2–6 mục (`id`, `text`), không trùng |
| `correctOptionIds` | danh sách | Đúng 1 với `MCQ_SINGLE`, ≥ 1 với `MCQ_MULTI` |
| `defaultPoints` | số (6,2) | > 0 |
| `difficulty`, `tags` | enum, danh sách | `EASY`, `MEDIUM`, `HARD`; ≤ 10 tag |
| `status` | enum | `DRAFT`, `ACTIVE`, `RETIRED` (câu riêng của Quiz chỉ `DRAFT`, khóa theo Quiz) |
| `createdBy`, `createdAt`, `updatedAt`, `version` | | Khóa lạc quan |

```mermaid
stateDiagram-v2
    [*] --> DRAFT: Tạo, nhập tệp, AI đề xuất hoặc sửa bản ACTIVE
    DRAFT --> ACTIVE: Kích hoạt
    ACTIVE --> RETIRED: Ngưng dùng
    DRAFT --> [*]: Xóa khi chưa từng kích hoạt
```

**Text alternative**: Câu ngân hàng tạo ra ở `DRAFT` (tạo tay, nhập tệp, chấp nhận đề xuất AI, hoặc sửa một bản đã kích hoạt). Kích hoạt thì `ACTIVE` và không sửa được nữa. Ngưng dùng thì `RETIRED`, Quiz đã ghim vẫn dùng. Bản nháp chưa từng kích hoạt thì xóa được.

## 3. `Quiz` và `QuizItem`

| Thuộc tính | Ràng buộc |
|---|---|
| `id`, `scope` (`CLASS`, `SUBJECT`), `classId` (chỉ `CLASS`), `subjectId` (luôn có) | |
| `sourceQuizId`, `origin` (`MANUAL`, `CLONE`, `NEW_VERSION`, `CLASS_COPY`), `versionNo` | |
| `title` (≤ 200), `instructions` (≤ 5.000), `instructionsDocument` (FormattedText tùy chọn) | Lưu plain text tương thích cùng JSONB định dạng; xem delta 2026-11-09 bên dưới |
| `settings` | `shuffleQuestions`, `shuffleOptions`, `timeLimitMinutes` (trống hoặc 1–300), `maxAttempts` (1–10 hoặc trống là không giới hạn), `showScoreAfterSubmit`, `showCorrectAnswers` (`NEVER`, `AFTER_SUBMIT`) |
| `activityMonitoringEnabled`, `activityNotice` | Mặc định tắt |
| `paperMode` | `FIXED`, `GENERATED` (BR-U10-17) |
| `status` | `DRAFT`, `OPEN`, `RETIRED` |
| `publishedAt`, `retiredAt`, `retiredReason`, `createdBy`, `version` | |
| `QuizItem` | `quizId`, `questionId` (phiên bản ghim), `position`, `points` (> 0); khóa (`quizId`, `questionId`) |
| `DrawRule` | `quizId`, `position`, `tag`, `difficulty` (tùy chọn), `questionCount`, `pointsEach` (BR-U10-17) |

```mermaid
stateDiagram-v2
    [*] --> DRAFT: Tạo, nhân bản, copy hoặc version mới
    DRAFT --> OPEN: Phát hành
    OPEN --> OPEN: Sửa Quiz đang mở
    DRAFT --> RETIRED: Lưu trữ
    OPEN --> RETIRED: Lưu trữ hoặc version mới
    RETIRED --> DRAFT: Mở lại, publishedAt null
    RETIRED --> OPEN: Mở lại Quiz đã phát hành
```

**Text alternative**: Tạo DRAFT, phát hành OPEN. Sửa OPEN giữ OPEN. Lưu trữ mọi trạng thái chưa RETIRED; mở lại về DRAFT khi publishedAt null, ngược lại OPEN; service kiểm version/container ACTIVE. Snapshot/lượt cũ vẫn được giữ.

## 4. `QuizAiDraft`

`id`, `target` (`QUIZ` kèm `quizId`, hoặc `BANK` kèm `subjectId`), `origin` (`AI_TASK`, `MCP`), `taskId`, `status` (`PENDING`, `READY`, `ACCEPTED`, `DISCARDED`, `FAILED`), `proposal` (danh sách câu đề xuất), `provenance` (người yêu cầu, nguồn, provider, model, tài liệu và version, nhãn agent), `baseVersion`, `createdBy`, `createdAt`, `decidedAt`.

## 5. Contract

### Interface U10 cung cấp

| Interface | Phương thức | Dùng bởi | Dùng để |
|---|---|---|---|
| `IQuizQuery` | `listForClass(classId)` → Quiz `OPEN` của lớp và của môn; `getStudentView(quizId)` → câu, lựa chọn, cài đặt, không có đáp án (Quiz sinh đề không có câu, chỉ có số câu); `drawPaper(quizId, seenQuestionIds, seed)` → đề cho lượt mới; `getPaper(quizId, questionPoints)` → đề theo câu đã lưu trong lượt; `get(quizId)` | U11 | Hiện Quiz và lập đề cho người học |
| `IQuizScoring` | `score(quizId, answers)` → đúng sai và điểm từng câu, tổng; `answerReview(quizId)` → đáp án, giải thích | U11 | Chấm theo đáp án ghim mà đáp án không rời U10; hiện đáp án sau khi nộp theo cài đặt |
| Sự kiện `quiz.published` | - | U14 | Báo Quiz mới trong app |
| `TeacherClassTab` (contract của U05, U10 cài); `NavEntry` (contract của U01, U10 cài) | - | U05, U01 | Phần đề xuất câu vào ngân hàng ở tab Học liệu của lớp (`QuestionProposalsSection`); mục Ngân hàng câu hỏi trên menu bên của Subject Manager. Không cài `SubjectSummarySection`: số câu hỏi, Quiz xem ở Question List, Quiz List |
| `IAiTaskResultHandler` cho `QUIZ_QUESTION_DRAFT`, `IMcpToolProvider` (contract của U06, U10 cài) | - | U06 | Nhận câu đề xuất; tool `list_quizzes`, `read_quiz_context`, `save_quiz_draft`, `create_quiz_draft` |
| Component `McqEditor` | - | Frontend U10 | Soạn câu trắc nghiệm, dùng ở Question Detail và câu riêng của Quiz |

### Contract U10 khai báo (unit khác cài)

| Contract | Phương thức | Unit cài | Dùng để |
|---|---|---|---|
| `IQuizLifecycleListener` | `onRetired(quizId)` | U11 | Tự nộp lượt đang làm trong cùng transaction ngưng Quiz hoặc phát hành version mới |
| `IQuizLifecycleListener` | `onVersionCreated(sourceQuizId, newQuizId)` | U13 (`QuizModuleHandler`) | Gắn version mới vào module của Quiz nguồn trong cùng transaction (KAN-305) |
| `IQuizAttemptPresence` | `hasAttempts(quizId)` | U11 (`QuizAttemptPresence`) | Chặn sửa câu của Quiz `OPEN` đã có lượt làm (BR-U10-13); thêm 2026-11-01 |
| Slot frontend `QuizDetailSection` | - | U11 | Lượt làm và dữ liệu hoạt động của lượt trên Quiz Detail cho giảng viên |
| Slot frontend `QuizRowAction` | - | U11 | Số sinh viên đã làm trên dòng Quiz ở tab Đánh giá |

Chưa có U11 thì listener rỗng và Quiz Detail không có phần lượt làm.

### Interface U10 dùng

| Interface | Unit | Dùng để |
|---|---|---|
| `IAuthorization` | U01 | Kiểm R2, R3/R4 |
| `IAudit` | U02 | Audit |
| `IEventPublisher`, `ISettings` | U03 | Sự kiện `quiz.published`; retention activity cố định 1 ngày, không kiểm setting cũ |
| `ISubjectQuery` | U04 | Môn còn `ACTIVE`, môn được giao |
| `IClassAccess` | U05 | Lớp, giảng viên, môn của lớp |
| `IAiTask`, `IReferenceMaterial` | U06 | Task AI soạn câu; chữ tài liệu tham khảo (U13 cài) |

## 6. API

| API | UC |
|---|---|
| `GET`, `POST /api/v1/subjects/{subjectId}/questions`; `POST .../questions:import`; `POST .../question-ai-drafts` | 46, 47 |
| `GET`, `PATCH`, `DELETE /api/v1/questions/{id}`; `POST .../versions`, `/activate`, `/retire` | 46, 47 |
| `GET`, `POST /api/v1/subjects/{subjectId}/quizzes`; `GET`, `POST /api/v1/classes/{classId}/quizzes` | 48 |
| `GET /api/v1/classes/{classId}/quiz-copy-sources`, `POST .../quizzes:copy` | 48 |
| `GET`, `PATCH`, `DELETE /api/v1/quizzes/{id}`; `PUT .../items`; `POST .../items:random-preview`; `POST .../inline-questions`, `PATCH`, `DELETE .../inline-questions/{questionId}` | 48 |
| `POST /api/v1/quizzes/{id}/ai-drafts`, `GET .../ai-drafts/{draftId}`, `POST .../ai-drafts/{draftId}:accept`, `:discard` | 47, 48 |
| `POST /api/v1/quizzes/{id}/publish`, `/retire`, `/reopen`, `/clone`, `/versions` | 48 |

## Source behavior delta — 2026-10-30

Quiz có DRAFT/OPEN/RETIRED (bỏ REVIEWED 2026-11-01). Quiz.edited giữ OPEN khi sửa quiz OPEN chưa có lượt làm; OPEN đã có lượt làm thì không sửa câu (409 QUIZ_HAS_ATTEMPTS, tạo version mới), thông tin chung vẫn sửa được; Retire mọi trạng thái chưa RETIRED, lý do trống mặc định Lưu trữ. Reopen RETIRED về DRAFT nếu publishedAt null, ngược lại OPEN; đã phát hành mà chuỗi version có bản khác đang OPEN thì 409 QUIZ_OTHER_VERSION_OPEN; điều kiện service vẫn áp dụng. Sinh đề theo tag: BR-U10-17.

[Source/API/schema/test inventory](../code/as-built-baseline.md). Các rule và test cũ trái delta này là thiết kế trước baseline; không tiếp tục áp điều kiện cũ vào AS-BUILT.

## Legacy publication reconciliation

V20261030_1810 permits RETIRED with null publishedAt. Old equal-time retired rows require successful QUIZ_PUBLISHED audit for the exact QUIZ object to keep publication; unproven rows get `publishedAt = null`. New real same-instant publication stays non-null. QuizView now carries nullable publishedAt; subject teacher/module visibility and new-version require actual publication for RETIRED.

## Delta 2026-11-01: câu đề xuất và chống trùng

`Question.status` thêm `PENDING`, `REJECTED` (câu giảng viên đề xuất, BR-U10-09). `questions` thêm `content_hash`, `normalized_stem` (BR-U10-08), repository tự ghi khi lưu nội dung. Bảng mới: `question_reviews` (mỗi lần duyệt hoặc từ chối), `question_proposals` (lớp gửi đề xuất), `quiz_draw_rules`. `QuizSettings` thêm `leavePenalty`. Tắt `Quiz.referenceMaterialIds`.

## Delta mô tả và AI request — 2026-11-09

`instructionsDocument` là shared FormattedText (schema/giới hạn block và run như U13, plain text tối đa 5.000 ký tự), lưu JSONB nullable qua `quizzes/V20261109_2201__quiz_formatted_instructions.sql`. Giữ plain instructions cho client cũ; giữ document khi sửa cấu hình, clone/version/copy và vòng đời quiz. `QuizStudentView` và U11 `PracticeQuizDetail` truyền document để hiển thị, không thay đổi chấm điểm hoặc snapshot câu của lượt làm.

HTTP draft quiz và ngân hàng nhận source thiếu/null để U06 tự chọn nguồn API; provider null hợp lệ trong chế độ tự chọn. MaterialIds là tài liệu tham khảo riêng, không thay cho source. Provenance lưu source AUTO khi tự chọn và sourceWarnings cho nguồn bị cắt/bỏ trống; đây không phải bằng chứng về provider thực tế đã chạy. Mọi nguồn chọn đều hết chữ: FAILED/MATERIAL_TEXT_UNAVAILABLE trước provider. [HTTP regression](../../build-and-test/2026-11-09/2026-11-09-quiz-http-auto-source-fix.md).

## Draft request và metadata liên quan — 2026-11-09

instructions thiếu/null/trống hợp lệ nếu materialIds không rỗng; DraftRequest chuẩn hóa thành “Tạo quiz theo nội dung tài liệu đã chọn.” Không có cả yêu cầu lẫn tài liệu vẫn bị từ chối. Không bỏ kiểm quyền/hasText/giới hạn nguồn.

Schema kết quả cho task mới thêm requestMatchesSources boolean bắt buộc; parseOutput vẫn nhận task schema cũ thiếu field này. False cùng tài liệu đã chọn được ánh xạ thành sourceWarnings có nội dung cố định, giữ cảnh báo cắt nguồn và lưu trong provenance khi PENDING chuyển READY. Không thêm cột hoặc endpoint; task cũ không được đánh giá lại tự động. Chỉ là đánh giá model; người soạn kiểm nội dung trước khi chấp nhận. [Evidence](../../build-and-test/2026-11-09/2026-11-09-ai-quiz-review-followup.md).

## Mismatch retry state — 2026-11-10

provenance thêm requestedType/requestedDifficulty khi có, sourceRetryPending và sourceRetryAttempted; tái dùng requestedCount, materials, source/provider. Không lưu thêm prompt tùy chỉnh. Output task mới có questionsMatchSources cùng requestMatchesSources; legacy thiếu field vẫn đọc được. Nhánh lệch: PENDING (proposal rỗng, retryPending) → task tạo lại PENDING (retryAttempted) → READY hoặc FAILED; retry tối đa một lần. taskId đổi sang task tạo lại, kết quả/lỗi trễ của task trước bị bỏ qua. Không thêm migration.

QuizSourceRetry tách transaction khỏi callback/read caller, khóa qua IQuizAiDraftRepository.findForUpdate; AiTask submit/job và retry metadata commit cùng nhau. Catch lỗi sau rollback để lưu FAILED độc lập. [Test transaction/lock](../../build-and-test/2026-11-10/2026-11-10-ai-source-grounding-fix.md).

# U10 Quiz Authoring — frontend-components

**AS-BUILT sync 2026-10-30:** [as-built-baseline.md](../code/as-built-baseline.md); source-observed, không phải fresh test/runtime acceptance.


> Current source baseline 2026-10-30, staging@794a4053; ownership theo unit-of-work hiện hành. Có implementation source; chưa chạy lại runtime acceptance trong đợt sync. Ước lượng và kết quả có ngày cũ giữ theo phạm vi lịch sử.
> Cập nhật 2026-10-17 theo design G21 (bản 17/10, 123 artboard): màn, popup, trường và thao tác lấy theo design; chỗ design khác quy tắc nghiệp vụ thì giữ quy tắc. Chỉ sửa tài liệu.

**Primary UC:** 46, 47, 48. **Primary stories:** US-ASM-006, US-QBK-002; phần Quiz của US-ASM-001. **Requirements:** FR-006, FR-007, FR-016, FR-017, FR-027, FR-028.

Nguồn: [Inception catalog](../../../inception/requirements/use-cases.md), [stories](../../../inception/user-stories/stories.md), [requirements](../../../inception/requirements/requirements.md).

Design: [Nền tảng học tập – 45 màn theo screen flow G21](https://claude.ai/artifact/M5RgKNauBqdxM7GUTRwau4), bản 17/10/2026; `#n` là số màn, mã trong ngoặc (ví dụ `a02`) là artboard.

## 1. Màn hình theo design

| # | Màn (artboard) | Component | UC | Role |
|---|---|---|---|---|
| 19 | Question List (`m07`), popup Nhập Excel (`m07b`), Tạo nháp bằng AI (`m07c`) | `QuestionListPage`, `QuestionImportDialog`, `QuestionAiDraftDialog` | 46, 47 | Subject Manager |
| 20 | Question Detail (`m08`) | `QuestionDetailPage` | 46, 47 | Subject Manager |
| 21 | Quiz List (`m12`) | `SubjectQuizListPage` | 48 | Subject Manager |
| 22 | Quiz Detail (`t10`), popup Lấy từ ngân hàng: chọn tay (`t10b`), bốc ngẫu nhiên (`t10d`) | `QuizDetailPage`, `BankQuestionPicker` | 48 | Người có quyền với Quiz; giảng viên lớp chỉ xem Quiz của môn |
| 32 | Teacher Class Detail tab Đánh giá, phần Quiz (`t21`) | `ClassQuizzesSection` | 48 | Teacher, Subject Manager được giao dạy |
| 17, 18 | Số câu hỏi, Quiz trên Manager Dashboard, My Subject (`m11`, `m01`) | Không có component riêng: số liệu xem ở `QuestionListPage`, `SubjectQuizListPage` | 46, 48 | Subject Manager |

Tab "Lượt làm của sinh viên" trên Quiz Detail (`t10c`) do U11 gắn. U10 đăng ký `NavEntry` "Ngân hàng câu hỏi" (Subject Manager); trang Quiz không còn trên menu bên (yêu cầu 29/10). `ClassQuizzesSection` tạm không gắn vào trang lớp; tab Học liệu của lớp gắn `QuestionProposalsSection`.

## 2. Cây component

```
app/manager/questions/           QuestionListPage     #19 Question List
  QuestionFilters, QuestionTable
  QuestionImportDialog                                tệp mẫu, kết quả từng dòng
  QuestionAiDraftDialog                               yêu cầu, tài liệu, AiSourcePicker (U06), chấp nhận từng câu
app/manager/questions/[id]/      QuestionDetailPage   #20 Question Detail
  McqEditor, QuestionMetaPanel (độ khó, thẻ), QuestionVersionPanel, QuestionStateActions
app/manager/quizzes/             SubjectQuizListPage  #21 Quiz List
(TeacherClassTab "evals" của U05)
  ClassQuizzesSection                                 dòng Quiz của lớp và của môn trong bảng tab Đánh giá; Tạo Quiz, Copy Quiz lớp khác
    (vùng QuizRowAction cho U11)
app/quizzes/[id]/                QuizDetailPage       #22 Quiz Detail
  (thanh trên của QuizDetailPage)                     tên, nhãn trạng thái, phiên bản, "Đã lưu", nút thao tác, Thao tác khác
  QuizItemList                                        thứ tự, nguồn câu, điểm, tổng điểm
  BankQuestionPicker                                  chọn tay, bốc ngẫu nhiên
  InlineQuestionDialog                                dùng McqEditor
  QuizAiDraftPanel                                    AiSourcePicker, AiTaskStatus (U06), chấp nhận từng câu
  QuizSettingsPanel, DrawRulesPanel
  QuizPreviewDialog; nút Phát hành, Lưu trữ, Mở lại, Tạo phiên bản mới, Xóa (viết trong QuizDetailPage)
  (vùng QuizDetailSection cho U11: tab Lượt làm của sinh viên)
```

## 3. Component và API

| Component | API | Hành vi |
|---|---|---|
| `QuestionListPage` | `GET /api/v1/subjects/{subjectId}/questions` | "Ngân hàng câu hỏi"; đường dẫn "Ngân hàng câu hỏi môn › mã môn"; nút chọn môn; Nhập Excel, Tạo nháp bằng AI, Thêm câu hỏi; tab Tất cả, Một đáp án, Nhiều đáp án; lọc Độ khó, Trạng thái; ô "Lọc theo nội dung hoặc thẻ"; cột Câu hỏi, Loại, Độ khó, Trạng thái (Nháp, Đang dùng, Ngưng; cờ "có bản nháp mới"), Cập nhật; phân trang; ghi chú "Sửa câu đang dùng sẽ mở bản nháp mới; quiz đã phát hành giữ phiên bản đã ghim." |
| `QuestionImportDialog` | `POST .../questions:import` | "Tệp Excel .xlsx theo mẫu: nội dung, loại, các lựa chọn, đáp án đúng, độ khó, thẻ"; ô tệp, Chọn tệp khác, Tải tệp mẫu; nhãn đếm số dòng, hợp lệ, lỗi; "Câu nhập vào ở trạng thái Nháp."; bảng Dòng, Câu hỏi, Số lựa chọn, Kết quả (Hợp lệ, hoặc lý do như cần 2–6 lựa chọn, loại không hỗ trợ); Hủy, Nhập n câu hợp lệ |
| `QuestionAiDraftDialog` | `POST .../question-ai-drafts` | Yêu cầu*, Tài liệu tham khảo (chỉ học liệu đã trích chữ), Nguồn AI đang chọn kèm "Đổi nguồn" (`AiSourcePicker`); Đề xuất (đã chấp nhận / tổng): mỗi câu có nội dung, lựa chọn, đáp án đúng, nút Bỏ, Chấp nhận; "Câu được chấp nhận vào ngân hàng ở trạng thái Nháp; bạn kiểm tra lại trước khi kích hoạt."; Đóng, Lưu n câu đã chấp nhận; không tự kích hoạt |
| `QuestionDetailPage` | `GET`, `PATCH`, `DELETE /api/v1/questions/{id}`; `POST .../versions`, `/activate`, `/retire` | Nút quay lại; "Chi tiết câu hỏi" kèm nhãn trạng thái và phiên bản; đường dẫn; nút Kích hoạt (câu Nháp) hoặc Ngưng (câu Đang dùng), Lưu thay đổi. Câu đang dùng: hộp "Câu này đang dùng trong n quiz. Lưu thay đổi sẽ mở bản nháp mới; quiz đã phát hành vẫn dùng phiên bản đã ghim." |
| `McqEditor` | như trên | Loại câu hỏi (Một đáp án, Nhiều đáp án), Nội dung câu hỏi*, Các lựa chọn (2–6) có nút chọn đáp án đúng, Thêm lựa chọn, Điểm (mặc định), Giải thích (tùy chọn); kiểm số lựa chọn, đáp án ngay trên form |
| `QuestionMetaPanel`, `QuestionVersionPanel` | như trên | "Phân loại": Độ khó (Dễ, Trung bình, Khó), Thẻ (tối đa 10). "Trạng thái": trạng thái, phiên bản · ngày, người tạo, số quiz đang dùng |
| `SubjectQuizListPage` | `GET /api/v1/subjects/{subjectId}/quizzes` | "Quiz", ghi chú "Quiz của môn chỉ dùng để luyện tập (Practice): không có lịch, không vào sổ điểm."; nút chọn môn, Tạo quiz; tab Tất cả, Nháp, Đang mở, Lưu trữ; ô tìm; cột Quiz, Số câu, Thời gian, Trạng thái, Cập nhật |
| `ClassQuizzesSection` | `GET /api/v1/classes/{classId}/quizzes`, `GET .../quiz-copy-sources`, `POST .../quizzes:copy` | Trong bảng chung của tab Đánh giá (cùng phần Bài tập của U07): nút Tạo Quiz, Copy Quiz từ lớp khác; dòng Quiz (tên, "Quiz · Practice"), Phạm vi (Của môn, Của lớp), Trạng thái, cột Bài nộp do U11 gắn (số sinh viên đã làm); Quiz của môn chỉ xem |
| `QuizDetailPage` | `GET`, `PATCH /api/v1/quizzes/{id}`; `/publish`, `/retire`, `/reopen`, `/versions` | Đường dẫn "Quiz", tên, nhãn trạng thái, phiên bản, "Đã lưu hh:mm"; Xem trước, Lưu, Phát hành thẳng từ Nháp (BR-U10-21); Mở lại Quiz đã lưu trữ; Lưu trữ, Xóa (chỉ bản nháp); Tạo phiên bản mới (Quiz đang mở hoặc đã lưu trữ sau khi phát hành, mở bản nháp mới; KAN-305); version từ 2 hiện nhãn "Phiên bản n"; phát hành version mới báo trước rằng bản đang mở được lưu trữ và bài đang làm dở được nộp; nhân bản nằm ở popup Tạo học liệu ("Tạo từ quiz cũ"); lỗi phát hành hiện theo câu; giảng viên có thêm tab Lượt làm của sinh viên (U11) |
| `QuizItemList`, `InlineQuestionDialog` | `PUT .../items`, `.../inline-questions` | "Câu hỏi (n)", tổng điểm; mỗi câu: thứ tự, loại, nguồn ("Từ ngân hàng · vN" hoặc câu riêng của Quiz), điểm, nội dung, lựa chọn và đáp án đúng; Thêm câu, Lấy từ ngân hàng, Tạo nháp bằng AI; `409` báo tải lại |
| `BankQuestionPicker` | `GET /api/v1/subjects/{subjectId}/questions`, `POST .../items:random-preview` | Popup "Lấy câu hỏi từ ngân hàng", hai tab. Chọn tay: lọc Độ khó, Thẻ, ô tìm; bảng chọn nhiều (Câu hỏi, Loại, Độ khó, Thẻ); chỉ câu Đang dùng, ẩn câu đã có trong quiz; "Đã chọn n câu"; Thêm n câu. Bốc ngẫu nhiên: Số câu, Độ khó, Thẻ, Bốc thử ("Có n câu phù hợp"), bảng xem trước; Lưu n câu vào quiz (chỉ xem trước, lưu mới ghim phiên bản) |
| `QuizSettingsPanel` | `PATCH /api/v1/quizzes/{id}` | "Cấu hình": Hướng dẫn (tùy chọn), Thời gian làm bài (phút, 1–300 hoặc để trống), Số lượt tối đa (1–10 hoặc không giới hạn), Hiện điểm sau khi nộp (công tắc), Hiện đáp án (Không bao giờ, Sau khi nộp), Đảo thứ tự câu, Đảo thứ tự lựa chọn, Ghi nhận hoạt động kèm Lời báo cho sinh viên, Tổng điểm. Không còn Gắn với học liệu (BR-U10-11) |
| `QuizAiDraftPanel` | `.../ai-drafts` | Chấp nhận từng câu; không tự kích hoạt |
| `QuizPreviewDialog` | `GET /api/v1/quizzes/{id}` | Xem như sinh viên, không hiện đáp án |

Route `/manager/*` cho Subject Manager, `/quizzes/*` cho Teacher, Subject Manager (dùng `RoleGuard` của U01). Backend vẫn kiểm quyền thật.

| Slot U10 khai báo | Unit gắn | Dùng để |
|---|---|---|
| `QuizDetailSection` | U11 | Tab Lượt làm của sinh viên trên Quiz Detail |
| `QuizRowAction` | U11 | Số sinh viên đã làm trên dòng Quiz ở tab Đánh giá |

## Source behavior delta — 2026-10-30

Quiz có DRAFT/OPEN/RETIRED (bỏ REVIEWED 2026-11-01). Quiz.edited giữ OPEN khi sửa quiz OPEN chưa có lượt làm; OPEN đã có lượt làm thì không sửa câu (409 QUIZ_HAS_ATTEMPTS, tạo version mới), thông tin chung vẫn sửa được; Retire mọi trạng thái chưa RETIRED, lý do trống mặc định Lưu trữ. Reopen RETIRED về DRAFT nếu publishedAt null, ngược lại OPEN; đã phát hành mà chuỗi version có bản khác đang OPEN thì 409 QUIZ_OTHER_VERSION_OPEN; điều kiện service vẫn áp dụng. Sinh đề theo tag: BR-U10-17.

[Source/API/schema/test inventory](../code/as-built-baseline.md). Các rule và test cũ trái delta này là thiết kế trước baseline; không tiếp tục áp điều kiện cũ vào AS-BUILT.

## Quiz reopen HTTP/UI — source 2026-10-30

QuizController POST `/api/v1/quizzes/{id}/reopen` nhận expected version; frontend chỉ hiển thị thao tác theo trạng thái/quyền trả từ server. Source service kiểm RETIRED, version và active container. Retire reason trống dùng Lưu trữ; không trình bày lý do là bắt buộc trên mọi nhánh. Actor-scope/version errors vẫn phải hiển thị, không tự retry mutation.

## Delta 2026-11-01

| Thành phần | Nội dung |
|---|---|
| `QuizDetailPage` | Bỏ nút Duyệt; Phát hành từ nháp kèm hộp xác nhận số câu, tổng điểm; Quiz sinh đề ẩn danh sách câu |
| `DrawRulesPanel` | "Cách lập đề": đề cố định hoặc sinh đề; bảng quy tắc, gợi ý thẻ kèm số câu trong kho theo độ khó, cảnh báo ngay khi quy tắc cần nhiều câu hơn kho (ước tính từng quy tắc, vẫn cho lưu, backend quyết định khi phát hành), tổng câu và điểm, "Xem thử đề mẫu" |
| `QuizSettingsPanel` | Thêm "Gợi ý trừ điểm khi rời trang" khi bật ghi nhận hoạt động; bỏ trường tài liệu ẩn |
| `QuestionListPage` | Lọc từ URL `?status=`; lọc Chờ duyệt thì duyệt, từ chối hàng loạt; lọc Nháp thì kích hoạt hàng loạt; nút "Câu trùng" |
| `QuestionDetailPage` | Câu `PENDING` chỉ duyệt hoặc từ chối kèm lý do; `SimilarQuestionsAlert`; cảnh báo Quiz thiếu câu khi ngưng |
| `QuizDetailPage`, slot `QuizDetailSection` | Slot này trước đây đăng ký mà chưa render nên giảng viên không thấy lượt làm; nay render theo lớp của Quiz hoặc `classId` |
| `QuestionProposalsSection` | Tab Học liệu của lớp (`teacherClassTabs`): đề xuất câu, xem kết quả, sửa và gửi lại, rút đề xuất; nút "Đề xuất vào ngân hàng" trên câu riêng của Quiz lớp |
| `AiDrafts` | Đổi nhãn thành "Tài liệu nguồn cho AI" |


## Soạn tại chỗ và nguồn AI — 2026-11-09

QuizDetailPage đặt soạn tay, chọn ngân hàng và soạn AI ngay trong khung Câu hỏi; sửa câu mở trong chính thẻ câu đó. Dùng lại validation và API cũ, không mở modal ở các đường soạn của quiz. Đang lưu thì khóa đổi chế độ; lỗi giữ form và yêu cầu AI để thử lại. Bảo vệ nội dung chưa lưu khi chuyển mode, bấm liên kết, đóng trang hoặc Back/Forward. Hộp xem trước/phát hành và các popup ngoài phạm vi vẫn giữ.

Dropdown tài liệu AI có tìm kiếm, chọn nhiều, chip bỏ chọn, bộ đếm 10 và lý do tài liệu không dùng được. Nguồn API AI vẫn tự chọn, không hứa mở popup chọn nguồn. AI draft trả sourceWarnings đã lưu trong provenance cho nguồn bị cắt/bỏ trống; tất cả nguồn hết chữ thì FAILED/MATERIAL_TEXT_UNAVAILABLE trước khi gửi provider. instructionsDocument an toàn được giữ khi sửa cấu hình, clone/reopen và chuyển tới trang sinh viên.

## Nhãn nguồn AI tự chọn — 2026-11-09

DraftView dùng chung cho quiz/ngân hàng hiển thị source AUTO hoặc null là "Hệ thống tự chọn nguồn AI"; PERSONAL thiếu provider là "API cá nhân", có provider thì giữ tên hãng. SHARED và MCP giữ nhãn riêng. Nhãn phản ánh provenance của yêu cầu, không suy đoán provider thực tế khi U06 tự chọn/chuyển nguồn. Sửa lỗi nội suy null thành "null cá nhân"; không đổi request, lựa chọn nguồn hoặc kết quả sinh câu. Năm case nhãn hồi quy đã tái hiện ba failure trước fix; sau fix37 tests liên quan/2files qua, scoped ESLint và diff whitespace qua. Không thử UI theo lựa chọn người dùng.

## Yêu cầu chỉ tài liệu, cảnh báo và chấp nhận tất cả — 2026-11-09

Form AI không bắt buộc Yêu cầu khi đã chọn tài liệu nguồn; để trống thì backend dùng “Tạo quiz theo nội dung tài liệu đã chọn.” Không có tài liệu vẫn phải nhập yêu cầu. Danh sách đề xuất dùng Xem/Thu gọn theo draft thực sự đang mở, có aria-expanded; đóng/chuyển draft vẫn bảo vệ chỉnh sửa chưa lưu.

AI đánh giá requestMatchesSources trong cùng response sinh câu. Nếu đánh giá không liên quan và có tài liệu, hiển thị cảnh báo vàng cố định trước các câu hỏi; yêu cầu sinh câu ưu tiên nội dung nguồn. Cảnh báo là đánh giá của AI, được lưu cùng sourceWarnings và không thay thế việc kiểm tra của người soạn.

Chấp nhận tất cả lưu một lần toàn bộ câu chưa Bỏ, gồm nội dung đã sửa; nếu có câu lỗi thì mở câu đó để sửa và chưa gọi API. Giữ chấp nhận từng câu; khóa thao tác đề xuất khi lưu, giữ version/error checks phía server. [Kết quả và giới hạn](../../build-and-test/2026-11-09/2026-11-09-ai-quiz-review-followup.md).

## Cảnh báo và tạo lại theo nguồn — 2026-11-10

Kết quả AI báo lệch tài liệu không còn hiện thành câu chờ chấp nhận như delta trước: backend giữ proposal rỗng/PENDING trong lượt tạo lại theo nguồn, vẫn hiện cảnh báo vàng và trạng thái task mới. Tạo lại thất bại hoặc tiếp tục báo lệch thì FAILED, không có thao tác nhận câu. Đề xuất cũ đã READY giữ nguyên lịch sử; người soạn cần bỏ và tạo yêu cầu mới. Không thêm API/UI option. [Kết quả](../../build-and-test/2026-11-10/2026-11-10-ai-source-grounding-fix.md).

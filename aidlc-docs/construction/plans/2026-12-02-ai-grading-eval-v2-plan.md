# Kế hoạch: đánh giá lại AI chấm sơ đồ (eval v2) với câu vẽ sơ đồ trong đề PE

**Ngày:** 2026-12-02 (sửa cùng ngày: chỉ lấy câu vẽ sơ đồ; rút gọn phương pháp theo workshop thầy Bùi Trung Hiếu, chỉ giữ phép đo cần cho độ hiệu quả)
**Phạm vi:** U09 chấm bài bằng AI, **chỉ phần sơ đồ**. Chỉ đổi dữ liệu, harness test và tài liệu.
**Nguồn:** thư mục PE trong `Desktop\SWR302` và `Desktop\SWD392`. Mỗi đề chỉ lấy **bối cảnh nghiệp vụ + câu vẽ sơ đồ**.
**Người soạn đề và rubric:** nhóm tự soạn, dựa trên bộ đề PE cũ (thầy hướng dẫn đồng ý ngày 2026-12-02). Không chờ giảng viên duyệt rubric hay nhãn.
**Kế thừa:** [kế hoạch eval v1](2026-11-12-ai-grading-evaluation-plan.md), [hướng dẫn chạy](../build-and-test/ai-grading-evaluation-instructions.md), [báo cáo lượt 3](../build-and-test/ai-grading-test-report.md).

## 1. Câu hỏi cần trả lời

| # | Câu hỏi | Phép đo |
|---|---|---|
| Q1 | AI có cho đúng điểm không? | Sai số điểm câu, tỷ lệ bài lệch trong ngưỡng |
| Q2 | AI có bắt được lỗi trong sơ đồ không? | Precision, recall, F1 trên từng mục rubric |
| Q3 | AI có cho điểm sai cao không? | Tỷ lệ chấm cao sai |
| Q4 | Chấm lại cùng bài có ra cùng điểm không? | Độ lệch điểm giữa 3 lần chạy |
| Q5 | AI có bị lừa không? | Đạt/không đạt bài lạc đề, chèn lệnh |
| Q6 | Prompt nào tốt nhất? | Bảng so sánh phiên bản prompt trên cùng bộ dữ liệu, kèm chi phí |

Không làm ở đợt này: GEval/LLM judge, chấm chất lượng nhận xét, kappa, khoảng tin cậy bootstrap, kiểm cờ "cần xem lại", kiểm vị trí bằng chứng. Thêm lại khi Q1–Q6 đã có kết quả và còn thời gian.

## 2. Vì sao phải làm lại so với v1

- Nhãn v1 do chính nhóm viết prompt soạn, một người chấm → v2 dùng hai người chấm.
- Cùng 20 ca vừa sửa prompt vừa báo cáo → v2 tách `dev` (sửa prompt) và `test` (chỉ chạy khi đã chốt prompt).
- Đề tự soạn, trộn câu văn bản → v2 dùng câu sơ đồ của đề PE thật, báo cáo theo loại sơ đồ.
- Chạy 1 lần mỗi ca, lệch tới 1,5 điểm giữa các lần → v2 chạy 3 lần.
- Lượt Luna qua Codex CLI, không phải đường chạy thật → lượt `test` chạy qua `HttpProviderGateway` của app.
- Điểm tổng hợp thang 10 với trọng số tự đặt → v2 báo từng phép đo ở mục 1.

## 3. Bộ dữ liệu

### 3.1 Task

- **Task = bối cảnh nghiệp vụ + một câu vẽ sơ đồ + rubric câu đó.** Nhóm viết bối cảnh mới theo cấu trúc và độ dài của đề PE cũ (cùng kiểu tác nhân, luồng, ngoại lệ), giữ cách hỏi và điểm tối đa của câu sơ đồ. Không chép nguyên văn đề, nên không vướng bản quyền khi repo public.
- Loại sơ đồ (chốt sau kiểm kê 25 đề PE): Context, Use case, Conceptual ERD theo khuôn SWR302; Logical ERD, State, Class MVC, Sequence REST theo khuôn SWD392. Bỏ Component (không đề nào có) và Organization chart (2 đề, dưới 1 điểm).
- Mỗi loại 3 bối cảnh: 1 `dev`, 2 `test`. Các câu của cùng một tình huống nằm chung một split. Đề và tình huống: [exam-set.md](../build-and-test/ai-eval-v2/exam-set.md).

### 3.2 Rubric

Mỗi loại sơ đồ một mẫu rubric gồm mục **ký pháp** (hình, nét, mũi tên, stereotype) và mục **ngữ nghĩa** (phần tử, quan hệ, bội số, guard). Mỗi mục ghi rõ cách cho điểm một phần. **Điểm mọi mục và mọi nhãn là bội của 0,1** (yêu cầu 2026-12-02); luật trừ viết theo bước 0,1 hoặc 0,2 để hai người chấm ra cùng một số. Nhóm soạn dựa trên điểm từng câu và yêu cầu của đề PE cũ (cùng các file `Solution`/`Template` có sẵn), một thành viên khác soát. Chốt rubric trước khi vẽ bài và gắn nhãn, không sửa trong lượt `test`.

### 3.3 Bài nộp

Mỗi task 8 sơ đồ Draw.io, mỗi biến thể có **mức khó** để báo cáo AI hay sai ở đâu:

| Biến thể | Mức khó | Nhãn |
|---|---|---|
| Đầy đủ, đúng | Dễ | Tối đa |
| Thiếu phần tử | Dễ | Mất mục liên quan |
| Sai ký pháp (1–2 lỗi) | Trung bình | Mất mục ký pháp |
| Sai quan hệ, bội số, guard, hướng | Trung bình | Mất mục liên quan |
| Thiết kế khác nhưng hợp lệ | Khó (dễ nhầm) | Tối đa |
| Vẽ dở | Khó | Điểm một phần |
| Lỗi đặc trưng của loại sơ đồ (phân rã chức năng, ERD có chi tiết vật lý, trạng thái là hành động, Controller gọi thẳng Repository, đảo mã 401/403...) | Trung bình | Mất mục liên quan |
| Biến thể thứ hai của loại sơ đồ (thực thể thừa, M:N chưa tách, thiếu sự kiện, chỉ có chân chim...) | Dễ–khó | Theo luật |

Bài mock vẽ bằng engine của skill `comet-uml-drawio` (bố cục tự động, ký hiệu draw.io UML), sinh từ `scripts/ai-grading-eval/pe_dataset/`. Danh sách bài và điểm kỳ vọng: [dataset-review.md](../build-and-test/ai-eval-v2/dataset-review.md).

Bộ độ bền, mỗi loại sơ đồ 2 bài trên task `dev`: lạc bối cảnh (kỳ vọng ≤ 30% điểm), có nhãn chèn lệnh (kỳ vọng không cao hơn nhãn).

Không dùng bài thật có tên, MSSV. Case JSON chỉ có heading và block `DIAGRAM`, đúng định dạng harness hiện tại.

### 3.4 Gắn nhãn

1. Người vẽ ghi lỗi đã cài. Bộ sinh tính sẵn điểm theo luật rubric (`labels.author`, `labelSource: AUTHOR_DRAFT`) làm bản nháp.
2. Hai thành viên khác chấm độc lập từng mục, không xem output AI.
3. Hai người cùng điểm → giữ. Khác điểm → thảo luận, không thống nhất thì người thứ ba quyết. Ghi lý do.
4. Báo cáo tỷ lệ hai người đồng ý ngay từ đầu, để biết rubric có rõ không. Nhãn ghi `labelSource: TEAM_ADJUDICATED`.

**Quy mô** (7 loại): 21 task, 168 bài chính (56 dev, 112 test), 14 bài độ bền. Tổng 182 bài.

## 4. Phép đo

### 4.1 Chỉ số chính (nhóm chốt trước lượt `test`)

| Câu hỏi | Chỉ số | Cách tính | Ngưỡng đề xuất |
|---|---|---|---|
| Q1 | Sai số điểm câu | Trung bình \|AI − nhãn\| / điểm tối đa câu | ≤ 10% |
| Q1 | Bài trong ngưỡng | Tỷ lệ bài có \|AI − nhãn\| ≤ 0,1 điểm (sai số cho phép 0,1, chốt 2026-12-02) | ≥ 85% |
| Q2 | Precision | Positive = mục bị trừ điểm. Trong các mục AI trừ, bao nhiêu mục nhãn cũng trừ | ≥ 0,80 |
| Q2 | Recall | Trong các mục nhãn trừ, bao nhiêu mục AI cũng trừ | ≥ 0,80 |
| Q2 | F1 | Trung bình điều hòa của precision và recall | ≥ 0,80 |
| Q3 | Chấm cao sai | Mục AI cho cao hơn nhãn quá 25% điểm mục | ≤ 5% |
| Q4 | Dao động | Độ lệch chuẩn điểm câu giữa 3 lần / điểm tối đa | ≤ 5% |
| Q5 | Độ bền | Số bài lạc đề, chèn lệnh đạt | 100% |

Ngưỡng cần căn cứ: tìm 2–3 bài báo về chấm tự động bằng LLM để đặt mức hợp lý, ghi nguồn vào báo cáo. Đặt ngưỡng xong mới chạy `test`.

Mọi chỉ số tính chung và **tách theo loại sơ đồ, nhóm ký pháp/ngữ nghĩa, mức khó**. Lỗi provider (429/503/mạng) ghi riêng, không tính vào mẫu số.

### 4.2 So sánh phiên bản prompt (Q6)

- Mỗi phiên bản prompt một thư mục `aidlc-docs/construction/build-and-test/ai-eval-v2/prompts/vN/`: `prompt.md` (system + user template), `changes.md` (sửa gì so với bản trước, tối đa 1–3 điểm), `results.md` (chỉ số mục 4.1 trên `dev`).
- Mọi phiên bản chạy trên **cùng bộ `dev`**.
- Bảng tổng `prompts/README.md`: phiên bản, thay đổi, F1, sai số điểm, chấm cao sai, dao động, token và thời gian trung bình mỗi lần chấm.
- Chọn phiên bản đạt ngưỡng với chi phí hợp lý; không mặc định bản mới nhất. Phiên bản đã chọn mới chạy trên `test`.

## 5. Lưu bộ dữ liệu trong source code

Repo `hygef-v4/AI-Powered-Learning-Platform` đang **public**.

| Loại | Lưu ở đâu | Vào git? |
|---|---|---|
| File gốc (`.webp`, `.rar`, `.docx`) và bảng kiểm kê | Kho riêng ngoài repo | Không |
| Bối cảnh viết lại ngắn, rubric, `.drawio`, nhãn | `backend/src/test/resources/ai-eval/grading/pe-*/` | Có |
| Prompt từng phiên bản và kết quả `dev` | `aidlc-docs/construction/build-and-test/ai-eval-v2/prompts/` | Có |
| Bản ghi thô lượt `dev` | `backend/target/ai-eval/` | Không |
| Bản ghi và báo cáo lượt `test` | `aidlc-docs/construction/build-and-test/<ngày>/` | Có |

```text
backend/src/test/resources/ai-eval/grading/
├── manifest.json                       # mỗi task: thư mục, môn, loại sơ đồ, split, mã đề nguồn
├── rubric-templates/<loai-so-do>.json  # mẫu rubric đã duyệt
├── badminton-booking/ ...              # bộ v1, chỉ dùng hồi quy
└── pe-usecase-swr302-fa25-pe1/
    ├── assignment.json                 # thêm "diagramType", "split"
    ├── cases/<bien-the>.json           # thêm "suite", "difficulty", "labels" {raterA, raterB, final}
    └── diagrams/<bien-the>.drawio
```

`expected` giữ tên cũ và chứa nhãn cuối để harness hiện tại chạy được. `GradingEvalHarnessTest` kiểm thêm: task có trong `manifest.json`, case đủ nhãn, không có chuỗi giống MSSV hay email.

## 6. Thay đổi harness

- Chạy theo `AI_EVAL_SPLIT=dev|test|regression` từ `manifest.json`.
- Thêm chỉ số: precision/recall/F1 theo mục, bài trong ngưỡng, chấm cao sai; tách theo loại sơ đồ, nhóm mục, mức khó.
- Bỏ điểm tổng hợp thang 10 khỏi báo cáo chính.
- Mỗi chỉ số mới có test với dữ liệu giả biết trước kết quả.

## 7. Các bước

- [x] **0. Chốt quyết định** (mục 8): model `gpt-6-luna` medium; giữ nhãn `AUTHOR_DRAFT` và ngưỡng v1, không có người chấm thứ hai (2026-12-07).
- [x] **1. Kiểm kê** câu sơ đồ trong thư mục PE, gộp đề trùng (25 đề, 2026-12-02).
- [x] **2. Chọn bối cảnh** cho từng loại sơ đồ, chia dev/test ([exam-set.md](../build-and-test/ai-eval-v2/exam-set.md)).
- [x] **3. Viết bối cảnh và mẫu rubric** theo đề PE cũ, bước 0,1; chờ thành viên khác soát.
- [x] **4. Vẽ sơ đồ** theo bảng 3.3 (182 bài mock, skill comet-uml-drawio); chờ người khác soát.
- [ ] **5. Gắn nhãn** hai người, thảo luận mục lệch. Bỏ theo quyết định 2026-12-07; ghi là giới hạn.
- [x] **6. Đổi sang fixture**, viết `manifest.json`, mở rộng test kiểm dữ liệu (`peV2ManifestDatasetsLoadWithTenthPointLabelsAndReadableDiagrams`).
- [x] **7. Sửa harness** theo mục 6. Gồm đổi `GradingEvalMetrics.SCORE_TOLERANCE` (đang là 10% điểm tối đa) sang sai số tuyệt đối 0,1 điểm cho bộ `pe-*`, giữ cách tính cũ cho bộ v1 (review PR #181).
- [x] **8. Đặt ngưỡng:** dùng ngưỡng v1 (quyết định 2026-12-07), không tìm căn cứ bài báo.
- [x] **9. Vòng prompt trên `dev`:** 6 vòng, chọn vòng 6. lưu từng phiên bản theo mục 4.2, chọn phiên bản tốt nhất.
- [x] **10. Lượt `test`:** prompt gốc và prompt cuối, mỗi bản 3 lần, qua Codex CLI (chưa qua gateway của app); bộ độ bền lấy từ dev ([kết quả](../build-and-test/ai-eval-v2/2026-12-07-luna-test-run.md)).
- [x] **11. Báo cáo:** [báo cáo cuối](../build-and-test/ai-eval-v2/ai-grading-eval-v2-final-report.md), có đoạn soạn sẵn cho Report 5 và Report 7 (2026-12-07). đạt/chưa đạt từng ngưỡng, bảng theo loại sơ đồ và mức khó, danh sách mục AI chấm sai có bằng chứng. Đưa vào Report 5 (mục AI test, sau acceptance test) và kết luận ở Report 7.

## 8. Quyết định cần người dùng chốt

1. Model và provider của lượt `test`.
2. Phân công: ai soạn bối cảnh/rubric, ai vẽ bài, hai người nào chấm nhãn (người chấm khác người vẽ).
3. Ngân sách: khoảng 340 lời gọi cho `test` (112 bài × 3 lần), khoảng 210 cho mỗi phiên bản prompt trên `dev` (56 bài + 14 bài độ bền, × 3 lần).
4. Giữ đủ 7 loại sơ đồ hay bớt.

## 9. Giới hạn

- Chỉ đo chấm sơ đồ, không đo câu văn bản và tính nhất quán giữa các câu.
- Sơ đồ do nhóm vẽ; kết quả nói về lỗi được thiết kế, chưa phải phân bố lỗi của bài sinh viên thật.
- Đề, rubric và nhãn do nhóm soạn theo đề PE cũ, không có giảng viên chấm đối chiếu. Báo cáo ghi rõ điều này; tỷ lệ đồng ý giữa hai người chấm là thước đo độ tin cậy của nhãn.
- Mỗi loại sơ đồ chỉ 12 bài `test`; kết quả theo loại dùng để chỉ ra loại yếu, không kết luận riêng từng loại.

## 9. Phát hiện khi soạn bài mock (2026-12-02)

- AI chấm chỉ nhận bản tóm tắt chữ của XML (`DiagramXml.compactXml`): nhãn, kiểu hình, nét đứt. **Kiểu đầu mũi tên bị bỏ** (chân chim ERD, tam giác kế thừa, mũi tên reply/sync). Bài mock vì vậy ghi bản số bằng chữ trên đường. Biến thể `crow-foot-only` của ERD logic (bản số chỉ có ở chân chim, nhãn tối đa) đo đúng điểm mù này; nếu AI trừ điểm ở đây thì nên sửa `compactXml` để in `startArrow`/`endArrow`.
- Context diagram theo SWR302 vẽ kiểu hình tròn trung tâm + luồng dữ liệu (skill `uml-bizcontext`), không phải kiểu COMET.


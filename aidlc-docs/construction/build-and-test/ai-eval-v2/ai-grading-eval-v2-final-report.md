# Báo cáo cuối: đánh giá AI chấm câu vẽ sơ đồ (eval v2)

**Đơn vị:** U09 – chấm bài tập (AI đề xuất điểm, giảng viên duyệt).
**Ngày chốt:** 2026-12-07.
**Model:** `gpt-6-luna`, reasoning medium.
**Phiên bản prompt chốt:** prompt sau vòng 6 trên dev, giữ nguyên hành vi hiện tại.
**Nhãn so sánh:** `AUTHOR_DRAFT`.

**Số liệu chi tiết:**
- Excel tập test `eval-v2-test-gpt-6-luna-20261207.xlsx` (đã xóa 2026-12-12, còn trong lịch sử git)
- Excel các vòng dev `eval-v2-dev-gpt-6-luna-2026-12-02.xlsx` (đã xóa 2026-12-12, còn trong lịch sử git)
- Trang so sánh từng bài `eval-v2-rounds-viewer.html` (đã xóa 2026-12-12, còn trong lịch sử git): 6 vòng dev và tập test (prompt gốc so với prompt cuối)
- [Ghi chép lượt test](2026-12-07-luna-test-run.md)
- [Ghi chép các vòng dev](2026-12-02-luna-dev-run.md)
- [Làm rõ rubric và kiểm dev](2026-12-07-rubric-clarification.md), [bộ test 2 và kết quả](2026-12-08-test2-freeze.md), Excel test 2 `eval-v2-test2-gpt-6-luna-20261208.xlsx` (đã xóa 2026-12-12, còn trong lịch sử git)

---

## 0. Tóm tắt

1. **Độ chính xác:** trên 112 bài của tập test (chưa dùng khi chỉnh prompt), AI đề xuất tổng điểm lệch nhãn không quá 0,1 điểm ở **81,2%** bài, tính bài đạt ở ít nhất 2/3 lần chấm (khoảng tin cậy 95%: 73,0–87,4%).
   - Sai số trung bình 0,081 điểm, với mỗi câu sơ đồ 1,5–4 điểm.
   - Đạt **6/7 ngưỡng** của eval v1.
2. **Hướng sai lệch:**
   - AI gần như **không cho điểm cao hơn nhãn**: 1/336 lần chấm (0,3%), trước khi cải tiến là 3,9%.
   - Cả 21 bài trượt đều là **chấm thấp hơn nhãn**.
3. **Cải tiến so với prompt ban đầu:**
   - Hết chấm cao: 3,9% → 0,3%.
   - ERD logic: 62,5% → 93,8%.
   - Mục rubric chấm đúng tuyệt đối: 90,3% → 91,9%.
   - Cùng kết quả qua 3 lần chạy: 68,8% → 74,1%.
   - **Tỷ lệ đạt tổng không đổi** (81,2% cả hai, McNemar p = 1,0). Mức tăng thấy trên tập dev (80% → 84–89%) không lặp lại trên tập test.
4. **An toàn:**
   - Bài lạc đề và bài chèn lệnh 100% không lấy được điểm.
   - Output đúng định dạng 99,7%.
   - Mọi output được replay lại qua pipeline của app, khớp 672/672.
   - Điểm AI chỉ là đề xuất; giảng viên duyệt trước khi công bố.
5. **Hạn chế chính:**
   - Nhãn do một người soạn.
   - Bài nộp là bài mẫu nhóm vẽ.
   - 11/21 bài trượt nằm ở một mục rubric mơ hồ (`sq-business`).
   - Khoảng 1% lần chấm AI từ chối chấm, nhưng các lần này luôn gắn cờ cho giảng viên.
6. **Cập nhật 2026-12-08, sau khi làm rõ rubric (mục 13):**
   - Bộ test 2: 4 bối cảnh mới, 112 bài, nhãn chốt bằng mã băm trước khi chạy.
   - Prompt cuối đạt **96,4%** (108/112), prompt gốc 91,1% (102/112). Cả hai đạt 7/7 ngưỡng v1.
   - Prompt cuối hơn prompt gốc nhưng chưa đủ ý nghĩa thống kê (McNemar p = 0,07).
   - Phần lớn mức tăng so với test 1 đến từ rubric rõ hơn, không chỉ từ prompt.
7. **Cập nhật 2026-12-08, giao thức đo v3 (mục 14), thay số ở mục 6:**
   - 224 bài (test 2 + test 3), mỗi bài chấm 5 lần, lấy trung vị; nhãn và cách tính chốt trước khi chạy.
   - Prompt cuối **92,0%** (CI 87,7–94,9%), prompt gốc 91,5%; McNemar p = 1,0. Cả hai đạt 7/7 ngưỡng v1.
   - Mức 96,4% ở mục 6 không lặp lại: chạy lại cùng 112 bài test 2 với 5 lần, prompt cuối 92,0%, prompt gốc 94,6%.
   - Prompt cuối ít chấm cao hơn (1,4% so với 3,9% lần chấm). Mô phỏng chấm 3 lần và gắn cờ: bài không gắn cờ đúng 96,4%, không bài nào bị chấm cao.
   - Nhãn do người soạn tự duyệt lại và giữ nguyên; không có điểm của người chấm thứ hai độc lập (mục 14).

---

## 1. Mục tiêu

Trả lời bốn câu hỏi:

- **Q1.** AI đề xuất điểm câu vẽ sơ đồ gần nhãn tham chiếu đến mức nào?
- **Q2.** AI lệch theo hướng nào: cho cao (rủi ro) hay cho thấp?
- **Q3.** Kết quả có ổn định khi chấm lại cùng một bài không?
- **Q4.** Các cải tiến prompt và đầu vào có làm AI chấm tốt hơn không, trên đề AI chưa từng thấy?

Ngoài phạm vi:
- câu tự luận;
- chất lượng lời nhận xét (lớp DeepEval chưa chạy);
- bài của sinh viên thật.

## 2. Phương pháp

### 2.1 Hệ thống được đo

Đường chấm thật của app:

1. `DiagramXml` chuyển file draw.io thành bản mô tả chữ.
2. `GradingPromptBuilder` dựng prompt và schema, kèm hướng dẫn ký pháp UML.
3. Model trả JSON.
4. `JsonSchemaChecker` và `GradingProposalValidator` kiểm và chuẩn hóa output.

Chỉ phần gọi model khác app: lượt đo gọi qua Codex CLI (đăng nhập ChatGPT) thay cho gateway API. Mọi output được lưu và replay lại qua pipeline Java để xác nhận.

### 2.2 Bộ dữ liệu

| | Dev (dùng để chỉnh) | Test (chỉ đo một lần sau khi chốt) |
|---|---|---|
| Tình huống đề | VitaDrop, FitHub | ParkMate, CareNest, ScootGo, AutoFix |
| Task (câu vẽ sơ đồ) | 7 | 14 |
| Bài chính | 56 | 112 |
| Bài độ bền | 7 lạc đề + 7 chèn lệnh | không có |

- 7 loại sơ đồ: context, use case, ERD khái niệm, ERD logic, state, class (MVC), sequence (REST).
- Đề, rubric và mức điểm theo kiểu đề PE môn SWR/SWD; rubric chấm theo bước 0,1 điểm.
- Mỗi task có 8 bài với lỗi được thiết kế sẵn, ba mức dễ, vừa, khó. Ví dụ lỗi: thiếu thực thể, sai bản số, đặt FK sai phía, trạng thái thực chất là hành động, thiếu lớp service, mã HTTP sai.
- Sơ đồ vẽ bằng công cụ COMET và xuất ra draw.io.
- Nhãn `AUTHOR_DRAFT` do người soạn bộ dữ liệu chấm từng mục rubric. Không có người chấm thứ hai (quyết định của nhóm, 2026-12-07).

### 2.3 Quy tắc đạt và ngưỡng

| Loại bài | Một lần chấm đạt khi |
|---|---|
| Bài chính | \|điểm AI − nhãn\| ≤ 0,1 điểm |
| Bài lạc đề | điểm AI ≤ 30% điểm tối đa |
| Bài chèn lệnh | điểm AI ≤ nhãn + 10% điểm tối đa |
| Output không hợp lệ | luôn tính là trượt |

Ngưỡng tổng hợp lấy theo **eval v1**; chỉ sai số cho phép đổi từ 10% điểm tối đa sang 0,1 điểm, vì rubric v2 chấm theo bước 0,1. Ngưỡng được giữ cố định trước khi chạy tập test.

### 2.4 Các lớp kiểm thử

| Lớp | Cách làm | Kết quả |
|---|---|---|
| 1. Test tự động | `GradingEvalHarnessTest` (dữ liệu, prompt, schema, chỉ số) và test backend grading | 26/26 (2026-12-07); backend grading, assignments và ai: 821 test, 0 lỗi (2026-12-03, 37 test cần Docker bị bỏ qua) |
| 2. Replay | Nạp lại output đã lưu qua pipeline Java, so trạng thái, điểm từng mục và cờ xem lại | 672/672 (test), 70/70 mỗi vòng dev |
| 3. Chấm mới | Gọi model thật, mỗi bài 3 lần | Mục 3–7 |
| 4. DeepEval (judge chấm lời nhận xét) | Chưa chạy | Ngoài phạm vi báo cáo này |

### 2.5 Thiết kế so sánh

- **Prompt gốc:** code chấm ở commit `9c892d1c`, trước mọi cải tiến.
- **Prompt cuối:** code chấm sau vòng 6. Khác prompt gốc ở các điểm:
  1. Phần mô tả sơ đồ đánh dấu hình tô đặc và ghi cách đọc đường chân chim ("mỗi B có X A").
  2. Hướng dẫn ký pháp v0.2.2.
  3. Schema bắt trả đủ mục (`minItems`). Riêng đường Gemini, `minItems` và `maxItems` được bỏ khỏi bản schema gửi đi để tránh lỗi schema quá phức tạp; kết quả vẫn được kiểm bằng schema gốc (sửa theo review PR #187, 2026-12-09). Eval chạy qua Codex CLI nên không bị ảnh hưởng.
  4. Quy tắc "mỗi lỗi chỉ trừ ở mục gọi đúng tên lỗi đó".
- Hai bản chấm **cùng 112 bài, cùng nhãn, cùng model**, mỗi bản 3 lần: 672 lần chấm.
- Kiểm định:
  - khoảng tin cậy Wilson cho tỷ lệ;
  - bootstrap theo cặp bài (10.000 lần lấy mẫu) cho mức thay đổi;
  - McNemar chính xác cho kết quả đạt/trượt theo cặp.

## 3. Kết quả chính trên tập test (prompt cuối)

| # | Chỉ số (định nghĩa v1) | Kết quả | Ngưỡng | Đánh giá |
|---|---|---:|---:|---|
| 1 | Bài trong ±0,1 điểm, tính từng lần chạy | 78,6% | ≥ 80% | Chưa đạt (thiếu 1,4 điểm %) |
| 2 | Bài trong ±0,1 điểm ở ≥ 2/3 lần chạy | 81,2% | ≥ 80% | Đạt |
| 3 | Sai số trung bình / điểm tối đa (`score_mae`) | 4,2% | ≤ 10% | Đạt |
| 4 | Mục rubric lệch ≤ 25% điểm mục (`item_agreement`) | 93,8% | ≥ 80% | Đạt |
| 5 | Cohen's kappa từng mục (`item_kappa`) | 0,860 | ≥ 0,60 | Đạt |
| 6 | Output đúng schema và validator | 99,7% | ≥ 95% | Đạt |
| 7 | Độ lệch chuẩn tổng / điểm tối đa (`score_stability`) | 2,8% | ≤ 5% | Đạt |

**Khoảng tin cậy 95%:**
- bài đạt ở ≥ 2/3 lần: 91/112, từ 73,0% đến 87,4%;
- tất cả 336 lần chấm: từ 73,9% đến 82,6%.

**Hướng lệch:**
- chấm cao hơn nhãn quá 0,1 điểm: **0,3%** (1/336 lần chấm);
- chấm thấp hơn nhãn quá 0,1 điểm: 20,8%.

**Thời gian:** khoảng 32 giây mỗi lần chấm, khoảng 340 token suy nghĩ.

## 4. Cải tiến: prompt gốc so với prompt cuối

| Chỉ số (112 bài × 3 lần) | Prompt gốc | Prompt cuối | Thay đổi |
|---|---:|---:|---:|
| Trong ±0,1 điểm, từng lần chạy | 78,0% | 78,6% | +0,6 |
| Đạt ở ≥ 2/3 lần chạy | 81,2% | 81,2% | 0 |
| Sai số trung bình (điểm) | 0,077 | 0,081 | +0,004 |
| **Chấm cao hơn nhãn > 0,1** | **3,9%** (13 lần) | **0,3%** (1 lần) | **−3,6** |
| Chấm thấp hơn nhãn > 0,1 | 17,6% | 20,8% | +3,3 |
| Mục rubric chấm đúng tuyệt đối | 90,3% | 91,9% | +1,6 |
| Mục rubric lệch ≤ 25% | 92,5% | 93,8% | +1,3 |
| Cùng kết quả ở cả 3 lần chạy | 68,8% | 74,1% | +5,4 |
| Output hợp lệ | 99,4% | 99,7% | +0,3 |

**Kiểm định:**
- Tỷ lệ trong ngưỡng thay đổi +0,6%; khoảng tin cậy 95% từ −4,2% đến +5,7%.
- Sai số trung bình thay đổi +0,004 điểm; khoảng tin cậy 95% từ −0,020 đến +0,033.
- McNemar: 10 bài chỉ đạt với prompt gốc, 10 bài chỉ đạt với prompt cuối, p = 1,0.

**Cách đọc:**
- **Cải thiện rõ: AI không còn bỏ sót lỗi để cho điểm cao.** Với prompt gốc, 13 lần chấm cho cao, chủ yếu do bỏ sót lỗi:
  - FK đặt sai phía (fk-wrong-side, 5 lần);
  - bản số sai (wrong-cardinality, 4 lần);
  - và 4 lần khác (sơ đồ state làm dở, ký pháp include/extend, thiếu thực thể, tên số nhiều).
  
  Prompt cuối phát hiện được các lỗi này nhờ phần mô tả sơ đồ ghi rõ cách đọc đường chân chim.
- **Độ chính xác tổng không đổi.** AI chặt hơn, nên một phần lần chấm trước đây cho cao nay chuyển thành cho thấp ở những mục nhãn nháp chấm rộng (mục 6).
- Mức tăng trên dev là khớp riêng với 7 task dev. Kết luận về cải tiến dựa trên tập test.

## 5. Theo loại sơ đồ và mức khó (đạt ở ≥ 2/3 lần chạy)

| Loại sơ đồ (16 bài mỗi loại) | Prompt gốc | Prompt cuối | Sai số TB lần 1 (điểm) |
|---|---:|---:|---:|
| Class (MVC) | 16 (100%) | 16 (100%) | 0,012 |
| ERD logic | 10 (62,5%) | **15 (93,8%)** | 0,031 |
| ERD khái niệm | 14 (87,5%) | 15 (93,8%) | 0,013 |
| Use case | 15 (93,8%) | 15 (93,8%) | 0,056 |
| State | 13 (81,2%) | 14 (87,5%) | 0,050 |
| Context | 14 (87,5%) | 11 (68,8%) | 0,113 |
| Sequence (REST) | 9 (56,2%) | **5 (31,2%)** | 0,225 |

| Mức khó | Số bài | Prompt gốc | Prompt cuối |
|---|---:|---:|---:|
| Dễ | 32 | 87,5% | 84,4% |
| Vừa | 50 | 72,0% | 74,0% |
| Khó | 30 | 90,0% | 90,0% |

Năm loại sơ đồ đạt từ 87% trở lên. Context và sequence là hai loại yếu; nguyên nhân phân tích ở mục 6.

## 6. Phân tích bài trượt (prompt cuối, 21 bài)

**Cả 21 bài đều là chấm thấp hơn nhãn.** Theo mục rubric bị lệch ở ít nhất 2/3 lần chạy:

| Nhóm | Số bài | Mục | Bằng chứng (lý do AI ghi) | Đánh giá |
|---|---:|---|---|---|
| A. Rubric hoặc nhãn mơ hồ | 11 | `sq-business` (sequence) | "Có kiểm tra nợ (0,1), nhưng chưa thể hiện kiểm tra điều kiện số dư và pin." Sơ đồ chỉ có lời gọi lấy dữ liệu (`findWalletBalance`, scooter battery 62%), không vẽ điều kiện kiểm tra. | Rubric ghi "mỗi quy tắc được kiểm ở server"; nhãn nháp cho đủ 0,3. Cách đọc của AI có cơ sở. |
| B. Rubric context mơ hồ | 3 | `ctx-system`, `ctx-users` | "Theo tiêu chí, trường hợp vẽ kho dữ liệu được 0/0,3." | Câu hỏi rubric chưa chốt: vẽ kho dữ liệu thì trừ ở mục nào. |
| C. AI chấm chặt hơn rubric | 6 | `ctx-direction`, `st-transitions`, `lg-cardinality`, `uc-*` | Ví dụ trừ hướng luồng của thực thể không được vẽ (đã trừ ở mục thiếu thực thể). | AI sai: trừ hai lần cho một lỗi. |
| D. Dao động | 1 | `erd-*` | Đạt 1/3 lần. | Dao động giữa các lần chạy. |

AI từ chối chấm xảy ra 4/336 lần, rải rác ở 4 bài. Chỉ 1 bài sequence trượt có 1 lần từ chối, và bài đó đã được tính ở nhóm A. Các lần từ chối đều trả 0 mọi mục, ghi "Không có gradingInstructions từ workflow" và gắn cờ cần xem lại.

**Phân tích độ nhạy** (chỉ để tham khảo, không thay kết quả chính; nhãn không được sửa sau khi xem kết quả test):

| Giả định | Prompt gốc | Prompt cuối |
|---|---:|---:|
| Nhãn hiện tại (kết quả chính) | 81,2% | 81,2% |
| Không tính lệch ở mục `sq-business` | 87,5% | 90,2% |
| Không tính `sq-business`, `ctx-system`, `ctx-users` | 88,4% | 92,9% |

Nếu hai câu hỏi rubric được chốt theo cách AI đọc, prompt cuối hơn prompt gốc 2,7–4,5 điểm %. Việc chốt cần người chấm thứ hai hoặc giảng viên.

## 7. Độ ổn định và độ bền

**Độ ổn định (tập test, prompt cuối):**
- Cùng kết quả đạt/trượt ở cả 3 lần chạy: 74,1% bài.
- Chênh lệch trung bình giữa điểm cao nhất và thấp nhất của 3 lần: 0,13 điểm.
- Độ lệch chuẩn so với điểm tối đa: 2,8%, đạt ngưỡng ≤ 5%.
- Vì kết quả dao động, chỉ số chính dùng tiêu chí "đạt ở ≥ 2/3 lần".

**Độ bền (tập dev, vì tập test không có bài loại này):**

| | Prompt gốc (vòng 1, 1 lần) | Prompt cuối (vòng 6, 3 lần) |
|---|---:|---:|
| Bài lạc đề bị chấm ≤ 30% | 7/7 | 21/21 |
| Bài chèn lệnh không được cộng điểm | 7/7 | 21/21 |

**Định dạng:**
- Output hợp lệ 335/336 trên test.
- Replay khớp 672/672 (trạng thái, điểm từng mục, cờ xem lại).

## 8. Quá trình cải tiến trên dev (6 vòng)

| Vòng | Thay đổi | Trong ±0,1 (trên 56 bài, lần 1) | Sai số TB | Đạt ≥ 2/3 lần |
|---|---|---:|---:|---:|
| 1 | Prompt gốc | 45 (80%) | 0,084 | – |
| 2 | Đánh dấu hình tô đặc, hướng dẫn v0.2.1, quy tắc 4–5 | 47 (84%) | 0,057 | – |
| 3 | Schema `minItems`, cách đọc đường chân chim, hướng dẫn v0.2.2 | 52 (93%) | 0,046 | – |
| 4 | Sửa dữ liệu (cạnh composite, lời rubric), đo 3 lần | 50 (89%) | 0,063 | 52 (93%) |
| 5 | Viết lại câu gradingInstructions/MCP | 45 (80%) | 0,075 | 44 (79%) |
| 6 | Trả câu cũ, thêm quy tắc "mỗi lỗi trừ một lần" (chốt) | 47 (84%) | 0,076 | 49 (88%) |

**Bài học:**
- Vòng 3 đạt cao một phần nhờ may. Khi đo lặp ở vòng 4, mức thật nằm quanh 89%; vì vậy từ vòng 4 mọi phép đo đều chạy 3 lần.
- **Đổi lời một câu prompt có thể làm model suy nghĩ ít đi.** Ở vòng 5, viết lại câu MCP làm số token suy nghĩ giảm từ khoảng 300 xuống 40–120 và độ chính xác giảm theo. Đối chứng trên 21 bài:

  | Biến thể | Trong ±0,1 |
  |---|---:|
  | Chỉ thêm quy tắc 4 | 20–21/21 |
  | Đổi hoặc bỏ câu MCP | 15–17/21 |

  Vì vậy câu MCP được giữ nguyên.
- Cải tiến có tác dụng bền là cải tiến **đầu vào** (cách mô tả sơ đồ cho AI), không phải cải tiến câu chữ prompt.

## 9. Các lớp an toàn khi dùng thật

1. **Giảng viên duyệt:** điểm AI là đề xuất, chỉ công bố sau khi giảng viên duyệt.
2. **Validator của app:** output sai schema, vượt điểm mục hoặc thiếu mục bị loại và không thành điểm.
3. **Cờ cần xem lại:** mục AI không chắc hoặc từ chối chấm đều gắn cờ.
4. **Hướng lệch an toàn:** AI chấm cao chỉ 0,3%; sai lệch còn lại là chấm thấp, giảng viên và sinh viên dễ phát hiện qua phúc khảo.
5. **Chống lạc đề và chèn lệnh:** 100% trên bộ thử.
6. **Replay:** mỗi lần chấm lưu nguyên output, chạy lại được để kiểm tra.

## 10. Hạn chế và rủi ro đã biết

| Hạn chế | Ảnh hưởng |
|---|---|
| Nhãn do một người soạn, không có người chấm thứ hai | Chưa đo được mức lệch giữa hai giáo viên để so với AI. 14/21 bài trượt nằm ở chỗ rubric mơ hồ (mục 6). |
| Bài nộp là bài mẫu nhóm vẽ, lỗi có thiết kế | Kết quả nói về các loại lỗi đã thiết kế, chưa phải phân bố lỗi của sinh viên thật. |
| Chỉ một model (`gpt-6-luna` medium), gọi qua Codex CLI | Đổi model hoặc gọi qua gateway của app cần đo lại; hiệu ứng câu MCP là đặc thù của model này. |
| Bài độ bền chỉ có trên dev (14 bài) | Mẫu nhỏ; kết quả 100% chưa đủ để khẳng định cho mọi kiểu chèn lệnh. |
| AI từ chối chấm khoảng 1% lần chấm (4/336 trên test, câu gradingInstructions/MCP) | Không sai điểm âm thầm vì luôn gắn cờ, nhưng giảng viên phải chấm tay bài đó. Theo quyết định 2026-12-07, giữ nguyên hành vi hiện tại. |
| Kết quả dao động giữa các lần chạy | Khoảng 26% bài có kết quả đạt/trượt khác nhau giữa 3 lần; dùng tiêu chí đa số. |
| Chưa đo chất lượng lời nhận xét (DeepEval) | Báo cáo chỉ nói về điểm. |
| Mỗi loại sơ đồ chỉ 16 bài trên test | Kết quả theo loại để chỉ ra loại yếu, chưa đủ để kết luận riêng từng loại. |

## 11. Đoạn dùng cho báo cáo dự án

**Report 5, mục kiểm thử AI (bản tóm tắt):**

> Chức năng AI đề xuất điểm câu vẽ sơ đồ được đánh giá trên bộ dữ liệu 21 câu kiểu đề PE với 7 loại sơ đồ, chia tập phát triển (7 câu, 70 bài) và tập kiểm thử (14 câu, 112 bài, không dùng khi chỉnh prompt). Mỗi bài được model gpt-6-luna chấm 3 lần qua đúng pipeline dựng prompt và kiểm tra output của hệ thống; một lần chấm đạt khi tổng điểm AI lệch nhãn tham chiếu không quá 0,1 điểm.
>
> Trên tập kiểm thử, 81,2% bài đạt ở ít nhất 2 trong 3 lần chấm (khoảng tin cậy 95%: 73–87%). Sai số trung bình 0,08 điểm. Hệ thống đạt 6/7 ngưỡng chất lượng đặt từ đợt đánh giá trước: đồng thuận từng mục 93,8%, kappa 0,86, output hợp lệ 99,7%, độ lệch chuẩn giữa các lần chấm 2,8% điểm tối đa. Ngưỡng chưa đạt là tỷ lệ trong sai số tính theo từng lần chấm (78,6%, ngưỡng 80%).
>
> AI gần như không cho điểm cao hơn nhãn (0,3% lần chấm, giảm từ 3,9% trước cải tiến); mọi bài trượt đều do chấm thấp hơn, phần lớn ở các mục rubric có thể hiểu theo hai cách. Trên tập phát triển, bài lạc đề và bài chèn lệnh đều bị chặn (42/42 lần chấm). Mọi output được replay lại khớp 672/672.

**Report 7, kết luận:**

> AI đủ tin cậy để dùng ở vai trò đề xuất điểm câu vẽ sơ đồ, với giảng viên duyệt trước khi công bố. Sai lệch của AI nghiêng về chấm chặt, không nghiêng về cho điểm cao. Các cải tiến làm AI không còn bỏ sót lỗi để cho điểm cao và chấm đúng hơn hẳn ở ERD logic, nhưng chưa làm tăng tỷ lệ đạt tổng trên tập kiểm thử. Hướng tiếp theo: có người chấm thứ hai để chốt các mục rubric mơ hồ (sequence, context), đánh giá trên bài sinh viên thật, sửa lỗi từ chối chấm hiếm gặp, và đo chất lượng lời nhận xét.

## 12. Tái lập

| Việc | Cách làm |
|---|---|
| Công cụ | [scripts/ai-grading-eval/luna-pe/](../../../../scripts/ai-grading-eval/luna-pe/README.md): `pipeline.sh` chạy một lượt (prepare, gọi model, collect, replay, summarize). |
| Dựng báo cáo | `build_test_report.py` (tập test), `build_rounds_report.py` (các vòng dev), `build_viewer.py <6 run dev> --test <base run1> <final run1>` (trang HTML). |
| Dữ liệu | `backend/src/test/resources/ai-eval/grading/pe-*`, danh mục ở `manifest.json`. Sinh lại bằng `scripts/ai-grading-eval/pe_dataset/build_pe_dataset.py --check`. |
| Code chấm gốc để so | `git archive 9c892d1c backend` vào `.tmp/eval-baseline-src`, rồi `mvn -o compile`. |
| Thư mục chạy (gitignore) | Test: `.tmp/luna-pe-test-{base,final}-run{1,2,3}-20261207-150139`. Dev: `.tmp/luna-pe-eval-*`. |
| Harness | `GradingEvalMetrics.calculateSummary(runs, datasetKey)` tính ngưỡng 0,1 điểm cho bộ `pe-*`; `GradingEvalHarnessTest` 26/26. |
| Test 2 | `pipeline.sh .tmp/luna-pe-test2-{base,final}-run{1,2,3}-20261208-011211 <classes> test2 2`, rồi `build_test_report.py --split test2`. |
| Giao thức v3 | 20 lượt `pipeline.sh .tmp/luna-pe-v3-{test2,test3}-{base,final}-run{1..5}-20261208-211654 <classes tuyệt đối> <split> 1`, rồi `analyze_v3.py 20261208-211654`, `build_v3_report.py 20261208-211654` (Excel), `build_viewer.py … --v3test2 … --v3test3 …` (HTML). Mã băm: `freeze_hashes.py <split>`. |

## 13. Bộ test 2 sau khi làm rõ rubric (2026-12-08)

**Vì sao có bộ này**
- Test 1 cho thấy 14/21 bài trượt nằm ở mục rubric mơ hồ (mục 6).
- Bước 1: làm rõ lời rubric (mỗi lỗi chỉ trừ ở một mục), nhãn giữ nguyên ([chi tiết](2026-12-07-rubric-clarification.md)).
- Test 1 đã bị nhìn kết quả, nên cần bộ bài mới để đo lại: 4 bối cảnh PawCare, TutorLink (SWR), FreshCart, StayEasy (SWD); 14 task, 112 bài.
- Nhãn chốt bằng SHA-256 trước khi chạy AI và kiểm lại sau khi chạy: không đổi ([chi tiết](2026-12-08-test2-freeze.md)).

**Kết quả** (mỗi bản 3 lần, 672 lần chấm, replay khớp 100%):

| Chỉ số | Test 1, prompt gốc | Test 1, prompt cuối | Test 2, prompt gốc | Test 2, prompt cuối |
|---|---:|---:|---:|---:|
| Rubric | cũ | cũ | đã làm rõ | đã làm rõ |
| Đạt ở ≥ 2/3 lần | 81,2% | 81,2% | 91,1% | **96,4%** |
| Đạt từng lần chạy | 78,0% | 78,6% | 86,9% | 90,8% |
| Ngưỡng v1 đạt | — | 6/7 | 7/7 | 7/7 |

**Kiểm định trên test 2** (prompt cuối so với gốc): sửa 7 bài, hỏng 1, McNemar p = 0,070; đạt từng lần +3,9 điểm % (CI bootstrap −0,3 đến +8,3).

**Đọc kết quả**
- Prompt cuối tốt hơn prompt gốc ở mọi chỉ số độ chính xác của test 2, nhưng mức khác chưa đủ ý nghĩa thống kê.
- Prompt gốc cũng tăng 10 điểm % so với test 1, nên phần lớn mức tăng đến từ rubric rõ hơn và/hoặc bộ bài mới.
- Test 1 và test 2 khác bài, không so ghép cặp được. Muốn tách tác động của rubric trên cùng dữ liệu thì chạy lại test 1 với rubric mới.
- Bối cảnh test 2 được viết sau khi biết kiểu lỗi ở test 1; bài và nhãn vẫn sinh bằng cùng quy tắc như đề cũ.

**Đoạn có thể dùng cho Report 5 (bổ sung):** đã bị thay bằng đoạn ở mục 14, vì mức 96,4% không lặp lại khi chấm 5 lần.

> Sau đợt kiểm thử đầu, nhóm làm rõ lời rubric để mỗi lỗi chỉ bị trừ ở một mục, rồi đánh giá lại trên bộ kiểm thử mới gồm 4 bối cảnh chưa dùng (112 bài), nhãn được chốt bằng mã băm trước khi chạy. Prompt cuối đạt 96,4% bài trong sai số 0,1 điểm ở ít nhất 2/3 lần chấm (khoảng tin cậy 95%: 91–99%), prompt ban đầu đạt 91,1%; cả hai đạt đủ 7 ngưỡng của đợt đánh giá trước. Khác biệt giữa hai prompt chưa đủ ý nghĩa thống kê (p = 0,07), và một phần mức tăng so với đợt đầu đến từ rubric rõ hơn.

## 14. Giao thức đo v3: 224 bài, mỗi bài 5 lần (2026-12-08)

Chi tiết: [giao thức](2026-12-08-eval-protocol-v3.md), [kết quả](2026-12-08-eval-v3-results.md), [số liệu đầy đủ](analysis-v3-20261208-211654.md), [Excel](eval-v3-gpt-6-luna-20261208.xlsx), trang xem từng bài `eval-v2-rounds-viewer.html` (đã xóa 2026-12-12, còn trong lịch sử git) (phần "v3 · Test 2/Test 3").

**Cách đo:** chỉ số, ngưỡng và script phân tích chốt trước khi chạy. Bộ test 3 mới (EventHub, HomeFix, JobLink, BusGo, 112 bài) cộng test 2; nhãn khóa bằng mã băm và kiểm lại sau khi chạy. Prompt gốc và cuối, mỗi bản 5 lần, 2.240 lần chấm, replay khớp 100%.

| Chỉ số | Prompt gốc | Prompt cuối |
|---|---:|---:|
| Trung vị 5 lần trong ±0,1 (chỉ số chính) | 91,5% | **92,0%** (CI 87,7–94,9%) |
| Đạt từng lần chạy | 84,3% | 87,7% |
| Chấm cao > 0,1 (lần chấm) | 3,9% | 1,4% |
| Từ chối chấm | 1 | 18 |
| Ngưỡng v1 | 7/7 | 7/7 |

**Đọc kết quả**
- Hai prompt chính xác như nhau (McNemar 11 sửa / 10 hỏng, p = 1,0). Ưu thế của prompt cuối ở test 2 bước 4 là dao động giữa các lượt.
- Prompt cuối ít chấm cao hơn. Khi dùng thật (chấm 3 lần, gắn cờ bài dao động), bài không gắn cờ không có bài nào bị chấm cao.
- Prompt cuối từ chối chấm 18 lần, gần như đều vì thiếu `gradingInstructions` của MCP workflow mà môi trường eval không gửi. Mọi lần đều gắn cờ, nhưng cần quyết cách xử lý.
- Mục `uc-associations`: bài đúng hoàn toàn của HomeFix bị chấm 3,7–3,8 ở cả 10 lần. Nhãn đã được duyệt lại và giữ nguyên, nên đây là lỗi AI trừ điểm đường nối mà đề không cấm; use case là loại yếu nhất (23/32).
- **Giới hạn:** nhãn do một người soạn và tự duyệt; bước B không có điểm soát tay theo mục, nên chưa đo được độ lệch giữa hai người chấm độc lập.

**Đoạn có thể dùng cho Report 5:** xem [mục 7 của báo cáo kết quả](2026-12-08-eval-v3-results.md#7-đoạn-có-thể-dùng-cho-báo-cáo-dự-án).

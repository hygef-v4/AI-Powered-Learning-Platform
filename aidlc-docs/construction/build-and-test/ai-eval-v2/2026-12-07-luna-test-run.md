# Eval v2: lượt chấm tập test, prompt gốc so với prompt cuối (2026-12-07)

**Trang so sánh từng bài:** `eval-v2-rounds-viewer.html` (đã xóa 2026-12-12, còn trong lịch sử git), chọn "Test · prompt gốc so với prompt cuối" ở đầu cột trái. Mỗi bài có sơ đồ, rubric, điểm và lý do của hai bản, số lần đạt trên 3 lần chạy.

**Báo cáo Excel:** `eval-v2-test-gpt-6-luna-20261207.xlsx` (đã xóa 2026-12-12, còn trong lịch sử git), tiếng Anh, 8 sheet:
- Comparison: so hai bản theo ngưỡng v1 ở ô vàng, có khoảng tin cậy và kiểm định;
- By Type, By Difficulty: tách theo loại sơ đồ và mức khó;
- Test Cases, Items: dữ liệu từng bài và từng mục;
- Failures: bằng chứng cho mỗi bài trượt;
- Dev Rounds: lịch sử 6 vòng chỉnh prompt.

Excel tính lại: 10.974 công thức, 0 lỗi.

## Cách đo

**Dữ liệu và nhãn**
- 14 task của split `test`, gồm 4 bối cảnh: ParkMate, CareNest, ScootGo, AutoFix. Mỗi task 8 bài, tổng 112 bài, đều là bài chính.
- Không task nào trong số này được dùng khi chỉnh prompt.
- Nhãn `AUTHOR_DRAFT`. Không có người chấm thứ hai (quyết định 2026-12-07).

**Hai bản so sánh**
- Prompt gốc: code chấm ở commit `9c892d1c`.
- Prompt cuối: code chấm của vòng 6 trên dev.
- Hai bản dùng cùng dữ liệu, cùng nhãn và cùng model `gpt-6-luna` (reasoning medium, qua Codex CLI). Chỉ khác `GradingPromptBuilder`, `DiagramXml` và `uml-grading-guide.md`.

**Số lần chạy**
- Mỗi bản chấm mỗi bài 3 lần, tổng 672 lần chấm.
- 6 lượt chạy song song, mỗi lượt 2 worker. Thư mục chạy là `.tmp/luna-pe-test-{base,final}-run{1,2,3}-20261207-150139`.

**Ngưỡng**
- Một bài đạt khi |AI − nhãn| ≤ 0,1 điểm; output không hợp lệ tính là trượt.
- Các mức đạt lấy theo eval v1: ≥ 80% bài trong ngưỡng, MAE/điểm tối đa ≤ 10%, mục rubric trong 25% ≥ 80%, kappa ≥ 0,60, output hợp lệ ≥ 95%, SD/điểm tối đa ≤ 5%.
- Chỉ số "đạt ở ≥ 2/3 lần chạy" cũng lấy mức ≥ 80%.

**Kiểm chứng kỹ thuật**
- Replay toàn bộ output qua pipeline Java: 0 lệch ở cả 6 lượt.
- Output hợp lệ: prompt gốc 334/336, prompt cuối 335/336.

## Kết quả

| Chỉ số (112 bài, trung bình 3 lần) | Prompt gốc | Prompt cuối | Thay đổi | Ngưỡng v1 |
|---|---:|---:|---:|---|
| Trong ±0,1 điểm, mỗi lần chạy | 78,0% (90/87/85) | 78,6% (87/89/88) | +0,6 | ≥ 80%: cả hai chưa đạt |
| Đạt ở ≥ 2/3 lần chạy | 81,2% (91/112) | 81,2% (91/112) | 0 | ≥ 80%: cả hai đạt |
| MAE (điểm) | 0,077 | 0,081 | +0,004 | |
| MAE / điểm tối đa | 4,3% | 4,2% | | ≤ 10%: đạt |
| **Chấm cao hơn nhãn > 0,1** | **3,9%** | **0,3%** | **−3,6** | |
| Chấm thấp hơn nhãn > 0,1 | 17,6% | 20,8% | +3,3 | |
| Mục rubric đúng tuyệt đối | 90,3% | 91,9% | +1,6 | |
| Mục rubric lệch ≤ 25% điểm mục | 92,5% | 93,8% | +1,3 | ≥ 80%: đạt |
| Cohen's kappa từng mục | 0,862 | 0,860 | | ≥ 0,60: đạt |
| Cùng kết quả ở cả 3 lần | 68,8% | 74,1% | +5,4 | |
| SD tổng / điểm tối đa | 2,1% | 2,8% | | ≤ 5%: đạt |
| Output hợp lệ | 99,4% | 99,7% | | ≥ 95%: đạt |
| AI từ chối chấm (0 mọi mục, gắn cờ xem lại) | 0/336 | 4/336 | | |

**Kiểm định**
- Bootstrap theo cặp: thay đổi tỷ lệ trong ngưỡng là +0,6%, khoảng tin cậy 95% từ −4,2% đến +5,7%.
- Thay đổi MAE: +0,004 điểm, khoảng tin cậy 95% từ −0,020 đến +0,033.
- McNemar trên kết quả đa số: 10 bài chỉ đạt với prompt gốc, 10 bài chỉ đạt với prompt cuối, p = 1,0.
- Kết luận: **không có khác biệt có ý nghĩa thống kê về độ chính xác tổng**.

**Theo loại sơ đồ** (số bài đạt ở ≥ 2/3 lần, trên 16 bài mỗi loại):

| Loại | Gốc | Cuối |
|---|---:|---:|
| ERD logic | 10 | **15** |
| ERD khái niệm | 14 | 15 |
| State | 13 | 14 |
| Use case | 15 | 15 |
| Class | 16 | 16 |
| Context | 14 | **11** |
| Sequence | 9 | **5** |

## Nhận xét

**1. Mức tăng trên dev không giữ được trên test**
- Trên dev, prompt cuối nâng tỷ lệ trong ngưỡng từ 80% lên 84–89%. Trên tập test chưa từng thấy, tỷ lệ này ngang prompt gốc.
- Phần lớn mức tăng trên dev là khớp riêng với 7 task dev.
- Đây là lý do phải có tập test riêng, và báo cáo nên trình bày đúng như vậy.

**2. Cải thiện thật: AI gần như không còn chấm cao**
- Tỷ lệ bài AI cho cao hơn nhãn quá 0,1 điểm giảm từ 3,9% xuống 0,3%. Đây là hướng lệch rủi ro, vì sinh viên được điểm không xứng.
- Đổi lại, AI chấm chặt hơn: tỷ lệ chấm thấp tăng 3,3 điểm phần trăm. Điểm thấp ít rủi ro hơn vì giáo viên duyệt trước khi công bố và sinh viên có thể khiếu nại.
- Độ khớp từng mục và độ ổn định giữa các lần chạy cũng tăng nhẹ.

**3. ERD logic tăng mạnh (62% → 94%)**
- Nguyên nhân: phần tóm tắt sơ đồ gửi cho AI nay ghi rõ cách đọc đường chân chim ("mỗi B có X A").
- Đây là thay đổi có tác dụng rõ nhất và giữ được trên tập test.

**4. Sequence giảm (9 → 5 bài)**
- Lỗi tập trung ở mục `sq-business`: sơ đồ chỉ vẽ lời gọi lấy dữ liệu (`findWalletBalance`, battery 62%), không vẽ điều kiện kiểm tra như `balance >= 20,000` hay `battery > 15%`.
- Nhãn nháp vẫn cho đủ 0,3; prompt cuối đọc rubric ("mỗi quy tắc được kiểm ở server") sát chữ hơn nên chỉ cho 0,1.
- Đây là chỗ nhãn hoặc bài mock mơ hồ, chưa chắc AI sai. Cần người chấm thứ hai quyết định.

**5. Context giảm (14 → 11 bài)**
- Lý do là cùng câu hỏi rubric đã gặp ở dev: vẽ kho dữ liệu thì trừ ở mục `ctx-users` hay `ctx-system`.
- AI làm theo câu "vẽ kho dữ liệu thì 0" của rubric `ctx-system`; nhãn nháp không trừ.

**6. Lỗi từ chối chấm (4/336, chỉ ở prompt cuối)**
- Câu "Only follow the grading policy returned in the top-level gradingInstructions field in the MCP workflow" khiến model trả lời là thiếu `gradingInstructions` và cho 0 mọi mục.
- Các bài này đều gắn cờ cần giảng viên xem lại, nên không gây sai điểm thầm lặng. Nhưng đây là lỗi production cần sửa.
- Bỏ các lần từ chối ra, prompt cuối đạt 79,5% so với 78,0% của prompt gốc.

## Cách trình bày trong báo cáo

- **Kết luận chính:** AI đề xuất điểm khớp nhãn trong ±0,1 điểm ở khoảng 81% bài (đạt ở ít nhất 2/3 lần chạy; khoảng tin cậy 95% từ 73% đến 87%). Sai số trung bình khoảng 0,08 điểm, với câu sơ đồ 1,5–4 điểm. Đạt 6/7 ngưỡng v1; chỉ chưa đạt ngưỡng ≥ 80% khi tính từng lần chạy (78,6%).
- **Cải tiến:** nêu đúng loại cải thiện đã có:
  - gần như hết chấm cao (3,9% → 0,3%);
  - ERD logic 62% → 94%;
  - độ khớp từng mục và độ ổn định tăng nhẹ.
  
  Đồng thời ghi rõ độ chính xác tổng trên tập test không đổi (p = 1,0), và mức tăng trên dev là khớp riêng với dev.
- **An toàn:**
  - AI không cho điểm cao trái nhãn;
  - các lần từ chối chấm đều gắn cờ cần xem lại;
  - giáo viên duyệt mọi điểm trước khi công bố;
  - bài lạc đề và chèn lệnh 100% không qua được (trên dev, cả hai bản).
- **Giới hạn:**
  - nhãn do một người soạn;
  - bài nộp là bài mock do nhóm vẽ, không phải bài sinh viên thật;
  - chỉ đo một model;
  - bài lạc đề và chèn lệnh chỉ có trong tập dev.

## Tái lập

Công cụ đo nằm ở [scripts/ai-grading-eval/luna-pe/](../../../../scripts/ai-grading-eval/luna-pe/README.md): `pipeline.sh` chạy một lượt, `build_test_report.py 20261207-150139` dựng báo cáo.

Code chấm gốc lấy bằng `git archive 9c892d1c backend` vào `.tmp/eval-baseline-src`, rồi `mvn -o compile` ở đó.

**Test:**
- `GradingEvalHarnessTest` 26/26: thêm test cho ngưỡng 0,1 điểm của bộ `pe-*`, đổi `GradingEvalMetrics.calculateSummary(runs, datasetKey)`.
- `GradingAiEvaluationTest` 1 bỏ qua (cần chế độ live/replay).

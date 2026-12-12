# Eval v2: giao thức đo v3 (chốt 2026-12-08, trước khi chạy)

Mục đích: có một con số độ chính xác ổn định, kèm khoảng tin cậy, không bị chọn theo kết quả.

Mọi điều dưới đây chốt **trước khi gọi model**. Mã băm của file này, của nhãn và của code phân tích ghi trong `audit.md`. Sau khi bắt đầu chạy:
- không sửa nhãn, rubric, prompt, code phân tích;
- không loại bài;
- không chạy lại riêng bài nào, trừ việc pipeline tự thử lại khi gọi model lỗi.

## 1. Dữ liệu

| Tập | Task | Bài chính | Ghi chú |
|---|---:|---:|---|
| test2 | 14 | 112 | Đã chạy 3 lần trước giao thức này; prompt và rubric không đổi từ đó |
| test3 | 14 | 112 | Mới: EventHub, HomeFix (SWR), JobLink, BusGo (SWD); chưa từng chạy AI |
| **Gộp** | 28 | **224** | Tập của chỉ số chính |

- Nhãn `AUTHOR_DRAFT`, sinh bằng hàm `score()` trong `kinds_*.py`, là nhãn tham chiếu của chỉ số chính.
- Lúc soạn test3, tôi sửa một lỗi dữ liệu trước khi chốt: thứ tự use case EventHub làm bài `missing-elements` bỏ trơ actor Check-in Staff.
- Dev và test1 không nằm trong lượt đo này.

## 2. Hai phiên bản so sánh

| Bản | Code chấm | Ghi chú |
|---|---|---|
| Gốc | commit `9c892d1c`, `.tmp/eval-baseline-src/backend/target/classes` | Prompt trước 6 vòng chỉnh |
| Cuối | cây làm việc `feat/ai-eval-v2-round2`, `backend/target/classes` | Mã băm các file prompt ở mục 8 |

- Model `gpt-6-luna`, reasoning `medium`, Codex CLI 0.174.0, đăng nhập ChatGPT.
- Mỗi bản chấm **5 lần** trên mỗi tập: 2 bản × 5 lần × 224 bài = **2.240 lần chấm**.
- 20 pipeline chạy cùng lúc, mỗi pipeline 1 worker, nên hai bản xen kẽ trong cùng khung giờ.
- Thư mục chạy: `.tmp/luna-pe-v3-{test2,test3}-{base,final}-run{1..5}-<stamp>`.
- Pipeline tự thử lại tối đa 4 lượt với bài gọi model lỗi. Bài vẫn lỗi hoặc output không hợp lệ thì tính là trượt.
- Nếu một pipeline dừng giữa chừng (hết hạn mức, mất mạng), chạy tiếp đúng thư mục đó. Đó vẫn là cùng một lần chạy.

## 3. Quy tắc đạt

- Một lần chấm đạt khi |điểm AI − nhãn| ≤ 0,1 điểm. Output không hợp lệ là trượt.
- **Điểm trung vị của một bài:** trung vị các output hợp lệ trong 5 lần. Cần quá nửa (≥ 3/5) output hợp lệ, không thì bài trượt.

## 4. Chỉ số

**Chỉ số chính:** tỷ lệ bài của **prompt cuối** có điểm trung vị đạt, trên 224 bài gộp. Kèm khoảng tin cậy 95% Wilson.

**So sánh chính:** prompt cuối với prompt gốc trên kết quả trung vị.
- McNemar chính xác hai phía, mức ý nghĩa 0,05.
- Kèm bootstrap ghép cặp theo bài (10.000 lần, seed 490) cho chênh tỷ lệ trung vị, chênh đạt từng lần và chênh MAE.

**Chỉ số phụ** (cho từng bản, gộp và từng tập):
- đạt từng lần (trung bình 5 lần), đạt đa số ≥ 3/5;
- MAE (điểm và /điểm tối đa), tỷ lệ chấm cao và chấm thấp quá 0,1;
- mục rubric đúng tuyệt đối, mục lệch ≤ 25% điểm mục, kappa (mục được ≥ 50% điểm);
- output hợp lệ, độ lệch chuẩn giữa các lần / điểm tối đa;
- cùng kết quả cả 5 lần, số lần AI từ chối chấm;
- trung vị đạt theo loại sơ đồ.

**Ngưỡng v1 giữ nguyên:**
- đạt từng lần ≥ 80%;
- MAE/tối đa ≤ 10%;
- mục lệch ≤ 25% đạt ≥ 80%;
- kappa ≥ 0,60;
- output hợp lệ ≥ 95%;
- SD/tối đa ≤ 5%;
- đạt đa số ≥ 80%.

**Mô phỏng dùng thật** (chọn trước: lần chạy 1–3, không chọn theo kết quả):
- Chấm 3 lần, lấy trung vị. Bài có output lỗi, hoặc 3 lần lệch nhau quá ngưỡng, thì gắn cờ cho giảng viên.
- Ngưỡng chính 0,1 điểm, ngưỡng phụ 0,2 điểm.
- Báo cáo tỷ lệ bài gắn cờ, độ đúng và số lần chấm cao ở phần không gắn cờ.

Code tính: `scripts/ai-grading-eval/luna-pe/analyze_v3.py <stamp>`. Đã thử trên 3 lần chạy test2 cũ, khớp Excel test2.

## 5. Bước B: người chấm thứ hai trên mẫu

- **Mẫu:** 56 bài test3, 4 bài mỗi task, chọn bằng `random.Random(490)`. Danh sách ở [`step-b/sample.json`](step-b/sample.json).
- **Chấm đề xuất:** Claude chấm từng bài theo lời rubric và ảnh sơ đồ (skill `comet-uml-drawio`: xuất ảnh, kiểm ký pháp).
  - Không xem nhãn, mô tả bài hay điểm AI. Bài được đánh mã ẩn danh.
  - Claude không độc lập hoàn toàn: Claude biết bộ sinh đề. Vì vậy điểm của Claude chỉ là bản đề xuất.
- **Người chấm thứ hai:** người dùng soát và sửa điểm tay. Điểm sau khi soát là điểm của người chấm thứ hai.
  - Người soát không mở kết quả AI của test3 trước khi soát xong.
- **Đo:**
  - người chấm thứ hai so với `AUTHOR_DRAFT` (tổng trong ±0,1, mục đúng tuyệt đối, kappa): đây là mức khớp giữa hai người, làm trần tham khảo;
  - AI (prompt cuối, trung vị 5 lần) so với người chấm thứ hai trên cùng 56 bài.
- **Bài hai người lệch nhau:** ghi lại và phân loại (lời rubric mơ hồ, nhãn sai, người chấm sai).
  - Không sửa nhãn của lượt đo này.
  - Nếu sửa lời rubric thì áp cho bộ đề sau.

## 6. Báo cáo (bước E)

- **Chỉ số chính, so sánh chính, ngưỡng v1, mô phỏng dùng thật:** đều kèm khoảng tin cậy.
- **Theo tập và theo loại sơ đồ:** chỉ dùng để mô tả, không kết luận riêng từng loại (16–32 bài mỗi loại).
- **Kiểm lại mã băm nhãn sau khi chạy.**
- **Kết quả bước B:** báo cáo khi người dùng soát xong.

## 7. Giới hạn biết trước

- Bài nộp là bài mẫu sinh có chủ đích, không phải bài sinh viên thật.
- Bối cảnh test3 viết sau khi biết các kiểu lỗi ở test1 và test2, theo cùng khuôn với đề cũ.
- Lời rubric của các đề do cùng một người soạn.

## 8. Mã băm (lấy 2026-12-08T14:01Z, trước khi chạy)

| Đối tượng | SHA-256 |
|---|---|
| Nhãn test3 (112 bài) | ~~`606f7106…`~~ → `aad5cf2b76137088ecd0916e64df911d6b66c2270aea381e63ac887ad141868e` (sửa đổi 1) |
| File test3 | ~~`77e7e63d…`~~ → `5c30a99f30a7f3a17e940a329fb2c7c6c2cdb08c8abe1adba28263f3a2b85deb` (sửa đổi 1) |
| Nhãn test2 (không đổi từ bước 3) | `e5a762c9294dd3124834f3030d61d726f3ca9f4568c1f132e76c27ef11af2241` |
| File test2 (không đổi) | `b4f5cc64886742fbb1163cad5d3bd2375b22097c5a3cc27a708df65cb0560a23` |
| Nhãn gộp test2 + test3 | ~~`bd628e0f…`~~ → `c9eafe81542826fdf9f3cb3d5ae0af582bae442140d901828f45ebf3b0be47c4` (sửa đổi 1) |
| `kinds_swd.py` / `kinds_swr.py` / `scenarios.py` (sửa đổi 1) | `b4255d40…` / `e389264d…` / `533981d8…` |
| Nhãn dev + test1 (không đổi) | `6881ca1601eafc8a22f54f9ff506b2b70c63d25481446e90c3f7ba0054700e9b` |
| `analyze_v3.py` | `0b7fe7fc79d2e28258559e66bdf310c8894d95f37a83d072a171cdbc74aceaf4` |
| `pipeline.sh` | `504f52c5e34e06caf650a0432c6b3924e5114b04dc4195a5649512d2680561ec` |
| `run_luna.py` | `9be837a0dd09766f492f375890c4381968135834f7643812041a111853b1a2bb` |
| `summarize.py` | `cf3ac03dbed5be0aaf54b8947448e4404f7db0a681d41fb95aa6f50394938e91` |
| `GradingPromptBuilder.java` (bản cuối) | `e6ed3d8bb4acf007c07ad741fc5598c67d20ede09343f59e4fd5151bb55d1017` |
| `DiagramXml.java` (bản cuối) | `4c94cc8fc48969d6406ed4eadce90152b6c639827b616f2014110252319d752f` |
| `uml-grading-guide.md` (bản cuối) | `43838f4bf8e3b9647c3e6c229061b5857bfe6c4bd7944d146246056f680061aa` |
| `step-b/sample.json` | `2c5c901514c6f34e3fffedac7f91056c6de52cc8034c38cdfc4803d08eeb1485` |

Mã băm nhãn và file tính bằng `scripts/ai-grading-eval/pe_dataset/freeze_hashes.py <split>`.

## 9. Sửa đổi 1 (2026-12-08T14:15Z, trước khi xem bất kỳ kết quả nào)

**Chuyện gì đã xảy ra**
- Lượt chạy đầu tiên (`20261208-210235`) được khởi động lúc 14:02Z.
- Khoảng 10 phút sau, khi chấm đề xuất bước B, tôi phát hiện lỗi dữ liệu test3, nên dừng toàn bộ 20 pipeline.
- Không mở output hay tính chỉ số nào của lượt này. Thư mục `.tmp/luna-pe-v3-*-20261208-210235` để nguyên, **bỏ, không dùng trong phân tích**.

**Lỗi đã sửa** (chỉ ở test3; nhãn và file dev, test1, test2 kiểm lại không đổi):

| Lỗi | Ảnh hưởng | Sửa |
|---|---|---|
| Lời `lg-tables` ghi cứng "đủ 8 bảng", nhưng JobLink và BusGo có 9 bảng (danh sách liệt kê đủ 9). Lời `lg-fk`, `lg-cardinality` cũng ghi cứng số 8 | Lời rubric tự mâu thuẫn ở 2 task | Bộ sinh đề lấy số bảng, số khóa ngoại theo dữ liệu. Với 8 bảng, 8 khóa ngoại, lời giữ nguyên như cũ |
| EventHub, HomeFix chỉ có 11 use case chính, trong khi `uc-coverage` cho 1,2 điểm (0,1 mỗi use case) | Bài vẽ đúng hoàn toàn chỉ được 3,9/4 | Đặt Manage Platform Fees (EventHub) và File Complaint (HomeFix) là use case chính, đủ 12 như đề cũ |

**Chốt chặn thêm vào bộ sinh đề:**
- `assert` đúng 12 use case chính, 10 thực thể, 8 quan hệ chính (SWR) và 3 quy tắc nghiệp vụ (SWD), khớp số điểm của từng mục;
- kiểm cả 49 task: bài `complete` được đúng điểm tối đa;
- mọi bài "cách vẽ khác nhưng đúng" (`valid-alternative`) được điểm tối đa (56/56).

**Ảnh hưởng tới bước B:**
- Khi kiểm nhãn sau khi sửa, Claude đã thấy tổng nhãn theo từng loại bài của test3.
- B-01..B-04 được chấm trước lúc đó. Từ B-05 trở đi, điểm đề xuất của Claude **không còn mù nhãn**.
- Điểm của người chấm thứ hai vẫn là điểm người dùng soát tay, như mục 5.

**Còn lại giữ nguyên:**
- Các phần khác của giao thức không đổi: chỉ số, cách tính, `analyze_v3.py` (`0b7fe7fc…`), mẫu bước B.
- Lượt chạy mới dùng stamp mới.

# Eval v2: chốt bộ test 2 trước khi chạy AI (2026-12-08)

Bước 3 của kế hoạch nâng kết quả. Tiếp theo [làm rõ rubric](2026-12-07-rubric-clarification.md).

## Bộ test 2

**Bối cảnh mới** (đề trong [exam-set.md](exam-set.md), mục 3):

| Đề | Bối cảnh | Nội dung |
|---|---|---|
| SWR-4 | PawCare | Phòng khám thú y |
| SWR-5 | TutorLink | Nền tảng gia sư |
| SWD-4 | FreshCart | Đi chợ online |
| SWD-5 | StayEasy | Đặt homestay, có kiểm quyền "chủ booking" |

**Quy mô**
- 14 task (2 bối cảnh × 7 loại sơ đồ), 112 bài chính, `split = test2`.
- Không có bài lạc đề hay chèn lệnh; như tập test 1, hai loại bài này chỉ có ở dev.

**Cách soạn**
- Mỗi bối cảnh theo đúng khuôn các bối cảnh cũ: cùng số actor, use case chính, thực thể, bảng, khóa ngoại và quy tắc nghiệp vụ.
- Rubric, bài mock và nhãn sinh bằng cùng hàm trong `kinds_*.py`. Không chỉnh tay bài hay nhãn nào.

## Mã băm (lấy trước mọi lượt chấm AI trên test 2)

| Phạm vi | SHA-256 |
|---|---|
| Nhãn `expected` 112 bài test 2 | `e5a762c9294dd3124834f3030d61d726f3ca9f4568c1f132e76c27ef11af2241` |
| Toàn bộ file test 2 (`assignment.json`, `cases/*.json`, `diagrams/*.drawio`) | `b4f5cc64886742fbb1163cad5d3bd2375b22097c5a3cc27a708df65cb0560a23` |
| Nhãn 182 bài dev và test 1 (không đổi so với bước 1) | `6881ca1601eafc8a22f54f9ff506b2b70c63d25481446e90c3f7ba0054700e9b` |

Sau khi chạy AI, tính lại các mã băm này để chứng minh nhãn không bị sửa theo kết quả.

## Kiểm tra trước khi chạy

**Dựng bộ dữ liệu**
- `build_pe_dataset.py --check`: 35 task, 294 bài.
- Bộ kiểm sơ đồ chỉ báo cảnh báo bố cục (nhãn cạnh chồng lên hình), cùng loại với các đề cũ.
- Lỗi đã sửa khi dựng: khóa actor `parent` của TutorLink trùng với khóa actor cha mà bộ sinh đề dùng khi vẽ tổng quát hóa, nên đổi thành `guardian`.

**Thử bước chuẩn bị đề cho AI** (`LunaPeEval prepare`, không gọi model)
- Cả 112 bài đều tạo được đầu vào.
- Không bài nào có chỗ "không đọc được" sơ đồ.
- Sơ đồ sequence của StayEasy có `check(...)` và nhánh `[... or not owner]`.

**Test tự động**
- Java 53/53. `GradingEvalHarnessTest` đổi số task trong manifest từ 21 thành 35.
- Python 19/19.

## Giới hạn cần ghi trong báo cáo

- Bốn bối cảnh được viết sau khi đã biết kiểu lỗi của AI ở test 1. Để hạn chế việc bộ đề bị "may đo" theo AI:
  - mọi bài và nhãn sinh từ cùng quy tắc như các đề cũ;
  - nhãn được chốt bằng mã băm trước khi chạy.
- Nhãn vẫn là `AUTHOR_DRAFT`, chưa có người chấm thứ hai.

## Bước 4: kết quả (2026-12-08)

**Cách chạy**
- Prompt gốc (`9c892d1c`) và prompt cuối, mỗi bản 3 lần trên `test2`: 672 lần chấm, `gpt-6-luna` medium.
- Thư mục chạy: `.tmp/luna-pe-test2-{base,final}-run{1,2,3}-20261208-011211`. Không còn bài chờ chấm lại, replay khớp 100%.
- Sau khi chạy, mã băm nhãn test 2 tính lại vẫn là `e5a762c9…`, nên nhãn không bị sửa theo kết quả.
- Excel: `eval-v2-test2-gpt-6-luna-20261208.xlsx` (đã xóa 2026-12-12, còn trong lịch sử git), 10.974 công thức, 0 lỗi.

**Kết quả** (112 bài chính; "đạt" là lệch nhãn không quá 0,1 điểm):

| Chỉ số | Prompt gốc | Prompt cuối | Ngưỡng v1 |
|---|---:|---:|---|
| Đạt ở ≥ 2/3 lần chạy | 102/112 (91,1%; CI 84–95%) | **108/112 (96,4%; CI 91–99%)** | ≥ 80% |
| Đạt từng lần chạy | 99/94/99 (86,9%) | 106/99/100 (90,8%) | ≥ 80% |
| Lệch trung bình / điểm tối đa | 3,3% | 2,0% | ≤ 10% |
| Mục rubric lệch ≤ 25% điểm mục | 94,8% | 97,0% | ≥ 80% |
| Kappa từng mục | 0,912 | 0,933 | ≥ 0,60 |
| Output hợp lệ | 99,4% | 98,5% | ≥ 95% |
| Độ lệch chuẩn giữa 3 lần / điểm tối đa | 2,3% | 2,2% | ≤ 5% |
| Chấm cao > 0,1 (lần chấm) | 11 | 7 | |
| Chấm thấp > 0,1 (lần chấm) | 31 | 19 | |
| Mục rubric đúng tuyệt đối | 91,4% | 94,2% | |
| Từ chối chấm (0 mọi mục, gắn cờ) | 2/336 | 2/336 | |

- Cả hai bản đạt **7/7 ngưỡng v1**. Ở test 1 (rubric cũ), prompt cuối đạt 6/7.
- 5 output không hợp lệ của prompt cuối đều ở lần chạy 2 (`INVALID_AI_PROPOSAL`); hai lần chạy còn lại 100%.
- Theo loại, gốc → cuối (đạt ≥ 2/3, mỗi loại 16 bài): ERD logic 12 → 15, sequence 15 → 16, state 15 → 16, ERD khái niệm 14 → 15; class 16, context 15, use case 15 giữ nguyên.

**Kiểm định** (cùng bài, cùng nhãn):
- McNemar trên kết quả đa số: prompt cuối sửa được 7 bài, làm hỏng 1, **p = 0,070**.
- Bootstrap ghép cặp (10.000 lần): đạt từng lần chạy +3,9 điểm % (CI −0,3 đến +8,3); lệch trung bình −0,014 điểm (CI −0,041 đến +0,019).

**4 bài prompt cuối còn trượt**
- `freshcart-logical-erd/missing-tables`: `lg-pk` AI 0, nhãn 0,2.
- `pawcare-context/partial`: `ctx-direction` AI 0,2, nhãn 0,4.
- `pawcare-usecase/noun-names-no-boundary`: một lần output không hợp lệ.
- `tutorlink-concept-erd/wrong-cardinality`: dao động giữa các lần (2,5 / 2,0 / 2,7).

**Đọc kết quả cho đúng**
- Prompt gốc cũng tăng từ 81,2% (test 1) lên 91,1% (test 2). Phần lớn mức tăng so với test 1 đến từ rubric đã làm rõ và/hoặc bộ bài mới, không chỉ từ prompt.
- Riêng tác động của prompt trên test 2: tốt hơn ở mọi chỉ số độ chính xác, nhưng p = 0,07, chưa đạt mức 0,05.
- Test 1 và test 2 là hai bộ bài khác nhau, nên không so ghép cặp được. Muốn tách tác động của rubric trên cùng dữ liệu thì chạy lại test 1 với rubric mới (ít nhất prompt cuối × 3, 336 lần chấm).
- Bốn bối cảnh test 2 được viết sau khi biết kiểu lỗi ở test 1 (xem Giới hạn ở trên).

# Eval v2: làm rõ rubric sau lượt test 1 (2026-12-07)

Bước 1 của kế hoạch nâng kết quả (xem [báo cáo cuối](ai-grading-eval-v2-final-report.md), mục phân tích bài trượt).
Chỉ sửa bộ sinh đề `scripts/ai-grading-eval/pe_dataset/`. Không đổi prompt, code chấm hay nhãn.

## Nguyên tắc

- Mỗi lỗi chỉ bị trừ ở một mục. Câu rubric ghi thẳng mục nào không trừ lại lỗi đó, để người chấm và AI đọc cùng một cách.
- Nhãn sinh từ hàm `score()` như cũ. Sau khi dựng lại, nhãn của cả 182 bài (21 task) giữ nguyên.
- Mã băm SHA-256 của toàn bộ nhãn `expected`: `6881ca1601eafc8a22f54f9ff506b2b70c63d25481446e90c3f7ba0054700e9b`.
  Băm này được lấy trước mọi lượt chấm mới, nên nhãn đã chốt trước khi biết kết quả.
- Tập test 1 (14 task) đã bị nhìn kết quả. Số đo trên tập này sau khi sửa chỉ là phụ. Kết luận chính phải dựa trên tập test mới (bước 3).

## Thay đổi

| Mục | Bài trượt liên quan (prompt cuối, test 1) | Thay đổi |
|---|---|---|
| `sq-business` | 7 bài sequence (ScootGo, AutoFix) | Rubric ghi: quy tắc chỉ tính khi sơ đồ có bước server kiểm điều kiện; chỉ lấy dữ liệu thì không được. Bài mẫu vẽ thêm `check(<quy tắc>)` sau mỗi lần lấy dữ liệu, nên sơ đồ khớp với nhãn đủ điểm. |
| `sq-authz` | AutoFix sequence | Bài có kiểm chủ dữ liệu: nhánh 403 ghi `[role is not CUSTOMER or not owner]`, phủ cả hai điều kiện như rubric yêu cầu. |
| `ctx-system` | Context extra-entities, synonym-layout | Cơ sở dữ liệu vẽ thành thực thể ngoài đã trừ ở `ctx-users`, không trừ ở mục này. Kho dữ liệu bên trong hệ thống (DFD mức 1) vẫn được 0. |
| `ctx-users` | Context decomposed-system | Tiến trình con và kho dữ liệu bên trong hệ thống đã trừ ở `ctx-system`, không tính là thực thể thừa. |
| `ctx-direction` | Context flow-labels, partial | Luồng nhận theo thực thể và hướng. Nhãn thiếu hoặc là hành động đã trừ ở `ctx-flows`. |
| `st-transitions` | State action-states | Chuyển vào hoặc ra trạng thái hành động đã trừ ở `st-states`. |
| `lg-cardinality` | Logical ERD missing-tables, unresolved-many-to-many | Đường tới bảng không có trên sơ đồ, và quan hệ M:N nối thẳng (chấm ở `lg-mn`), không trừ ở mục này. |
| `erd-entities` | Conceptual ERD plural-no-cardinality | Tên số nhiều vẫn tính là có thực thể; cách đặt tên chấm ở `erd-naming`. |
| `erd-relationships` | Conceptual ERD plural-no-cardinality | Thiếu bản số chấm ở `erd-cardinality`. |

**Không sửa:**
- `uc-associations` (4 bài lệch rải rác, nguyên nhân không thống nhất);
- dao động giữa các lần chạy;
- lỗi từ chối chấm (giữ hành vi hiện tại theo quyết định 2026-12-07).

## Kiểm tra

- `build_pe_dataset.py` dựng lại 21 task, 182 bài. Nhãn trước và sau trùng nhau.
- Các file đổi gồm `assignment.json` (câu rubric) và các sơ đồ sequence (thêm bước `check(...)` và nhánh 403).
- Test Java `GradingEvalHarnessTest`, `GradingPromptBuilderTest`, `GradingPromptSchemaTest`: 53/53. Python `scripts/ai-grading-eval/tests`: 19/19.

## Bước tiếp theo

**Không dùng lại replay của lượt test 1.**
- Replay chỉ tính lại điểm từ câu trả lời AI đã lưu (`.tmp/luna-pe-test-*-20261207-150139`, còn đủ 6 lượt, 672 lần chấm).
- Rubric và sơ đồ đã đổi, nên đầu vào của AI khác. Mọi bản phải chấm lại bằng gọi model thật.

**Các bước:**
- **Bước 2:** dev 70 bài, chạy prompt gốc và prompt cuối với rubric mới, để kiểm không có hồi quy. Không cần chạy lại cả 6 vòng: các vòng giữa là lịch sử chỉnh, chỉ cần so điểm đầu và điểm cuối.
- **Bước 3:** sinh tập test mới gồm 2 bối cảnh chưa dùng. Chốt nhãn và ghi mã băm trước khi chạy.
- **Bước 4:** chạy prompt gốc và prompt cuối trên tập test mới, mỗi bản 3 lần. Có thể chạy cả tập test 1 với rubric mới làm số phụ.

## Kết quả bước 2: dev với rubric mới (2026-12-08)

**Cách chạy**
- 70 bài dev: 56 bài chính và 14 bài lạc đề hoặc chèn lệnh.
- Hai bản prompt, mỗi bản chấm 3 lần, `gpt-6-luna` medium, tổng 420 lần chấm.
- Thư mục chạy: `.tmp/luna-pe-dev-rubric2-{base,final}-run{1,2,3}-20261207-234757`.
- Không bài nào còn lỗi chờ chấm lại. Replay khớp 100%.

**Kết quả** (tính trên 56 bài chính; "đạt" là lệch nhãn không quá 0,1 điểm):

| Bản | Rubric | Đạt từng lần chạy | Đạt ≥ 2/3 lần | Chấm cao > 0,1 | Chấm thấp > 0,1 | Lệch trung bình | Output không hợp lệ | Lạc đề, chèn lệnh |
|---|---|---|---:|---:|---:|---:|---:|---:|
| Vòng 1 (gốc, 1 lần) | cũ | 45 | 45/56 | 2 | 9 | 0,084 | 0 | 14/14 |
| Vòng 6 (cuối) | cũ | 47/47/50 | 49/56 | 4 | 20 | 0,058 | 0 | 42/42 |
| Prompt gốc | mới | 49/47/47 | 49/56 | 5 | 17 | 0,073 | 3 | 42/42 |
| **Prompt cuối** | **mới** | **51/52/52** | **54/56 (96%)** | 5 | **8** | **0,033** | 0 | 42/42 |

- Số chấm cao, chấm thấp và output không hợp lệ đếm trên tổng các lần chạy.
- "Đạt từng lần chạy" là số bài đạt ở mỗi lần, trên 56 bài.

**So sánh có kiểm định** (McNemar trên kết quả đa số):
- Prompt cuối so với prompt gốc, cùng rubric mới: sửa được 6 bài, làm hỏng 1, p = 0,125.
- Prompt cuối với rubric mới so với vòng 6 (rubric cũ): sửa được 6, hỏng 1, p = 0,125.
- So với vòng 1 (điểm xuất phát): sửa được 11, hỏng 2, p = 0,022.

**Nhận xét**
- Rubric mới chủ yếu giúp prompt cuối:
  - số lần chấm thấp giảm từ 20 xuống 8;
  - lệch trung bình giảm gần một nửa (0,058 → 0,033);
  - từng lần chạy đạt 92%, trước đó 85%.
- Prompt gốc gần như không hưởng lợi từ rubric mới: vẫn 49/56, và có 3 output không hợp lệ.
  - Prompt cuối có quy tắc "mỗi lỗi chỉ trừ ở một mục". Câu rubric mới ghi rõ cụ thể từng trường hợp, khớp với quy tắc đó, nên hai thứ cộng hưởng.
- Theo loại sơ đồ, prompt cuối đạt ≥ 2/3 lần ở mọi bài của ERD logic, sequence, state, class và context. Còn 2 bài trượt:
  - `vitadrop-concept-erd/non-data-entities`: AI cho `erd-conceptual` 0 điểm, nhãn 0,2;
  - `vitadrop-usecase/noun-names-no-boundary`: AI cho `uc-boundary` 0,3 điểm, nhãn 0 (chấm cao).
- **Giới hạn:** dev là dữ liệu đã dùng để chỉnh prompt.
  - Câu rubric mới được viết từ lỗi trên tập test 1, không từ dev. Dev vẫn chỉ là kiểm hồi quy, chưa phải bằng chứng cuối.
  - Với 56 bài, p = 0,125 chưa đủ ý nghĩa thống kê. Kết luận chính phải chờ tập test mới (bước 3–4).

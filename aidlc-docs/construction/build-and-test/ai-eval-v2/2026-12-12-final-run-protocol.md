# Lần chấm cuối: bản sửa lỗi còn lại (2026-12-12)

Viết lúc 2026-12-12T13:56Z, trước khi chạy. Chỉ số, cách tính và ngưỡng giữ nguyên theo
[giao thức v3](2026-12-08-eval-protocol-v3.md).

## Chạy gì

- Bài: 224 bài chính của test2 và test3, nhãn và rubric không đổi.
- Hai bản chấm cùng lúc, mỗi bản 5 lượt, `gpt-6-luna` mức suy nghĩ medium:
  - **Đối chứng:** code đang có trên nhánh (`e3b2cb6d`).
  - **Bản cuối:** v11, code chưa commit, mã băm bên dưới.
- Chạy đối chứng cùng lúc vì dịch vụ AI dao động theo thời điểm: cùng một bản (v8) đạt 315/336 rồi 305/336 lượt
  khi chạy lại sau vài giờ.
- So sánh chính: McNemar giữa hai bản, theo trung vị 5 lượt. Kết quả được báo cáo dù tăng hay giảm. Không chỉnh thêm
  rồi chạy lại trên bộ này.

## Bản cuối khác gì

- Code đọc sơ đồ ghi thẳng ba sự kiện AI hay đọc sai: chiều của «include»/«extend», không có hình nào bao quanh các
  use case, và sơ đồ chỉ có 1 trang.
- Prompt: cách tính mục trừ điểm, không trừ hai lần cho phần tử chưa vẽ hoặc thừa, quy tắc đường nối actor, và nói rõ
  chính prompt là `gradingInstructions`.
- Hướng dẫn UML v0.2.3: khung hệ thống, UC-13, ERD-05, SQ-05.

## Giới hạn phải ghi trong báo cáo

- Các sửa đổi dựa trên lỗi đã thấy ở chính 224 bài này.
- 4 đề use case của bộ này (32 bài) đã được chấm thử trong lúc chỉnh. 192 bài còn lại thì không.
- Vì vậy kết quả không còn độc lập hoàn toàn. Muốn xác nhận cần một bộ đề mới.
- Chọn v11 dựa trên dev và test1. Số lượt đúng của các bản khi chỉnh chênh nhau ít, phần lớn trong mức nhiễu.

## Mã băm

| Đối tượng | SHA-256 |
|---|---|
| `GradingPromptBuilder.java` | `152a667488772a3b3dd91a561d0f6b16245e7a1c54e9c778c27a9e49e7628a1c` |
| `DiagramXml.java` | `75af44de1cb015d08dfcabe64d23adb5bafde2a23efe5cfe26146e573684f9b8` |
| `uml-grading-guide.md` | `552ee3a2da5e0d604f441fc7ad6bc2984a64e225fcd9abe4b65e6db66b369ba3` |
| Class đối chứng / bản cuối | `81ee9279…` / `f4f424f9…` |
| Nhãn test2 / test3 | `e5a762c9…` / `aad5cf2b…` (không đổi) |
| `pipeline.sh`, `run_luna.py`, `summarize.py`, `analyze_v3.py` | không đổi so với giao thức v3 |

## Kết quả (ghi sau khi chạy, 2026-12-12)

- 2.240 lần chấm, không output lỗi, replay khớp 100%.

| | Đối chứng | Bản cuối |
|---|---:|---:|
| Bài đúng (trung vị 5 lượt) | 209/224 (93,3%) | 217/224 (96,9%; CI 93,7–98,5%) |
| Lượt đúng | 89,9% | 92,1% |
| Use case (đã chấm thử khi chỉnh) | 23/32 | 31/32 |
| 6 loại còn lại (chưa chấm thử) | 186/192 | 186/192 |
| Lượt AI từ chối chấm | 8 | 0 |
| Ngưỡng v1 đạt | 7/7 | 7/7 |

- McNemar: sửa 10, hỏng 2, p = 0,039. Toàn bộ mức tăng nằm ở sơ đồ use case.
- Còn 7 bài sai: 3 logical ERD, và mỗi loại 1 bài ở state, context, conceptual ERD, use case.
- Báo cáo: [ai-grading-evaluation-report.xlsx](ai-grading-evaluation-report.xlsx),
  bằng chứng: [evidence/index.html](evidence/index.html).

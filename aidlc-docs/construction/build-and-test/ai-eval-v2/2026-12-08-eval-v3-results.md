# Eval v2: kết quả giao thức đo v3 (2026-12-08)

Bước E của [giao thức v3](2026-12-08-eval-protocol-v3.md). Số liệu đầy đủ do `analyze_v3.py` tính: [analysis-v3-20261208-211654.md](analysis-v3-20261208-211654.md) (kèm `.json`).

- **Excel:** [eval-v3-gpt-6-luna-20261208.xlsx](eval-v3-gpt-6-luna-20261208.xlsx), dựng bằng `build_v3_report.py 20261208-211654`. Công thức tính lại khớp file phân tích.
- **Xem từng bài:** `eval-v2-rounds-viewer.html` (đã xóa 2026-12-12, còn trong lịch sử git), chọn "v3 · Test 2, trung vị 5 lần" hoặc "v3 · Test 3, trung vị 5 lần".

## 1. Cách chạy

- **Bộ bài:** test2 (112 bài) + test3 (112 bài, 4 bối cảnh mới EventHub, HomeFix, JobLink, BusGo), tổng 224 bài chính.
- **Lượt chạy:** prompt gốc (`9c892d1c`) và prompt cuối, mỗi bản 5 lần, chạy xen kẽ cùng lúc. Tổng 2.240 lần chấm, `gpt-6-luna` medium.
- **Thư mục chạy:** `.tmp/luna-pe-v3-{test2,test3}-{base,final}-run{1..5}-20261208-211654`.
- **Kiểm sau khi chạy:**
  - cả 20 lượt không còn bài chờ, replay khớp 100%;
  - mã băm tính lại không đổi: nhãn test3 `aad5cf2b…`, nhãn test2 `e5a762c9…`, nhãn gộp `c9eafe81…`, `analyze_v3.py` `0b7fe7fc…`.
- **Sự cố trước khi gọi model:**
  - lượt `20261208-211603` hỏng ở bước prepare vì truyền đường dẫn classes tương đối;
  - 6/20 lượt đầu của stamp hiện tại hết RAM khi 20 JVM khởi động cùng lúc, nên chạy lại 6 lượt đó lệch giờ nhau.

  Không có lần chấm nào bị gọi trong các lượt hỏng. Lượt `20261208-210235` bị bỏ theo sửa đổi 1 của giao thức.

## 2. Chỉ số chính (chốt trước khi chạy)

Một bài đạt khi trung vị 5 lần chấm lệch nhãn không quá 0,1 điểm.

| Bản | Đạt | Tỷ lệ | CI 95% (Wilson) |
|---|---:|---:|---|
| Prompt gốc | 205/224 | 91,5% | 87,1–94,5% |
| Prompt cuối | 206/224 | **92,0%** | 87,7–94,9% |

- McNemar: prompt cuối sửa 11 bài, làm hỏng 10, **p = 1,0**.
- Chênh tỷ lệ trung vị: +0,4 điểm % (CI bootstrap −3,6 đến +4,5).

**Kết luận chính:** trên 224 bài, sau 5 lần chấm, hai prompt chính xác như nhau. Cả hai đạt khoảng 92% bài trong sai số 0,1 điểm.

## 3. Chỉ số phụ

| Chỉ số | Gốc | Cuối | Ghi chú |
|---|---:|---:|---|
| Đạt từng lần chạy | 84,3% | 87,7% | +3,4 điểm %, CI +0,4 đến +6,4 |
| Đạt ở ≥ 3/5 lần | 90,6% | 91,5% | |
| Lệch trung bình (điểm) | 0,059 | 0,074 | CI chênh −0,001 đến +0,035 |
| Lệch trung bình / điểm tối đa | 2,8% | 3,2% | |
| Chấm cao > 0,1 (lần chấm) | 3,9% | **1,4%** | rủi ro chính khi dùng thật |
| Chấm thấp > 0,1 (lần chấm) | 9,3% | 10,0% | |
| Mục rubric đúng tuyệt đối | 92,2% | 93,2% | |
| Mục rubric lệch ≤ 25% điểm mục | 95,1% | 95,4% | |
| Kappa từng mục | 0,915 | 0,887 | |
| Output hợp lệ | 97,5% | 99,1% | |
| Độ lệch chuẩn 5 lần / điểm tối đa | 2,4% | 4,4% | gần ngưỡng 5% vì các lần từ chối chấm |
| Cùng kết quả ở cả 5 lần | 58,9% | 67,9% | |
| Từ chối chấm (0 mọi mục, gắn cờ) | 1 | 18 | xem mục 5 |

**Ngưỡng v1:** cả hai bản đạt **7/7** trên tập gộp.

**Theo loại sơ đồ** (trung vị đạt, mỗi loại 32 bài, gốc → cuối):

| Loại | Gốc → cuối |
|---|---|
| class, sequence, state | 32 → 32 |
| ERD khái niệm | 28 → 31 |
| ERD logic | 24 → 28 |
| context | 31 → 28 |
| use case | 26 → 23 |

## 4. Mô phỏng dùng thật

Mỗi bài chấm 3 lần, lấy trung vị. Bài bị gắn cờ cho giảng viên khi 3 lần lệch nhau quá ngưỡng hoặc có output không hợp lệ.

| Bản | Ngưỡng gắn cờ | Bài gắn cờ | Không gắn cờ: đúng | Không gắn cờ: chấm cao |
|---|---:|---:|---:|---:|
| Gốc | 0,1 | 29,5% | 96,8% | 5 bài |
| Gốc | 0,2 | 15,6% | 93,1% | 7 bài |
| Cuối | 0,1 | 25,9% | 96,4% | **0** |
| Cuối | 0,2 | 13,8% | 95,3% | **0** |

**Chấm cao.** Khác biệt có ý nghĩa thực tế nằm ở việc chấm cao, không ở độ chính xác. Với prompt cuối:
- trong các bài không bị gắn cờ, không bài nào bị chấm cao hơn nhãn quá 0,1 điểm;
- prompt gốc có 5–7 bài như vậy.

Đây là phân tích phụ; chênh lệch tỷ lệ chấm cao chưa được kiểm định riêng.

## 5. Ba phát hiện cần xử lý

### 5.1 Kết quả test 2 ở bước 4 không lặp lại

| Lượt | Prompt gốc | Prompt cuối |
|---|---:|---:|
| Bước 4: 3 lần, đạt ≥ 2/3 | 91,1% | 96,4% |
| Bước v3, cùng 112 bài: 5 lần, trung vị | **94,6%** | **92,0%** |

- Khoảng cách 5,3 điểm % ở bước 4 (p = 0,07) là dao động giữa các lượt chạy, không phải tác động của prompt.
- Câu "prompt cuối đạt 96,4%" ở mục 13 của báo cáo cuối không nên dùng làm số chính nữa.
- Số đáng tin hơn là 92% (CI 88–95%), đo trên 224 bài với 5 lần chấm.

### 5.2 Prompt cuối từ chối chấm 18/1.120 lần (gốc 1/1.120)

- Gần như mọi lần, lý do model đưa ra là thiếu trường `gradingInstructions` từ MCP workflow.
- Câu MCP này có trong prompt cuối và được giữ theo yêu cầu "không thay đổi hành vi hiện tại". Môi trường eval không gửi trường này, nên model đôi khi dừng.
- Ảnh hưởng:
  - Mỗi lần từ chối cho 0 điểm và gắn cờ toàn bộ, nên khi dùng thật bài đó chuyển cho giảng viên, không sai điểm âm thầm.
  - Trung vị 5 lần hấp thụ gần hết các lần này, nên chỉ số chính chỉ bị ảnh hưởng nhẹ.
  - Các lần này làm tăng độ lệch chuẩn (4,4%) và lệch trung bình của prompt cuối.
- Không sửa trong lượt này (giao thức cấm đổi code sau khi xem kết quả). Cần quyết riêng:
  - eval có nên gửi `gradingInstructions` giống production không;
  - hay câu MCP cần nói rõ là không bắt buộc.

### 5.3 Lỗi chấm use case tập trung ở mục `uc-associations`

- Bài vẽ đúng hoàn toàn của HomeFix bị chấm 3,7–3,8/4 ở cả 10 lần, cả hai prompt.
- Lý do AI nêu: Dispatcher nối trực tiếp với Estimate Travel Distance và Send Job Notification, "không thuộc actor này".
- EventHub cũng bị trừ 0,1 vì Attendee nối với Send E-Ticket.
- Đề không nói rõ actor nào làm hai việc trên. Người dùng (người soạn nhãn) đã duyệt lại và giữ nguyên nhãn (2026-12-09), nên đây tính là lỗi của AI: AI trừ điểm đường nối mà đề không cấm.
- Đây là điểm yếu đã biết của loại use case (prompt cuối 23/32 bài đạt). Nếu muốn AI bớt trừ, sửa lời rubric `uc-associations` cho bộ đề sau, không sửa nhãn lượt đo này.

## 6. Bước B (người chấm thứ hai): không có số đo liên người chấm

- Claude đã chấm đề xuất 56 bài mẫu test3 theo từng mục: [step-b/step-b-review.xlsx](step-b/step-b-review.xlsx).
- Người dùng duyệt nhãn và giữ nguyên toàn bộ (2026-12-09), nhưng không nhập điểm soát tay theo mục (cột vàng trống, 0/328 mục).
- Vì vậy không tính được hai phép đo ở mục 5 của giao thức (người chấm thứ hai so với nhãn, AI so với người chấm thứ hai).
- **Giới hạn của báo cáo:** nhãn tham chiếu do một người soạn và tự duyệt. Chưa biết hai người chấm độc lập lệch nhau bao nhiêu, nên chưa có "trần" để so độ chính xác của AI.
- Nếu sau này cần số này: người chấm khác điền cột vàng (nên là người chưa xem kết quả AI), rồi tính theo mục 5.
- Minh bạch: điểm đề xuất từ B-05 không mù nhãn (giao thức mục 9).

## 7. Đoạn có thể dùng cho báo cáo dự án

> Nhóm chốt giao thức đo trước khi chạy: 224 bài thuộc 8 bối cảnh chưa dùng khi phát triển prompt, nhãn khóa bằng mã băm, mỗi bài chấm 5 lần và lấy trung vị. AI đề xuất điểm trong sai số 0,1 điểm so với nhãn ở 92,0% bài (khoảng tin cậy 95%: 87,7–94,9%), và đạt đủ 7 ngưỡng chất lượng đặt ra từ đợt đầu. Prompt cải tiến không chính xác hơn prompt ban đầu (p = 1,0) nhưng ít chấm cao hơn (1,4% so với 3,9% lần chấm). Khi chấm 3 lần và chuyển cho giảng viên các bài có điểm dao động, các bài còn lại đúng 96% và không có bài nào bị chấm cao. Hạn chế: nhãn tham chiếu do một người soạn và tự duyệt, chưa đo độ lệch giữa hai người chấm độc lập.

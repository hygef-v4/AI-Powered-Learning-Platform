# Retest R1 (QA-R1-): W1-01..W1-12, W2-01..W2-09, W5-04, W5-05

Ngày 02/12/2026. Hoàn tất ở lượt chạy thứ hai (lượt đầu dừng vì hết hạn mức). Kịch bản ở `.tmp/QA-R1-/` (Playwright, hồ sơ trình duyệt riêng cho từng vai trò). Bằng chứng ở `evidence/QA-R1-/`. Frontend và backend được coordinator khởi động lại trong lúc chạy; các ca lỗi trong khoảng đó đã chạy lại.

| Bug | Jira | Verdict | Ghi chú |
| --- | --- | --- | --- |
| W1-01 | KAN-256 | PASS | EN: lỗi thiếu rubric hiện trong trang, nút Finalize bấm được (hit-test đúng nút), thêm tiêu chí rồi chốt thành công. Chưa thử VI. |
| W1-02 | KAN-257 | PASS | EN: quiz rỗng báo cần ít nhất 1 câu, Publish bị khóa; thêm 1 câu thì xác nhận bình thường. |
| W1-03 | KAN-258 | PASS | EN/VI: 409 hiện thông báo quiz đã có lượt làm, cần tạo phiên bản mới. |
| W1-04 | KAN-259 | PASS | EN/VI: DOCX giả và zip không phải Word báo tệp hỏng/sai cấu trúc; DOCX hợp lệ hiện bản xem trước 1 phần, 1 mục, 10 điểm. |
| W1-05 | KAN-260 | PASS | EN: màn Creating draft có dòng hướng dẫn "You can cancel draft generation from this form before sending the request." Nút hủy sau khi gửi là đề xuất nâng cấp, không retest. VI chưa ghi nhận được màn tiến trình. |
| W1-06 | KAN-261 | PASS | EN/VI: PDF 0 byte báo "The file is empty…", không có POST; PDF hợp lệ tạo được (201). Chưa thử học liệu cấp lớp. |
| W1-07 | KAN-262 | PASS | EN: ngày hôm qua và giờ đã qua trong hôm nay chỉ báo "The opening time has already passed…", không gọi API; ngày tương lai thì Scheduled. |
| W1-08 | KAN-263 | PASS | EN/VI: cột Result dịch đúng (đáp án ngoài lựa chọn, câu trùng); nhập 2 dòng hợp lệ ở Draft. |
| W1-09 | KAN-264 | PASS | EN/VI: ngắt POST báo "Could not connect. Check your internet connection and try again." / "Không thể kết nối. Hãy kiểm tra mạng và thử lại."; dữ liệu form giữ nguyên. |
| W1-10 | KAN-265 | PASS | EN: Publish now ở lớp chưa có nhóm (API 409) hiện "This class has no groups. Create a group in the class's Groups section before publishing." Chưa thử VI và luồng tạo nhóm rồi thử lại. |
| W1-11 | KAN-266 | PASS | EN: tab mở trước hạn, bấm Start working sau hạn: API 409, trang báo "This assignment is no longer accepting submissions.", nút Start ẩn, 0/1 lượt, không điều hướng. |
| W1-12 | KAN-267 | PASS | EN/VI: xóa cookie rồi sửa tiêu đề, PATCH 403, trang giữ trình soạn, báo "Not saved" kèm hướng dẫn sao chép nội dung trước khi tải lại/đăng nhập. |
| W2-01 | KAN-268 | PASS | EN/VI: danh sách và trang chi tiết bài nộp của bài đang nhận bài hiện cảnh báo đúng ngôn ngữ. Chưa mở màn chấm (grading workspace) vì cần bài đã đóng. |
| W2-02 | KAN-269 | PASS | EN: nộp bài trống hiện "You haven't entered an answer. If you confirm, this submission will be blank."; xác nhận vẫn nộp được (Submitted). |
| W2-03 | KAN-270 | PASS | UI EN/VI: chèn PNG 0 byte báo tệp rỗng, không POST, ảnh không chèn; PNG hợp lệ chèn được. API: 400 FILE_EMPTY. |
| W2-04 | KAN-271 | PASS | Sinh viên 4 mở lịch sử với `attempt` của sinh viên 2: "Not found or you do not have permission."; bỏ tham số thì mở lịch sử của chính mình. |
| W2-05 | KAN-272 | PASS | Panel đề xuất ghi "Run 1/Run 2 · Personal API", khớp Usage history. Chưa kiểm nhãn "không gửi yêu cầu AI" cho đề xuất 0 điểm của bài trống. |
| W2-06 | KAN-273 | PASS | Mở lượt của người khác: chỉ hiện "Not found or you do not have permission.", không còn Loading, sidebar có liên kết All assignments. |
| W2-07 | KAN-274 | PASS | Theo thiết kế: sau tải lại kết quả (Strengths, To improve) vẫn hiện, không có nút yêu cầu lại. |
| W2-08 | KAN-275 | PASS | PNG 55 MiB: "The file exceeds 5 MB" / "Tệp vượt 5 MB", không POST. |
| W2-09 | KAN-276 | PASS | Tab cũ giữ `B15` sau tải lại, hiện "A newer version was saved in another tab…" và nút "Discard local edits and load latest", không có PUT ghi đè. |
| W5-04 | KAN-290 | PASS | PUT answers với 2 lựa chọn cho câu chọn một: 400 ANSWER_INVALID; câu chọn nhiều vẫn lưu và chấm đủ điểm. |
| W5-05 | KAN-291 | PASS | penalty:decide trên lớp ARCHIVED: 409 CLASS_ARCHIVED (lớp đã mở lại sau thử). Dùng lớp QA-W5-C1 của W5, quiz mới `QA-R1- W5 quiz b`. |
| R1-01 | (mới) | PASS | Sau khi sửa: EN "No API key is saved for this provider", VI "Chưa lưu khóa API cho nhà cung cấp này". |
| W4 q=%00 | — | PASS | `GET /admin/accounts?q=%00` (admin) và `/manager/classes?q=%00` (manager): 400 INVALID_REQUEST. |
| W4 tên tệp NUL | — | PASS | `POST /files` với tên tệp chứa NUL: 400 INVALID_REQUEST, không 500. |

W1-06 được chạy lại sau khi backend khởi động lại: PDF hợp lệ tạo học liệu 201, PDF rỗng vẫn bị chặn ở UI (EN/VI).

## FAIL

Không có.

## Lỗi mới

R1-01 (chữ tiếng Việt trong nguồn AI EN) đã được sửa và retest PASS. Ghi nhận nhỏ, không đánh số: `/my-assignments/<id>/history` thiếu `classId` báo "The assignment's class is missing." và sidebar còn "Loading…" (URL này không sinh ra từ UI).

Dữ liệu tạo: các bài/học liệu/câu hỏi tiền tố `QA-R1-`.

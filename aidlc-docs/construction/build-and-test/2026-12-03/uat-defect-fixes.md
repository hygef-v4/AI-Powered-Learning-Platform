# Sửa lỗi sau UAT dry run (2026-12-03)

## Defect trên Jira

| Defect | Nguyên nhân | Cách sửa |
|---|---|---|
| KAN-306 | Bài lớn hơn 64 KB không gửi được lúc đóng tab; tự lưu chỉ chạy mỗi 5 phút; kích thước tính theo ký tự thay vì byte | `AssignmentWorkspacePage` lưu bài lớn mỗi 10 giây và hỏi lại trước khi đóng tab; `fitsKeepalive` đo byte UTF-8, dùng chung với `GroupSectionEditorPage` |
| KAN-307 | Thẻ Làm bài không có nội dung khi hết nhận bài | `StudentAssignmentDetailPage` báo hết nhận bài khi `startBlockedReason` là `SUBMISSION_CLOSED` |
| KAN-308 | `formatTaskError` đổi `AI_TOO_MANY_TASKS` thành câu chung | Thêm câu riêng cho mã này; `BatchActionDialog` dịch câu đó và báo rõ bài nào chưa gửi |
| KAN-309 | `ModuleNav` coi mọi trường hợp không có dữ liệu là đang tải | Không hiện "Đang tải" khi yêu cầu đã lỗi |
| KAN-310 | Giao diện không có câu cho `QUESTION_DUPLICATE` | Thêm câu tiếng Anh và tiếng Việt |
| KAN-311 | Bỏ đề xuất không tải lại danh sách; bấm Xem cùng đề xuất không nạp lại | `AiDraftDialog.onDiscarded` tải lại danh sách; mỗi lần bấm Xem nạp lại đề xuất |
| KAN-312 | `findStudents` chỉ tìm tài khoản `ACTIVE` | Tìm cả `ACTIVE` và `PENDING`; `findForLookup` nhận tập trạng thái |

## Điểm nhỏ ghi trong UAT

| Case | Cách sửa |
|---|---|
| SC-13 | Bỏ tích Hẹn giờ mở thì xóa báo lỗi cũ |
| SC-19 | Kết quả của sinh viên (thẻ Kết quả, lịch sử nộp bài, bài nhóm) có dòng Điểm cộng/trừ; điểm mục nhập sai không còn được cộng vào tổng điểm tạm tính, thẻ hiện "—" và báo cần sửa |
| SC-22 | Còn sinh viên chưa có nhóm thì chỉ hỏi xác nhận, không báo thêm "The data has just changed" |
| SC-25 | Điểm thành viên ngoài khoảng cho phép thì báo rõ khoảng; khung chấm điểm nhóm ở màn hình dưới 1280 px nằm bên phải, không bị sidebar che |
| SC-27 | "Add 1 student" đúng số ít; cột kết quả rộng hơn |
| SC-28 | Lịch sử dùng AI ghi "Draft or edit assignment" |

Không sửa: tiêu đề tiếng Việt trong tệp bảng điểm (SC-20), tên "Content" trên trang kết quả của sinh viên đã rời nhóm (SC-25), mã `[AI_...]` trước câu lỗi (SC-11), câu hỏi không có chữ vẫn phát hành được (SC-13). Các điểm này là lựa chọn thiết kế hoặc cần nhóm quyết định.

## Kết quả kiểm tra

| Bộ test | Kết quả |
|---|---|
| Frontend | 1.421 test, 1.418 đạt ở lần chạy đầu; 3 test lỗi khi chạy song song với backend (2 test quá giờ, 1 test về focus), chạy lại riêng đều đạt |
| Backend | 2.775 test, 5 lỗi do hết thời gian chờ Redis, cơ sở dữ liệu khi chạy song song với frontend; chạy lại 3 lớp test đó (55 test) đều đạt |
| Kiểm kiểu và lint frontend | Đạt |
| SC-19 (frontend) | 70 tệp, 595 test của assignmentwork, grading, groupdocs, shared và i18n đạt; kiểm kiểu và lint các phần đã sửa đạt |

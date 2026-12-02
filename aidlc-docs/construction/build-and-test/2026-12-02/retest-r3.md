# Kiểm thử lại R3

Nhánh `fix/remaining-security-findings`, worktree `fix-remaining`, HEAD `9edd9e6f` cùng các bản sửa đang có trong worktree. Kiểm thử bằng Orca Browser trên frontend `127.0.0.1:3000` và API localhost `8080`. Backend trả `200` tại `/health` trước khi chạy ca kiểm thử. UI dùng tiếng Anh. Orca mở tab từ workspace chính vì runtime không liệt kê worktree `fix-remaining`. Cả hai dev server chạy mã từ `fix-remaining`.

Frontend chạy bằng Webpack vì Turbopack không phân giải được Next.js qua junction `node_modules`. Junction cung cấp Next.js `16.4.3`, còn `package.json` khai báo `16.4.6`.

| Ca | Jira | Kết quả | Bằng chứng/ghi chú |
| --- | --- | --- | --- |
| Lịch sử bài nộp thiếu `classId` | KAN-301 | PASS | Sinh viên mở lịch sử của bài có thật. Trang hiển thị “The assignment's class is missing.”, sidebar có “All assignments” trỏ tới `/my-assignments` và không có “Loading…”. [Ảnh](../../../../.tmp/QA-R3/301-missing-class.png) |
| Lịch sử mở từ chi tiết bài | KAN-301 | PASS | Nhấp “View submission history” từ chi tiết bài. URL chứa `classId`. Sidebar có mục lục “Assignment parts” và liên kết “Assignment” trỏ lại đúng trang chi tiết. Bài được chọn chưa có câu hỏi hoặc lượt nộp. [Ảnh](../../../../.tmp/QA-R3/301-with-class.png) |
| PDF hỏng trong học liệu | KAN-296 | PASS | Chọn PDF chỉ chứa `%PDF-1.7 garbage`. API trả `400 FILE_CORRUPT`. UI hiển thị “The file is damaged or unreadable. Check the file and try again.” [Ảnh](../../../../.tmp/QA-R3/296-damaged-pdf.png) |
| Tệp chữ đặt đuôi `.docx` — đúng thiết kế (415, BR-U03-03) | KAN-296 | PASS | Hệ thống nhận dạng loại tệp theo nội dung. API trả `415 FILE_TYPE_NOT_ALLOWED`, UI hiển thị “This file type is not allowed.” [Ảnh](../../../../.tmp/QA-R3/296-damaged-docx.png) |
| DOCX cắt còn 10 byte đầu | KAN-296 | PASS | `QA-R3-cut.docx` giữ chữ ký ZIP `50 4B 03 04`. Tải qua **Learning materials → Create learning material → File** trả `400 FILE_CORRUPT`. UI hiển thị “The file is damaged or unreadable. Check the file and try again.” [Ảnh](../../../../.tmp/QA-R3/296-docx-short.png) · [Phản hồi API](../../../../.tmp/QA-R3/296-docx-ui-api.json) |
| DOCX cắt còn một nửa | KAN-296 | PASS | `QA-R3-cut.docx` giữ 20.814 trên 41.628 byte đầu, bắt đầu bằng cùng chữ ký ZIP. Tải qua cùng form trả `400 FILE_CORRUPT` và hiện cùng thông báo tệp hỏng. [Ảnh](../../../../.tmp/QA-R3/296-docx-half.png) · [Phản hồi API](../../../../.tmp/QA-R3/296-docx-ui-api.json) |
| PNG cắt cụt trong bài làm | KAN-296 | PASS | Chọn PNG chỉ còn 27 byte đầu trong trình soạn bài làm. Yêu cầu `DOCUMENT_IMAGE` trả `400`. UI hiển thị thông báo tệp hỏng ngay tại khối ảnh. [Ảnh](../../../../.tmp/QA-R3/296-damaged-png.png) |
| PDF, DOCX và PNG hợp lệ | KAN-296 | PASS | Yêu cầu `MATERIAL` trả `201` với PDF mẫu và `samples/de-mau-nhieu-thanh-phan.docx`. Bản DOCX gốc vẫn trả `201` khi kiểm lại cùng hai bản cắt. Yêu cầu `DOCUMENT_IMAGE` trả `201`, ảnh hiển thị với chiều rộng tự nhiên 12 px. [PDF](../../../../.tmp/QA-R3/296-valid-pdf.png) · [DOCX](../../../../.tmp/QA-R3/296-docx-valid.png) · [Phản hồi API DOCX](../../../../.tmp/QA-R3/296-docx-ui-api.json) · [PNG](../../../../.tmp/QA-R3/296-valid-png.png) |
| Kiểm tra quyền và dữ liệu qua API | KAN-298 | PASS | Sinh viên và giảng viên POST tạo lớp với `{}` đều nhận `403 ROLE_DENIED`. Quản lý gửi cùng body nhận `400 INVALID_REQUEST`. Sinh viên và giảng viên PUT đổi vai trò với `{}` đều nhận `403 ROLE_DENIED`. Admin gửi `{}` hoặc vai trò sai đều nhận `400 INVALID_REQUEST`. Sinh viên gửi body hợp lệ vẫn nhận `403 ACCOUNT_ADMIN_FORBIDDEN`. [Status và mã lỗi](../../../../.tmp/QA-R3/298-api.txt) |
| Quản lý mở form tạo lớp và bỏ trống trường bắt buộc | KAN-298 | PASS | UI hiển thị “Enter the class code.” và “Choose a start date” tại hai trường. [Ảnh](../../../../.tmp/QA-R3/298-manager-required.png) |
| Admin đổi vai trò | KAN-298 | PASS | Đổi tài khoản thử từ Lecturer sang Subject manager. PUT trả `200`, UI hiển thị “Role changed” và vai trò mới. [Ảnh](../../../../.tmp/QA-R3/298-admin-role.png) |
| Tạo bài tập có dấu ngoặc và thẻ trong tiêu đề | KAN-297 | PASS | UI tạo bản nháp với tiêu đề `QA-R3 List<T> và <b>đậm</b>`. POST trả `201`. Tiêu đề hiển thị đúng nguyên văn và DOM của tiêu đề không có phần tử `b`. [Ảnh](../../../../.tmp/QA-R3/297-literal-title.png) |
| Đổi tên bài tập qua API với CRLF | KAN-297 | PASS | PATCH tiêu đề chứa CRLF sau `QA-R3 Bài` trả `200`. GET lại bản nháp trả tiêu đề một dòng `QA-R3 Bài Bcc: x@y.test`. [Phản hồi GET](../../../../.tmp/QA-R3/297-api.json) |
| Upload sai đuôi, vượt dung lượng và rỗng | KAN-296 | PASS | UI từ chối `.txt` với danh sách đuôi hỗ trợ, PDF 51 MiB với “The file exceeds 50 MB”, PDF 0 byte với “The file is empty. Choose a file with content.” [Sai đuôi](../../../../.tmp/QA-R3/296-wrong-txt.png) · [Quá lớn](../../../../.tmp/QA-R3/296-oversize-pdf.png) · [Tệp rỗng](../../../../.tmp/QA-R3/296-empty-pdf.png) |

## Dọn dẹp

- Bài tập nháp QA-R3 đã xóa qua API. DELETE trả `204` và GET sau đó trả `404`.
- Hai khối ảnh thử đã được gỡ khỏi bài làm. GET xác nhận lượt làm vẫn `IN_PROGRESS`, không còn khối ảnh và không còn tên tệp QA-R3 trong nội dung.
- Tài khoản QA-R3 đã được vô hiệu hóa. Các tệp học liệu hợp lệ chỉ được upload trong form rồi đóng form. Việc thu hồi tệp upload tạm phụ thuộc vào tác vụ dọn tệp của backend. [Ảnh tài khoản đã vô hiệu hóa](../../../../.tmp/QA-R3/298-account-disabled.png)
- Đã đóng tab Orca và dừng hai dev server. Cổng `3000` và `8080` đều không còn listener. Giữ nguyên các container Docker.
- Ca Mailpit tùy chọn chưa chạy. Không sửa mã nguồn, commit hoặc push.

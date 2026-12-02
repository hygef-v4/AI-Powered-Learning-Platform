# Xử lý phát hiện W4 (API, bảo mật, fuzzing) và lỗi mới khi test lại

Người sửa: Khuat Quang Hung. Nguyên tắc: sửa lỗi thật, không đổi hành vi đã duyệt.

| Mã | Quyết định | Nguyên nhân và thay đổi | Kiểm thử |
| --- | --- | --- | --- |
| W4-01 | Đúng thiết kế | BR-U01-40, BR-U01-41 yêu cầu mọi lần đăng nhập thất bại, kể cả khi bị giới hạn hay khóa, nhận cùng một thông báo trung tính. Trả 429 sẽ đổi hợp đồng API và lộ trạng thái giới hạn. Rủi ro nhiều người dùng chung IP sau NAT được ghi làm đề xuất cấu hình (`U01_RL_LOGIN_PER_IP`) khi triển khai. | Không đổi mã. |
| W4-02 | Đã sửa | PostgreSQL không nhận ký tự NUL; `q=%00` tới câu `ilike` gây `DataIntegrityViolation` (500) hoặc bị module lớp học gói thành 503. Thêm `shared/error/NulQueryFilter` chặn `%00` trong query, trả 400 `INVALID_REQUEST` dạng ProblemDetail trước khi tới controller. | `NulQueryFilterTest`; gọi thật `GET /api/v1/admin/accounts?q=%00` trả 400. |
| W4-03 | Đã sửa | Tomcat không đọc được multipart có tên tệp chứa NUL, `MultipartException` chưa có handler nên trả 500 JSON mặc định của Spring. `GlobalExceptionHandler` thêm handler trả 400 `INVALID_REQUEST`; `MaxUploadSizeExceededException` (lớp con) vẫn trả 413 `FILE_TOO_LARGE`. | Ca mới trong `GlobalExceptionHandlerTest`. |
| W4-04 | Đúng thiết kế, đề xuất nâng cấp | BR-U03-03: loại tệp xác định bằng magic bytes, không yêu cầu phân tích sâu nội dung. Kiểm tra cấu trúc PDF/DOCX/PNG là nâng cấp, không làm trong đợt sửa lỗi này. | Không đổi mã. |
| W4-05 | Chấp nhận rủi ro, đề xuất | Tiêu đề bài tập là văn bản thuần, React luôn escape khi hiển thị, CSP có nonce; chưa có nơi thực thi. Từ chối ký tự `<` sẽ chặn tiêu đề hợp lệ như `List<T>`. Đề xuất rà các nơi tiêu thụ ngoài UI (DOCX, email, MCP). | Không đổi mã. |
| W4-06 | Chấp nhận rủi ro, đề xuất | Spring kiểm tra body (`@Valid`) trước khi vào method nơi kiểm quyền; body hợp lệ vẫn bị 403, không có leo quyền. Đổi thứ tự cho ~100 endpoint là thay đổi rộng ngoài phạm vi. | Không đổi mã. |
| R1-01 | Đã sửa | Popup Chọn nguồn AI hiện nguyên văn lý do tiếng Việt từ backend. Thêm `describeSourceReason` trong `shared/ai/format.ts` dịch 5 lý do đã biết theo ngôn ngữ giao diện, lý do lạ dùng câu chung; dùng ở `AiSourcePicker` và trang cài đặt nguồn AI. API không đổi. | `tests/shared/ai/sourceReason.test.ts`; test AI 57/57. |
| R2-01 | Đã sửa | Chip trạng thái mục của tài liệu nhóm ghi cứng `Xong`. `SECTION_STATUS.DONE` dùng khóa `groupdocs.model.status.done` (EN `Done`, VI `Xong`). | Test groupdocs và i18n 51/51; R2 test lại PASS. |

Cập nhật sau PR #178: W4-04, W4-05, W4-06 đã sửa trên nhánh `fix/remaining-security-findings`, xem [fix-remaining](fix-remaining.md) và [retest-r3](retest-r3.md).

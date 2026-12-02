# Kế hoạch kiểm thử blackbox trên UI localhost (2026-12-02)

Mục tiêu: chạy toàn bộ use case qua giao diện thật, ưu tiên luồng thay thế (alt) và luồng lỗi (error), để tìm lỗi còn sót. Không sửa code; chỉ ghi nhận lỗi.

## Môi trường

- Frontend `http://localhost:3000` (Next dev), backend `http://localhost:8080` (`/health`), Mailpit `http://localhost:8025` nếu cần OTP.
- Tài khoản local (mật khẩu chung của môi trường local, không ghi vào repo): `admin@school.test`, `u05.manager@school.test`, `u05.teacher@school.test`, `u05.student@school.test`, `u05.student2..5@school.test`.
- Ba worker Codex (gpt-6.2-sol, effort medium) dùng chung một stack. Mọi dữ liệu tạo ra mang tiền tố `QA-W1-`, `QA-W2-`, `QA-W3-` để không giẫm nhau.

## Phân công

| Worker | Phạm vi | Báo cáo |
| --- | --- | --- |
| W1 | Ra đề: tạo/sửa/sao chép bài tập (cá nhân, nhóm, luyện tập), rubric, tạo bằng AI, import đề/ảnh, quiz, học liệu, lịch mở/đóng, quyền chủ nhiệm môn | `w1-authoring.md` |
| W2 | Làm bài và chấm điểm: nộp bài, nộp muộn/nộp lại, tệp đính kèm, quiz attempt, quiz practice, bài luyện tập, chấm AI và chấm tay, công bố điểm, xem điểm | `w2-submission-grading.md` |
| W3 | Bài nhóm, lớp, ghi danh, phân quyền, giao diện chung: chia nhóm/tự chọn nhóm, tài liệu nhóm, nộp bài nhóm, đóng góp; lớp/kỳ, thông báo, hồ sơ, admin, i18n, responsive, trang lỗi | `w3-group-access-ui.md` |
| W4 | API, bảo mật, fuzzing: IDOR, leo quyền, CSRF/JWT, XSS/injection, upload tệp, fuzz body, `/mcp`, rate limit (Antigravity gemini-4-neon-medium) | `w4-api-security-fuzz.md` |
| W5 | White-box, logic nghiệp vụ, đồng thời: đọc code so với BR, tính điểm, hạn nộp, máy trạng thái, race condition tái hiện bằng request song song (Antigravity gemini-4-neon-medium) | `w5-whitebox-logic-concurrency.md` |

## Loại ca bắt buộc với mỗi chức năng

1. Luồng chính chạy được (chỉ để có dữ liệu cho ca lỗi).
2. Dữ liệu sai: trống, quá dài, ký tự đặc biệt/Unicode/emoji, số âm, 0, số thập phân, ngày quá khứ, ngày đóng trước ngày mở, tệp sai định dạng/quá lớn/rỗng.
3. Trạng thái sai: thao tác sau hạn, trước giờ mở, trên bài đã đóng/đã lưu trữ/đã xóa, nộp hai lần, chấm khi chưa nộp, sửa đề đã có bài nộp.
4. Phân quyền: vai trò khác vào URL trực tiếp, sinh viên ngoài lớp, giảng viên lớp khác, đổi id trên URL.
5. Đồng thời: hai tab cùng sửa, bấm gửi nhiều lần, tải lại giữa chừng, nút Back sau khi gửi, phiên hết hạn.
6. Giao diện: thông báo lỗi có rõ và đúng ngôn ngữ không, trạng thái loading/rỗng, tràn chữ, mobile 375px, chuyển EN/VI.

## Định dạng mỗi lỗi

```text
### [W?-NN] <tiêu đề ngắn>
- Mức độ: Critical | High | Medium | Low
- Vai trò / URL:
- Bước tái hiện: 1. ... 2. ...
- Kết quả mong đợi:
- Kết quả thực tế: (kèm thông báo lỗi, mã HTTP từ DevTools/network nếu thấy)
- Bằng chứng: đường dẫn ảnh chụp trong thư mục evidence/
```

Cuối báo cáo: bảng các ca đã chạy (PASS/FAIL/BLOCKED) và phần chưa kiểm được kèm lý do.

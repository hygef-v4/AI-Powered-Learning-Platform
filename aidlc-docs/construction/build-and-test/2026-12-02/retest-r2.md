# Retest R2 (QA-R2-): W3-01..W3-10, W5-01, W5-02, W5-06, xác nhận W5-03

Ngày kiểm thử 02/12/2026, stack localhost chạy bản đã sửa (UI :3000, backend :8080). Dữ liệu tự tạo có tiền tố `QA-R2-` (lớp `QA-R2-C1`, môn SWR392, học kỳ FA26-BL5; sinh viên 2–5 ghi danh, `u05.student` đang ở lớp khác cùng môn nên không dùng). Kịch bản chạy ngoài mã nguồn, trong `.tmp/QA-R2-/`. Mỗi vai trò dùng một browser context riêng, không đăng xuất tài khoản chung. Bằng chứng ở `evidence/QA-R2-/`.

| Bug | Jira | Verdict | Ghi chú |
| --- | --- | --- | --- |
| W3-01 | KAN-277 | PASS | Xem trước gắn `---`, 🧪, `not an id!`, `x@y`, `123` là sai định dạng; email trùng khác hoa/thường báo `Duplicate in the list`; nút `Add 2 students` khớp 2 dòng Valid. |
| W3-02 | KAN-278 | PASS | Sinh viên ngoài lớp và UUID không tồn tại đều hiện `Class not found or you do not have access.` kèm `Back to my classes`, bấm về `/classes`. |
| W3-03 | KAN-279 | PASS | Mã không tồn tại và tài liệu nhóm khác: API 404, trang chỉ còn `Group document not found.`, không còn `Loading…`, có `Back to classes`. |
| W3-04 | KAN-280 | PASS | EN: `Previous page`, `Page 1..4`, `Next page`. |
| W3-05 | KAN-281 | PASS | Hai lần nhập Excel liên tiếp, bảng tiến độ đổi tên nhóm ngay, không tải lại. |
| W3-06 | KAN-282 | PASS | Xem chi tiết bên dưới. |
| W3-07 | KAN-283 | PASS | Trình sửa EN: `Complete section` và `Complete all`. |
| W3-08 | KAN-284 | PASS | Sinh viên bị gỡ khỏi nhóm sau công bố (vẫn ghi danh) thấy `Submitted`, mã biên nhận, điểm 9/10 và nhận xét; không có nút `Open group document`; URL tài liệu nhóm trả `Group document not found.` (API 404). Thành viên còn lại vẫn mở được tài liệu (200). |
| W3-09 | KAN-285 | PASS | EN: banner Grading hiện `This assignment is still accepting submissions…`, nút `Previous` / `Next` ở Member scores, không còn chuỗi tiếng Việt (`Sau`, `nhận bài`). |
| W3-10 | KAN-286 | PASS | Lớp OPEN có mục `Class announcements`; lớp ARCHIVED (lớp QA-R2-C4 tự tạo có thông báo) không còn mục này, `All announcements` vẫn còn. Vào thẳng URL vẫn 404 theo BR-U14-06. |
| W5-01 | KAN-287 | PASS | 6 vòng × 6 request song song (hai sinh viên, ba biến thể hoa/thường/khoảng trắng): mỗi vòng đúng 1 × 201 và 5 × `GROUP_NAME_DUPLICATE`, chỉ 1 đề xuất hoạt động. Đổi tên song song vào cùng tên: 200 và 409. |
| W5-02 | KAN-288 | PASS | Lớp mới `QA-R2-C5` có 3 sinh viên chưa vào nhóm (s3 đề xuất, s4 và s5 được mời). Hạ tối đa xuống 2: s4 nhận lời được (2/2), s5 bị `409 PROPOSAL_FULL`. Ca 3 thành viên rồi hạ tối đa xuống 2: gửi duyệt bị `409 PROPOSAL_FULL`; nâng tối đa lên 3 thì gửi duyệt thành công. |
| W5-03 | KAN-289 | PASS (by design) | Không đổi: bài cá nhân vẫn trả `submitIssues` (`SUBMISSION_EMPTY`) ở lúc bắt đầu, nộp tay rỗng qua API vẫn 200. |
| W5-06 | KAN-292 | PASS | Chuyển s3 ra, s4 vào sau khi nhóm nộp tay, rồi đóng: bản chấm thành viên là `[s2, s4]`; sau công bố s2 và s4 nhận 8, s3 không có điểm. Ca thêm s3 vào nhóm trước khi đóng: cả ba thành viên nhận 7. Đổi nhóm sau công bố không đổi điểm đã công bố (7/7/7). |

## Chi tiết

### W3-06 (PASS)
Lớp QA-R2-C1, nhóm có tài liệu hai phần, kiểm tra trên giao diện English.
- Chưa phần nào xong: hộp `Submit group document?` cảnh báo `Complete a section with your work before submitting.`, nút `Submit anyway` bị vô hiệu (`w3-06-A-empty-dialog.png`).
- Một phần xong, phần kia chưa bắt đầu: cảnh báo `Unfinished sections will be left out of the submission.`, `Submit anyway` bật; nộp thành công, toast `Group document submitted`, trạng thái `Submitted` (`w3-06-D-partial-dialog.png`, `w3-06-D-after-submit.png`).
- Phần xong nhưng sơ đồ bắt buộc trống: nộp bị chặn, hiện đúng lý do `A diagram in the submission is empty.` và đánh dấu phần cần xem lại (`w3-06-E-empty-diagram-after-submit.png`). API trả cảnh báo `Mục chưa Xong không vào bản nộp: Part 2` khi nộp một phần.

### W5-02 (trước đó BLOCKED, nay PASS, xem phần cuối)
- Đã làm: mở đợt chia nhóm min 2, tối đa 3; `QA-R2-CapA` do s3 tạo, mời s4; nhận lời ở max 3 thành công (2/3); gửi duyệt ở 2/2 thành công. Biên (bằng đúng tối đa) vẫn được phép, không bị chặn nhầm (`w5-02-partial.log`).
- Không làm được: ca lỗi (người thứ hai nhận lời sau khi hạ tối đa, gửi duyệt khi đang vượt tối đa) cần 3 thành viên với min 2 nên cần 3 sinh viên chưa vào nhóm. Các nỗ lực: lớp thứ hai cùng môn/khác môn trả `IN_OTHER_CLASS`; xóa nhóm trả `GROUP_IN_USE`; tài khoản `qa-r2-s6@school.test` (admin tạo, PENDING) cần OTP qua Mailpit nhưng cổng 8025/1025 không có tiến trình lắng nghe.
- Việc còn lại: bật lại Mailpit (hoặc cấp thêm một sinh viên chưa ở lớp nào) rồi chạy lại hai ca trong fix-w3.md.

### Lưu ý khi tái hiện W5-01/W5-06
Gỡ ghi danh một sinh viên không gỡ họ khỏi `QA-R2-G2`, và khôi phục ghi danh trả lại nguyên nhóm; điều này không ảnh hưởng kết quả.

## Lỗi mới

### [R2-01] (ĐÃ SỬA, retest PASS) Chip trạng thái phần ở trang tài liệu nhóm vẫn hiện `Xong` khi giao diện English
- **Mức độ**: Low
- **Vai trò / URL**: `STUDENT` — `/group-docs/{documentId}` (ngôn ngữ English)
- **Vị trí mã nguồn**: chưa xác định; fix W3-07 chỉ đổi nút ở `GroupSectionEditorPage.tsx`, chip trạng thái ở trang tài liệu nhóm còn chuỗi tiếng Việt.
- **Bước tái hiện**:
  1. Đăng nhập `u05.student2@school.test`, chọn English.
  2. Mở tài liệu nhóm có phần đã đánh dấu xong, ví dụ bài `QA-R2-W308D` hoặc `QA-R2-W306E`.
  3. Xem chip cạnh tiêu đề `I. Part 1`.
- **Kết quả mong đợi**: chip hiện `Done` (cùng `Not started`, `History` đã là tiếng Anh).
- **Kết quả thực tế**: chip hiện `Xong`.
- **Bằng chứng**: `evidence/QA-R2-/r2-01-doc-page-xong.png`, `w3-06-E-empty-diagram-after-submit.png`.

## Dữ liệu tự tạo (QA-R2-)
Lớp `QA-R2-C1` (OPEN), `QA-R2-C2` và `QA-R2-C3` (ARCHIVED, rỗng), `QA-R2-C4` (ARCHIVED, 1 thông báo), các bài nhóm `QA-R2-W306*`, `W308D`, `W506*`, `W503`, và tài khoản `qa-r2-s6@school.test` (PENDING, chưa kích hoạt được).

## Tổng kết
Tổng 14 mục (W3-01..W3-10, W5-01, W5-02, W5-03, W5-06): PASS 13 (gồm W5-03 by design), FAIL 0, BLOCKED 0. Lỗi mới: R2-01 (Low, đã sửa và retest PASS).

## Cập nhật lần 2 (sau khi sửa R2-01)
- **R2-01: PASS.** Trang tài liệu nhóm của `u05.student2` (cookie `locale`): English hiện chip `Done`, Tiếng Việt hiện `Xong`, không còn `Xong` ở bản English (`evidence/QA-R2-/r2-01-retest-en-US.png`, `r2-01-retest-vi-VN.png`).
- **W5-02: vẫn BLOCKED.** Mailpit (:8025, :1025) đã lắng nghe nhưng sau `POST /auth/activation/request` (202) không có thư nào tới trong hơn 2 phút, nên chưa kích hoạt được `qa-r2-s6@school.test`. Đã hỏi điều phối viên về worker gửi OTP / cấu hình SMTP. Lưu ý: tôi có gửi một yêu cầu đặt lại mật khẩu cho `u05.student5` trong lúc thử; không hoàn tất nên mật khẩu không đổi.
- **W5-02, thử lần 3:** sau khi điều phối viên sửa cổng SMTP và khởi động lại backend, đã yêu cầu lại OTP kích hoạt cho `qa-r2-s6@school.test` (202, đã chờ hết thời gian chờ 60 giây giữa các lần). Hơn 5 phút sau Mailpit vẫn có 0 thư, nên chưa kích hoạt được tài khoản. W5-02 giữ trạng thái BLOCKED; cần kiểm tra worker gửi OTP (`OTP_DELIVERY`) hoặc cấu hình SMTP, sau đó chạy hai ca lỗi theo `fix-w3.md`.

## Cập nhật lần 3: W5-02 hoàn tất (PASS)
Không dùng tài khoản mới (bỏ `qa-r2-s6`, vẫn PENDING). Gỡ s3, s4, s5 khỏi `QA-R2-C1`, tạo lớp `QA-R2-C5` (môn SWR392) bằng u05.manager, ghi danh ba sinh viên (`ENROLLED`), u05.teacher bật tự chia nhóm.
- **Ca 1, nhận lời vượt tối đa:** min 2 / max 4, s3 tạo `QA-R2-CapA` và mời s4, s5; hạ max xuống 2; s4 nhận lời `200`; s5 nhận lời `409 PROPOSAL_FULL` ("Đề xuất đã đủ sĩ số tối đa"); đề xuất giữ 2 thành viên.
- **Ca 2, gửi duyệt vượt tối đa:** max 4, `QA-R2-CapB` có 3 thành viên (cả hai nhận lời `200`); hạ max xuống 2; gửi duyệt `409 PROPOSAL_FULL`; nâng max lên 3; gửi duyệt `200` (biên 3/3 vẫn được).
- Bằng chứng: `evidence/QA-R2-/w5-02-full.log`. Đã dọn đề xuất và tắt tự chia nhóm.

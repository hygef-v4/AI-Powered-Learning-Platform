# W3 — Nhóm, lớp, phân quyền và giao diện

Kiểm thử ngày 02/12/2026 bằng Chrome và Playwright qua UI thật. Sau khi điều phối viên khôi phục môi trường, UI và backend health đều trả HTTP 200. Mỗi vai trò dùng một browser context riêng. Các thao tác thay đổi dữ liệu lớp chạy trong `QA-W3-CLASS` (`FA26-BL5`). Lớp QA kết thúc ở trạng thái lưu trữ.

**10 lỗi xác nhận** · 0 Critical · 1 High · 3 Medium · 6 Low.

### [W3-01] Xem trước ghi danh báo dòng sai định dạng là hợp lệ
- Mức độ: Medium
- Vai trò / URL: Chủ nhiệm môn, `/manager/classes/d7a9b37a-192a-4675-a75f-7fc36af24a81?tab=students`.
- Bước tái hiện: 1. Mở Students → Add from a list. 2. Dán `---`, `🧪`, một email đang tồn tại và email đó viết hoa, mỗi giá trị một dòng. 3. Chọn Preview, rồi xác nhận.
- Kết quả mong đợi: Xem trước chỉ đếm và gắn nhãn hợp lệ cho các dòng đạt kiểm tra định dạng. Nút xác nhận phản ánh số dòng đủ điều kiện theo kết quả xem trước.
- Kết quả thực tế: `---` và `🧪` đều hiện `Valid`. Trong lô 8 dòng, nút báo `Add 7 students`, nhưng chỉ thêm 3. Kết quả cuối mới báo hai dòng sai định dạng, một tài khoản không tồn tại và một sinh viên đã ở lớp khác cùng môn. Dòng email trùng khác hoa/thường bị nhận diện đúng ngay ở bản xem trước.
- Bằng chứng: [Xem trước](evidence/QA-W3-/enroll-preview.png), [danh sách sau tải lại](evidence/QA-W3-/enroll-result.png).

### [W3-02] Lỗi mở lớp hướng người dùng tải lại dù lớp không truy cập được
- Mức độ: Low
- Vai trò / URL: Sinh viên, `/classes/4d18e255-1789-45d6-8fbb-351e2188f672` (`U05-A`).
- Bước tái hiện: 1. Đăng nhập `u05.student2@school.test`, xác nhận `U05-A` vắng trong My classes. 2. Mở trực tiếp URL lớp. 3. Đối chiếu với URL bài tập và thông báo cũng thuộc lớp này.
- Kết quả mong đợi: Trang báo không tìm thấy hoặc không có quyền, kèm đường quay về danh sách lớp.
- Kết quả thực tế: API lớp trả 404, nội dung lớp được chặn. Trang chỉ hiện `Could not complete the action. Please try again.` và `Reload page`. Trang bài tập và thông báo cùng lớp có giải thích rõ hơn.
- Bằng chứng: [Sinh viên ngoài lớp](evidence/QA-W3-/outside-class.png).

### [W3-03] Tài liệu nhóm báo đang tải sau khi đã nhận 404
- Mức độ: Low
- Vai trò / URL: Sinh viên, `/group-docs/00000000-0000-4000-8000-000000000321`.
- Bước tái hiện: 1. Đăng nhập sinh viên. 2. Mở URL với một mã tài liệu không tồn tại. 3. Chờ giao diện ổn định.
- Kết quả mong đợi: Trạng thái tải kết thúc khi nhận phản hồi 404 và giao diện chỉ còn thông báo lỗi cùng đường điều hướng.
- Kết quả thực tế: API trả 404, màn hình đồng thời hiện `Loading…` ở tiêu đề và `Group document not found.` trong nội dung. Cũng gặp khi sinh viên cùng lớp mở tài liệu thật của nhóm khác.
- Bằng chứng: [Mã không tồn tại](evidence/QA-W3-/missing-group-doc.png), [nhóm khác](evidence/QA-W3-/group-doc-other-group.png).

### [W3-04] Phân trang tài khoản giữ nhãn tiếng Việt khi dùng tiếng Anh
- Mức độ: Low
- Vai trò / URL: Quản trị viên, `/admin/accounts`.
- Bước tái hiện: 1. Chọn English trong menu tài khoản. 2. Vào Accounts. 3. Dùng cây trợ năng để đọc các nút phân trang.
- Kết quả mong đợi: Tên trợ năng của tất cả nút phân trang dùng ngôn ngữ đang chọn.
- Kết quả thực tế: `html lang=en` và nút lùi có tên `Previous page`, trong khi các nút số có tên `Trang 1`…`Trang 4` và nút tiến có tên `Trang sau`.
- Bằng chứng: [Phân trang](evidence/QA-W3-/admin-pagination-en.png), [cây trợ năng](evidence/QA-W3-/admin-pagination-en.txt).

### [W3-05] Bảng tiến độ giữ nhóm cũ sau khi nhập nhóm từ Excel
- Mức độ: Medium
- Vai trò / URL: Giảng viên, `/teaching/classes/d7a9b37a-192a-4675-a75f-7fc36af24a81?tab=students`.
- Bước tái hiện: 1. Mở lớp có nhóm một thành viên và bài tập nhóm. 2. Nhập Excel chuyển thành viên vào một nhóm mới. 3. Xác nhận lưu rồi so sánh bảng tiến độ và danh sách nhóm trên cùng trang.
- Kết quả mong đợi: Sau khi lưu, hai phần hiển thị cùng nhóm hiện tại.
- Kết quả thực tế: Danh sách nhóm và sinh viên hiển thị `QA-W3-Import2`, còn bảng tiến độ vẫn cho xem tài liệu dưới tên nhóm cũ `QA-W3-Import`. Sau khi tải lại thì bảng tiến độ mới cập nhật. Quan sát được qua hai lần nhập liên tiếp.
- Bằng chứng: [Sau khi lưu](evidence/QA-W3-/group-import-stale.png), [sau khi tải lại](evidence/QA-W3-/group-import-refreshed.png).

### [W3-06] Nút “Submit anyway” mời nộp bài nhóm mà hệ thống sẽ từ chối
- Mức độ: Medium
- Vai trò / URL: Trưởng nhóm, `/group-docs/32a4b26a-f800-42d8-9d0e-a811177ea087`.
- Bước tái hiện: 1. Mở bài nhóm có một phần đang làm. 2. Chọn Submit document. 3. Chọn Submit anyway.
- Kết quả mong đợi: Hộp thoại giải thích yêu cầu hoàn thành các phần và chỉ đưa ra hành động phù hợp với trạng thái hiện tại.
- Kết quả thực tế: Hộp thoại bật nút `Submit anyway`, nhưng khi bấm, yêu cầu nộp trả HTTP 400. Trang sau đó mới báo `Cannot submit yet because some sections are not done.`
- Bằng chứng: [Nút nộp khi phần chưa hoàn thành](evidence/QA-W3-/group-doc-empty-submit.png), [lỗi sau khi xác nhận](evidence/QA-W3-/group-doc-submitted.png).

### [W3-07] Nút hoàn thành từng phần vẫn hiện “Xong” ở giao diện tiếng Anh
- Mức độ: Low
- Vai trò / URL: Sinh viên, `/group-docs/32a4b26a-f800-42d8-9d0e-a811177ea087/edit`.
- Bước tái hiện: 1. Chọn English. 2. Mở tài liệu nhóm, nhận phần và vào trình sửa. 3. Xem nút hoàn thành phần bên cạnh Import DOCX.
- Kết quả mong đợi: Nút hoàn thành phần dùng tiếng Anh như `Complete all`.
- Kết quả thực tế: Giao diện tiếng Anh vẫn ghi `Xong` trên nút hoàn thành phần.
- Bằng chứng: [Trình sửa tài liệu nhóm](evidence/QA-W3-/group-doc-editor-en.png).

### [W3-08] Sinh viên mất quyền xem điểm đã công bố khi bị gỡ khỏi nhóm
- Mức độ: High
- Vai trò / URL: Giảng viên và sinh viên, bài `QA-W3-Group Submission` tại `/my-assignments/f19836da-cf20-42a2-a3a6-e279df457311?classId=d7a9b37a-192a-4675-a75f-7fc36af24a81`.
- Bước tái hiện: 1. Cho hai thành viên làm và nộp một bài nhóm. 2. Chấm nhóm 8/10, chỉnh riêng sinh viên 3 thành 9/10 rồi công bố. 3. Xác minh sinh viên 3 thấy 9/10. 4. Chỉ gỡ sinh viên 3 khỏi nhóm, giữ ghi danh trong lớp. 5. Tải lại trang bài tập bằng tài khoản sinh viên 3.
- Kết quả mong đợi: Sinh viên bị gỡ mất quyền truy cập tài liệu nhóm. Biên nhận và điểm cá nhân đã công bố của lần nộp trước vẫn xem được.
- Kết quả thực tế: URL tài liệu trả 404 như mong đợi. Trang bài tập đổi từ `Submitted` sang `Expired`, báo `You do not have a group for this assignment yet.` và ẩn biên nhận, điểm 9/10, mức đóng góp cùng lời nhận xét. Sau khi gỡ thành viên, giảng viên vẫn thấy 9/10 và mức đóng góp ở bản chấm Published.
- Bằng chứng: [Sinh viên trước khi gỡ](evidence/QA-W3-/score-student3.png), [sinh viên sau khi gỡ](evidence/QA-W3-/group-removed-assignment.png), [bản chấm vẫn lưu cho giảng viên](evidence/QA-W3-/score-teacher-after-removal.png).

### [W3-09] Trang chấm bài nhóm trộn tiếng Việt vào giao diện tiếng Anh
- Mức độ: Low
- Vai trò / URL: Giảng viên, `/teaching/classes/d7a9b37a-192a-4675-a75f-7fc36af24a81?tab=gradebook` và chi tiết `/teaching/evaluations/9d85e3a5-2cfb-431d-9ae7-1107e1313cc4`.
- Bước tái hiện: 1. Chọn English. 2. Mở trang chấm bài khi bài còn nhận bài nộp. 3. Sau khi đóng, vào chi tiết bài và mở Member scores.
- Kết quả mong đợi: Cảnh báo trạng thái và nút chuyển thành viên dùng tiếng Anh.
- Kết quả thực tế: Banner ở cả bảng điểm và chi tiết hiện `Bài còn nhận bài nộp. Chỉ được chấm và công bố điểm sau khi đóng nhận bài.` Nút thành viên tiếp theo hiện `Sau` bên cạnh `Previous`.
- Bằng chứng: [Cảnh báo khi mở nhận bài](evidence/QA-W3-/grading-open-en.png), [điều hướng thành viên](evidence/QA-W3-/grade-members.png).

### [W3-10] Menu lớp lưu trữ vẫn dẫn giảng viên tới trang thông báo trả 404
- Mức độ: Low
- Vai trò / URL: Giảng viên chính, `/teaching/classes/d7a9b37a-192a-4675-a75f-7fc36af24a81/announcements`.
- Bước tái hiện: 1. Tạo một thông báo lúc lớp đang mở. 2. Dùng tài khoản chủ nhiệm lưu trữ lớp. 3. Dùng tài khoản giảng viên mở lớp lưu trữ và chọn Class announcements trong menu lớp.
- Kết quả mong đợi: Menu phản ánh chính sách lớp đã lưu trữ. Khi mục thông báo không khả dụng, menu ẩn mục này hoặc giải thích rõ lý do.
- Kết quả thực tế: Mục Class announcements vẫn bấm được. Trang gọi API trả 404 rồi hiện `Not found or you do not have access.` cùng nút Reload page, dù giảng viên vẫn được phân công lớp.
- Bằng chứng: [Menu và lỗi trên lớp đã lưu trữ](evidence/QA-W3-/archived-teacher-announcements.png).

## Kết quả đã ghi nhận

- Bấm đúp tạo lớp chỉ thấy một lớp QA. Ngày `01/12/2026` cho học kỳ `FA26-BL5`. Ghi danh thêm đúng ba tài khoản và tải lại vẫn là ba.
- Sinh viên ngoài `U05-A` bị chặn ở lớp, nhóm, thông báo và bài tập. Các URL quản trị, chủ nhiệm và giảng dạy đã thử với vai trò sai không lộ nội dung được bảo vệ. URL không tồn tại trả 404 và có liên kết về trang chủ.
- Tạo nhóm bằng tên có dấu và emoji thành công, giới hạn nhập 100 ký tự. Nút tạo bị vô hiệu trên form trống. Tệp nhóm `.xlsx` rỗng bị từ chối.
- Đăng nhập với email sai định dạng bị chặn ở trường email. Email hợp lệ về hình thức nhưng thông tin đăng nhập sai nhận HTTP 401, hiện thông báo chung. Người chưa đăng nhập vào `/admin` được chuyển tới đăng nhập với `next=/admin`.
- Trong các phiên đã theo dõi, 400 xuất hiện ở luồng nộp nhóm còn phần chưa hoàn thành, 401 ở luồng đăng nhập và làm mới phiên không hợp lệ, 404 ở tài nguyên ngoài quyền hoặc không tồn tại, và 409 ở các thao tác trùng hoặc dùng dữ liệu cũ. Không quan sát thấy HTTP 5xx hoặc lỗi JavaScript không được bắt trong các ca đã chạy.

## Bảng kết quả ca kiểm thử

| Ca | Tình huống và kết quả | Trạng thái |
| --- | --- | --- |
| W3-P01 | UI và backend health trả HTTP 200 sau khi môi trường được khôi phục. | PASS |
| W3-C01 | Tạo lớp với mã trống và ngày không hợp lệ, sau đó bấm đúp với dữ liệu hợp lệ. Chỉ tạo một lớp và tháng 12 được tính vào `FA26-BL5`. | PASS |
| W3-C02 | Bản xem trước nhập ghi danh báo dòng `---` và emoji là hợp lệ. | FAIL · W3-01 |
| W3-C03 | Nhập ghi danh chặn tệp `.txt`, phát hiện email trùng khác hoa/thường, tài khoản không có và sinh viên đã ở lớp cùng môn. Bấm đúp xác nhận, tải lại vẫn đúng ba sinh viên. | PASS |
| W3-C04 | Lưu trữ lớp QA. Chủ nhiệm lọc được lớp theo `FA26-BL5`, trường ngày bắt đầu và thao tác thêm sinh viên bị vô hiệu. Sinh viên thấy lớp ở Finished. Giảng viên không còn nút tạo/nhập nhóm. | PASS |
| W3-C05 | Giảng viên bấm mục thông báo của lớp đã lưu trữ và rơi vào 404. | FAIL · W3-10 |
| W3-G01 | Giảng viên tạo nhóm sau khi thử form trống, tên Unicode và giới hạn 100 ký tự. Bấm đúp tạo chỉ sinh một nhóm. | PASS |
| W3-G02 | Nhập nhóm từ mẫu Excel. Tệp rỗng bị từ chối, dòng sinh viên không thuộc lớp bị bỏ qua có lý do. Bấm đúp lưu rồi tải lại chỉ thấy một nhóm mới. | PASS |
| W3-G03 | Bảng tiến độ giữ tên nhóm cũ sau khi nhập Excel. | FAIL · W3-05 |
| W3-G04 | Thử sĩ số âm, thập phân, tối thiểu lớn hơn tối đa và hạn quá khứ. Form báo lỗi theo trường. | PASS |
| W3-G05 | Khi đợt tắt, sinh viên chưa có nhóm không thể tạo đề xuất. Khi mở, tạo đồng thời ở hai tab chỉ sinh một đề xuất, tab thua nhận 409. | PASS |
| W3-G06 | Mời và nhận lời, rời nháp rồi tham gia lại. Nhóm đủ 2/2 vô hiệu mời thêm, nhóm 1/2 vô hiệu gửi duyệt. Đề xuất chờ duyệt khóa chỉnh sửa và được giảng viên duyệt thành nhóm chính thức. | PASS |
| W3-G07 | Chấp nhận lời mời ở tab cũ sau khi giảng viên tắt đợt. Phản hồi 409, tải lại thấy lời mời hết hiệu lực và mất nút Accept. | PASS |
| W3-G08 | Hai thành viên cùng nhận một phần tài liệu. Một người thành công, người còn lại nhận 409. Sinh viên cùng lớp nhưng khác nhóm nhận 404 khi mở URL tài liệu thật. | PASS |
| W3-G09 | Thành viên thường không có nút nộp. Trưởng nhóm thấy `Submit anyway` khi phần còn dang dở, nhưng gửi trả 400. | FAIL · W3-06 |
| W3-G10 | Thành viên hoàn thành phần, trưởng nhóm bấm đúp nộp và cả hai thấy cùng một thời gian nộp. | PASS |
| W3-G11 | Không có quyền chấm trước khi đóng nhận bài. Sau khi đóng, điểm rubric vượt tối đa bị từ chối. Điểm nhóm 8/10 và điểm riêng 9/10 cùng mức đóng góp hiển thị đúng sau công bố. | PASS |
| W3-G12 | Gỡ thành viên khỏi nhóm sau công bố trong khi vẫn ghi danh. Tài liệu bị chặn, nhưng biên nhận và điểm cá nhân cũng biến mất với sinh viên. | FAIL · W3-08 |
| W3-G13 | Trình sửa phần nhóm và trang chấm có nhãn tiếng Việt ở chế độ English. | FAIL · W3-07, W3-09 |
| W3-G14 | Chấp nhận hai lời mời từ hai nhóm khác nhau bằng hai tab đồng thời. Một lời mời thành công, lời còn lại nhận 409. Tải lại chỉ thấy một nhóm. [Bằng chứng](evidence/QA-W3-/two-invitations-after-reload.png) | PASS |
| W3-A01 | Email sai định dạng, sai thông tin đăng nhập EN/VI, dùng Tab và Enter trên form 375 px, bấm đúp đăng nhập, truy cập `/admin` khi chưa đăng nhập. | PASS |
| W3-A02 | Truy cập trực tiếp trang admin, chủ nhiệm, giảng dạy hoặc sinh viên từ context vai trò khác. Các ca thử được chuyển hướng hoặc từ chối tài nguyên. | PASS |
| W3-A03 | Mở lớp khác chưa ghi danh, lớp với UUID không tồn tại, bài tập ngoài lớp và đổi UUID trang `/assignments`. Không lộ tài nguyên. Thông báo lỗi trang lớp thiếu ngữ cảnh. | FAIL · W3-02 |
| W3-A04 | Đổi ID `/group-docs` sang UUID không tồn tại và tài liệu thật của nhóm khác. Dữ liệu bị chặn, nhưng tiêu đề mắc ở Loading. | FAIL · W3-03 |
| W3-A05 | Mở `/quiz-attempts` với UUID không tồn tại. API trả 404 và UI báo `Attempt not found.` | PASS |
| W3-A06 | Xóa cookie trong context Playwright riêng rồi tải lại `/profile`. UI chuyển đến `/login?next=%2Fprofile`. | PASS |
| W3-A07 | Thông điệp riêng cho tài khoản khóa/tắt và phiên hết hạn tự nhiên. | BLOCKED |
| W3-U01 | Thông báo lớp chặn form trống. Bấm đúp đăng thông báo QA dài có Unicode, tải lại vẫn có một bản, sinh viên trong lớp thấy thông báo và nhận thông báo trong ứng dụng, sinh viên ngoài lớp bị chặn. | PASS |
| W3-U02 | Hồ sơ báo lỗi tên chỉ có dấu cách, thông tin trường quản lý chỉ đọc. Mở được danh sách thông báo và quan sát trạng thái tải. | PASS |
| W3-U03 | Trang không tồn tại trả 404 với liên kết về trang chủ. Kiểm tra các trạng thái rỗng ở lớp, thông báo, danh sách bài và nhóm trước khi tạo dữ liệu. | PASS |
| W3-U04 | Chuyển English → Tiếng Việt, kiểm tra 375 px ở trang tổng quan theo vai trò, lớp, danh sách nhóm, bài tập, thông báo, hồ sơ và các trang quản trị chính. Những trang đo được không tràn khung ngoài. | PASS |
| W3-U05 | Đọc các trang admin mà không thay đổi cài đặt. Tên trợ năng phân trang tài khoản không theo ngôn ngữ English. | FAIL · W3-04 |

## Chưa kiểm được và lý do

- Tài khoản khóa hoặc vô hiệu hóa có mật khẩu xác định. Các tài khoản được cấp đều đang dùng chung và hoạt động. Không kích hoạt khóa hay vô hiệu hóa tài khoản dùng chung.
- Hết hạn phiên tự nhiên và luồng tự làm mới token trong cùng phiên mở liên tục. Ca xóa cookie chỉ chứng minh điều hướng khi mất phiên.
- Truy cập một quiz attempt thật thuộc tài khoản khác. Ca đã chạy dùng ID không tồn tại, chưa xác minh quyền trên một attempt đã tạo.
- Giảng viên duyệt đồng thời hai đề xuất cạnh tranh. Đã kiểm tra sinh viên chấp nhận hai lời mời đồng thời và chỉ vào được một nhóm.
- Kiểm tra bằng bàn phím toàn bộ các form, cặp EN/VI trên mọi màn hình phụ, tải lại giữa mọi thao tác ghi, tệp quá lớn, mọi biến thể Excel trùng dòng, thời gian tự đóng theo hạn thực, chỉnh sửa/xóa thông báo từ hai tab và email gửi qua Mailpit. Báo cáo chỉ xác nhận những biến thể được ghi trong bảng.
- Chưa xác minh nhu cầu đánh giá đồng đẳng do sinh viên thao tác. Đã kiểm tra nhận phần, tác giả, và giảng viên chấm đóng góp riêng theo thành viên.

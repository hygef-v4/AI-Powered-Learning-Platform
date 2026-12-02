# W1 — Kiểm thử blackbox ra đề và học liệu

Ngày 02/12/2026. Frontend và backend health đều trả HTTP 200. Chrome dùng hồ sơ tách biệt cho giảng viên, chủ nhiệm môn và sinh viên. Dữ liệu mới mang tiền tố QA-W1-.

### [W1-01] Thông báo lỗi che nút chốt đề
- Mức độ: Low
- Vai trò / URL: Giảng viên / http://localhost:3000/assignments/898f670b-ad06-45d6-9e1a-47a1f825c06e?classId=4d18e255-1789-45d6-8fbb-351e2188f672
- Bước tái hiện: 1. Chốt bản nháp chưa có rubric. 2. Thêm tiêu chí. 3. Bấm Finalize lần nữa khi thông báo cũ còn mở.
- Kết quả mong đợi: Có thể bấm lại nút chốt sau khi chỉnh.
- Kết quả thực tế: Thông báo “The assignment has no grading rubric yet” nằm trên nút và chặn thao tác chuột ở 1440 × 1000. Đóng thông báo thì bấm được.
- Bằng chứng: evidence/QA-W1-/01-toast-overlap.png


### [W1-02] Hộp thoại quiz trống báo có thể làm bài ngay
- Mức độ: Low
- Vai trò / URL: Chủ nhiệm môn / http://localhost:3000/quizzes/2e054cea-91a0-4351-96be-ce8df5a087fe
- Bước tái hiện: 1. Tạo học liệu quiz rỗng. 2. Bấm Publish. 3. Đọc thông báo và xác nhận xuất bản.
- Kết quả mong đợi: Hộp thoại giải thích điều kiện tối thiểu hoặc bấm Publish đưa ngay đến lỗi cần sửa.
- Kết quả thực tế: Hộp thoại báo 0 câu, 0 điểm rồi khẳng định sinh viên có thể làm ngay sau khi xuất bản. Sau khi xác nhận, UI từ chối và yêu cầu thêm ít nhất 1 câu.
- Bằng chứng: evidence/QA-W1-/02-empty-quiz-dialog.png và evidence/QA-W1-/02-empty-quiz-publish.png


### [W1-03] Sửa câu hỏi quiz đã có lượt làm dẫn tới vòng lặp yêu cầu tải lại
- Mức độ: Medium
- Vai trò / URL: Chủ nhiệm môn / http://localhost:3000/quizzes/2e054cea-91a0-4351-96be-ce8df5a087fe
- Bước tái hiện: 1. Xuất bản quiz chứa câu 1,25 điểm. 2. Sinh viên nộp một lượt. 3. Chủ nhiệm môn đổi điểm câu sang 2, lưu, tải lại và thử lại.
- Kết quả mong đợi: Nếu câu hỏi bị khóa sau lượt làm, UI khóa trường hoặc nói rõ nguyên nhân. Nếu được sửa, lưu thay đổi hợp lệ và giữ kết quả cũ.
- Kết quả thực tế: Điểm vẫn sửa được trên UI. PUT /api/v1/quizzes/.../items trả 409, UI báo “The data has just changed. Reload the page and try again.” Tải lại trang rồi thao tác vẫn trả cùng lỗi.
- Bằng chứng: evidence/QA-W1-/04-quiz-after-attempt.png


### [W1-04] Lỗi rubric DOCX hỏng không nêu lý do
- Mức độ: Low
- Vai trò / URL: Giảng viên / http://localhost:3000/assignments/fc6e5332-ea28-4196-9546-a3d309e71e76?classId=4d18e255-1789-45d6-8fbb-351e2188f672
- Bước tái hiện: 1. Mở Import rubric (DOCX). 2. Chọn tệp có đuôi .docx nhưng nội dung là văn bản thuần.
- Kết quả mong đợi: Thông báo chỉ ra tệp DOCX hỏng hoặc sai cấu trúc và hướng dẫn chọn tệp hợp lệ.
- Kết quả thực tế: POST rubric:import-docx trả 400; giao diện chỉ báo “The request is not valid. Check the information and try again.”
- Bằng chứng: evidence/QA-W1-/05-rubric-invalid-response.png


### [W1-05] Không có thao tác hủy ở trạng thái AI đang soạn đề
- Mức độ: Medium
- Vai trò / URL: Giảng viên / http://localhost:3000/teaching/classes/4d18e255-1789-45d6-8fbb-351e2188f672?tab=evals
- Bước tái hiện: 1. Tạo bài bằng AI và nhập yêu cầu. 2. Chọn khóa cá nhân gpt-6-luna. 3. Gửi và chờ trạng thái Running.
- Kết quả mong đợi: Có thể hủy tác vụ đang chạy hoặc giao diện nói rõ thời điểm còn có thể hủy.
- Kết quả thực tế: Hộp Creating draft hiển thị Running và không có nút hủy/đóng. Nút Cancel chỉ có trước khi gửi. Tác vụ sau đó hoàn tất và mở bản nháp.
- Bằng chứng: evidence/QA-W1-/08-ai-running.png


### [W1-06] PDF rỗng được báo đã tải rồi trả 503 khi tạo học liệu
- Mức độ: Medium
- Vai trò / URL: Chủ nhiệm môn / http://localhost:3000/manager/materials?subjectId=fa3290ff-5efe-4b30-80f0-7ffa57e0cfa0
- Bước tái hiện: 1. Thêm học liệu File với tên hợp lệ. 2. Chọn PDF 0 byte. 3. Chờ trạng thái kích thước và bấm Create. 4. Thay bằng PDF một trang hợp lệ, thử lại.
- Kết quả mong đợi: Từ chối tệp rỗng và báo rõ cần chọn tệp có nội dung.
- Kết quả thực tế: Tệp rỗng hiển thị 1 KB. POST /api/v1/subjects/.../materials trả 503 và báo “The system is busy, please try again later.” Cùng biểu mẫu tạo được học liệu sau khi thay bằng PDF hợp lệ.
- Bằng chứng: evidence/QA-W1-/09-empty-material.png


### [W1-07] Ngày mở quá khứ bị báo thiếu ngày và sai định dạng
- Mức độ: Low
- Vai trò / URL: Giảng viên / http://localhost:3000/assignments/9965d931-1aef-4efe-b6a2-101be7600445?classId=4d18e255-1789-45d6-8fbb-351e2188f672
- Bước tái hiện: 1. Chốt bản nháp. 2. Bật Schedule opening. 3. Nhập 01/12/2026 ở ngày mở và 06/12/2026 ở hạn nộp vào ngày kiểm thử 02/12/2026. 4. Bấm Schedule.
- Kết quả mong đợi: Từ chối ngày mở quá khứ với thông báo nêu đúng điều kiện thời gian.
- Kết quả thực tế: Hộp thoại vẫn hiển thị ngày 01/12/2026 nhưng báo “Missing opening date” và “Enter a valid date in dd/MM/yyyy format.”
- Bằng chứng: evidence/QA-W1-/10-past-date.png


### [W1-08] Dòng lỗi Excel dùng tiếng Việt trong giao diện English
- Mức độ: Low
- Vai trò / URL: Chủ nhiệm môn / http://localhost:3000/manager/questions?subjectId=fa3290ff-5efe-4b30-80f0-7ffa57e0cfa0
- Bước tái hiện: 1. Giữ giao diện English. 2. Nhập XLSX theo mẫu có số thứ tự đáp án đúng vượt số lựa chọn. 3. Xem bảng kiểm tra trước khi nhập.
- Kết quả mong đợi: Cột Result diễn đạt lỗi theo ngôn ngữ English.
- Kết quả thực tế: Bảng có tiêu đề English, nhưng kết quả của dòng sai ghi “Đáp án đúng phải là một lựa chọn của câu”. Dòng hợp lệ vẫn nhập được.
- Bằng chứng: evidence/QA-W1-/11-excel-mixed-locale.png


### [W1-09] Mất mạng lúc gửi yêu cầu AI hiện lỗi kỹ thuật thô
- Mức độ: Low
- Vai trò / URL: Giảng viên / http://localhost:3000/teaching/classes/4d18e255-1789-45d6-8fbb-351e2188f672?tab=evals
- Bước tái hiện: 1. Mở tạo đề AI và chọn nguồn. 2. Mô phỏng mất kết nối riêng cho POST của tab. 3. Bấm Send request.
- Kết quả mong đợi: Giao diện giải thích lỗi kết nối và cho người dùng biết có thể thử lại.
- Kết quả thực tế: Hộp New assignment hiển thị nguyên văn “Failed to fetch”. Yêu cầu bị trình duyệt ngắt trước khi tới máy chủ.
- Bằng chứng: evidence/QA-W1-/12-ai-network.png


### [W1-10] Công bố bài nhóm khi lớp chưa có nhóm báo xung đột dữ liệu
- Mức độ: Medium
- Vai trò / URL: Giảng viên / http://localhost:3000/assignments/601b7aa0-de88-41a3-b54c-52b08c177237?classId=4d18e255-1789-45d6-8fbb-351e2188f672
- Bước tái hiện: 1. Vào U05-A lúc chưa có nhóm. 2. Tạo và chốt bài nhóm có rubric. 3. Chọn hạn hợp lệ và bấm Publish now.
- Kết quả mong đợi: UI cho biết lớp chưa có nhóm và chỉ dẫn bước cần làm trước khi công bố.
- Kết quả thực tế: POST /api/v1/assignments/.../publish trả 409. UI báo “The data has just changed. Reload the page and try again.: CLASS_WITHOUT_GROUP”.
- Bằng chứng: evidence/QA-W1-/14-no-groups-publish.png


### [W1-11] Tab sinh viên báo xung đột dữ liệu khi đã qua hạn
- Mức độ: Low
- Vai trò / URL: Sinh viên / http://localhost:3000/my-assignments/5090cf2d-de24-4b6e-8e01-88a1195353cb?classId=4d18e255-1789-45d6-8fbb-351e2188f672
- Bước tái hiện: 1. Mở chi tiết bài luyện tập trước hạn 01:21 và giữ tab. 2. Sau 01:21 bấm Start working. 3. Tải lại.
- Kết quả mong đợi: Ứng dụng chặn bắt đầu và nói rõ bài đã hết hạn.
- Kết quả thực tế: Tab cũ giữ nút Start working. POST /api/v1/assignments/.../attempts trả 409 và UI báo “The data has just changed. Reload the page and try again.” Tải lại thì UI hiện Expired và ẩn nút. Không tạo thêm lượt.
- Bằng chứng: evidence/QA-W1-/17-student-past-due-conflict.png (tái hiện với hạn 01:23) và evidence/QA-W1-/17-student-past-due.png (sau tải lại).

### [W1-12] Không thể lưu nháp sau mất phiên nhưng UI chỉ báo thiếu quyền
- Mức độ: Low
- Vai trò / URL: Giảng viên / http://localhost:3000/assignments/01b40e41-7f85-426a-b12f-851574b94832?classId=4d18e255-1789-45d6-8fbb-351e2188f672
- Bước tái hiện: 1. Đăng nhập trong hồ sơ Chrome riêng và mở bản nháp W1. 2. Xóa cookie riêng của hồ sơ đó để mô phỏng mất phiên. 3. Đổi tiêu đề và chờ lưu tự động.
- Kết quả mong đợi: Yêu cầu đăng nhập lại hoặc thông báo rõ phiên đã mất và cách giữ nội dung chưa lưu.
- Kết quả thực tế: PATCH trả 403, trang vẫn ở trình soạn và báo “Not saved: You do not have permission to do this.” Tải lại chuyển đến Sign in. Bản nháp trên máy chủ giữ tiêu đề cũ.
- Bằng chứng: evidence/QA-W1-/18-expired-session.png.

## Kết quả kiểm thử

Tổng cộng 12 lỗi đã xác nhận, gồm **0 Critical, 0 High, 4 Medium và 8 Low**. Hồ sơ giảng viên dùng lại kết nối OpenAI cá nhân đã có, khớp phần nhận diện được che và model gpt-6-luna. Không thêm khóa hoặc đổi cấu hình AI hệ thống. Các ca quyền truy cập dùng URL từ UI hoặc đổi ID trong URL giữa các dữ liệu kiểm thử. Khi theo dõi trình duyệt, ghi nhận 400 ở tệp giả, 403 khi mất phiên, 404 ở truy cập bị chặn, 409 ở các chuyển trạng thái/xung đột, và 503 ở PDF rỗng. Không quan sát thấy ngoại lệ JavaScript chưa được xử lý.

| Ca | Kết quả | Quan sát |
| --- | --- | --- |
| A01 · Cá nhân, nhóm, luyện tập, CRUD bản nháp | PASS | Tạo cả ba loại, sửa bản nháp, xóa bản nháp do W1 tạo và mở lại URL cũ. Bấm đôi Create của bài cá nhân chỉ có một bản. Bấm đôi xác nhận xóa bản luyện tập không làm hỏng danh sách. |
| A02 · Tiêu đề trống, Unicode và rubric trước khi chốt | PASS | Bắt buộc tiêu đề. Tên tiếng Việt, ký tự có dấu và emoji lưu được. Khi nhập 506 ký tự trong form tạo, trường giới hạn ở 200. Chặn chốt bài cá nhân thiếu rubric. |
| A03 · Thông báo chốt đề che thao tác | FAIL | W1-01. |
| A04 · Lịch mở/đóng và nộp muộn | PASS | Từ chối hạn trước giờ mở và mốc nộp muộn trước hạn chính. Lưu lịch hợp lệ, mở ngay, chuyển bản đã lên lịch sang mở ngay. Bài được hẹn mở tương lai bị ẩn với sinh viên kể cả khi mở URL sinh viên trực tiếp (404). |
| A05 · Thông báo ngày mở quá khứ và bắt đầu sau hạn | FAIL | W1-07 và W1-11. |
| A06 · Lớp có nhóm và lớp chưa có nhóm | FAIL | Bài nhóm xuất bản được ở SE1933. Ở U05-A, máy chủ chặn đúng điều kiện thiếu nhóm, nhưng UI báo lỗi xung đột sai ngữ cảnh, W1-10. |
| A07 · Bài luyện tập và giới hạn số lượt | PASS | Phiên bản thiếu rubric vẫn chốt được theo loại Practice. Sửa sau chốt đưa về Draft, sau đó chốt và mở được. Từ chối số lượt -1, 0, 1,5 và 11. Khi đã mở, trường số lượt bị khóa trong Change schedule. Bản hẹn mở lúc 01:19 chuyển sang Open đúng mốc. Sinh viên nộp hai lượt, bấm đôi lượt thứ hai vẫn chỉ tạo một lượt và hết lượt thì nút làm bài biến mất. |
| A08 · Chỉnh đề đã có bài nộp | PASS | Bài cá nhân sau xuất bản chỉ xem, không có thao tác sửa nội dung hoặc đổi loại. Dời hạn từ 06 sang 07/12, sinh viên thấy hạn mới. Menu không có Delete; Withdraw có lý do và vẫn giữ lịch sử bài đã nộp trên giao diện sinh viên. |
| A09 · Hai tab sửa cùng bản nháp | PASS | Tab 1 lưu tiêu đề. Tab 2 theo bản cũ nhận PATCH 409 và thông báo thay đổi nơi khác, không ghi đè dữ liệu. Tải lại ngay trong cửa sổ autosave giữ bản đã lưu trước đó. Sau xóa nháp, Back hiển thị trang báo không tìm thấy. |
| R01 · Rubric dài, rỗng, điểm âm/thập phân, tổng điểm và tên trùng | PASS | Tiêu chí rỗng hoặc điểm âm chặn chốt. Tiêu chí dài tiếng Việt có emoji với điểm 3,75 lưu và chốt được. Tổng là phép cộng các điểm, giao diện không có ô trọng số độc lập. Hai tiêu chí trùng tên được lưu thành hai dòng và vẫn cộng đủ điểm; đặc tả đã đọc không nêu ràng buộc duy nhất cho tên. |
| R02 · Nhập rubric DOCX | PASS | Xuất rồi nhập lại rubric đúng phần, hai mục và 10 điểm. Khi tệp chứa phần không có ở bài đích, UI liệt kê các phần bị bỏ qua trước khi xác nhận. |
| R03 · Nhập rubric DOCX giả | FAIL | Từ chối với HTTP 400, thông báo chung, W1-04. |
| I01 · Nhập đề từ ảnh và sai định dạng | PASS | Tệp TXT và sáu ảnh bị từ chối tại bước chuyển đổi. PNG có câu hỏi rõ được OCR đúng, chèn và lưu vào nháp. DOCX xuất từ ứng dụng và PDF một trang hiện đúng bản xem trước. Từ chối trộn PNG/PDF; hủy lúc đang đọc ảnh trở về bộ chọn tệp. |
| I02 · Sao chép đề/rubric | PASS | Sao chép đề mẫu SWR392 về U05-A. Sao chép bài cùng lớp giữ nội dung và hai tiêu chí 10 điểm, bản mới ở Draft và không thừa lịch. Đề mẫu SWD392 và đề từ lớp khác của giảng viên khác không có trong tìm nguồn ở U05-A. |
| AI01 · Soạn đề và rubric bằng gpt-6-luna | PASS | Hai lần tạo với kết nối cá nhân sẵn có. Một đề có ba câu với rubric tổng 10 điểm, có thể chốt, giao và nộp. Hủy ở hộp xác nhận nguồn trước khi gửi trả lại biểu mẫu. |
| AI02 · Hủy trong khi AI đang chạy, lỗi kết nối | FAIL | Hộp Running thiếu điều khiển hủy, W1-05. Mất kết nối mô phỏng riêng trong tab giữ dữ liệu form và báo lỗi kỹ thuật thô, W1-09. |
| Q01 · Ngân hàng và câu hỏi quiz | PASS | Chặn nội dung/đáp án trống, đáp án trùng và điểm âm. Lưu câu một đáp án 1,25 điểm, kích hoạt và chọn vào quiz. Thêm câu thủ công có Unicode và đáp án bằng bấm đôi. |
| Q02 · Nhập Excel | PASS | XLSX giả bị từ chối (400). Tệp mẫu hai dòng với một chỉ số đáp án không hợp lệ chỉ nhập dòng hợp lệ, loại nhiều đáp án và trạng thái Draft. |
| Q03 · Ngôn ngữ lỗi Excel | FAIL | W1-08. |
| Q04 · Cấu hình và lượt làm quiz | PASS | Chặn phút âm/thập phân và số lượt 0. Lưu giới hạn 5 phút, 2 lượt, xáo trộn câu/lựa chọn. Sinh viên làm quiz qua học liệu của lớp và nhận 1,25/1,25. Quiz sinh đề chặn quy tắc cần hai câu khi ngân hàng chỉ có một; giảm còn một thì xuất bản và rút đúng câu gắn thẻ. Lưu trữ quiz ẩn nút Start nhưng vẫn giữ kết quả cũ. |
| Q05 · Quiz trống và chỉnh quiz sau lượt làm | FAIL | Quiz trống được máy chủ chặn nhưng xác nhận gây hiểu nhầm, W1-02. Đổi điểm câu hỏi quiz có lượt làm lặp HTTP 409 sau cả tải lại, W1-03. |
| M01 · Mô-đun, video và học liệu lớp/môn | PASS | Từ chối tên mô-đun trống, bấm lưu hai lần chỉ có một mô-đun. Từ chối URL ngoài YouTube, javascript:void(0) và URL chỉ có playlist. Tạo video cấp môn, video cấp lớp với URL watch kèm playlist, và PDF hợp lệ. |
| M02 · Tệp lớn, rỗng và cập nhật hai tab | FAIL | 105 MB bị chặn với giới hạn 50 MB. PDF 0 byte gửi được đến thao tác tạo rồi nhận 503, W1-06. Bản chỉnh cùng học liệu ở tab thứ hai bị chặn khi dữ liệu đã đổi ở tab thứ nhất. |
| P01 · Phân quyền giảng viên, chủ nhiệm môn, sinh viên | PASS | Sinh viên không mở được URL soạn đề hoặc đề mẫu. Giảng viên không mở được URL ngân hàng chủ nhiệm môn, lớp giảng viên khác hoặc URL bản nháp của giảng viên khác. Chủ nhiệm môn soạn được đề mẫu, không có hành động phát hành trực tiếp sau chốt và không mở được đề lớp U05-A khi không phải giảng viên của lớp. Sinh viên thứ hai ngoài U05-A không truy cập được quiz hoặc video của lớp. |
| U01 · Giao diện 375 px, trạng thái tải/rỗng và EN/VI | PASS | Trình soạn rubric dài và quiz được mở ở 375 × 812, không tràn ngang toàn trang trong hai màn hình đo. Đã thấy trạng thái rỗng ở danh sách, rubric, quiz và ngân hàng. Chuyển EN/VI đổi nhãn trình soạn, sau đó đặt lại English. Các lỗi thông báo và bản dịch được ghi ở từng ca FAIL. |
| S01 · Mất phiên khi đang chỉnh sửa | FAIL | W1-12. Bản nháp trên máy chủ giữ nguyên khi lưu bị chặn. |
| B01 · Nhà cung cấp AI thực sự lỗi hoặc hết quota | BLOCKED | Nguồn cá nhân gpt-6-luna hoàn tất yêu cầu. Ca mô phỏng mạng chỉ kiểm tra máy khách, không tạo lỗi nhà cung cấp hoặc cạn quota. |
| B02 · Phủ đủ tổ hợp còn lại | BLOCKED | Chi tiết bên dưới. |

## Phần chưa kiểm được

- Chưa tạo lỗi thật ở nhà cung cấp AI hoặc cạn quota. Không thay khóa hiện có và không tiêu quota trường để ép hết hạn mức trong môi trường dùng chung.
- Đã mô phỏng mất phiên bằng cách xóa cookie cục bộ trong một hồ sơ riêng. Chưa chờ hết TTL của phiên thật. Chưa chạy đủ Back, tải lại giữa thao tác, hai tab, 375 px và EN/VI cho từng tổ hợp tính năng.
- Đã quan sát qua giờ mở và qua hạn chính, đồng thời nộp đủ hai lượt luyện tập. Chưa kiểm tra chờ hết thời hạn nộp muộn trên bài nhóm hoặc hiệu lực sau khi mở lại bài đã đóng.
- Chưa thử PDF nhập nhiều trang hoặc bộ ảnh nhiều trang hợp lệ. Chưa đo thứ tự xáo trộn qua nhiều lượt hoặc phân bố ngẫu nhiên khi ngân hàng có nhiều câu phù hợp.
- Chưa tìm thấy thao tác xóa cứng bài có bài nộp trên UI. Đã thử thao tác thu hồi được hiển thị và kiểm tra lịch sử được giữ lại.


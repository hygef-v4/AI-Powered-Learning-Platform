# W2 — Nộp bài, luyện tập và chấm điểm

Kiểm thử blackbox ngày 02/12/2026 trên Chromium qua UI localhost. Frontend và backend health trả HTTP 200. Giảng viên và từng sinh viên dùng phiên trình duyệt riêng. Dữ liệu thử do W2 tạo có tiền tố `QA-W2-`.

## Lỗi

### [W2-01] Cảnh báo khóa chấm điểm vẫn bằng tiếng Việt khi giao diện đang ở EN
- Mức độ: Low
- Vai trò / URL: Giảng viên, `/teaching/classes/83ef8404-7394-4ed1-b3ba-bda00a97797d?tab=gradebook`.
- Bước tái hiện: 1. Mở lớp SE1933 ở giao diện tiếng Anh. 2. Mở Grading và chọn `QA-W2- Individual lifecycle` khi bài đang nhận bài nộp.
- Kết quả mong đợi: Cảnh báo giải thích bằng tiếng Anh rằng chỉ có thể chấm và công bố sau khi đóng nhận bài.
- Kết quả thực tế: Các nhãn xung quanh bằng tiếng Anh, nhưng cảnh báo hiển thị `Bài còn nhận bài nộp. Chỉ được chấm và công bố điểm sau khi đóng nhận bài.`
- Bằng chứng: [W2-01-grading-language.png](evidence/QA-W2-/W2-01-grading-language.png)

### [W2-02] Nộp bài cá nhân hoàn toàn trống mà không có cảnh báo
- Mức độ: Medium
- Vai trò / URL: Sinh viên 2, bài `QA-W2- Individual lifecycle`, `/my-assignments/57af35fd-a1ae-4e3d-ab86-ab75903a1225`.
- Bước tái hiện: 1. Bắt đầu làm bài. 2. Giữ nguyên câu trả lời trống, không thêm ảnh. 3. Bấm Submit rồi xác nhận Submit.
- Kết quả mong đợi: Cảnh báo rõ bài chưa có câu trả lời trước khi ghi nhận nộp bài, hoặc chặn nộp khi nội dung bắt buộc còn trống.
- Kết quả thực tế: Hộp thoại chỉ hiện `Submit`. Hệ thống ghi nhận `Submitted` và đưa bài rỗng vào danh sách `Awaiting grading` sau khi đóng nhận bài.
- Bằng chứng: [empty-submission.png](evidence/QA-W2-/empty-submission.png)

### [W2-03] Trình soạn chấp nhận PNG 0 byte và chèn ảnh không hiển thị được
- Mức độ: Medium
- Vai trò / URL: Sinh viên 4, trình soạn lượt làm của `QA-W2- Practice repeated`.
- Bước tái hiện: 1. Bắt đầu lượt làm. 2. Dùng công cụ chèn ảnh, chọn tệp `QA-W2-empty.png` kích thước 0 byte. 3. Chờ tải xong.
- Kết quả mong đợi: Từ chối tệp rỗng và giải thích lý do ngay tại thao tác tải ảnh.
- Kết quả thực tế: `POST /api/v1/files` trả HTTP 201. Trình soạn thêm ảnh với `naturalWidth = 0` và chỉ hiện nút xóa, không báo tệp rỗng.
- Bằng chứng: [upload-empty-isolated.png](evidence/QA-W2-/upload-empty-isolated.png)

### [W2-04] URL lịch sử với mã lượt của sinh viên khác mở bài của chính mình mà không báo đổi lượt
- Mức độ: Low
- Vai trò / URL: Sinh viên 2, `/my-assignments/57af35fd-a1ae-4e3d-ab86-ab75903a1225/history?attempt=8f8ce296-020e-4a9e-bcf6-8ebf4928cd53` với cùng `classId` như đường dẫn gốc.
- Bước tái hiện: 1. Mở chi tiết điểm đã công bố của Sinh viên 1 và lấy URL. 2. Dùng phiên Sinh viên 2 có bài nộp riêng để mở URL đó.
- Kết quả mong đợi: Thông báo lượt không tồn tại hoặc không truy cập được, hoặc chuyển đến URL của lượt thuộc sinh viên hiện tại kèm chỉ dẫn rõ.
- Kết quả thực tế: URL vẫn chứa mã lượt của Sinh viên 1 nhưng trang hiện bài trống thuộc Sinh viên 2, không báo lý do. Không thấy bài hoặc điểm của Sinh viên 1.
- Bằng chứng: [foreign-grade-history.png](evidence/QA-W2-/foreign-grade-history.png)

### [W2-05] Đề xuất chấm AI ghi School API, lịch sử sử dụng ghi Personal API
- Mức độ: Medium
- Vai trò / URL: Giảng viên, `/teaching/evaluations/814f83ba-74d1-4f1c-9c7f-434a2aa3156c` và trang AI connection của cùng tài khoản.
- Bước tái hiện: 1. Ở bài `QA-W2- Individual lifecycle`, yêu cầu hai đề xuất AI và mở View AI proposal. 2. Đối chiếu hai lượt `Grading proposal` ở 01:02 ngày 02/12/2026 trong Usage history.
- Kết quả mong đợi: Chi tiết đề xuất và lịch sử sử dụng hiển thị cùng nguồn để giảng viên biết kết nối và hạn mức nào đã dùng.
- Kết quả thực tế: Panel ghi `Run 1 · School API` và `Run 2 · School API`. Hai dòng chấm điểm tương ứng ở Usage history ghi `Personal API`, model `gpt-6-luna`. Tổng System API chụp cùng phiên là `0 / 50,000 token`.
- Bằng chứng: [teacher-ai-proposal.png](evidence/QA-W2-/teacher-ai-proposal.png), [W2-05-ai-usage-source.png](evidence/QA-W2-/W2-05-ai-usage-source.png)

### [W2-06] Trang lượt làm giữ Loading sau khi đã báo từ chối truy cập
- Mức độ: Low
- Vai trò / URL: Sinh viên 2, `/attempts/4f2ce53a-03a9-422e-8453-ae1b42b87502`.
- Bước tái hiện: 1. Mở lượt làm cá nhân của Sinh viên 1 trong phiên Sinh viên 2. 2. Chờ hơn 4 giây sau khi trang tải.
- Kết quả mong đợi: Khi yêu cầu hoàn tất với lỗi, chỉ hiển thị trạng thái từ chối và cách quay lại.
- Kết quả thực tế: API lượt làm trả HTTP 404 và UI báo `Not found or you do not have permission.`, nhưng phần đầu trang vẫn hiện `Loading…`. Nội dung lượt làm được bảo vệ.
- Bằng chứng: [foreign-attempt-denied.png](evidence/QA-W2-/foreign-attempt-denied.png)

### [W2-07] Không thể yêu cầu phản hồi Practice lần thứ hai cho cùng lượt đã nộp
- Mức độ: Medium
- Vai trò / URL: Sinh viên 1, trang lịch sử bài `QA-W2- Practice feedback`, `/my-assignments/48c178af-e454-4498-94a2-aa8bf03bc49f/history`.
- Bước tái hiện: 1. Nộp một lượt Practice, mở lịch sử và bấm `Get AI feedback`. 2. Đợi AI trả ước lượng và phản hồi. 3. Tải lại trang lịch sử của cùng lượt và tìm thao tác yêu cầu lại.
- Kết quả mong đợi: Theo US-ASM-012, sinh viên có thể yêu cầu thêm lượt phản hồi hợp lệ với giới hạn tần suất và lưu lịch sử cho cùng bài nộp.
- Kết quả thực tế: Trước khi có phản hồi thì có nút `Get AI feedback`. Sau khi có phản hồi 8/10 qua Personal API, vùng phản hồi chỉ còn kết quả, điểm mạnh và phần cần cải thiện. Không có nút yêu cầu lại hoặc thông báo về giới hạn.
- Bằng chứng: [practice-feedback.png](evidence/QA-W2-/practice-feedback.png), [practice-ai-result.png](evidence/QA-W2-/practice-ai-result.png)

### [W2-08] Tệp ảnh 55 MiB làm đứt kết nối, thông báo không cho biết giới hạn
- Mức độ: Low
- Vai trò / URL: Sinh viên 4, trình soạn lượt làm của `QA-W2- Practice repeated`.
- Bước tái hiện: 1. Mở lượt làm và chọn ảnh PNG 55 MiB bằng công cụ chèn ảnh. 2. Chờ yêu cầu kết thúc trong khi trang vẫn kết nối được.
- Kết quả mong đợi: Từ chối kích thước vượt ngưỡng và hiển thị mức dung lượng cho phép để sinh viên có thể chọn tệp khác.
- Kết quả thực tế: Yêu cầu tải tệp kết thúc bằng `net::ERR_CONNECTION_RESET`. Trình soạn hiển thị `Connection lost while uploading the file`. Ngay sau đó, tải ảnh nhỏ trong cùng phiên trả HTTP 201.
- Bằng chứng: [upload-largest.png](evidence/QA-W2-/upload-largest.png)

### [W2-09] Chỉnh sửa ở tab Practice cũ bị mất khi tải lại mà không có cảnh báo xung đột
- Mức độ: Medium
- Vai trò / URL: Sinh viên 5, lượt đang làm của `QA-W2- Practice repeated`.
- Bước tái hiện: 1. Mở một lượt có hai đoạn văn trong hai tab và chờ cả hai tải xong. 2. Ở tab A, thêm `A15` vào đoạn đầu rồi tải lại và xác nhận `Saved at` cùng nội dung mới. 3. Ở tab B chưa tải lại, thêm `B15` vào đoạn thứ hai, chờ khoảng ba giây rồi tải lại.
- Kết quả mong đợi: Giữ hai chỉnh sửa độc lập hoặc báo xung đột và cho phép giữ nội dung của tab B trước khi tải lại.
- Kết quả thực tế: Tab B hiện `Unsaved changes` nhưng không báo có phiên bản mới. Sau tải lại, đoạn đầu giữ `A15` còn phần `B15` biến mất. Mốc lưu vẫn là lần lưu của tab A.
- Bằng chứng: [W2-09-tab-a.png](evidence/QA-W2-/W2-09-tab-a.png), [W2-09-tab-b.png](evidence/QA-W2-/W2-09-tab-b.png), [W2-09-after-reload.png](evidence/QA-W2-/W2-09-after-reload.png)

## Kết quả theo ca

| Ca | Kết quả | Quan sát |
| --- | --- | --- |
| Cá nhân — văn bản, Unicode, emoji và tự lưu | PASS | Tiếng Việt và emoji còn nguyên sau tải lại. |
| Cá nhân — vượt giới hạn 20.000 ký tự | PASS | Thử 41.600 ký tự. Lưu trả HTTP 400, UI báo vượt giới hạn, xác nhận nộp báo `Work not saved`. |
| Cá nhân — nộp trống | FAIL | Ghi nhận đã nộp mà không cảnh báo. W2-02. |
| Cá nhân — nhấp đúp Submit và nộp lại | PASS | Nhấp đúp cho một lần nộp. Sửa và nộp lại tạo lượt mới, giữ nội dung ban đầu để sửa. |
| Cá nhân — sinh viên ngoài lớp và vai trò khác | PASS | Sinh viên ngoài lớp mở URL bài đang mở nhận HTTP 404. Chủ nhiệm môn mở URL chấm của giảng viên cũng nhận HTTP 404. |
| Cá nhân — chưa mở và đã đóng | PASS | Bài hẹn mở không có trong danh sách, truy cập trực tiếp trả HTTP 404. Bài đóng không còn cho nộp lại. |
| Cá nhân — nộp trong cửa sổ muộn | PASS | Bài có hạn chính 01:06, hạn muộn 01:08. Lượt nộp trong khoảng đó hiện `Submitted late`. |
| Cá nhân — hết hạn muộn | PASS | Sinh viên chưa bắt đầu thấy `Expired`, mất nút bắt đầu. Lượt còn dở chuyển sang chỉ xem sau khi hệ thống nộp phần đã lưu. |
| Cá nhân — hết hạn khi cấm nộp muộn | PASS | Sau hạn 01:11, sinh viên chưa có lượt thấy `Expired` và không có nút bắt đầu. |
| Cá nhân — rút bài đã nộp | BLOCKED | Không thấy thao tác rút bài trong trang bài mở hoặc biên nhận. Có `Edit and resubmit`. |
| Tệp — sai định dạng | PASS | Thử tệp `.exe` chứa văn bản trơ qua hộp chọn tệp. HTTP 415 với thông báo `This file type is not allowed.` |
| Tệp — PNG trống | FAIL | HTTP 201 nhưng ảnh không dùng được. W2-03. |
| Tệp — quá lớn | FAIL | Thử 55 MiB. Kết nối tải bị đóng và UI báo lỗi kết nối. W2-08. |
| Tệp — trùng tên và tải lại trong khi tải | PASS | Hai ảnh mang cùng tên tải thành công. Khi mô phỏng kết nối chậm rồi tải lại, hai ảnh đã lưu vẫn hiển thị. |
| Tệp — nhiều ảnh hợp lệ | PASS | Thêm năm ảnh qua trình chọn tệp thật vào lượt đã có hai ảnh. Cả năm trả HTTP 201 và cả bảy ảnh vẫn hiển thị sau tải lại. |
| Quiz — hết giờ | PASS | Sau một phút, tự kết thúc và mở kết quả 0/2 cho hai câu bỏ trống. |
| Quiz — nộp trống, nút Back, giới hạn lượt | PASS | Có cảnh báo hai câu trống. Sau nộp, Back về trang quiz, trạng thái 1/1 không còn nút Start. |
| Quiz — hai tab, tải lại, rời và mở lại | PASS | Hai tab chỉ có một lượt. Tải lại và quay lại sau khi rời vẫn giữ đáp án và thời gian còn lại. Xác nhận nộp ở cả hai tab đều mở cùng kết quả. |
| Quiz — xem đáp án, quyền kết quả, mobile | PASS | Đáp án và giải thích đúng cài đặt. URL kết quả của sinh viên khác trả HTTP 404. Chiều rộng 375 px không tràn toàn trang. |
| Practice — nộp hai lượt và phản hồi | PASS | Bài cấu hình hai lượt ghi nhận đủ hai lượt. Bài riêng có AI estimate 8/10 qua Personal API. Practice không có trong danh sách bài tính điểm. |
| Practice — chỉnh sửa hai tab | FAIL | Lượt chỉ giữ phần chỉnh của tab A sau khi tải lại tab B. W2-09. |
| Practice — yêu cầu lại nhận xét cùng lượt | FAIL | Nút yêu cầu biến mất khi nhận kết quả đầu tiên. W2-07. |
| Practice — mobile và đổi EN/VI | PASS | 375 px đọc được hai lượt. Chuyển sang VI kiểm tra các nhãn, sau đó trả về EN. |
| Chấm tay — rubric, điểm âm, vượt trần, hai chữ số thập phân | PASS | -1 và 11 bị từ chối. 7,25/10 lưu được. |
| Chấm AI — lượt bình thường, yêu cầu lại, bài rỗng | PASS | Có hai đề xuất, giữ điểm tay 7,25 khi chưa áp dụng/lưu. AI nhận xét bài rỗng và đề xuất 0. |
| Chấm AI — mất mạng, thử lại với bài dài | PASS | Ngắt mạng của riêng trình duyệt cho lỗi `Failed to fetch`. Khôi phục rồi thử lại với bài 18.200 ký tự, nhận đề xuất 10/10 và giữ trạng thái chờ chấm khi chưa lưu. |
| Chấm AI — ghi đè tay và lưu | PASS | Áp dụng đề xuất bài rỗng tạo trạng thái `Not saved`. Sửa nhận xét rồi lưu tạo bản nháp 0/10 với nhận xét do giảng viên nhập. |
| Chấm AI — thông tin nguồn | FAIL | Panel đề xuất mâu thuẫn với Usage history. W2-05. |
| Điểm — trước và sau công bố, sửa điểm và nhận xét | PASS | Trước công bố hiện `No published grade yet`. Sau công bố hiện 7,25. Khi lưu sửa, sinh viên thấy 8,50 và nhận xét mới. |
| Điểm — lưu từ hai tab giảng viên | PASS | Lưu 8,25 ở tab A, sau đó chỉ sửa nhận xét ở tab B. Tải lại vẫn có cả 8,25 và nhận xét mới. |
| Điểm — truy cập URL người khác | FAIL | Không đọc được điểm của người khác. URL chi tiết mở lượt của chính mình mà không báo. W2-04. URL chấm của giảng viên chuyển về lớp. |
| Bản nháp — truy cập URL người khác | FAIL | Nội dung được bảo vệ bằng HTTP 404, nhưng trang giữ Loading. W2-06. |
| Danh sách nộp — bộ lọc/rỗng/chưa nộp | PASS | Bộ lọc tách đúng 3 chưa nộp, 1 chờ chấm, 1 đã công bố. Nhóm Graded trống hiện `No matching submissions.` Sinh viên chưa nộp không có hành động chấm. |
| Danh sách chấm — 375 px và ngôn ngữ | FAIL | Trang không tràn toàn trang. Cảnh báo khóa chấm EN hiển thị tiếng Việt. W2-01. |
| Xuất bảng điểm | PASS | Tải Excel. CSV phạm vi một bài chứa tiêu đề bài và điểm đã công bố, không chứa bài Practice. |
| Phiên mất xác thực | PASS | Xóa cookie của riêng context thử, tải lại URL đã mở. Trả về đăng nhập có đường dẫn quay lại, không hiện nội dung trước xác thực. |
| Ẩn lại điểm đã công bố | BLOCKED | Không thấy thao tác thu hồi công bố trong trang chấm và sổ điểm. |
| Chấm AI — hết quota và lỗi nhà cung cấp | BLOCKED | Hạn mức dùng chung chưa cạn. Kết nối hiện có chạy thành công, và ca mất mạng chỉ mô phỏng lỗi từ trình duyệt. |

## Chưa kiểm được

- Rút bài đã nộp và ẩn lại điểm sau công bố. Không thấy thao tác tương ứng trên UI. Luồng ẩn điểm trước công bố đã kiểm được.
- Hết quota AI và lỗi nhà cung cấp thực. Không chỉnh cấu hình chung hoặc tiêu hết quota của stack dùng chung. Ca mất mạng kiểm tra thông báo và thử lại ở phía trình duyệt.
- Phiên tự hết hạn theo thời gian. Đã mô phỏng mất phiên bằng cách xóa cookie trong context thử.

Theo dõi console và network trong các ca đã chạy. Quan sát HTTP 400, 401, 404 và 415 ở các luồng tương ứng, HTTP 201 cho PNG 0 byte, lỗi reset khi tải 55 MiB và lỗi mất kết nối khi mô phỏng offline. Không ghi nhận HTTP 5xx hoặc lỗi JavaScript không được bắt trong các ca trên.

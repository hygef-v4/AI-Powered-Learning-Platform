# U01 Account & Access — business-rules

**AS-BUILT sync 2026-10-30:** [as-built-baseline.md](../code/as-built-baseline.md); source-observed, không phải fresh test/runtime acceptance.


> Current source baseline 2026-10-30, staging@794a4053; ownership theo unit-of-work hiện hành. Có implementation source; chưa chạy lại runtime acceptance trong đợt sync. Ước lượng và kết quả có ngày cũ giữ theo phạm vi lịch sử.

**Primary UC:** 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12. **Primary stories:** US-IAM-001, US-IAM-002, US-IAM-003, US-IAM-004, US-IAM-005, US-IAM-006, US-IAM-007. **Requirements:** FR-001/002/015.

Nguồn: [Inception catalog](../../../inception/requirements/use-cases.md). Baseline cũ: snapshot. Folder `u01-account-and-access` là thiết kế của U01 hiện hành.

Mỗi rule có mã `BR-U01-xx` để truy vết sang test. Ngưỡng có ghi "chốt ở NFR" là tham số cấu hình, không cố định ở đây.

## 1. Định danh và email

| Mã | Rule | Nguồn |
|---|---|---|
| BR-U01-01 | Không có đăng ký công khai. Chỉ admin tạo hoặc nhập tài khoản. | US-IAM-001, FR-001 |
| BR-U01-02 | Email được chuẩn hóa (cắt khoảng trắng, chữ thường) trước mọi so sánh. | US-IAM-007 |
| BR-U01-03 | Email phải duy nhất, đúng định dạng và dài tối đa 254 ký tự; thuộc tên miền nào cũng được (2026-11-06 bỏ giới hạn `U01_ALLOWED_EMAIL_DOMAINS`). Sai thì từ chối tạo. | US-IAM-001 S2, US-IAM-007 |
| BR-U01-04 | Email là định danh đăng nhập, không ai sửa được sau khi tạo, kể cả admin. | UC 06, 07, 09, 11 |

## 2. Kích hoạt

| Mã | Rule | Nguồn |
|---|---|---|
| BR-U01-10 | Tạo hoặc nhập tài khoản cho trạng thái `PENDING`, **không gửi email**, admin không đặt mật khẩu. | FR-015, UC 09 |
| BR-U01-11 | OTP kích hoạt chỉ được gửi khi người dùng tự yêu cầu từ liên kết "Kích hoạt tài khoản lần đầu". Admin không có thao tác gửi OTP. | US-IAM-001, Câu hỏi FU3 |
| BR-U01-12 | Yêu cầu kích hoạt luôn trả phản hồi trung tính giống nhau. Chỉ gửi OTP khi email khớp tài khoản `PENDING`. | US-IAM-001 S2 |
| BR-U01-13 | Kích hoạt thành công: lưu mật khẩu, chuyển `ACTIVE`, xóa ticket, ghi audit, rồi **tự đăng nhập**: tạo phiên như đăng nhập (BR-U01-44) và đưa người dùng tới dashboard theo role (BR-U01-48). Đặt lại mật khẩu (UC 04) không tự đăng nhập. | US-IAM-001 S1; người dùng chốt 2026-10-04 |

## 3. OTP (kích hoạt và đặt lại)

| Mã | Rule | Nguồn |
|---|---|---|
| BR-U01-20 | OTP gồm 6 chữ số, chỉ lưu dạng băm. Mã của mỗi lần gửi được suy ra bằng HMAC-SHA256 từ khóa job (UUID ngẫu nhiên do server tạo, không lộ ra ngoài) và khóa ký của U01, nên job gửi lại sau lỗi mail vẫn gửi đúng mã đã ghi. Thiếu khóa job thì sinh mã bằng `SecureRandom`. Mã băm, số lượt và thời hạn ghi vào Redis trong một script nguyên tử nên mã luôn có thời hạn (KAN-213). | Câu 4 |
| BR-U01-21 | OTP hết hạn sau 10 phút. | Câu 4 |
| BR-U01-22 | Nhập sai 5 lần thì hủy OTP; phải yêu cầu mã mới. Trừ lượt và so mã là một bước nguyên tử trên Redis (Lua), nên gửi song song không vượt 5 lượt. Mỗi IP nhập OTP tối đa 30 lần mỗi 15 phút; vượt thì 429 `OTP_TOO_MANY_ATTEMPTS`. | Câu 4 |
| BR-U01-23 | Mỗi tài khoản và mục đích chỉ có một OTP hiệu lực; mã mới làm mã cũ mất hiệu lực. | Câu 4 |
| BR-U01-24 | OTP dùng một lần; xóa ngay khi dùng thành công. | component-methods |
| BR-U01-25 | Yêu cầu gửi OTP bị giới hạn tần suất theo email và theo client; vượt giới hạn thì không gửi nhưng vẫn trả phản hồi trung tính. | US-IAM-001 S3 |
| BR-U01-26 | OTP của mục đích này không dùng được cho mục đích kia. | Thiết kế |
| BR-U01-28 | Nhập OTP và đặt mật khẩu là hai bước: người dùng nhập OTP trước; chỉ khi OTP đúng hệ thống mới xóa challenge, cấp `otpTicket` (dùng một lần, 10 phút, gắn tài khoản và mục đích) và mở bước nhập mật khẩu mới. Mật khẩu không đạt chính sách thì nhập lại với cùng ticket; ticket hết hạn phải xin OTP mới. | Người dùng chốt 2026-10-03 |
| BR-U01-27 | OTP không xuất hiện trong log, audit, phản hồi API hay màn hình admin. | SECURITY-03 |

## 4. Mật khẩu

| Mã | Rule | Nguồn |
|---|---|---|
| BR-U01-30 | Tối thiểu 8 ký tự, có ít nhất một chữ cái và một chữ số. | Câu 3 |
| BR-U01-31 | Từ chối mật khẩu chứa phần tên trong email. Không kiểm danh sách mật khẩu bị lộ (ngoại lệ SECURITY-12 được chấp nhận). | U01 NFR |
| BR-U01-32 | Mật khẩu băm bằng bcrypt; không bao giờ lưu hay ghi log bản rõ. | SECURITY-12, U01 NFR |
| BR-U01-33 | Đổi mật khẩu phải xác nhận đúng mật khẩu hiện tại. | US-IAM-006 |
| BR-U01-34 | Đổi mật khẩu xóa mọi phiên khác của tài khoản, giữ phiên hiện tại; đặt lại qua OTP xóa mọi phiên. Phiên bị xóa bị từ chối ở request tiếp theo (BR-U01-44). Credential MCP của U06 không bị thu hồi theo. | US-IAM-006 S1, Câu 14 |
| BR-U01-35 | Không có mật khẩu tạm thời. | Câu 1 |

## 5. Đăng nhập và phiên

| Mã | Rule | Nguồn |
|---|---|---|
| BR-U01-40 | Chỉ tài khoản `ACTIVE` đăng nhập được. `PENDING`, `DISABLED`, sai mật khẩu, email không tồn tại đều nhận **cùng một** thông báo lỗi. | US-IAM-002 S2, Câu 2 |
| BR-U01-41 | Sai mật khẩu liên tiếp 5 lần thì đặt `lockedUntil` = hiện tại + 15 phút. Trong thời gian này mọi lần đăng nhập đều bị từ chối với cùng thông báo trung tính. | Câu 5, SECURITY-12 |
| BR-U01-42 | Đăng nhập đúng xóa `failedLoginCount`. Hết `lockedUntil` thì tự mở, không cần admin. | Câu 5 |
| BR-U01-43 | Ngoài khóa theo tài khoản còn giới hạn theo client để chặn thử nhiều tài khoản. | Câu 5 |
| BR-U01-44 | Phiên gồm access token 15 phút mang mã phiên `sid` và refresh token lưu phía server (idle 2 giờ, tối đa 7 ngày). Refresh chỉ thành công khi phiên còn. JWT TTL không là grace period: mỗi action kiểm phiên `sid` còn, tài khoản `ACTIVE` và role hiện hành; phiên bị xóa hoặc quyền bị thu hồi có hiệu lực request tiếp theo. | US-IAM-002 S1/S3, U01 NFR |
| BR-U01-45 | Đăng xuất chỉ thu hồi phiên hiện tại. Không có "đăng xuất mọi thiết bị"; người dùng đổi mật khẩu để đá phiên khác. | Câu 14 |
| BR-U01-46 | Refresh token xoay đồng thời trong cửa sổ grace 20 giây không thu hồi phiên; dùng lại token cũ sau grace thu hồi phiên. Mọi request vẫn kiểm sid/current account. | Thiết kế |
| BR-U01-47 | Không có MFA, kể cả `ADMIN` (ngoại lệ SECURITY-12 được chấp nhận). | U01 NFR |
| BR-U01-48 | Đăng nhập hoặc kích hoạt thành công đi qua Post-Login rồi tới dashboard theo role (`homePath`): `STUDENT`, `TEACHER` → Class Dashboard; `SUBJECT_MANAGER` → Manager Dashboard, có nút sang Class Dashboard để vào lớp được giao dạy; `ADMIN` → Admin Dashboard. Admin không vào Manager Dashboard hay Class Dashboard. Khung sau đăng nhập có lối vào User Profile và Logout. | Screen flow G21 Page-2; người dùng chốt 2026-10-09 |

## 6. Hồ sơ

| Mã | Rule | Nguồn |
|---|---|---|
| BR-U01-50 | Chỉ sửa tên hiển thị/số điện thoại của chính mình; không cập nhật avatar. | FR-001, UC 06, 07 |
| BR-U01-51 | Không tự sửa email, role, trạng thái. | UC 06, 07 |
| BR-U01-52 | DTO hồ sơ chỉ nhận displayName/phoneNumber; từ chối avatar/fileRef/email/role/status và ID người khác. Không gọi U03 đổi ảnh. | FR-001, UC 07 |
| BR-U01-53 | Số điện thoại là dữ liệu cá nhân: không ghi log, chỉ chủ tài khoản và admin xem. | US-IAM-004 S1 |
| BR-U01-54 | Định danh người khác trong request sửa hồ sơ bị từ chối phía server, không lộ dữ liệu đối tượng. | US-IAM-004 S2 |

## 7. Role và phân quyền

| Mã | Rule | Nguồn |
|---|---|---|
| BR-U01-60 | Mỗi tài khoản một role. Student → User, Teacher → User, Subject Manager → Teacher. `ADMIN` chỉ dùng chức năng User và chức năng quản trị; không dùng chức năng Subject Manager/Teacher và không nhận phân công môn/lớp. R1 chỉ dữ liệu của mình; R2 (môn) và R3/R4 (lớp) cần phân công hiện thời và tài khoản `ACTIVE`. Không vai trò nào kế thừa quyền Student. | FR-002; người dùng chốt 2026-10-09 |
| BR-U01-61 | U01 chỉ đặt role. Gán Chủ nhiệm môn là việc của U04; gán giảng viên lớp và ghi danh sinh viên là việc của U05. | Câu 7 |
| BR-U01-62 | Mọi quyết định quyền chạy phía server, mặc định từ chối, kết hợp role của U01 với phạm vi môn của U04 và phạm vi lớp của U05. | SECURITY-08 |
| BR-U01-63 | Đổi role xóa mọi phiên của người đó: request tiếp theo bị từ chối, phải đăng nhập lại để nhận role mới (BR-U01-44). | Câu 6, US-IAM-005 S2 |
| BR-U01-64 | Đổi role bị chặn nếu role mới không giữ được phân công hiện có: Chủ nhiệm môn cần `SUBJECT_MANAGER`; giảng viên lớp cần `TEACHER` hoặc `SUBJECT_MANAGER`. Gồm cả hạ role và đổi sang `ADMIN`. Lỗi nêu môn/lớp còn phụ trách. | Câu 8; người dùng chốt 2026-10-09 |
| BR-U01-65 | Admin không được tự hạ role hoặc tự vô hiệu hóa chính mình. | Câu 9 |
| BR-U01-66 | Không được hạ role hoặc vô hiệu hóa `ADMIN` đang hoạt động cuối cùng. | Câu 9 |
| BR-U01-67 | Chỉ `ADMIN` được đổi role và trạng thái; lần gọi trái phép bị từ chối và ghi audit. | US-IAM-005 S3, US-IAM-007 S3 |

## 8. Vòng đời tài khoản

| Mã | Rule | Nguồn |
|---|---|---|
| BR-U01-70 | Chỉ có 3 trạng thái: `PENDING`, `ACTIVE`, `DISABLED`. | Câu 10 |
| BR-U01-71 | Vô hiệu hóa: chuyển `DISABLED`, gọi `ISubjectScope.releaseManagerAssignments` trong cùng transaction để gỡ khỏi Chủ nhiệm của mọi môn (BR-U04-12), xóa mọi phiên, hủy OTP còn hiệu lực. Không xóa tài khoản hay lịch sử. | US-IAM-007, UC 12 |
| BR-U01-72 | Mở lại: về `ACTIVE` nếu đã có mật khẩu, về `PENDING` nếu chưa. | Câu 10 |
| BR-U01-73 | Không có thao tác xóa tài khoản. | UC 08–12 |

## 9. Nhập hàng loạt (luồng phụ của UC 09)

| Mã | Rule | Nguồn |
|---|---|---|
| BR-U01-80 | Nút "Nhập Excel" trên Account List. Nhận .xlsx trên UI, API giữ tương thích CSV cũ; tối đa 1 MB và 1000 dòng; cột bắt buộc `email`, `display_name`, `role`. Lỗi cả tệp có mã riêng theo lý do (system test 2026-12-12): `IMPORT_FILE_TYPE`, `IMPORT_FILE_EMPTY`, `IMPORT_FILE_TOO_LARGE`, `IMPORT_FILE_UNREADABLE`, `IMPORT_TOO_MANY_ROWS`, `IMPORT_HEADER_INVALID` (thiếu hoặc trùng cột), `IMPORT_XLSX_MACRO`, `IMPORT_FORMULA_CELL`, `IMPORT_CSV_ENCODING`; tệp OLE2 không bị đọc như CSV: .xlsx có mật khẩu là `IMPORT_XLSX_ENCRYPTED`, .xls cũ là `IMPORT_XLS_LEGACY`. | Câu 13; cập nhật định dạng theo yêu cầu 2026-11-09 |
| BR-U01-81 | Kiểm tra toàn bộ file trước, trả kết quả từng dòng; admin xác nhận thì mới tạo các dòng hợp lệ. | US-IAM-007 S2 |
| BR-U01-82 | Email đã tồn tại hoặc trùng trong file bị báo lỗi dòng, không ghi đè. | Câu 13 |
| BR-U01-83 | Nhập lại cùng file không tạo trùng: email đã tồn tại bị báo lỗi dòng (BR-U01-82). Kết quả nhập không lưu; audit ghi checksum file. | US-IAM-007 S2 |
| BR-U01-84 | Nhập hàng loạt không được tạo `ADMIN`; tạo admin chỉ làm từng tài khoản. | SECURITY-11 |
| BR-U01-85 | Nhập hàng loạt không gửi email. | FR-015 |

## 10. Audit và lỗi

| Mã | Rule | Nguồn |
|---|---|---|
| BR-U01-90 | Ghi audit qua U02: đăng nhập thất bại, khóa tạm, kích hoạt, Admin sửa thông tin tài khoản, đổi role (trước/sau), đổi trạng thái, nhập hàng loạt, truy cập bị từ chối. Đổi, đặt lại mật khẩu và đổi hồ sơ không ghi (yêu cầu 2026-11-26). | FR-014, SECURITY-03 |
| BR-U01-91 | Audit và log không chứa mật khẩu, OTP, token, số điện thoại. | SECURITY-03 |
| BR-U01-92 | Lỗi gửi email không làm hỏng yêu cầu: người dùng vẫn nhận phản hồi trung tính, job retry hữu hạn. | US-IAM-003 S2, RESILIENCY |
| BR-U01-93 | Khi không kiểm được quyền (phụ thuộc lỗi) thì từ chối. | SECURITY-15 |
| BR-U01-94 | Lỗi trả client dạng an toàn, không lộ stack trace hay trạng thái tài khoản. | SECURITY-15 |
| BR-U01-95 | Redis không khả dụng thì fail closed: không tạo/refresh phiên, gửi OTP hoặc xác thực sid hiện hành; trả 503 SYSTEM_BUSY. JWT còn hạn không thay thế kiểm phiên trên Redis. | SEC-006, U01 NFR |

## Quy tắc tích hợp revision hiện hành

- Tài khoản trường cấp, không public registration. Admin tạo/import không gửi OTP hoặc đặt mật khẩu; người dùng yêu cầu activation ở login đầu và tự đặt mật khẩu sau OTP.
- Account role cao nhất trong STUDENT/TEACHER/SUBJECT_MANAGER/ADMIN; authorization theo action/resource/current state, không chỉ role JWT. Admin chỉ quản trị, không học vụ.
- Profile cá nhân chỉ displayName/phoneNumber, email định danh/role/status bất biến trong /me. Reset không tiết lộ account tồn tại.
- MCP credentials xác thực actor qua U06 và cùng IAuthorization; không dùng provider API key làm ALAP authentication. Student không shared quota.
- Authorization current actor/resource on every web/API/MCP call, fail closed; CSRF protections for cookie-session state-changing routes; no user-supplied actor trusted.
- expectedVersion on edits and idempotency on repeatable commands/events; conflicts do not overwrite current state, retry bounded, reference returned not secrets.
- Unit repository private; cross-unit read/write through public ports. DB ownership is logical within one Spring Boot monolith; no 15 service deploys.
- No fabricated survey/implementation evidence. Decided 2026-10-15: D01 Quiz Practice only, D02 Group Graded only, D03 dropped (no student AI for group work), D04 daily quota plus global cap. Backup/activity retention require settings confirmation.

## Kiểm tra revision bắt buộc

- Tạo/import không gửi OTP, activation hợp lệ/sai/hết hạn/rate limit; recovery không lộ account.
- Đăng nhập/đăng xuất/phiên revoked; R1 own profile; Admin bị chặn học vụ; Student shared quota bị từ chối.

## 11. Mã số sinh viên (MSSV) — 2026-11-13

Nguồn: [yêu cầu SC-01…11](../../../inception/requirements/2026-11-13-student-code.md) (đã duyệt) và [kế hoạch functional design](../../plans/functional-design-plan/2026-11-13-u01-student-code-functional-design-plan.md) (người dùng chọn A cho cả Q1–Q8). Phạm vi đã thu hẹp: không có chức năng đổi MSSV (Q6), không có bộ lọc "Sinh viên chưa có MSSV" (Q7).

| Mã | Rule | Nguồn |
|---|---|---|
| BR-U01-100 | MSSV gồm đúng 2 chữ cái Latin và 6 chữ số. Trước khi kiểm, hệ thống cắt khoảng trắng ở hai đầu và đổi chữ cái sang in hoa. Mã luôn được lưu ở dạng đã chuẩn hóa, ví dụ `se123456` lưu thành `SE123456`. Sai định dạng thì báo `INVALID_STUDENT_CODE`. | SC-01, Q1 |
| BR-U01-101 | Một MSSV đã chuẩn hóa chỉ thuộc tối đa một tài khoản; trùng thì báo `STUDENT_CODE_EXISTS`. Database bảo đảm điều này bằng unique index, chỉ áp dụng khi cột có giá trị. Nếu hai thao tác ghi cùng lúc gây trùng thì vẫn trả `STUDENT_CODE_EXISTS`, không lộ tài khoản nào đang giữ mã. | SC-01, FD Q1 |
| BR-U01-102 | Chỉ tài khoản role `STUDENT` được có MSSV. Database có hai check: `role = 'STUDENT' or student_code is null` và check định dạng. Request gửi MSSV cho role khác bị từ chối với lỗi `STUDENT_CODE_NOT_ALLOWED`. Check theo role luôn đúng vì BR-U01-107 không cho đổi role vào hoặc ra khỏi `STUDENT`. | SC-01, SC-04, FD Q1 |
| BR-U01-103 | Tạo tài khoản `STUDENT` thì bắt buộc có MSSV hợp lệ, dù Admin tạo từng tài khoản (F9) hay nhập từ tệp (F10). Thiếu mã thì báo `MISSING_STUDENT_CODE`. | SC-02 |
| BR-U01-104 | $1 Không có chức năng gán mã cho các tài khoản này; mọi sinh viên mới đều có MSSV từ lúc tạo (người dùng chốt 2026-11-14). | SC-02 |
| BR-U01-105 | Admin sửa MSSV bằng `PATCH` sửa tài khoản (F14), dùng chung `version` với các trường khác. Xử lý theo từng trường hợp sau. **Không gửi trường**: giữ nguyên mã. **Gửi đúng mã đang có**: không đổi gì. **Gửi chuỗi rỗng khi chưa có mã**: giữ trống. **Tài khoản đang `PENDING`**: đổi sang mã mới, dùng để sửa lỗi gõ sai. **Tài khoản không còn `PENDING`**: báo `STUDENT_CODE_LOCKED`, kể cả khi tài khoản chưa có mã (không có chức năng gán mã cho tài khoản cũ, 2026-11-14). **Gửi chuỗi rỗng khi đã có mã**: báo `INVALID_STUDENT_CODE`, vì không được xóa trống. **Tài khoản không phải `STUDENT`**: báo `STUDENT_CODE_NOT_ALLOWED`. | SC-02, SC-03, Q6, FD Q2 |
| BR-U01-106 | Ngoài BR-U01-105 và BR-U01-107, không có đường nào khác để đổi MSSV. Sinh viên không tự sửa được MSSV: DTO hồ sơ không có trường này, và request gửi kèm trường này bị từ chối như mọi trường lạ (mở rộng BR-U01-52). | SC-03, SC-05 |
| BR-U01-107 | Đổi role (F11) bị từ chối với lỗi `STUDENT_ROLE_CHANGE_NOT_ALLOWED` khi role hiện tại hoặc role mới là `STUDENT`. Quy tắc này được xét trước BR-U01-64…66. Đổi role giữa `TEACHER`, `SUBJECT_MANAGER` và `ADMIN` vẫn chạy như cũ. Request đổi role không có trường `studentCode`; nếu gửi kèm thì bị từ chối như mọi trường lạ. Lần bị từ chối này không ghi audit (yêu cầu 2026-11-26). | SC-04 (chốt 2026-11-13T15:50:59Z) |
| BR-U01-108 | Nhập tài khoản (F10) có thêm cột tùy chọn `student_code`. Dòng `STUDENT` bắt buộc có giá trị ở cột này; dòng role khác phải để trống. Các lỗi mới theo từng dòng: `MISSING_STUDENT_CODE`, `INVALID_STUDENT_CODE`, `STUDENT_CODE_NOT_ALLOWED`, `DUPLICATE_STUDENT_CODE_IN_FILE`, `STUDENT_CODE_EXISTS`. Tệp không có cột này thì mọi dòng `STUDENT` báo `MISSING_STUDENT_CODE`, các dòng khác vẫn hợp lệ. Hệ thống xét các lỗi hiện có về email, tên và role trước, rồi mới xét lỗi MSSV. | SC-06 |
| BR-U01-109 | Đã bỏ (2026-11-14): không có luồng gán MSSV hàng loạt (F16). | SC-07 |
| BR-U01-110 | Đã bỏ (2026-11-14), cùng với F16. | SC-07 |
| BR-U01-111 | Đã bỏ (2026-11-14), cùng với F16. | SC-07 |
| BR-U01-112 | Ô tìm `q` ở Account List khớp thêm với MSSV, không phân biệt hoa thường, và khớp được một phần mã. `IAccountLookup.findStudents` và `findAccounts` cũng khớp thêm MSSV. Danh sách tài khoản có cột MSSV; tài khoản chưa có mã thì để trống ô. | SC-08 |
| BR-U01-113 | MSSV có trong `AccountContact` và trong hồ sơ. Các unit khác chỉ hiện MSSV trên những màn vốn đã hiện người đó, cho Admin, nhân sự có quyền với lớp, chính sinh viên đó và các sinh viên khác (SC-10, SC-11). Không đưa MSSV vào prompt AI, nội dung thông báo hay email (G2). | SC-10, SC-11, NFR-SC-03 |
| BR-U01-114 | MSSV không dùng để đăng nhập, kích hoạt tài khoản hay đặt lại mật khẩu. Các việc này vẫn chỉ dùng email (BR-U01-04). | G3 |
| BR-U01-115 | Audit chỉ ghi lại thao tác, không ghi giá trị MSSV: `ACCOUNT_CREATED` ghi `studentCodeSet`. `ACCOUNT_UPDATED` đưa `studentCode` vào danh sách trường đã đổi. `ROLE_CHANGED` không đổi, vì đổi role không còn động tới MSSV. `ACCOUNTS_IMPORTED` giữ nguyên. Log ứng dụng cũng không chứa giá trị MSSV. | NFR-SC-01, SECURITY-03 |

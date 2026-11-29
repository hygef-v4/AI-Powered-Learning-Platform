# Kiểm tra lỗi toàn dự án — 2026-11-29

Phạm vi: nhánh `main` tại `aaba1ed4`, working tree sạch. Từ báo cáo lỗi 2026-11-28 đến nay chỉ có commit sửa lỗi `4d4c171a`, commit thêm Javadoc và các script NFR, nên lần này tập trung vào chạy lại toàn bộ bộ kiểm tra, soát lại các thay đổi của `4d4c171a` và quét các mẫu lỗi thường gặp.

## 1. Kết quả chạy tự động

| Hạng mục | Lệnh | Kết quả |
|---|---|---|
| Frontend typecheck | `npm run typecheck` | Sạch, 0 lỗi |
| Frontend lint | `npm run lint` | Sạch, 0 cảnh báo |
| Frontend unit test | `npm test` | 174/174 file, **1338/1338 test pass** |
| Lỗ hổng dependency | `npm audit --omit=dev` | 0 lỗ hổng |
| Backend test | `mvn -o test` | 2580 test: **0 failure**, 7 error, 181 skipped |

7 error backend đều do máy kiểm tra không chạy Docker (Testcontainers báo `Could not find a valid Docker environment`), không phải lỗi logic:
`PracticeFeedbackConcurrencyIntegrationTest`, `GroupRepositoriesIntegrationTest`, `GroupProposalRepositoryIntegrationTest`, `GroupProposalFlowIntegrationTest`, `CrossUnitFlowIntegrationTest`, `PlatformWorkflowIntegrationTest`, `DriveStorageIntegrationTest`. Phần lớn 181 test bị bỏ qua cũng là integration test cần Docker.

## 2. Lỗi còn lại

| # | Mức | Vị trí | Mô tả |
|---|---|---|---|
| 1 | Thấp (i18n) | `frontend/src/features/admindashboard/pages/AdminDashboardPage.tsx:41` | Nhãn `MCP_TOKEN_REVEALED: "Xem token MCP"` viết cứng tiếng Việt, không qua `msg(...)`; vi phạm quy ước §9 (giao diện tiếng Anh sẽ hiện chữ tiếng Việt). Trang Audit đã có khóa dịch `audit.model.labels.viewMcpAgentToken` có thể dùng lại. |
| 2 | Thấp (mã chết) | Cùng dòng trên và `frontend/src/features/audit/model/labels.ts:96` | Backend hiện không phát hành sự kiện audit nào tên `MCP_TOKEN_REVEALED` (không có trong `backend/src/main`), nên hai nhãn này không bao giờ được dùng. Cần xác nhận: hoặc backend thiếu audit khi xem token MCP, hoặc bỏ nhãn thừa. |

Không tìm thấy lỗi mức trung bình hoặc cao.

**Đã xử lý (cùng ngày):**
- Lỗi #1 đã sửa: bỏ dòng `MCP_TOKEN_REVEALED` viết cứng khỏi `SECURITY_LABELS`. Dashboard chỉ hiện loại sự kiện này khi nó bị từ chối (`result = 'DENIED'`, `AuditLogRepository.findSecurity`), nên nhãn dự phòng đã dịch "Bị từ chối: Xem token agent MCP" / "Rejected: View MCP agent token" vừa đúng ngôn ngữ vừa đúng nghĩa hơn. Thêm test trong `tests/features/admindashboard/pages/AdminDashboardPage.test.tsx`.
- Lỗi #2 không phải lỗi: tính năng xem lại token đã bị gỡ ở commit `15563f3e`, và `security-test-instructions.md` yêu cầu các dòng audit `MCP_TOKEN_REVEALED` cũ vẫn đọc được. Giữ nguyên nhãn ở `audit/model/labels.ts`.

## 3. Soát lại commit sửa lỗi `4d4c171a`

| Thay đổi | Đánh giá |
|---|---|
| `EvaluationRepository.listGradebookEvaluations` — dòng đọc nhanh lỗi thì đọc lại qua Jackson | Đúng. Dòng lỗi trả `null`, bị lọc rồi đọc lại bằng `grading_document, version` giống các truy vấn khác. Thứ tự dòng thay đổi nhưng truy vấn gốc không có `order by`, nên không ảnh hưởng. |
| `parseEpochInstant` — nhận chuỗi rỗng, ISO có/không offset | Đúng. Chuỗi không hợp lệ ném `DateTimeException`/`NumberFormatException` và rơi vào đường đọc lại. |
| `groupWorkbook` — cột Trưởng nhóm bỏ giá trị phủ định, nhận theo MSSV trước | Đúng. "Không" chuẩn hóa thành `khong`; "-" rơi về `value.trim()`. Dòng không MSSV, không email trả `NOT_IN_CLASS`. |
| `theme.ts` — gỡ listener trên đúng `MediaQueryList` | Đúng, không rò listener. |
| `FileDropZone` — báo tệp sai loại | Đúng. Chỉ báo khi có `accept`. |

## 4. Quét mẫu lỗi thường gặp

- Listener/interval không dọn khi unmount: các listener còn lại đều được gỡ (luồng SSE trong `NotificationBell` tự đóng; listener kéo thả trong `DocumentEditor` gỡ ở `mouseup`). Không thấy rò.
- `@Transactional` trên method `private`, so sánh chuỗi bằng `==`, `catch` nuốt lỗi rỗng: không có.
- Ngày giờ: `formatVietnamDay`, `DateInput.parseDate`, `convertToLocalInput` đều tính theo UTC/giờ Việt Nam cố định, không phụ thuộc múi giờ trình duyệt.
- Chuỗi tiếng Việt viết cứng trong UI: lần quét đầu chỉ bắt chuỗi có dấu, nên tìm được lỗi #1; các chuỗi có dấu khác là khóa ánh xạ lỗi server (`errorMessages.ts`, `quizzes/model/labels.ts`), từ khóa nhận diện rubric hoặc tên ngôn ngữ, đều hợp lệ. Review PR #165 chỉ ra thêm `UNKNOWN_EMAIL: "Sai email"` (không dấu) trong `REASON_LABELS` của `frontend/src/features/audit/model/labels.ts`, hiện trên dashboard và trang Audit; đã sửa sang khóa `audit.model.labels.wrongEmail` ("Sai email" / "Unknown email"). Quét lại các map nhãn dạng `CODE: "..."`: phần còn lại là tên riêng, mã kỹ thuật hoặc đường dẫn API.

## 5. Chưa kiểm tra

- 7 integration test cần Docker và phần lớn 181 test bị bỏ qua: cần chạy lại trên máy có Docker hoặc CI.
- Không chạy E2E, không chạy thử ứng dụng trên trình duyệt; không chạy script hiệu năng/bảo mật NFR mới thêm.

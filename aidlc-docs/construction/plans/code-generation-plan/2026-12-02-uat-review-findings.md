# Sửa các điểm chốt khi chuẩn bị UAT (2026-12-02)

Nhánh `fix/uat-review-findings`. Người dùng duyệt các điểm 1, 2, 3, 4, 5, 7, 8; điểm 6 do thành viên khác sửa.

- [x] Điểm 5 (KAN-302): cảnh báo khi hoàn tất bài chấm điểm còn câu chưa có rubric (`AssignmentFormPage`, vi/en, test). BR-U07-32.
- [x] Điểm 2 (KAN-304): ghi chú "Chỉ tính các câu có rubric." ở điểm ước tính (`PracticeFeedbackPanel`, vi/en, test). BR-U08-42.
- [x] Vitest assignments và assignmentwork 203/203; typecheck và eslint các tệp đã sửa đạt.
- [x] Bản sao SRS đã sửa: BF-03, BR08, BR13, BR14, BR25, BR27, UC 35, 36, 41, 43, 44, 53 và mô tả màn hình có audit.
- [x] Report 5.5: 27 case không chờ sửa.
- [x] KAN-305: nút "Tạo phiên bản mới" (`QuizDetailPage`), gắn phiên bản mới vào module (`IQuizLifecycleListener.onVersionCreated`, `QuizModuleHandler`), nhãn lỗi `QUIZ_OTHER_VERSION_OPEN`; BR-U10-30, thiết kế U10.
- [x] Backend U10, U11, U13 và ArchitectureTest 413/413 (cả test PostgreSQL); frontend tsc, eslint và vitest quizzes 98/98.
- [x] KAN-305 bấm thử trên trình duyệt ở stack local riêng: đạt.
- [ ] Kiểm thử trên trình duyệt KAN-302, KAN-304.
- [x] Điểm 7 (KAN-303): chốt giữ web, lý do cộng/trừ điểm là tùy chọn; sửa BR-U09-21 và BR17 (bản sao SRS); thêm case 19 vào Report 5.5.
- [ ] Điểm 6 và các case 10, 13, 30: chờ sửa xong.

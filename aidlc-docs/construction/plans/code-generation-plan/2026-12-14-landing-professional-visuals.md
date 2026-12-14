# Landing: hình ảnh chuyên nghiệp hơn cho môi trường đại học · 2026-12-14

Nguồn: nhận xét của giảng viên hướng dẫn: trang đầu có nhiều chuyển động lặp lại, hình 3D trông trẻ con; nên chọn hình hợp với bậc đại học hơn. Người dùng chọn hướng A + B: lấy mockup sản phẩm làm hình chính, nền là sơ đồ kỹ thuật nét mảnh.

Phạm vi: chỉ `frontend/src/features/landing`, bản dịch `landing.pages.LandingPage.*` (vi, en) và test landing. Không đổi route, SEO metadata, JSON-LD hay hành vi đăng nhập.

## Bước

- [x] 1. Hero chia hai cột: chữ bên trái, mockup màn hình chấm bài (danh sách bài nộp, sơ đồ lớp, rubric điểm AI và giảng viên) bên phải. Thẻ "AI đã chấm xong" gắn cố định vào mockup.
- [x] 2. Nền sơ đồ nét mảnh (class diagram, ERD, sequence) tĩnh, mờ, cho hero và phần cuối trang.
- [x] 3. Bỏ vật thể 3D (`GlossyShapes`), chuyển động trôi lơ lửng, nghiêng theo con trỏ (`PointerScene`) và nét vẽ tay (`Doodle`) ở mọi phần.
- [x] 4. Nhãn lợi ích không rơi nảy nữa: xếp hàng tĩnh, hiện dần một lần.
- [x] 5. Typography và nút: chữ tiêu đề bớt đậm, nút bo góc vừa thay cho viên thuốc, khung minh họa bo nhỏ hơn.
- [x] 6. Nội dung hero cụ thể hơn (vi, en), thêm dòng đối tượng sử dụng.
- [x] 7. Cập nhật test landing; chạy vitest, typecheck, lint; xem trên trình duyệt ở 390, 768 và 1440 px, giao diện sáng và tối.

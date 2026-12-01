# U09 — Bổ sung bằng chứng Draw.io cho AI chấm UML

Trạng thái: kế hoạch triển khai. Phạm vi gồm 150 mã của guide UML v0.2.0 và các mục có tên trong skill gốc nhưng chưa có mã. Dùng quy trình rubric, bằng chứng và giảng viên duyệt hiện có của U09.

## Phạm vi đã triển khai trong lượt này

- Bản tóm tắt có vị trí dọc của message, ID cạnh, khung nhận diện được, cạnh trỏ cạnh, dấu hiệu định dạng nhãn, tọa độ hàng/cột và phần tử tương đối. Bản tóm tắt ghi khi bỏ phần tử ẩn và khi bằng chứng của cạnh hoặc thứ tự chưa rõ.
- MCP tiếp tục trả XML gốc của block. `gradingInstructions` lấy từ `GradingPromptBuilder.buildGradingInstructions()` cùng guide đang dùng cho web. Prompt chung phân định XML, thuộc tính, nhãn và nội dung đính kèm là bằng chứng. Web vô hiệu thẻ vai trò và phân định giả trong bản tóm tắt bằng `UntrustedPrompt.escape`.
- Không chạy lại eval theo yêu cầu. Độ phủ còn cần xác nhận riêng với cách vẽ fragment có nhiều operand, UML vẽ thủ công hoặc bảng không có cấu trúc rõ. Trường hợp chưa có đủ căn cứ đi qua review theo rubric.

## Mục tiêu và điều kiện hoàn thành

- Mỗi mã luật có ít nhất một đường kiểm chứng rõ ràng. Bằng chứng đến từ bản tóm tắt XML, văn bản hoặc bảng bài nộp, đề và rubric, sơ đồ liên quan, hoặc quyết định của giảng viên.
- Với luật phụ thuộc vào sơ đồ, một fixture đúng, một fixture sai và ca mơ hồ đại diện phải cho thấy thông tin nào đến được prompt. Khi XML không đủ để kết luận, ghi rõ phần chưa xác định. AI chỉ đặt `requiresReview` cho mục rubric phụ thuộc vào phần đó và nêu `reviewReason`.
- Kết quả chấm phân biệt **vắng thật** với **chưa đọc được**. Không suy ra một ký hiệu vắng nếu nguồn là ảnh, cạnh hở, nhãn bị cắt, hình ẩn chưa xử lý, marker lạ, hoặc chưa gắn được nhãn vẽ rời vào đúng đầu.
- Đề và rubric quyết định phạm vi và điểm. Chấm ký pháp, nội dung nghiệp vụ và nhất quán liên câu theo đúng yêu cầu của rubric. Các luật REVIEW tiếp tục chuyển giảng viên khi cần.
- Prompt mặc định dùng bản tóm tắt ngắn. Các tài liệu nguồn, ảnh mẫu và XML đầy đủ không được gửi kèm qua đường chấm web. Giữ `evidenceBlockId` cho UI và giữ hợp đồng JSON chấm hiện tại.

## Hiện trạng đã kiểm

| Điểm nối | Hành vi cần tính đến |
|---|---|
| [DiagramXml](../../../../backend/src/main/java/edu/aiplatform/assignments/service/DiagramXml.java#L157) | Đọc nhiều trang, giữ nhãn, hình chứa, hai đầu cạnh, nét, marker và nhãn con gắn vào đầu theo x. Bản tóm tắt thiếu thứ tự message trên trang, định dạng có nghĩa và một số quan hệ giữa hình vẽ rời. |
| [DocumentModelService](../../../../backend/src/main/java/edu/aiplatform/assignments/service/DocumentModelService.java#L240) | Dùng cùng parser cho bản tóm tắt kèm ID block của chấm web và bản văn bản của Practice. Giới hạn hiện tại là 60.000 ký tự nội dung tóm tắt mỗi sơ đồ. Loại gợi ý chỉ thuộc tập `USE_CASE`, `CLASS`, `SEQUENCE`, `ACTIVITY`, `ER`, `COMPONENT`, `STATE`, `OTHER`. |
| [GradingPromptBuilder](../../../../backend/src/main/java/edu/aiplatform/grading/service/GradingPromptBuilder.java#L321) và [validator](../../../../backend/src/main/java/edu/aiplatform/grading/service/GradingProposalValidator.java#L91) | Builder gửi guide và bằng chứng theo block. Validator kiểm schema, điểm, rubric, vị trí bằng chứng và một số trường hợp đặc tả tác nhân phụ. Bộ quy tắc ký pháp vẫn do AI diễn giải. |
| [MCP query](../../../../backend/src/main/java/edu/aiplatform/grading/service/GradingMcpQueryService.java#L148) và [MCP batch](../../../../backend/src/main/java/edu/aiplatform/grading/service/GradingMcpBatchService.java) | Cùng guide, nhưng `documentBlocks` phục vụ đường đọc tài liệu hiện có và chứa XML gốc của block sơ đồ. Khi thêm bản tóm tắt chung cần kiểm trang 128 KiB, ngân sách nội dung batch 180 KiB, envelope 240 KiB và cơ chế continuation/fingerprint. |
| [Fixture sequence Workshop](../../../../backend/src/test/resources/ai-eval/grading/swd392-workshop-registration/diagrams/registration-sequence.xml#L16) | Message có `mxGeometry relative="1" y="0"`, vị trí dọc thể hiện qua `exitY` và `entryY` trên lifeline. Lấy `y` của geometry cạnh để sắp message sẽ sai ở fixture này. |
| [Guide và nguồn](../../../../backend/src/main/resources/grading/uml-grading-guide.md) · [Ghi chú Draw.io](../../../../uml-grading-reference/drawio-xml-format.md#11-bản-tóm-tắt-hiện-tại-của-parser) | Guide giải thích ký pháp và ngữ cảnh SWR302/SWD392. Ghi chú Draw.io mô tả những trường XML có thể cung cấp bằng chứng và những cách vẽ cần kiểm tra thêm. |

## Ma trận 150 luật và bằng chứng cần có

Mỗi hàng bao phủ toàn bộ dải mã ghi ở cột đầu. Cột cuối chỉ rõ phần mà parser, đề/rubric hoặc giảng viên chịu trách nhiệm.

| Mã luật | Bằng chứng cần giữ hoặc bổ sung | Cách xử lý khi chấm |
|---|---|---|
| UC-01–UC-16 | Tên, shape, stereotype actor, khung và quan hệ chứa. Nét, marker, đầu nối và nhãn include/extend, note gắn cạnh; giữ đúng kiểu generalization và association. | UC-12–UC-16 cần đề, rubric và luồng nghiệp vụ để xác định cách đặt tên, vai trò, phạm vi, số lượng và quan hệ được yêu cầu. |
| UCS-01–UCS-12 | Giữ tiêu đề, ô bảng, hàng, bước đánh số và ID block của bản đặc tả. | Dùng nội dung đặc tả và mẫu do đề quy định. Đối chiếu actor, trigger và luồng bằng văn bản. |
| CTX-01–CTX-05 | Giữ hình trung tâm, thực thể ngoài, nhãn và hướng luồng, hình lồng và data store. | Cần đề hoặc bài học để biết context kiểu Wiegers/DFD hay COMET. Cùng tên có thể chỉ hai quy ước khác nhau. |
| DFD-01–DFD-09 | Process, store, external entity, tên và chiều luồng. Giữ ID hoặc tên trang, tên tiến trình cha và nhãn cổng vào/ra nếu có. | Kiểm cân bằng theo đúng hai mức. Các quy ước REVIEW vẫn giữ vị trí góp ý. |
| CCD-01–CCD-05 | Lớp hệ thống và lớp ngoài, stereotype hoặc icon, tên quan hệ và bội số gắn đúng đầu. | Giữ bằng chứng actor ↔ external class nếu đề yêu cầu đối chiếu use case. |
| CL-01–CL-20 | Ngăn lớp, chữ nghiêng/gạch chân nếu có nghĩa, visibility, kiểu, constraint, stereotype. Giữ marker, đa ngôi, ownership dot, bội số và cạnh nối association class đến **ID cạnh**. | Giữ yêu cầu theo mức phân tích hoặc thiết kế. Khả năng hiển thị ngăn và bội số không đồng nghĩa với việc rubric yêu cầu chúng. |
| ERD-01–ERD-09 | Hình và marker Chen/crow's foot, quan hệ, bội số, hàng/cột, nhãn hoặc icon PK/FK và kiểu dữ liệu. | Chỉ kết luận FK khi có bằng chứng khai báo, không suy FK chỉ từ tên cột hoặc cạnh. Phân biệt conceptual và logical theo đề. |
| SQ-01–SQ-12 | Lifeline, activation, message có thứ tự và hướng, loại call/reply/create/destroy. Giữ frame, guard, operand, phạm vi lifeline và quan hệ chứa. | Phân biệt thứ tự hình học với thứ tự XML. Chỉ suy thứ tự nếu các đầu nối hoặc geometry cho đủ căn cứ. Nhãn có thể vắng khi luật cho phép. |
| SWD-SEQ-AUTH, SWD-SEQ-LAYER | Thứ tự xác thực, phân quyền và lời gọi nghiệp vụ. Guard, nhánh lỗi và điểm dừng. Tên lifeline và operation liên quan. | Dùng đề, rubric và class diagram đối chứng. Chấp nhận cơ chế tên khác có ý nghĩa tương đương. |
| CM-01–CM-07 | Giữ link và hướng message, số Dewey, nhánh điều kiện, ký hiệu lặp/đồng thời, active object và loại marker. | Dùng loại communication diagram và cấp mô hình để áp dụng ngoại lệ numbering. |
| SM-01–SM-12 | State, initial/final/choice, vùng trực giao, state lồng, chuyển trạng thái và nhãn event/guard/action, entry/exit/timer. | Dùng entity từ đề và mức bắt buộc của rubric. Final state là tùy chọn nếu đề không yêu cầu. |
| STD-01–STD-07 | Kiểu hình state, hướng và nhãn transition. Nếu có state table, giữ tên hàng/cột và ô chuyển. | Dùng quy ước Wiegers hoặc UML theo yêu cầu đề. State table viết trong block bảng đi qua đường đọc bảng. |
| AC-01–AC-07 | Action/object node, initial/final, quyết định/hợp luồng, fork/join và guard. Phân vùng và quan hệ thành viên của partition. | Bằng chứng gồm số cạnh vào/ra và membership. Kiểm mapping về bước use case khi rubric yêu cầu. |
| SW-01–SW-05 | Tên và hướng lane, step, decision, nhãn nhánh và lane của từng step. | Dùng quy ước swimlane Wiegers khi đó là ký pháp của đề. |
| PKG-01–PKG-03 | Shape thư mục, stereotype, package lồng, marker quan hệ và hai đầu nối. | Quy ước COMET áp dụng theo đề. |
| CMP-01–CMP-06 | Component, port, owner của port, ball/socket, tên interface, connector assembly/delegation và marker realization. | Kiểm tương thích từ tên/định nghĩa interface. Cạnh gần một port không tự chứng minh rằng nó nối vào port. |
| DEP-01–DEP-04 | Node, tên, stereotype và constraint, communication path, thành phần nằm trong node nếu có. | Dùng đề để đánh giá loại mạng, instance và nội dung được yêu cầu. |
| X-01–X-09 | Giữ ID block, tiêu đề phần, tên trang, tên thực thể, tác nhân, message và operation. | Ghép sơ đồ với đặc tả hoặc bảng dựa trên liên kết do đề yêu cầu. Không dùng block ở câu khác làm bằng chứng thay thế nếu rubric không yêu cầu đối chiếu. |

Các mục không đánh mã cũng có đường kiểm. Ecosystem map và feature tree cần hệ thống, nhánh và quan hệ chứa. Dialog map cần màn hình, hướng và điều kiện điều hướng. Event list, event-response table, decision table, data dictionary và CRUD matrix dùng trường văn bản, tiêu đề hàng/cột và ô tương ứng. Nếu sinh viên vẽ bảng dưới dạng các cell Draw.io, cần đọc cấu trúc hàng/cột có căn cứ. Decision tree dùng nhánh điều kiện và kết quả ở lá. Bài design pattern cần đoạn code đề cho và quan hệ class, đồng thời giữ các trường hợp OMT chưa chốt để giảng viên xem. Một ảnh không kèm dữ liệu có cấu trúc được chuyển sang review khi rubric cần chi tiết bên trong.

## Các bước triển khai

1. [ ] **Chụp mốc trước khi sửa.** Dùng [DocumentModelServiceTest](../../../../backend/src/test/java/edu/aiplatform/assignments/service/DocumentModelServiceTest.java#L373) và [GradingEvalPipeline](../../../../backend/src/test/java/edu/aiplatform/grading/eval/GradingEvalPipeline.java#L92) để giữ bản tóm tắt hiện tại, kích thước XML gốc, kích thước bằng chứng và model input trên 20 ca thuộc 6 bộ đề. Giữ cùng phiên bản guide, rubric và bài làm. Gắn từng nhóm mã vào fixture sẵn có hoặc fixture cần thêm. Bước này hoàn tất khi cùng đầu vào dựng lại được cùng bản tóm tắt, các trường hợp mất thông tin có fixture cụ thể và có số đo mốc.
2. [ ] **Giữ phần tử, nhãn và liên kết có thể định danh.** Mở rộng thông tin nội bộ lấy từ cell trong `DiagramXml.java`, giữ ID của cả node và cạnh theo từng trang. Dùng parent trước cho group, fragment, region, lane, port và note. Thêm nhãn đầu cạnh và kiểu hiển thị mang nghĩa có thể xác nhận trước khi làm sạch HTML. Giữ kết quả kiểm `edge-to-edge`, marker rỗng/đặc, nhãn bị cắt và cạnh trỏ ID không tồn tại. Với text hoặc hình rời, chỉ gắn khi có đúng một đầu hợp lý dựa trên bằng chứng hình học. Khi nhiều ứng viên, ghi chưa xác định. Kiểm trường hợp đổi thứ tự cell không đổi ý nghĩa, bài cũ vẫn giữ tên và marker, cùng template nguyên văn vẫn được tính đúng khi chấm phần trống.
3. [ ] **Ưu tiên sequence rồi mở rộng nhóm hành vi.** Tính vị trí message từ đầu nối trên lifeline/activation bar, điểm đầu/đích và waypoint có căn cứ. Tọa độ tương đối phải được quy về cùng hệ tọa độ trước khi so. Giữ thứ tự trong từng operand, kèm guard và phạm vi lifeline. Khi tọa độ thiếu hoặc mâu thuẫn, đánh dấu chưa biết thứ tự. Bổ sung lane, region, fork/join, state lồng và nhãn transition dùng chung cấu trúc hiện có. Kiểm fixture Workshop đảo thứ tự cell, cùng message trong hai nhánh, cạnh xiên và cạnh hở. Kết quả cần giữ đúng thứ tự khi hình giữ nguyên và đổi thứ tự khi vị trí message thực sự đổi.
4. [ ] **Mở rộng sơ đồ cấu trúc, phạm vi và bảng.** Tái dùng dữ liệu node/cạnh và quan hệ chứa cho ERD, class, context/DFD, package, component, deployment, communication và các mô hình bổ sung trong ma trận. Giữ vai trò, ngăn lớp, port, PK/FK, store/flow và quan hệ cha/con khi biểu diễn có căn cứ. Với dạng ngoài tập `DiagramType` hiện tại, thêm dấu hiệu từ cấu trúc và ngữ cảnh đề để grader hiểu `OTHER`; chỉ đề xuất thay enum khi có nhu cầu đã chứng minh. Kiểm ERD đúng và thiếu FK, Chen/crow's foot, actor dùng stereotype thay cho hình người, association class nối vào cạnh, port có owner, DFD cân bằng và bảng có hàng/cột rõ.
5. [ ] **Đưa bằng chứng vào đúng luồng.** Cập nhật cách đọc bản tóm tắt trong `GradingPromptBuilder.java`, guide và ghi chú Draw.io. Giữ ID block và thêm ID trang/cell khi cần xác định quan hệ, ưu tiên kiểm soát độ dài theo các dòng hoàn chỉnh. Dùng ngay `DocumentModelService` cho web. Giữ XML gốc ở đường MCP và tiếp tục chia sẻ hướng dẫn chấm với web. Giữ nguyên dữ liệu snapshot và cơ chế phân trang khi xác thực đề xuất. Practice nhận cùng cải tiến qua `toPlainText`; chỉ bổ sung nhắc báo thiếu bằng chứng nếu giữ nguyên hợp đồng góp ý và ước tính điểm hiện có.
6. [ ] **Chạy lại bộ đối chứng và kiểm tiền đề phát hành.** Mỗi nhóm luật có kết quả kiểm bằng chứng trước/sau, ca thông tin không đủ và ca đúng/sai khi có thể. Chạy các nhóm `DocumentModelServiceTest`, `GradingPromptBuilderTest`, `GradingProposalValidatorTest`, `GradingEvalHarnessTest` và test MCP có liên quan. Chạy replay để so phần chuẩn hóa/validator. Sau đó chạy chấm mới A/B theo cấu hình provider đã duyệt để đo ảnh hưởng của bản tóm tắt. Giữ hai bộ nhãn `SYNTHETIC_TEAM` và `LECTURER_VERIFIED` trong báo cáo để biết kết quả nào đến từ giảng viên.

## Kiểm giới hạn và quyết định phát hành

| Kiểm | Tiêu chí |
|---|---|
| Độ phủ | Mọi mã có đường bằng chứng và hành vi khi thiếu. Kiểm các ví dụ hợp lệ, lỗi được xác nhận và đầu vào mơ hồ ở các nhóm có quan hệ/layout phức tạp. |
| Điểm và review | Đối chiếu từng tiêu chí, cờ review, mã luật, vị trí bằng chứng và tỷ lệ cho điểm phần vắng. Kiểm các ca hồi quy hiện có như solid include, luồng chính đơn, actor sai và workshop quyền/bội số/FK. Dùng [ngưỡng eval hiện có](../../build-and-test/ai-grading-evaluation-instructions.md#2-chỉ-số-và-ngưỡng-của-java) làm mốc so sánh, báo cáo riêng theo nguồn nhãn. |
| Chi phí | Đo byte UTF-8 và token đầu vào của prompt đầy đủ theo cùng model, kèm p50, p95 và ca lớn nhất. Báo riêng phần guide, đề/rubric và bằng chứng sơ đồ. So với mốc trước thay đổi và XML đã giải nén. Chốt ngân sách tăng cho phần bằng chứng sau khi có mốc, giữ các giới hạn provider và MCP hiện hành. |
| Bền vững và an toàn | Giữ giới hạn XML/giải nén/số trang hiện có, dùng đường đọc XML an toàn và coi nhãn sinh viên là dữ liệu. Test biên với XML nén nhiều trang, nhãn dài, ký hiệu không hỗ trợ, layer ẩn và block gặp giới hạn. Kiểm phân trang MCP ở biên byte, phiên bản thay đổi và lỗi quá lớn. |
| Xác nhận chuyên môn | Giảng viên duyệt các quy ước môn và bài có nhãn từng mục trước khi kết luận độ chính xác chấm. Bài chỉ có ảnh, bố cục không đọc được hoặc yêu cầu không rõ vẫn có thể về review. |

Các quyết định trong kế hoạch gồm lấy lại bằng chứng trực tiếp từ XML, biểu diễn ngắn theo phần tử/cạnh/trang và thử sequence trước các nhóm có bố cục khác. Chưa đổi schema đầu ra, cách công bố điểm, chính sách học liệu hoặc phạm vi chấm theo rubric. Công sức tương đối lớn nhất nằm ở bước 3–4 vì phải kiểm các biến thể Draw.io thực tế. Bước 1 sẽ cho ước lượng chi tiết và chốt ngưỡng tăng token trước khi mở rộng các nhóm còn lại.

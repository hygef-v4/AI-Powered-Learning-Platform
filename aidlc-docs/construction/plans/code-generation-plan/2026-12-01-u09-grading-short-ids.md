# U09 — Mã ngắn và một chỗ ghi điểm trong đầu ra chấm AI

Trạng thái: xong, chưa commit.

## Mục tiêu

Giảm thời gian chấm AI trên web bằng cách bớt token đầu ra mà model buộc phải viết, không đổi hành vi của hệ thống.

1. **Mã ngắn thay UUID.** Prompt và schema gửi provider dùng mã ngắn (`R1`, `R1.3`, `B12`, `P2`); backend đổi lại UUID trước khi kiểm và lưu.
2. **Một chỗ ghi điểm.** Model ghi điểm ngay trong từng mục `structuredFeedback.items`; backend dựng lại `itemScoresByRubric`.

Số đo hiện tại (bài 12 tiêu chí, `gpt-6-luna`, sau commit `7d45ff0e`): 4.836–5.210 token đầu ra, 33–38 s. Ước tính theo số ký tự: khoảng 54 lần UUID trong đầu ra, 1.000–1.400 token; bảng `itemScoresByRubric` lặp lại 15 mã và 12 điểm. Mục tiêu đo được: dưới 4.000 token đầu ra, khoảng 25–28 s. Đây là ước tính, sẽ đo lại sau khi làm.

## Bất biến (không đổi hành vi)

| Phần | Giữ nguyên |
|---|---|
| Đề xuất lưu trong `grading_proposals.proposal` | Đúng dạng hiện tại: khóa UUID, có `itemScoresByRubric`, `checks`, `score`, `structuredFeedback.items[]` không có trường mới |
| Giao diện, API REST | Không đổi |
| MCP (`read_grading_context`, `record_grading_proposal`, `outputSchema`) | Không đổi, vẫn UUID và bảng điểm như cũ |
| Luật kiểm | `GradingProposalValidator`, `GradingFeedbackValidator` chạy trên đề xuất đã đổi lại UUID, không nới luật nào |
| Task đang chạy lúc deploy | Kết quả còn dạng UUID (task tạo trước khi deploy) vẫn được nhận như cũ |
| Mã block trong bằng chứng | `evidenceBlockId` lưu là UUID block thật hoặc partId như hiện tại |

## Dạng dữ liệu

Một bảng mã cho mỗi lần chấm, dựng **xác định** từ dữ liệu mà cả lúc gửi lẫn lúc nhận kết quả đều có:

- Rubric: `R1..Rn` theo thứ tự trong `evaluation.rubricSnapshot` (toàn bộ rubric, không chỉ rubric còn hoạt động, để mã không đổi khi có câu trống).
- Mục rubric: `R<i>.<j>` theo thứ tự tiêu chí rồi mục trong rubric `R<i>`.
- Phần: `P1..Pm` theo thứ tự `partId` khác nhau của các rubric (`DOCUMENT` cũng là một phần).
- Block: `B1..Bk` theo thứ tự block trong tài liệu bài nộp đầy đủ (trước khi lọc câu trống), để mã ở lúc gửi và lúc nhận giống nhau.

Đề xuất đặt bảng mã trong một lớp `GradingShortIds` (package `grading.service`), có `encode` cho từng loại mã và `decode(JsonNode proposal)` trả đề xuất dạng UUID. Mã lạ (không có trong bảng) giữ nguyên để validator xử lý như hiện nay.

## Các bước

1. [x] **Đo mốc và test mốc.** Ghi lại token đầu ra và thời gian của evaluation `e9903c05-a7b1-47b6-a82c-fd6645030c31` (đã có: 4.836–5.210 token, 33–38 s). Thêm test so sánh đề xuất đã lưu trước/sau (dạng JSON giống hệt) cho một fixture eval.
2. [x] **`GradingShortIds`.** Dựng bảng mã từ rubrics và document; `decode` đổi `rubricId`, `itemId`, `evidenceBlockId`, `sections[].partId` và khóa của `itemScoresByRubric`/`checks` (nếu model vẫn gửi). Test: mã hai chiều, mã lạ giữ nguyên, UUID giữ nguyên (tương thích task cũ), thứ tự ổn định khi lọc câu trống.
3. [x] **Prompt dùng mã ngắn** (`GradingPromptBuilder.buildPrompt`).
   - `rubrics` trong payload thành dạng gọn: `{id: "R1", part: "P1", criteria: [{title, items: [{id: "R1.1", text, points}]}], maxScore}`; bỏ `assignmentId`, `criterionId` khỏi payload.
   - `submission`: dòng `[block <uuid>]` của `toPlainTextWithBlockIds` thành `[B3]` (đổi chuỗi trong builder, không đổi `DocumentModelService`).
   - `blockIds`, `templateBlockIds`, block trong `skeleton` dùng mã B; heading trong skeleton dùng mã P.
   - Câu 12 của `GRADING_INSTRUCTIONS` nói `[B<n>]` thay cho `[block <id>]`, và mã P thay cho partId.
4. [x] **Schema gửi provider** (`buildProviderSchema`, chỉ đường web).
   - `structuredFeedback.items[]`: `rubricId` enum mã R, `itemId` enum mã R.j (giữ bỏ enum như bản sửa `03ffc03b` nếu đo thấy model vẫn chép sai), thêm `points` (number, ≥ 0).
   - Bỏ `itemScoresByRubric` khỏi schema provider; `sections[].partId` enum mã P.
   - `buildOutputSchema` (MCP) giữ nguyên.
5. [x] **Nhận kết quả.** Trong `GradingProposalTransactions.validateAndStoreCallbackPayload` và `GradingEvalPipeline`, gọi `decode` ngay sau `parseProposal`, trước `mergeProposalWithEmptyRubrics` và `sanitizeAndNormalizeProposal`.
   - Dựng `itemScoresByRubric` từ `points` của từng mục rồi xóa `points`, để đề xuất lưu đúng dạng cũ.
   - Nếu payload đã có `itemScoresByRubric` (task cũ, hoặc model vẫn ghi) thì giữ bản đó, không ghi đè.
   - Bước `restoreMistypedItemIds` chạy sau khi đổi mã, như hiện tại.
6. [x] **Ước tính token** (`estimateTokens`, `calculateMaxOutputTokens`): giữ công thức; ghi chú nếu trần đầu ra có thể hạ sau khi đo.
7. [x] **Test hồi quy.**
   - `GradingPromptBuilderTest`, `GradingPromptSchemaTest`, `GradingEvalHarnessTest`, `GradingDiagramIntegrationTest`: cập nhật chỗ khẳng định `[block <id>]`, enum UUID.
   - Test mới: một đầu ra mẫu dạng mã ngắn có `points` qua `decode` + chuẩn hóa ra đúng đề xuất mà đầu ra UUID tương ứng tạo ra trước đây (so JSON).
   - Test task cũ: đầu ra dạng UUID có `itemScoresByRubric` vẫn qua như trước.
   - MCP: `GradingMcpQueryServiceTest`, `GradingMcpBatchServiceTest` không đổi và vẫn đạt.
8. [x] **Đo lại trên localhost.** Khởi động lại backend, chấm lại evaluation ở bước 1 hai lần qua UI, đọc token và thời gian từ `ai_usage_records`; so điểm từng mục với hai lượt trước để thấy chất lượng không đổi.
9. [x] **Toàn bộ test backend** và cập nhật `aidlc-state.md`, `audit.md`.

## Rủi ro

- **Lệch bảng mã giữa lúc gửi và lúc nhận** nếu thứ tự rubric hoặc block thay đổi giữa hai thời điểm. Giảm: bảng mã dựng từ `rubricSnapshot` và tài liệu của chính evaluation (đã khóa theo `submissionHash`); kết quả đến khi bài đã đổi vốn đã bị đánh STALE.
- **Model tự đặt mã lạ** (ví dụ `R1.13`). `decode` giữ nguyên, validator từ chối như hiện nay; `restoreMistypedItemIds` vẫn sửa được ca thiếu đúng một mục.
- **Provider khác (Gemini, Claude)** xử lý schema mới: Gemini bỏ trường không bắt buộc nên `points` phải nằm trong `required`.
- **Chất lượng chấm**: mã ngắn không đổi nội dung bài hay rubric; vẫn cần đo điểm ở bước 8 và chạy eval khi có thể.

## Ngoài phạm vi

Giảm reasoning effort, chấm song song theo câu, đổi model: để sau khi đo kết quả kế hoạch này.

## Kết quả đo (2026-12-01, evaluation e9903c05, `gpt-6-luna`, 2 lượt mỗi bên)

| | Input | Output (reasoning) | Output không tính reasoning | Thời gian | Tổng điểm |
|---|---|---|---|---|---|
| UUID, sau rút gọn nhận xét | 24.837 | 4.836–5.210 (1.579–1.996) | 3.214–3.257 | 33–38 s | 9,43 / 9,42 |
| Mã ngắn | 22.799 | 3.587–4.473 (1.356–2.403) | 2.070–2.231 | 27–35 s | 9,52 / 9,61 |

Phần đầu ra không tính reasoning giảm khoảng 33%; dao động còn lại chủ yếu do reasoning. Mục "tác nhân" đổi 0,60 → 0,89 ở cả hai lượt mã ngắn: XML có cạnh Process Payment → Payment Gateway, nên hai lượt UUID trước đó trừ điểm sai. Toàn bộ backend: 2.810 test đạt.

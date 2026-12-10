package edu.aiplatform.grading.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import edu.aiplatform.assignments.contract.RubricItem;
import edu.aiplatform.assignments.contract.RubricView;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Set;

/** Normalizes and merges AI grading proposal JSON payloads without fabricating missing evidence or scores. */
final class GradingProposalNormalizer {
    private static final BigDecimal ZERO_SCALED = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
    private static final List<String> SUMMARY_ARRAY_FIELDS = List.of(
            "strengths", "improvements", "nextSteps");
    private static final List<String> ITEM_STRING_FIELDS = List.of(
            "rubricId", "itemId", "evidence", "reason",
            "suggestion", "evidenceBlockId", "reviewReason");
    static final String MISSING_EVIDENCE_REVIEW_REASON =
            "AI không nêu bằng chứng cho mục này; giảng viên cần kiểm tra lại.";
    static final String OUT_OF_RANGE_REVIEW_REASON =
            "AI đề xuất điểm ngoài thang của mục; hệ thống đã đưa về giới hạn, giảng viên cần kiểm tra lại.";
    private static final String MISSING_REVIEW_REASON =
            "AI đánh dấu mục này cần kiểm tra nhưng chưa nêu lý do.";

    // Ngăn tạo đối tượng cho lớp chỉ cung cấp các hàm tĩnh.
    private GradingProposalNormalizer() {
    }

    // Dựng đề xuất điểm 0 đầy đủ khi tài liệu không có phần nào cần gửi AI.
    static ObjectNode createZeroProposal(List<RubricView> rubrics, ObjectMapper objectMapper) {
        ObjectNode root = objectMapper.createObjectNode();
        ObjectNode checks = root.putObject("checks");
        ObjectNode scores = root.putObject("itemScoresByRubric");
        ArrayNode sections = root.putArray("sections");
        Set<String> seenPartIds = new HashSet<>();
        ObjectNode structured = initEmptyStructuredFeedback(root);
        ArrayNode items = structured.putArray("items");
        for (RubricView rubric : rubrics) {
            appendZeroRubricEntries(rubric, checks, scores, sections, seenPartIds, items);
        }
        root.put("score", "0.00");
        root.put("feedback", "Bài làm chưa có nội dung (các phần đều để trống).");
        return root;
    }

    // Tạo phiên bản schema và các mảng rỗng cần thiết cho phản hồi cấu trúc.
    private static ObjectNode initEmptyStructuredFeedback(ObjectNode root) {
        ObjectNode structured = root.putObject("structuredFeedback");
        structured.put("schemaVersion", 1);
        ObjectNode summary = structured.putObject("summary");
        summary.putArray("strengths");
        summary.putArray("improvements").add("Bài làm chưa có nội dung (các phần đều để trống).");
        summary.putArray("nextSteps");
        return structured;
    }

    // Điền điểm 0 cho rubric của mục trống và tránh lặp mục trong phản hồi.
    private static void appendZeroRubricEntries(RubricView rubric, ObjectNode checks,
            ObjectNode scores, ArrayNode sections, Set<String> seenPartIds, ArrayNode items) {
        String rId = rubric.rubricId().toString();
        if (!checks.has(rId)) {
            checks.putArray(rId);
        }
        ObjectNode rubricScores = scores.has(rId) && scores.get(rId).isObject()
                ? (ObjectNode) scores.get(rId)
                : scores.putObject(rId);
        if (seenPartIds.add(rubric.partId())) {
            ObjectNode section = sections.addObject();
            section.put("partId", rubric.partId());
            section.put("feedback", "Phần này sinh viên chưa làm bài (để trống).");
        }
        for (var criterion : rubric.criteria()) {
            for (var item : criterion.items()) {
                appendZeroItemEntry(rId, item, rubricScores, items);
            }
        }
    }

    // Thêm điểm 0 và phản hồi tương ứng cho một tiêu chí thuộc mục trống.
    private static void appendZeroItemEntry(String rId, RubricItem item,
            ObjectNode rubricScores, ArrayNode items) {
        String iId = item.itemId().toString();
        rubricScores.put(iId, ZERO_SCALED);
        ObjectNode itemObj = items.addObject();
        itemObj.put("rubricId", rId);
        itemObj.put("itemId", iId);
        itemObj.put("evidence", "Không có nội dung bài làm (để trống).");
        itemObj.put("reason", "Phần này sinh viên chưa làm bài (để trống).");
        itemObj.put("suggestion", "Cần hoàn thành nội dung cho phần này để đạt điểm.");
        itemObj.putNull("evidenceBlockId");
        itemObj.put("requiresReview", false);
        itemObj.putNull("reviewReason");
    }

    /**
     * Sao chép kết quả AI rồi đặt điểm 0 cho rubric của các mục trống. Kết quả đã chấm mục trống (agent MCP đọc cả bài nên
     * có thể chấm cả mục sinh viên bỏ trống) bị bỏ trước khi ghép: điểm, ô đánh dấu, nhận xét mục và nhận xét từng tiêu chí;
     * tổng điểm trừ đi phần điểm đã bỏ để bước kiểm tổng vẫn bắt được tổng sai của chính AI.
     */
    static JsonNode mergeProposalWithEmptyRubrics(JsonNode aiPayload,
            List<RubricView> allRubrics, List<RubricView> emptyRubrics, ObjectMapper objectMapper) {
        if (emptyRubrics == null || emptyRubrics.isEmpty() || aiPayload == null || !aiPayload.isObject()) {
            return aiPayload;
        }
        ObjectNode merged = (ObjectNode) aiPayload.deepCopy();
        ObjectNode checks = ensureObject(merged, "checks");
        ObjectNode scores = ensureObject(merged, "itemScoresByRubric");
        ArrayNode sections = ensureArray(merged, "sections");
        dropGradedEmptyRubrics(merged, checks, scores, sections, emptyRubrics);
        Set<String> existingPartIds = collectExistingPartIds(sections);
        ObjectNode structured = ensureStructuredForMerge(merged);
        ArrayNode items = ensureArray(structured, "items");
        for (RubricView empty : emptyRubrics) {
            appendZeroRubricEntries(empty, checks, scores, sections, existingPartIds, items);
        }
        if (!merged.hasNonNull("score")) {
            merged.put("score", sumRubricScores(allRubrics, scores).toPlainString());
        }
        JsonNode improvementsNode = structured.path("summary").path("improvements");
        if (improvementsNode instanceof ArrayNode impArray && impArray.size() < 5) {
            impArray.add("Các phần để trống đã được tính 0 điểm.");
        }
        return merged;
    }

    // Bỏ phần AI đã chấm cho rubric của mục trống; tổng điểm (nếu có) trừ đi số điểm đã bỏ.
    private static void dropGradedEmptyRubrics(ObjectNode merged, ObjectNode checks, ObjectNode scores,
            ArrayNode sections, List<RubricView> emptyRubrics) {
        Set<String> rubricIds = new HashSet<>();
        Set<String> partIds = new HashSet<>();
        for (RubricView rubric : emptyRubrics) {
            rubricIds.add(rubric.rubricId().toString());
            partIds.add(rubric.partId());
        }
        BigDecimal dropped = BigDecimal.ZERO;
        for (String rId : rubricIds) {
            checks.remove(rId);
            JsonNode removed = scores.remove(rId);
            if (removed != null && removed.isObject()) {
                for (JsonNode value : removed) {
                    if (value.isNumber()) {
                        dropped = dropped.add(value.decimalValue());
                    }
                }
            }
        }
        removeWhere(sections, section -> partIds.contains(section.path("partId").asText("")));
        JsonNode items = merged.path("structuredFeedback").path("items");
        if (items instanceof ArrayNode itemArray) {
            removeWhere(itemArray, item -> rubricIds.contains(item.path("rubricId").asText("")));
        }
        JsonNode score = merged.get("score");
        if (dropped.signum() != 0 && score != null && !score.isNull()) {
            try {
                BigDecimal total = score.isNumber() ? score.decimalValue() : new BigDecimal(score.asText().trim());
                merged.put("score", total.subtract(dropped).setScale(2, RoundingMode.HALF_UP).toPlainString());
            } catch (NumberFormatException ex) {
                // Tổng không đọc được: để nguyên cho bước kiểm báo lỗi như trước.
            }
        }
    }

    private static void removeWhere(ArrayNode array, java.util.function.Predicate<JsonNode> test) {
        for (Iterator<JsonNode> it = array.elements(); it.hasNext();) {
            if (test.test(it.next())) {
                it.remove();
            }
        }
    }

    // Lập tập ID mục đã có trong đề xuất để bước ghép không thêm trùng.
    private static Set<String> collectExistingPartIds(ArrayNode sections) {
        Set<String> existingPartIds = new HashSet<>();
        for (JsonNode section : sections) {
            existingPartIds.add(section.path("partId").asText(""));
        }
        return existingPartIds;
    }

    // Bổ sung các trường cấu trúc còn thiếu để có thể ghép phản hồi mục trống.
    private static ObjectNode ensureStructuredForMerge(ObjectNode merged) {
        ObjectNode structured = ensureObject(merged, "structuredFeedback");
        if (!structured.has("schemaVersion")) {
            structured.put("schemaVersion", 1);
        }
        if (!structured.has("summary") || !structured.get("summary").isObject()) {
            ObjectNode sum = structured.putObject("summary");
            sum.putArray("strengths");
            sum.putArray("improvements");
            sum.putArray("nextSteps");
        }
        return structured;
    }

    // Tính tổng từ điểm từng mục của rubric thay vì dùng tổng do AI tự cộng.
    private static BigDecimal sumRubricScores(List<RubricView> rubrics, ObjectNode scores) {
        BigDecimal totalScore = ZERO_SCALED;
        if (rubrics == null || scores == null) {
            return totalScore;
        }
        for (RubricView rubric : rubrics) {
            JsonNode rubricScores = scores.path(rubric.rubricId().toString());
            for (var criterion : rubric.criteria()) {
                for (var item : criterion.items()) {
                    JsonNode val = rubricScores.path(item.itemId().toString());
                    if (val.isNumber()) {
                        totalScore = totalScore.add(
                                val.decimalValue().setScale(2, RoundingMode.HALF_UP));
                    }
                }
            }
        }
        return totalScore.setScale(2, RoundingMode.HALF_UP);
    }

    // Chuẩn hóa dữ liệu JSON của đề xuất trước khi kiểm quy tắc theo rubric và bằng chứng.
    static JsonNode sanitizeAndNormalizeProposal(JsonNode payload,
            List<RubricView> rubrics, Set<String> validBlockIds, ObjectMapper objectMapper) {
        if (payload == null || !payload.isObject()) {
            return payload;
        }
        ObjectNode merged = (ObjectNode) payload;
        // Sửa mã mục chép sai trước, để làm tròn điểm và dựng checks đọc đúng khóa.
        restoreMistypedItemIds(merged, rubrics);
        normalizeScoresAndSyncOmittedChecks(merged, rubrics);
        normalizeExistingChecks(merged);
        normalizeTopLevelScore(merged, rubrics);
        trimTextField(merged, "feedback");
        trimSections(merged);
        trimStructuredFeedback(merged, validBlockIds);
        return merged;
    }

    /**
     * Model có lúc chép sai một UUID mục rubric (task 0acedd4c, 2026-12-01). Rubric chỉ thiếu đúng một mục và chỉ có đúng
     * một nhận xét mang mã lạ thì đó là mục bị chép sai; nhiều hơn thì giữ nguyên để validator từ chối, không đoán.
     */
    private static void restoreMistypedItemIds(ObjectNode merged, List<RubricView> rubrics) {
        if (rubrics == null || !(merged.at("/structuredFeedback/items") instanceof ArrayNode items)) {
            return;
        }
        for (RubricView rubric : rubrics) {
            Set<String> expected = new HashSet<>();
            if (rubric.criteria() != null) {
                rubric.criteria().forEach(criterion -> criterion.items()
                        .forEach(item -> expected.add(item.itemId().toString())));
            }
            Set<String> missing = new HashSet<>(expected);
            List<ObjectNode> unknown = new java.util.ArrayList<>();
            boolean duplicated = false;
            for (JsonNode node : items) {
                if (node instanceof ObjectNode feedback
                        && rubric.rubricId().toString().equalsIgnoreCase(feedback.path("rubricId").asText())) {
                    String itemId = feedback.path("itemId").asText().toLowerCase(java.util.Locale.ROOT);
                    if (!expected.contains(itemId)) {
                        unknown.add(feedback);
                    } else if (!missing.remove(itemId)) {
                        // Mã hợp lệ bị lặp: không đoán mục nào là bản chép sai, để validator từ chối.
                        duplicated = true;
                    }
                }
            }
            if (!duplicated && missing.size() == 1 && unknown.size() == 1) {
                String wrongId = unknown.get(0).path("itemId").asText();
                String itemId = missing.iterator().next();
                unknown.get(0).put("itemId", itemId);
                // Điểm đọc từ points (mã ngắn) nằm dưới mã sai: chuyển sang mã đúng nếu mục đó chưa có điểm.
                if (merged.path("itemScoresByRubric").path(rubric.rubricId().toString()) instanceof ObjectNode scores
                        && scores.has(wrongId) && !scores.has(itemId)) {
                    scores.set(itemId, scores.remove(wrongId));
                }
            }
        }
    }

    // Chuẩn hóa bảng điểm và bổ sung danh sách mục được đánh dấu nếu AI bỏ trường đó.
    private static void normalizeScoresAndSyncOmittedChecks(ObjectNode merged,
            List<RubricView> rubrics) {
        if (!(merged.get("itemScoresByRubric") instanceof ObjectNode scores)) {
            return;
        }
        if (rubrics == null || rubrics.isEmpty()) {
            return;
        }
        ObjectNode checks = merged.get("checks") instanceof ObjectNode c ? c : merged.putObject("checks");
        for (RubricView rubric : rubrics) {
            String rId = rubric.rubricId().toString();
            if (!(scores.get(rId) instanceof ObjectNode rubricScores)) {
                continue;
            }
            for (String clamped : roundItemScores(rubric, rubricScores)) {
                flagForReview(merged, rId, clamped, OUT_OF_RANGE_REVIEW_REASON);
            }
            // checks chỉ hợp lệ khi đúng bằng các mục đạt điểm tối đa: dựng lại từ điểm thay vì từ chối cả đề xuất khi
            // AI đánh dấu lệch (PROPOSAL_CHECKS_MISMATCH, 2026-12-10).
            syncOmittedRubricChecks(rubric, rubricScores, checks.putArray(rId));
        }
    }

    /**
     * Điểm mục được làm tròn HALF_UP về 2 chữ số thập phân (0.125 là nửa của 0.25, 0.05000000000000001 do số thực, kể
     * cả điểm AI ghi dạng chuỗi "1.5"). Ngoài [0, tối đa] thì đưa về biên và trả mã mục để đánh dấu cần rà soát, thay vì
     * để cả đề xuất bị từ chối (đổi G4 ngày 2026-12-10: đề xuất bị loại ở ITEM_SCORES dù các mục khác chấm đúng).
     */
    private static List<String> roundItemScores(RubricView rubric, ObjectNode rubricScores) {
        List<String> clamped = new java.util.ArrayList<>();
        for (var criterion : rubric.criteria()) {
            for (var item : criterion.items()) {
                String iId = item.itemId().toString();
                JsonNode scoreNode = rubricScores.get(iId);
                if (scoreNode == null || item.points() == null) {
                    continue;
                }
                BigDecimal value;
                try {
                    value = scoreNode.isNumber() ? scoreNode.decimalValue()
                            : scoreNode.isTextual() ? new BigDecimal(scoreNode.asText().trim()) : null;
                } catch (NumberFormatException notNumber) {
                    value = null;
                }
                if (value == null) {
                    continue;
                }
                BigDecimal rounded = value.setScale(2, RoundingMode.HALF_UP);
                if (rounded.signum() < 0 || rounded.compareTo(item.points()) > 0) {
                    rounded = (rounded.signum() < 0 ? BigDecimal.ZERO : item.points()).setScale(2, RoundingMode.HALF_UP);
                    clamped.add(iId);
                }
                rubricScores.put(iId, rounded);
            }
        }
        return clamped;
    }

    // Đánh dấu nhận xét của một mục là cần giảng viên rà soát, giữ lý do có sẵn nếu AI đã nêu.
    private static void flagForReview(ObjectNode merged, String rubricId, String itemId, String reason) {
        if (!(merged.at("/structuredFeedback/items") instanceof ArrayNode items)) {
            return;
        }
        for (JsonNode node : items) {
            if (node instanceof ObjectNode feedback
                    && rubricId.equalsIgnoreCase(feedback.path("rubricId").asText().strip())
                    && itemId.equalsIgnoreCase(feedback.path("itemId").asText().strip())) {
                feedback.put("requiresReview", true);
                String prior = feedback.path("reviewReason").isTextual()
                        ? feedback.path("reviewReason").asText().strip() : "";
                String combined = prior.isEmpty() || prior.contains(reason) ? (prior.isEmpty() ? reason : prior)
                        : reason + " " + prior;
                // Lý do hệ thống đứng trước để không bị cắt khi chạm giới hạn độ dài của validator.
                int max = GradingFeedbackValidator.MAX_REVIEW_REASON_LENGTH;
                feedback.put("reviewReason", combined.length() > max ? combined.substring(0, max) : combined);
            }
        }
    }

    // Suy ra mục checklist từ điểm đã có trong rubric khi phải tạo lại checklist.
    private static void syncOmittedRubricChecks(RubricView rubric, ObjectNode rubricScores,
            ArrayNode syncedChecks) {
        for (var criterion : rubric.criteria()) {
            for (var item : criterion.items()) {
                String iId = item.itemId().toString();
                JsonNode scoreNode = rubricScores.get(iId);
                if (scoreNode != null && scoreNode.isNumber()) {
                    BigDecimal scaled = scoreNode.decimalValue();
                    BigDecimal maxPoints = item.points() != null
                            ? item.points()
                            : ZERO_SCALED;
                    if (scaled.compareTo(BigDecimal.ZERO) >= 0 && scaled.compareTo(maxPoints) == 0) {
                        syncedChecks.add(iId);
                    }
                }
            }
        }
    }

    // Chuẩn hóa danh sách mục được đánh dấu ở từng rubric đã có trong payload.
    private static void normalizeExistingChecks(ObjectNode merged) {
        if (!(merged.get("checks") instanceof ObjectNode checks)) {
            return;
        }
        checks.fields().forEachRemaining(entry -> {
            if (entry.getValue() instanceof ArrayNode arr) {
                trimArrayStrings(arr);
            }
        });
    }

    // Tổng điểm luôn tính lại từ điểm từng mục; tổng AI tự cộng lệch không còn làm hỏng đề xuất (TOTAL_MISMATCH,
    // 2026-12-10). Không có bảng điểm mục thì chỉ chuẩn hóa cách viết để validator xử lý.
    private static void normalizeTopLevelScore(ObjectNode merged, List<RubricView> rubrics) {
        if (merged.get("itemScoresByRubric") instanceof ObjectNode itemScores && rubrics != null && !rubrics.isEmpty()) {
            merged.put("score", sumRubricScores(rubrics, itemScores).toPlainString());
            return;
        }
        JsonNode scoreNode = merged.get("score");
        if (scoreNode != null && !scoreNode.isNull()) {
            if (scoreNode.isTextual()) {
                merged.put("score", scoreNode.asText().trim());
            } else if (scoreNode.isNumber()) {
                merged.put("score",
                        scoreNode.decimalValue().toPlainString());
            }
        }
    }

    // Bỏ khoảng trắng thừa trong các trường chữ của phản hồi theo mục.
    private static void trimSections(ObjectNode merged) {
        if (!(merged.get("sections") instanceof ArrayNode sections)) {
            return;
        }
        for (JsonNode section : sections) {
            if (section instanceof ObjectNode sectionObj) {
                trimTextField(sectionObj, "partId");
                trimTextField(sectionObj, "feedback");
            }
        }
    }

    // Chuẩn hóa phản hồi cấu trúc và đối chiếu tham chiếu bằng chứng với tập block hợp lệ.
    private static void trimStructuredFeedback(ObjectNode merged, Set<String> validBlockIds) {
        if (!(merged.get("structuredFeedback") instanceof ObjectNode structured)) {
            return;
        }
        if (structured.get("summary") instanceof ObjectNode summary) {
            for (String field : SUMMARY_ARRAY_FIELDS) {
                if (summary.get(field) instanceof ArrayNode arr) {
                    trimArrayStrings(arr);
                }
            }
        }
        if (structured.get("items") instanceof ArrayNode items) {
            for (JsonNode itemNode : items) {
                if (itemNode instanceof ObjectNode itemObj) {
                    for (String field : ITEM_STRING_FIELDS) {
                        trimTextField(itemObj, field);
                    }
                    dropUnknownEvidenceBlock(itemObj, validBlockIds);
                    completeReviewFeedback(itemObj);
                }
            }
        }
    }

    /** Mã block AI chỉ sai hoặc rỗng thì bỏ vị trí đó, giữ lời giải thích, thay vì để cả đề xuất bị từ chối. */
    private static void dropUnknownEvidenceBlock(ObjectNode itemObj, Set<String> validBlockIds) {
        JsonNode blockId = itemObj.get("evidenceBlockId");
        if (blockId != null && blockId.isTextual() && validBlockIds != null
                && (blockId.asText().isBlank() || !validBlockIds.contains(blockId.asText()))) {
            itemObj.putNull("evidenceBlockId");
        }
    }

    /** Adds a review flag or reason when AI leaves review information incomplete. */
    private static void completeReviewFeedback(ObjectNode itemObj) {
        JsonNode review = itemObj.path("requiresReview");
        if (!review.isBoolean()) {
            return;
        }
        boolean missingEvidence = isMissingText(itemObj.path("evidence"));
        if (missingEvidence) {
            itemObj.putNull("evidence");
            itemObj.put("requiresReview", true);
        }
        if ((missingEvidence || review.booleanValue()) && isMissingText(itemObj.path("reviewReason"))) {
            itemObj.put("reviewReason", missingEvidence ? MISSING_EVIDENCE_REVIEW_REASON : MISSING_REVIEW_REASON);
        }
    }

    // Xem trường thiếu, null hoặc chuỗi trắng là chưa có nội dung.
    private static boolean isMissingText(JsonNode value) {
        return value.isMissingNode() || value.isNull() || (value.isTextual() && value.asText().isBlank());
    }

    // Sửa khoảng trắng tại chỗ cho trường JSON kiểu chuỗi.
    private static void trimTextField(ObjectNode node, String fieldName) {
        JsonNode value = node.get(fieldName);
        if (value != null && value.isTextual()) {
            node.put(fieldName, value.asText().trim());
        }
    }

    // Chuẩn hóa các phần tử chuỗi trong mảng tại chỗ, giữ các kiểu khác.
    private static void trimArrayStrings(ArrayNode arrayNode) {
        for (int i = 0; i < arrayNode.size(); i++) {
            JsonNode element = arrayNode.get(i);
            if (element != null && element.isTextual()) {
                arrayNode.set(i, arrayNode.textNode(element.asText().trim()));
            }
        }
    }

    // Lấy object con hiện có hoặc tạo object để ghi trường tiếp theo.
    private static ObjectNode ensureObject(ObjectNode parent, String fieldName) {
        return parent.path(fieldName) instanceof ObjectNode obj ? obj : parent.putObject(fieldName);
    }

    // Lấy mảng con hiện có hoặc tạo mảng để nối phần tử.
    private static ArrayNode ensureArray(ObjectNode parent, String fieldName) {
        return parent.path(fieldName) instanceof ArrayNode arr ? arr : parent.putArray(fieldName);
    }
}

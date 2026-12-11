package edu.aiplatform.grading.service;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import edu.aiplatform.assignments.contract.*;
import edu.aiplatform.shared.error.ApiException;
import java.math.BigDecimal;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class GradingProposalValidatorTest {
    final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();
    final UUID rid = UUID.randomUUID(), iid = UUID.randomUUID();

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "Actor phụ (Chủ sân, Cổng thanh toán) ghi đúng | true",
        "Actor phụ (ví dụ Chủ sân, Cổng thanh toán) ghi đúng | false",
        "Actor phụ (Chủ sân hoặc Admin) ghi đúng | false",
        "Actor phụ (Chủ sân) ghi đúng nếu có | false"
    })
    void onlyHoldsFullCreditForExplicitActorLists(String itemText, boolean requiresReview) throws Exception {
        var rubric = new RubricView(rid, UUID.randomUUID(), "DOCUMENT",
                List.of(new RubricCriterion(UUID.randomUUID(), "Đặc tả", "", CriterionKind.TEXT,
                        List.of(new RubricItem(iid, itemText, BigDecimal.ONE)))), BigDecimal.ONE);
        var document = new DocumentModel(List.of(new DocumentBlock(UUID.randomUUID(), BlockOrigin.STUDENT,
                BlockType.TABLE, objectMapper.readTree("""
                        {"rows":[[{"runs":[{"text":"Tác nhân phụ"}]},{"runs":[{"text":"Admin"}]}]]}
                        """))));
        ObjectNode payload = complete(objectMapper.valueToTree(Map.of(
                "checks", Map.of(rid, List.of(iid)), "score", "1")));
        var reviewed = new GradingProposalValidator(objectMapper).flagProposalEvidenceForReview(
                payload, List.of(rubric), document, null, List.of(new DocumentPart("DOCUMENT", null, List.of(), "")));
        assertThat(reviewed.at("/structuredFeedback/items/0/requiresReview").asBoolean())
                .isEqualTo(requiresReview);
    }

    @ParameterizedTest
    @CsvSource({"false, 1, true, false", "true, 1, false, false", "false, 0, false, false", "false, 1, true, true"})
    void pointsEarnedFromAnUnchangedTemplateDiagramGoToReview(boolean drawn, String score, boolean requiresReview,
            boolean upperCaseScoreKeys)
            throws Exception {
        // Sơ đồ mẫu của đề còn nguyên không phải bài làm, nên điểm dương dựa vào nó cần giảng viên xem (recheck 2026-12-01).
        UUID diagramId = UUID.randomUUID();
        var template = new DocumentBlock(diagramId, BlockOrigin.TEACHER, BlockType.DIAGRAM,
                objectMapper.readTree("{\"diagramType\":\"CLASS\",\"xml\":\"<mxGraphModel/>\"}"));
        var submitted = drawn ? new DocumentBlock(diagramId, BlockOrigin.TEACHER, BlockType.DIAGRAM,
                objectMapper.readTree("{\"diagramType\":\"CLASS\",\"xml\":\"<mxGraphModel><root/></mxGraphModel>\"}"))
                : template;
        var rubric = new RubricView(rid, UUID.randomUUID(), "DOCUMENT",
                List.of(new RubricCriterion(UUID.randomUUID(), "Class", "", CriterionKind.TEXT,
                        List.of(new RubricItem(iid, "Lớp đúng", BigDecimal.ONE)))), BigDecimal.ONE);
        ObjectNode payload = complete(objectMapper.valueToTree(Map.of("score", score)));
        ((ObjectNode) payload.at("/structuredFeedback/items/0")).put("evidenceBlockId", diagramId.toString());
        if (upperCaseScoreKeys) {
            // Agent MCP viết UUID hoa ở itemScoresByRubric, chữ thường ở structuredFeedback (review PR #174).
            payload.set("itemScoresByRubric", objectMapper.valueToTree(Map.of(rid.toString().toUpperCase(),
                    Map.of(iid.toString().toUpperCase(), new BigDecimal(score)))));
        }
        var reviewed = new GradingProposalValidator(objectMapper).flagProposalEvidenceForReview(payload,
                List.of(rubric), new DocumentModel(List.of(submitted)), new DocumentModel(List.of(template)),
                List.of(new DocumentPart("DOCUMENT", null, List.of(), "")));
        assertThat(reviewed.at("/structuredFeedback/items/0/requiresReview").asBoolean()).isEqualTo(requiresReview);
    }

    @ParameterizedTest
    @CsvSource({"TEACHER, PARAGRAPH, 1, true", "TEACHER, PARAGRAPH, 0, false", "TEACHER, HEADING, 1, false",
            "STUDENT, PARAGRAPH, 1, false"})
    void pointsEarnedFromTheAssignmentsOwnTextGoToReview(BlockOrigin origin, BlockType type, String score,
            boolean requiresReview) throws Exception {
        // Gemini trích lời đề làm minh chứng và cho điểm tối đa bài lạc đề (retest 2026-12-11).
        var block = new DocumentBlock(UUID.randomUUID(), origin, type, objectMapper.readTree("{\"text\":\"Đáp án\"}"));
        var rubric = new RubricView(rid, UUID.randomUUID(), "DOCUMENT",
                List.of(new RubricCriterion(UUID.randomUUID(), "Answer", "", CriterionKind.TEXT,
                        List.of(new RubricItem(iid, "Trả lời đúng", BigDecimal.ONE)))), BigDecimal.ONE);
        ObjectNode payload = complete(objectMapper.valueToTree(Map.of("score", score)));
        ((ObjectNode) payload.at("/structuredFeedback/items/0")).put("evidenceBlockId", block.id().toString());

        var reviewed = new GradingProposalValidator(objectMapper).flagProposalEvidenceForReview(payload,
                List.of(rubric), new DocumentModel(List.of(block)), new DocumentModel(List.of(block)),
                List.of(new DocumentPart("DOCUMENT", null, List.of(), "")));

        assertThat(reviewed.at("/structuredFeedback/items/0/requiresReview").asBoolean()).isEqualTo(requiresReview);
    }

    @Test
    void aDuplicatedValidItemIdIsNotRewrittenIntoTheMissingItem() throws Exception {
        // Review PR #176: AI lặp mục A và bỏ mục B; bản trùng không được âm thầm đổi thành B mà phải bị từ chối.
        UUID other = UUID.randomUUID();
        var rubric = new RubricView(rid, UUID.randomUUID(), "DOCUMENT", List.of(new RubricCriterion(UUID.randomUUID(),
                "C", "", CriterionKind.TEXT, List.of(new RubricItem(iid, "A", BigDecimal.ONE),
                        new RubricItem(other, "B", BigDecimal.ONE)))), new BigDecimal("2"));
        String item = """
                {"rubricId":"%s","itemId":"%s","evidence":"e","reason":"r","suggestion":null,"evidenceBlockId":null,"requiresReview":false,"reviewReason":null}"""
                .formatted(rid, iid);
        var payload = objectMapper.readTree("""
                {"itemScoresByRubric":{"%s":{"%s":1,"%s":0}},"feedback":"ok","sections":[],"structuredFeedback":{"schemaVersion":1,"summary":{"strengths":[],"improvements":[],"nextSteps":[]},"items":[%s,%s]}}
                """.formatted(rid, iid, other, item, item));

        var normalized = GradingPromptBuilder.sanitizeAndNormalizeProposal(payload, List.of(rubric), Set.of(), objectMapper);

        assertThat(normalized.at("/structuredFeedback/items/1/itemId").asText()).isEqualTo(iid.toString());
        assertThatThrownBy(() -> new GradingProposalValidator(objectMapper).validateProposal(normalized, List.of(rubric),
                Set.of())).isInstanceOf(ApiException.class);
    }

    @Test
    void newProposalsRequireExplicitScoresAndEvidenceForEveryItem() {
        var validator = new GradingProposalValidator(objectMapper);
        ObjectNode payload = objectMapper.valueToTree(Map.of("checks", Map.of(), "score", "0"));
        assertThatThrownBy(() -> validator.validateProposal(payload, rubric())).isInstanceOf(ApiException.class);
        payload.set("itemScoresByRubric", objectMapper.valueToTree(Map.of(rid, Map.of(iid, BigDecimal.ZERO))));
        assertThatThrownBy(() -> validator.validateProposal(payload, rubric())).isInstanceOf(ApiException.class);
        payload.putNull("structuredFeedback");
        assertThatThrownBy(() -> validator.validateProposal(payload, rubric())).isInstanceOf(ApiException.class);
        payload.set("structuredFeedback", objectMapper.valueToTree(Map.of("schemaVersion", 1,
                "summary", Map.of("strengths", List.of(), "improvements", List.of(), "nextSteps", List.of()),
                "items", List.of(Map.of("rubricId", rid, "itemId", iid, "evidence", "Required work is absent",
                        "reason", "No matching answer", "requiresReview", false)))));
        assertThat(validator.validateProposal(payload, rubric()).score()).isEqualByComparingTo("0");
        payload.set("itemScoresByRubric", objectMapper.valueToTree(Map.of(rid, Map.of())));
        assertThatThrownBy(() -> validator.validateProposal(payload, rubric())).isInstanceOf(ApiException.class);
    }

    private ObjectNode complete(ObjectNode payload) {
        if (!payload.has("itemScoresByRubric")) payload.set("itemScoresByRubric",
                objectMapper.valueToTree(Map.of(rid, Map.of(iid, new BigDecimal(payload.path("score").asText())))));
        payload.set("structuredFeedback", objectMapper.valueToTree(Map.of("schemaVersion", 1,
                "summary", Map.of("strengths", List.of(), "improvements", List.of(), "nextSteps", List.of()),
                "items", List.of(Map.of("rubricId", rid, "itemId", iid, "evidence", "Observed answer",
                        "reason", "Matches awarded points", "requiresReview", false)))));
        return payload;
    }

    @Test
    void rejectionDiagnosticsIdentifyValidationStageWithoutEchoingProviderContent() {
        assertThat(GradingProposalValidator.buildRejectionDiagnostic(
                ApiException.createBadRequest("INVALID_AI_PROPOSAL", "Checks must match full-credit item scores")))
                .isEqualTo("PROPOSAL_CHECKS_MISMATCH");
        assertThat(GradingProposalValidator.buildRejectionDiagnostic(
                ApiException.createBadRequest("INVALID_AI_PROPOSAL", "Unknown evidenceBlockId: private-provider-content")))
                .isEqualTo("FEEDBACK_UNKNOWN_EVIDENCE_BLOCK");
        assertThat(GradingProposalValidator.buildRejectionDiagnostic(
                ApiException.createBadRequest("INVALID_AI_PROPOSAL", "AI structuredFeedback must provide feedback for every rubric item")))
                .isEqualTo("FEEDBACK_ITEM_COVERAGE");
        assertThat(GradingProposalValidator.buildRejectionDiagnostic(
                ApiException.createBadRequest("INVALID_AI_PROPOSAL", "private-provider-content")))
                .isEqualTo("PROPOSAL_SCHEMA_MISMATCH");
    }

    @Test
    void rubricItemWithoutPointsIsReportedInsteadOfFailingWithANullPointer() throws Exception {
        // Codex 2026-12-10: mục rubric points=null làm validator ném NullPointerException ở ITEM_SCORES.
        UUID missing = UUID.randomUUID();
        var rubrics = List.of(new RubricView(rid, UUID.randomUUID(), "p", List.of(new RubricCriterion(
                UUID.randomUUID(), "c", "", CriterionKind.values()[0],
                List.of(new RubricItem(iid, "i", BigDecimal.ONE), new RubricItem(missing, "Chưa có điểm", null)))),
                BigDecimal.ONE));
        var payload = objectMapper.readTree("""
                {"checks":{"%s":["%s"]},"itemScoresByRubric":{"%s":{"%s":1,"%s":0}},"score":"1.00"}
                """.formatted(rid, iid, rid, iid, missing));

        assertThatThrownBy(() -> new GradingProposalValidator(objectMapper).validateProposal(payload, rubrics))
                .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(
                        GradingProposalValidator.buildRejectionDiagnostic(ex)).isEqualTo("RUBRIC_ITEM_MISSING_POINTS"));
    }

    List<RubricView> rubric() {
        return List.of(new RubricView(
                rid, UUID.randomUUID(), "p", List.of(new RubricCriterion(UUID.randomUUID(), "c", "",
                        CriterionKind.values()[0], List.of(new RubricItem(iid, "i", BigDecimal.ONE)))),
                BigDecimal.ONE));
    }

    @Test
    void acceptsKnownChecklistAndRejectsUnknownIdsAndWrongTotals() {
        var validator = new GradingProposalValidator(objectMapper);
        var checks = Map.of(rid.toString(), List.of(iid.toString()));
        assertThat(validator.validateProposal(
                complete(objectMapper.valueToTree(Map.of("checks", checks, "score", "1", "feedback", "ok", "sections", List.of()))),
                rubric()).score()).isEqualByComparingTo("1");
        assertThatThrownBy(() -> validator.validateProposal(objectMapper.valueToTree(Map.of("checks", checks, "score", "2")), rubric()))
                .isInstanceOf(RuntimeException.class);
        assertThatThrownBy(() -> validator.validateProposal(
                objectMapper.valueToTree(
                        Map.of("checks", Map.of(rid.toString(), List.of(UUID.randomUUID().toString())), "score", "1")),
                rubric())).isInstanceOf(RuntimeException.class);
    }

    @Test
    void rejectsDuplicateChecksAndNonObjectPayload() {
        var validator = new GradingProposalValidator(objectMapper);
        assertThatThrownBy(
                () -> validator.validateProposal(
                        objectMapper.valueToTree(Map.of("checks",
                                Map.of(rid.toString(), List.of(iid.toString(), iid.toString())), "score", "1")),
                        rubric()))
                .isInstanceOf(RuntimeException.class);
        assertThatThrownBy(() -> validator.validateProposal(objectMapper.valueToTree("not a proposal"), rubric()))
                .isInstanceOf(RuntimeException.class);
    }

    @Test
    void validatesFractionalProposalsUsingItemScoresAndRejectsForgedTotals() {
        var validator = new GradingProposalValidator(objectMapper);
        var payload = objectMapper.valueToTree(Map.of("checks", Map.of(), "score", "0.50", "itemScoresByRubric",
                Map.of(rid.toString(), Map.of(iid.toString(), new BigDecimal("0.50")))));
        complete((ObjectNode) payload);
        assertThat(validator.validateProposal(payload, rubric()).score()).isEqualByComparingTo("0.50");
        ((ObjectNode) payload).put("score", "1.00");
        assertThatThrownBy(() -> validator.validateProposal(payload, rubric())).isInstanceOf(RuntimeException.class);
    }

    @Test
    void validatesStructuredFeedbackForPartialFullAndReviewFlaggedItems() throws Exception {
        var validator = new GradingProposalValidator(objectMapper);
        // 1. Valid 0.50/1.00 partial score with evidence and known block anchor
        var partialPayload = objectMapper.readTree("""
            {
              "checks": {"%s": []},
              "itemScoresByRubric": {"%s": {"%s": 0.50}},
              "score": "0.50",
              "feedback": "Đạt một nửa yêu cầu",
              "sections": [{"partId": "p", "feedback": "Cần bổ sung khóa ngoại"}],
              "structuredFeedback": {
                "schemaVersion": 1,
                "summary": {
                  "strengths": ["Đã nêu đúng thực thể chính"],
                  "improvements": ["Thiếu ràng buộc khóa ngoại"],
                  "nextSteps": ["Bổ sung khóa ngoại giữa hai bảng"]
                },
                "items": [{
                  "rubricId": "%s",
                  "itemId": "%s",
                  "evidence": "Bảng DonHang chưa có cột MaKH tham chiếu KhachHang",
                  "reason": "Đạt 0.50/1.00 do đã có bảng nhưng thiếu khóa ngoại",
                  "suggestion": "Thêm cột MaKH làm khóa ngoại",
                  "evidenceBlockId": "block-1",
                  "requiresReview": false,
                  "reviewReason": null
                }]
              }
            }
            """.formatted(rid, rid, iid, rid, iid));
        var validatedPartial = validator.validateProposal(partialPayload, rubric(), Set.of("p", "block-1"));
        assertThat(validatedPartial.score()).isEqualByComparingTo("0.50");
        assertThat(validatedPartial.structuredFeedback()).isNotNull();
        assertThat(validatedPartial.structuredFeedback().items()).singleElement().satisfies(item -> {
            assertThat(item.evidenceBlockId()).isEqualTo("block-1");
            assertThat(item.requiresReview()).isFalse();
        });

        // 2. Full marks with optional advice
        var fullMarksPayload = objectMapper.readTree("""
            {
              "checks": {"%s": ["%s"]},
              "itemScoresByRubric": {"%s": {"%s": 1.00}},
              "score": "1.00",
              "feedback": "Làm tốt",
              "sections": [],
              "structuredFeedback": {
                "schemaVersion": 1,
                "summary": {
                  "strengths": ["Hoàn thành đầy đủ yêu cầu"],
                  "improvements": [],
                  "nextSteps": ["Gợi ý thêm (không trừ điểm): thử chuẩn hóa tên thuộc tính"]
                },
                "items": [{
                  "rubricId": "%s",
                  "itemId": "%s",
                  "evidence": "Đã trình bày đủ thực thể và khóa chính",
                  "reason": "Đạt tối đa 1.00/1.00 điểm theo tiêu chí",
                  "suggestion": "Gợi ý thêm (không trừ điểm): đặt tên thuộc tính nhất quán theo camelCase",
                  "evidenceBlockId": "p",
                  "requiresReview": false,
                  "reviewReason": null
                }]
              }
            }
            """.formatted(rid, iid, rid, iid, rid, iid));
        var validatedFull = validator.validateProposal(fullMarksPayload, rubric(), Set.of("p", "block-1"));
        assertThat(validatedFull.score()).isEqualByComparingTo("1.00");
        assertThat(validatedFull.structuredFeedback().items().get(0).suggestion())
                .startsWith("Gợi ý thêm (không trừ điểm):");

        // 3. Unreadable evidence / alternative valid design with requiresReview=true and null evidence
        var reviewPayload = objectMapper.readTree("""
            {
              "checks": {"%s": []},
              "itemScoresByRubric": {"%s": {"%s": 0.50}},
              "score": "0.50",
              "feedback": "Cần giảng viên xem sơ đồ",
              "sections": [],
              "structuredFeedback": {
                "schemaVersion": 1,
                "summary": {
                  "strengths": [],
                  "improvements": [],
                  "nextSteps": []
                },
                "items": [{
                  "rubricId": "%s",
                  "itemId": "%s",
                  "evidence": null,
                  "reason": "Sơ đồ nhúng dạng ảnh chưa trích xuất được chữ, tạm giữ mức điểm trung gian để giảng viên duyệt",
                  "suggestion": null,
                  "evidenceBlockId": null,
                  "requiresReview": true,
                  "reviewReason": "Minh chứng nằm trong ảnh sơ đồ chưa đọc được hoặc có hướng thiết kế thay thế hợp lệ"
                }]
              }
            }
            """.formatted(rid, rid, iid, rid, iid));
        var validatedReview = validator.validateProposal(reviewPayload, rubric(), Set.of("p"));
        assertThat(validatedReview.structuredFeedback().items().get(0).requiresReview()).isTrue();
    }

    @Test
    void rejectsInvalidBlockIdsDuplicateItemsMissingEvidenceAndUnknownFields() throws Exception {
        var validator = new GradingProposalValidator(objectMapper);
        // Unknown block anchor
        var badBlock = objectMapper.readTree("""
            {
              "checks": {"%s": []},
              "itemScoresByRubric": {"%s": {"%s": 0.50}},
              "score": "0.50",
              "feedback": "ok",
              "sections": [],
              "structuredFeedback": {
                "schemaVersion": 1,
                "summary": {"strengths": [], "improvements": [], "nextSteps": []},
                "items": [{
                  "rubricId": "%s",
                  "itemId": "%s",
                  "evidence": "Trích dẫn",
                  "reason": "Giải thích",
                  "suggestion": null,
                  "evidenceBlockId": "non-existent-block",
                  "requiresReview": false,
                  "reviewReason": null
                }]
              }
            }
            """.formatted(rid, rid, iid, rid, iid));
        assertThatThrownBy(() -> validator.validateProposal(badBlock, rubric(), Set.of("p", "block-1")))
                .isInstanceOfSatisfying(ApiException.class, ex -> {
                    assertThat(ex.readCode()).isEqualTo("INVALID_AI_PROPOSAL");
                    assertThat(GradingProposalValidator.buildRejectionDiagnostic(ex)).isEqualTo("FEEDBACK_UNKNOWN_EVIDENCE_BLOCK");
                });

        // Missing evidence when requiresReview is false
        var missingEvidence = objectMapper.readTree("""
            {
              "checks": {"%s": []},
              "itemScoresByRubric": {"%s": {"%s": 0.50}},
              "score": "0.50",
              "feedback": "ok",
              "sections": [],
              "structuredFeedback": {
                "schemaVersion": 1,
                "summary": {"strengths": [], "improvements": [], "nextSteps": []},
                "items": [{
                  "rubricId": "%s",
                  "itemId": "%s",
                  "evidence": "   ",
                  "reason": "Giải thích",
                  "suggestion": null,
                  "evidenceBlockId": null,
                  "requiresReview": false,
                  "reviewReason": null
                }]
              }
            }
            """.formatted(rid, rid, iid, rid, iid));
        assertThatThrownBy(() -> validator.validateProposal(missingEvidence, rubric(), Set.of("p")))
                .isInstanceOfSatisfying(ApiException.class, ex -> {
                    assertThat(ex.readCode()).isEqualTo("INVALID_AI_PROPOSAL");
                    assertThat(GradingProposalValidator.buildRejectionDiagnostic(ex)).isEqualTo("FEEDBACK_MISSING_EVIDENCE");
                });

        // Duplicate item entry
        var duplicateItems = objectMapper.readTree("""
            {
              "checks": {"%s": []},
              "itemScoresByRubric": {"%s": {"%s": 0.50}},
              "score": "0.50",
              "feedback": "ok",
              "sections": [],
              "structuredFeedback": {
                "schemaVersion": 1,
                "summary": {"strengths": [], "improvements": [], "nextSteps": []},
                "items": [
                  {"rubricId": "%s", "itemId": "%s", "evidence": "A", "reason": "B", "suggestion": null, "evidenceBlockId": null, "requiresReview": false, "reviewReason": null},
                  {"rubricId": "%s", "itemId": "%s", "evidence": "A", "reason": "B", "suggestion": null, "evidenceBlockId": null, "requiresReview": false, "reviewReason": null}
                ]
              }
            }
            """.formatted(rid, rid, iid, rid, iid, rid, iid));
        UUID secondItem = UUID.randomUUID();
        var twoItemRubric = List.of(new RubricView(rid, UUID.randomUUID(), "p",
                List.of(new RubricCriterion(UUID.randomUUID(), "c", "", CriterionKind.values()[0],
                        List.of(new RubricItem(iid, "i", BigDecimal.ONE),
                                new RubricItem(secondItem, "second", BigDecimal.ONE)))), new BigDecimal("2")));
        ((ObjectNode) duplicateItems.path("itemScoresByRubric").path(rid.toString())).put(secondItem.toString(), 0);
        assertThatThrownBy(() -> validator.validateProposal(duplicateItems, twoItemRubric, Set.of("p")))
                .isInstanceOfSatisfying(ApiException.class, ex -> {
                    assertThat(ex.readCode()).isEqualTo("INVALID_AI_PROPOSAL");
                    assertThat(GradingProposalValidator.buildRejectionDiagnostic(ex)).isEqualTo("FEEDBACK_DUPLICATE_ITEM");
                });

        var missingItem = duplicateItems.deepCopy();
        ((com.fasterxml.jackson.databind.node.ArrayNode) missingItem.path("structuredFeedback").path("items")).remove(1);
        assertThatThrownBy(() -> validator.validateProposal(missingItem, twoItemRubric, Set.of("p")))
                .isInstanceOfSatisfying(ApiException.class, ex ->
                        assertThat(GradingProposalValidator.buildRejectionDiagnostic(ex)).isEqualTo("FEEDBACK_ITEM_COVERAGE"));

        var missingReviewReason = missingEvidence.deepCopy();
        ((ObjectNode) missingReviewReason.path("structuredFeedback").path("items").get(0)).put("requiresReview", true);
        assertThatThrownBy(() -> validator.validateProposal(missingReviewReason, rubric(), Set.of("p")))
                .isInstanceOfSatisfying(ApiException.class, ex ->
                        assertThat(GradingProposalValidator.buildRejectionDiagnostic(ex)).isEqualTo("FEEDBACK_MISSING_REVIEW_REASON"));

        // Unknown field inside structuredFeedback
        var unknownField = objectMapper.readTree("""
            {
              "checks": {"%s": []},
              "itemScoresByRubric": {"%s": {"%s": 0.50}},
              "score": "0.50",
              "feedback": "ok",
              "sections": [],
              "structuredFeedback": {
                "schemaVersion": 1,
                "confidence": 0.95,
                "summary": {"strengths": [], "improvements": [], "nextSteps": []},
                "items": [{"rubricId": "%s", "itemId": "%s", "evidence": "A", "reason": "B", "suggestion": null, "evidenceBlockId": null, "requiresReview": false, "reviewReason": null}]
              }
            }
            """.formatted(rid, rid, iid, rid, iid));
        assertThatThrownBy(() -> validator.validateProposal(unknownField, rubric(), Set.of("p")))
                .isInstanceOfSatisfying(ApiException.class, ex -> {
                    assertThat(ex.readCode()).isEqualTo("INVALID_AI_PROPOSAL");
                    assertThat(GradingProposalValidator.buildRejectionDiagnostic(ex)).isEqualTo("FEEDBACK_UNKNOWN_FIELD");
                });
    }

    @Test
    void feedbackMayBeOmittedButOversizedFeedbackAndSectionsAreRejected() {
        var validator = new GradingProposalValidator(objectMapper);
        ObjectNode payload = complete(objectMapper.valueToTree(Map.of("checks", Map.of(), "score", "0.00")));
        assertThat(validator.validateProposal(payload, rubric()).feedback()).isNull();
        payload.put("feedback", "x".repeat(10_000));
        assertThat(validator.validateProposal(payload, rubric()).feedback()).hasSize(10_000);
        payload.put("feedback", "x".repeat(10_001));
        assertThatThrownBy(() -> validator.validateProposal(payload, rubric()))
                .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.readCode()).isEqualTo("INVALID_AI_PROPOSAL"));
        payload.remove("feedback");
        payload.set("sections", objectMapper.valueToTree(List.of(Map.of("partId", "p", "feedback", "x".repeat(10_001)))));
        assertThatThrownBy(() -> validator.validateProposal(payload, rubric()))
                .isInstanceOfSatisfying(ApiException.class, ex ->
                        assertThat(GradingProposalValidator.buildRejectionDiagnostic(ex)).isEqualTo("PROPOSAL_SECTION_MISMATCH"));
    }
}

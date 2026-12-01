package edu.aiplatform.grading.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import edu.aiplatform.assignments.contract.BlockOrigin;
import edu.aiplatform.assignments.contract.BlockType;
import edu.aiplatform.assignments.contract.CriterionKind;
import edu.aiplatform.assignments.contract.DocumentBlock;
import edu.aiplatform.assignments.contract.DocumentModel;
import edu.aiplatform.assignments.contract.RubricCriterion;
import edu.aiplatform.assignments.contract.RubricItem;
import edu.aiplatform.assignments.contract.RubricView;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class GradingShortIdsTest {
    final ObjectMapper json = new ObjectMapper();
    final UUID r1 = UUID.randomUUID(), r2 = UUID.randomUUID();
    final UUID i11 = UUID.randomUUID(), i12 = UUID.randomUUID(), i21 = UUID.randomUUID();
    final UUID heading = UUID.randomUUID(), answer = UUID.randomUUID();
    final List<RubricView> rubrics = List.of(rubric(r1, heading.toString(), i11, i12), rubric(r2, "DOCUMENT", i21));
    final DocumentModel document = new DocumentModel(List.of(
            new DocumentBlock(heading, BlockOrigin.TEACHER, BlockType.HEADING, JsonNodeFactory.instance.objectNode()),
            new DocumentBlock(answer, BlockOrigin.STUDENT, BlockType.PARAGRAPH, JsonNodeFactory.instance.objectNode())));

    static RubricView rubric(UUID id, String partId, UUID... items) {
        return new RubricView(id, UUID.randomUUID(), partId, List.of(new RubricCriterion(UUID.randomUUID(), "C", "",
                CriterionKind.TEXT, java.util.Arrays.stream(items).map(item -> new RubricItem(item, "I", BigDecimal.ONE))
                        .toList())), BigDecimal.TEN);
    }

    @Test
    void shortCodesFollowRubricItemPartAndBlockOrder() {
        var ids = new GradingShortIds(rubrics, document);

        assertThat(List.of(ids.encodeRubric(r1), ids.encodeItem(i12), ids.encodeItem(i21))).containsExactly("R1", "R1.2", "R2.1");
        assertThat(List.of(ids.encodePart(heading.toString()), ids.encodePart("DOCUMENT"))).containsExactly("P1", "P2");
        assertThat(List.of(ids.encodeBlock(heading.toString()), ids.encodeBlock(answer.toString()))).containsExactly("B1", "B2");
        assertThat(ids.encodeBlock("unknown")).isEqualTo("unknown");
    }

    @Test
    void decodeRestoresUuidsAndBuildsItemScoresFromPoints() throws Exception {
        JsonNode output = json.readTree("""
                {"feedback":"ok","sections":[{"partId":"P1","feedback":"s"}],"structuredFeedback":{"schemaVersion":1,
                "summary":{"strengths":[],"improvements":[],"nextSteps":[]},"items":[
                {"rubricId":"R1","itemId":"R1.1","points":1,"evidenceBlockId":"B2"},
                {"rubricId":"R1","itemId":"R1.2","points":0.5,"evidenceBlockId":"P1"},
                {"rubricId":"R2","itemId":"R2.1","points":0,"evidenceBlockId":null},
                {"rubricId":"R9","itemId":"R9.1","points":1,"evidenceBlockId":"B7"}]}}""");

        JsonNode decoded = new GradingShortIds(rubrics, document).decode(output);

        assertThat(decoded.at("/structuredFeedback/items/0/rubricId").asText()).isEqualTo(r1.toString());
        assertThat(decoded.at("/structuredFeedback/items/1/itemId").asText()).isEqualTo(i12.toString());
        assertThat(decoded.at("/structuredFeedback/items/0/evidenceBlockId").asText()).isEqualTo(answer.toString());
        assertThat(decoded.at("/structuredFeedback/items/1/evidenceBlockId").asText()).isEqualTo(heading.toString());
        assertThat(decoded.at("/sections/0/partId").asText()).isEqualTo(heading.toString());
        assertThat(decoded.path("itemScoresByRubric").path(r1.toString()).path(i12.toString()).decimalValue())
                .isEqualByComparingTo("0.5");
        assertThat(decoded.path("itemScoresByRubric").path(r2.toString()).path(i21.toString()).decimalValue())
                .isEqualByComparingTo("0");
        assertThat(decoded.at("/structuredFeedback/items/0").has("points")).as("đề xuất lưu giữ dạng cũ").isFalse();
        // Mã lạ giữ nguyên để validator từ chối như trước.
        assertThat(decoded.at("/structuredFeedback/items/3/rubricId").asText()).isEqualTo("R9");
    }

    @Test
    void aMistypedShortItemCodeIsRestoredTogetherWithItsScore() throws Exception {
        // Re-review PR #176: model gõ R1.9 thay R1.2; sửa itemId phải sửa luôn khóa điểm, nếu không validator vẫn từ chối.
        String item = """
                {"rubricId":"R1","itemId":"%s","points":%s,"evidence":"e","reason":"r","suggestion":null,"evidenceBlockId":null,"requiresReview":false,"reviewReason":null}""";
        JsonNode output = json.readTree("""
                {"feedback":"ok","sections":[],"structuredFeedback":{"schemaVersion":1,"summary":{"strengths":[],"improvements":[],"nextSteps":[]},"items":[%s,%s]}}
                """.formatted(item.formatted("R1.1", "1"), item.formatted("R1.9", "0.5")));
        var rubric = List.of(rubrics.get(0));

        JsonNode normalized = GradingPromptBuilder.sanitizeAndNormalizeProposal(
                GradingPromptBuilder.decodeShortIds(output, rubric, document), rubric, java.util.Set.of(), json);

        assertThat(normalized.at("/structuredFeedback/items/1/itemId").asText()).isEqualTo(i12.toString());
        assertThat(normalized.path("itemScoresByRubric").path(r1.toString()).path(i12.toString()).decimalValue())
                .isEqualByComparingTo("0.5");
        assertThat(normalized.path("itemScoresByRubric").path(r1.toString()).has("R1.9")).isFalse();
        var validated = new GradingProposalValidator(json).validateProposal(normalized, rubric, java.util.Set.of());
        assertThat(validated.score()).isEqualByComparingTo("1.5");
    }

    @Test
    void outputInTheOldUuidShapePassesThroughUnchanged() throws Exception {
        // Task tạo trước khi deploy vẫn trả UUID và itemScoresByRubric.
        JsonNode old = json.readTree("""
                {"itemScoresByRubric":{"%s":{"%s":1,"%s":0}},"structuredFeedback":{"items":[
                {"rubricId":"%s","itemId":"%s","evidenceBlockId":"%s"}]}}""".formatted(r1, i11, i12, r1, i11, answer));

        assertThat(new GradingShortIds(rubrics, document).decode(old.deepCopy())).isEqualTo(old);
    }
}

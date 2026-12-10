package edu.aiplatform.grading.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.json.JsonMapper;
import edu.aiplatform.ai.integration.OpenAiStrictSchema;
import edu.aiplatform.assignments.contract.CriterionKind;
import edu.aiplatform.assignments.contract.RubricCriterion;
import edu.aiplatform.assignments.contract.RubricItem;
import edu.aiplatform.assignments.contract.RubricView;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Schema chấm AI gửi được ở strict mode của OpenAI (yêu cầu 2026-12-09), không rơi về chế độ gợi ý. */
class GradingSchemaStrictTest {

    private final JsonMapper json = JsonMapper.builder().build();

    @Test
    void providerSchemaIsStrict() throws Exception {
        var rubric = new RubricView(UUID.randomUUID(), UUID.randomUUID(), "r",
                List.of(new RubricCriterion(UUID.randomUUID(), "Design", "", CriterionKind.DIAGRAM,
                        List.of(new RubricItem(UUID.randomUUID(), "Done", BigDecimal.ONE)))), BigDecimal.ONE);
        String schema = new GradingPromptBuilder(json).buildProviderSchema(List.of(rubric), List.of(rubric));

        assertThat(OpenAiStrictSchema.convert(json.readTree(schema))).isNotNull();
    }

    @Test
    void assignmentRubricWithoutItemsStillGivesAStrictSchema() throws Exception {
        // Task 3eb4a117 (2026-12-10): đề có rubric cấp bài trống (0 điểm) cạnh rubric của câu.
        var rubric = new RubricView(UUID.randomUUID(), UUID.randomUUID(), "r",
                List.of(new RubricCriterion(UUID.randomUUID(), "Design", "", CriterionKind.TEXT,
                        List.of(new RubricItem(UUID.randomUUID(), "Done", BigDecimal.ONE)))), BigDecimal.ONE);
        var empty = new RubricView(UUID.randomUUID(), UUID.randomUUID(), "ASSIGNMENT", List.of(), BigDecimal.ZERO);
        String schema = new GradingPromptBuilder(json).buildProviderSchema(List.of(rubric, empty),
                List.of(rubric, empty));

        assertThat(OpenAiStrictSchema.convert(json.readTree(schema))).isNotNull();
    }
}

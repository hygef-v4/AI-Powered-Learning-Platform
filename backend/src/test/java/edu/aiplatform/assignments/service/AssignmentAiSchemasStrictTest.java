package edu.aiplatform.assignments.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.json.JsonMapper;
import edu.aiplatform.ai.integration.OpenAiStrictSchema;
import org.junit.jupiter.api.Test;

/** Schema AI của soạn đề đều gửi được ở strict mode của OpenAI (lỗi 2026-12-09: rubric thiếu title). */
class AssignmentAiSchemasStrictTest {

    private final JsonMapper json = JsonMapper.builder().build();

    @Test
    void revisionSchemaIsStrictAndForcesRubricTitle() throws Exception {
        JsonNode strict = OpenAiStrictSchema.convert(json.readTree(AssignmentDraftRevision.OUTPUT_SCHEMA));

        assertThat(strict).isNotNull();
        JsonNode criterion = strict.at("/properties/operations/items/properties/rubric/anyOf/0/items");
        if (criterion.isMissingNode()) {
            criterion = strict.at("/properties/operations/items/properties/rubric/items");
        }
        assertThat(criterion.path("required")).extracting(JsonNode::asText).contains("title", "items");
        assertThat(criterion.path("properties").path("title").path("type").asText()).isEqualTo("string");
    }

    @Test
    void importSchemaIsStrict() throws Exception {
        assertThat(OpenAiStrictSchema.convert(json.readTree(ExamImportPrompt.OUTPUT_SCHEMA))).isNotNull();
    }
}

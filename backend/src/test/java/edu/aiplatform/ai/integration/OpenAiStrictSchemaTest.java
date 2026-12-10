package edu.aiplatform.ai.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.json.JsonMapper;
import edu.aiplatform.ai.contract.AiJsonRecovery;
import edu.aiplatform.ai.service.JsonSchemaChecker;
import org.junit.jupiter.api.Test;

class OpenAiStrictSchemaTest {

    private final JsonMapper json = JsonMapper.builder().build();

    static final String SCHEMA = """
            {"type":"object","required":["title","items"],"additionalProperties":false,"properties":{
             "title":{"type":"string","maxLength":50},
             "note":{"type":"string","minLength":1},
             "kind":{"type":"string","enum":["TEXT","DIAGRAM"]},
             "ids":{"type":"array","uniqueItems":true,"items":{"type":"string","format":"uuid"}},
             "feedback":{"type":["string","null"]},
             "items":{"type":"array","minItems":1,"items":{"type":"object","required":["text"],
              "additionalProperties":false,"properties":{"text":{"type":"string"},"points":{"type":"number"}}}}}}
            """;

    @Test
    void everyFieldBecomesRequiredAndOptionalOnesAcceptNull() throws Exception {
        JsonNode strict = OpenAiStrictSchema.convert(json.readTree(SCHEMA));

        assertThat(strict).isNotNull();
        assertThat(strict.path("required")).extracting(JsonNode::asText)
                .containsExactlyInAnyOrder("title", "note", "kind", "ids", "feedback", "items");
        assertThat(strict.at("/properties/title/type").asText()).as("field bắt buộc giữ kiểu").isEqualTo("string");
        assertThat(strict.at("/properties/note/type")).extracting(JsonNode::asText).containsExactly("string", "null");
        assertThat(strict.at("/properties/kind/enum")).extracting(JsonNode::toString)
                .containsExactly("\"TEXT\"", "\"DIAGRAM\"", "null");
        assertThat(strict.at("/properties/feedback/type")).hasSize(2);
        assertThat(strict.at("/properties/items/items/required")).extracting(JsonNode::asText)
                .containsExactly("text", "points");
        assertThat(strict.at("/properties/items/items/additionalProperties").asBoolean(true)).isFalse();
        assertThat(strict.at("/properties/items/minItems").asInt()).isEqualTo(1);
        assertThat(strict.at("/properties/title").has("maxLength")).as("strict không nhận maxLength").isFalse();
        assertThat(strict.at("/properties/ids").has("uniqueItems")).isFalse();
        assertThat(strict.at("/properties/ids/items/format").asText()).isEqualTo("uuid");
        assertThat(json.readTree(SCHEMA).at("/properties/title/maxLength").asInt()).as("schema gốc không đổi")
                .isEqualTo(50);
    }

    @Test
    void freeFormObjectsAndNonObjectRootsAreNotSentStrict() throws Exception {
        assertThat(OpenAiStrictSchema.convert(json.readTree(
                "{\"type\":\"object\",\"properties\":{\"meta\":{\"type\":\"object\"}}}"))).isNull();
        assertThat(OpenAiStrictSchema.convert(json.readTree(
                "{\"type\":\"object\",\"additionalProperties\":{\"type\":\"string\"},\"properties\":{\"a\":{\"type\":\"string\"}}}")))
                .isNull();
        assertThat(OpenAiStrictSchema.convert(json.readTree("{\"type\":\"array\",\"items\":{\"type\":\"string\"}}")))
                .isNull();
    }

    @Test
    void strictOutputWithNullsForOptionalFieldsPassesTheOriginalSchemaAfterConforming() throws Exception {
        JsonSchemaChecker checker = new JsonSchemaChecker(json);
        String strictOutput = """
                {"title":"Đề","note":null,"kind":null,"ids":null,"feedback":null,
                 "items":[{"text":"Đúng ký pháp","points":null}]}""";
        assertThat(checker.validateValue(SCHEMA, strictOutput)).isPresent();

        JsonNode fixed = AiJsonRecovery.conformToSchema(json.readTree(strictOutput), json.readTree(SCHEMA));

        assertThat(checker.validateValue(SCHEMA, fixed)).isEmpty();
        assertThat(fixed.has("note")).isFalse();
        assertThat(fixed.has("feedback")).as("schema gốc nhận null thì giữ").isTrue();
        assertThat(fixed.at("/items/0").has("points")).isFalse();
    }
}

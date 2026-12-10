package edu.aiplatform.quizzes.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import edu.aiplatform.quizzes.contract.QuestionType;
import edu.aiplatform.quizzes.model.Difficulty;
import edu.aiplatform.quizzes.model.DraftQuestion;
import java.util.List;
import org.junit.jupiter.api.Test;

/** Schema và cách đọc câu đề xuất (H5). */
class QuizDraftPromptTest {

    private final ObjectMapper json = new ObjectMapper();

    @Test
    void parsesRelevanceWithoutBreakingLegacyResultsAndRejectsWrongTypes() {
        String legacy = "{\"questions\":[{\"type\":\"MCQ_SINGLE\",\"stem\":\"x\",\"options\":[\"a\",\"b\"],\"correct\":[1]}]}";
        assertThat(QuizDraftPrompt.parseOutput(json, legacy).requestMatchesSources()).isTrue();
        assertThat(QuizDraftPrompt.parseOutput(json, legacy.replace("{\"questions\":",
                "{\"requestMatchesSources\":false,\"questions\":")).requestMatchesSources()).isFalse();
        assertThatThrownBy(() -> QuizDraftPrompt.parseOutput(json, legacy.replace("{\"questions\":",
                "{\"requestMatchesSources\":\"false\",\"questions\":"))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> QuizDraftPrompt.parseOutput(json, legacy.replace("{\"questions\":",
                "{\"questionsMatchSources\":\"true\",\"questions\":"))).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void requestsSourceGroundingAndSemanticRelevanceInTheSameGeneration() throws Exception {
        var request = new QuizAiDraftService.DraftRequest("Soạn câu về bóng đá", 5, null, null,
                List.of(java.util.UUID.randomUUID()), null, null, "sources");
        var prompt = QuizDraftPrompt.prompt("quiz", request,
                List.of(new edu.aiplatform.ai.contract.MaterialText(java.util.UUID.randomUUID(), "Toán", "Đạo hàm", false, 1)));
        assertThat(prompt.system()).contains("requestMatchesSources", "ưu tiên tài liệu", "không liên quan");
        // Lỗi 2026-12-10: prompt ép "tiếng Việt" nên OpenAI trả câu tiếng Việt khi người soạn yêu cầu tiếng Anh.
        assertThat(prompt.system()).contains("người soạn ghi rõ ngôn ngữ", "in English",
                        "ngôn ngữ chính của tài liệu, kể cả khi yêu cầu viết bằng tiếng Việt")
                .doesNotContain("trắc nghiệm tiếng Việt");
        // Gemini viết tiếng Việt cho tài liệu tiếng Anh khi chỉ có quy tắc chung: nhắc lại ngay trong lời nhắn.
        assertThat(prompt.user()).contains("Ngôn ngữ đầu ra: nếu yêu cầu trên ghi rõ ngôn ngữ",
                "dù tài liệu viết bằng ngôn ngữ khác", "nếu không ghi rõ, viết bằng ngôn ngữ chính của tài liệu");
        assertThat(QuizDraftPrompt.prompt("quiz", request, List.of()).user()).doesNotContain("Ngôn ngữ đầu ra");
        assertThat(json.readTree(QuizDraftPrompt.buildSchema(request)).at("/properties/requestMatchesSources/type").asText())
                .isEqualTo("boolean");
    }

    @Test
    void schemaIsJsonAndCapsQuestionCount() throws Exception {
        JsonNode schema = json.readTree(QuizDraftPrompt.buildSchema(
                new QuizAiDraftService.DraftRequest("x", 7, null, null, List.of(), null, null, "r")));

        assertThat(schema.at("/properties/questions/maxItems").asInt()).isEqualTo(7);
        assertThat(schema.at("/properties/questions/items/properties/type/enum").size()).isEqualTo(2);
        assertThat(schema.at("/properties/questions/items/properties/options/maxItems").asInt()).isEqualTo(6);
        assertThat(QuizDraftPrompt.calculateMaxOutputTokens(50)).isEqualTo(16_000);
    }

    @Test
    void schemaEnforcesTheRequestedTypeAndDifficulty() throws Exception {
        JsonNode item = json.readTree(QuizDraftPrompt.buildSchema(new QuizAiDraftService.DraftRequest("x", 3,
                QuestionType.MCQ_SINGLE, Difficulty.HARD, List.of(), null, null, "r"))).at("/properties/questions/items");

        assertThat(item.at("/properties/type/enum").toString()).isEqualTo("[\"MCQ_SINGLE\"]");
        assertThat(item.at("/properties/difficulty/enum").toString()).isEqualTo("[\"HARD\"]");
    }

    @Test
    void questionsMapOneBasedAnswersToOptionIds() throws Exception {
        List<DraftQuestion> parsed = QuizDraftPrompt.parseQuestions(json.readTree("""
                [{"type":"mcq_multi","stem":" Số chẵn ","options":["2","3","4"],"correct":[1,3],
                  "difficulty":"hard","explanation":null}]"""));

        DraftQuestion q = parsed.get(0);
        assertThat(q.content().type()).isEqualTo(QuestionType.MCQ_MULTI);
        assertThat(q.content().stem()).isEqualTo("Số chẵn");
        assertThat(q.content().options()).extracting(o -> o.id()).containsExactly("1", "2", "3");
        assertThat(q.content().correctOptionIds()).containsExactly("1", "3");
        assertThat(q.content().difficulty()).isEqualTo(Difficulty.HARD);
        assertThat(q.violations()).isEmpty();
    }

    @Test
    void outOfRangeAnswerBecomesViolationButBrokenShapeIsRejected() throws Exception {
        assertThat(QuizDraftPrompt.parseQuestions(json.readTree("""
                [{"type":"MCQ_SINGLE","stem":"x","options":["a","b"],"correct":[3]}]""")).get(0).violations())
                .extracting(v -> v.code()).containsExactly("ANSWER_UNKNOWN");
        assertThatThrownBy(() -> QuizDraftPrompt.parseQuestions(json.readTree("""
                [{"type":"MCQ_SINGLE","stem":"x","options":["a","b"],"correct":[1],"answerKey":"a"}]""")))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> QuizDraftPrompt.parseOutput(json, "[]")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> QuizDraftPrompt.parseQuestions(json.readTree("[]")))
                .isInstanceOf(IllegalArgumentException.class);
    }
}

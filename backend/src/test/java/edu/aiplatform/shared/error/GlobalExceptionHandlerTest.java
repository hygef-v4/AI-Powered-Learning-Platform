package edu.aiplatform.shared.error;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import edu.aiplatform.grading.service.GradingCommands.Save;
import jakarta.validation.Valid;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

class GlobalExceptionHandlerTest {
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.standaloneSetup(new ValidationProbeController())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void oversizedFeedbackExplainsTheLimitInsteadOfSuggestingReload() throws Exception {
        String body = "{\"version\":0,\"checkedItemsByRubric\":{},\"adjustment\":0,\"feedback\":\""
                + "x".repeat(10_001) + "\"}";

        mvc.perform(post("/grading").contentType(MediaType.APPLICATION_JSON)
                        .characterEncoding(StandardCharsets.UTF_8).content(body))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("FEEDBACK_TOO_LONG"))
                .andExpect(jsonPath("$.detail").value("Nhận xét tối đa 10.000 ký tự."));
    }

    @RestController
    static class ValidationProbeController {
        @PostMapping("/sql/{state}")
        void failSql(@org.springframework.web.bind.annotation.PathVariable String state) {
            throw new org.springframework.jdbc.UncategorizedSQLException("update", "secret SQL",
                    new java.sql.SQLException("secret database details", state));
        }
        @PostMapping("/locked")
        void lockResource() {
            throw new org.springframework.dao.CannotAcquireLockException("secret SQL internal path");
        }
        @PostMapping("/grading")
        void save(@Valid @RequestBody Save input) {
        }
        @PostMapping("/stream")
        void stream(jakarta.servlet.http.HttpServletResponse response) throws java.io.IOException {
            response.setContentType(MediaType.TEXT_EVENT_STREAM_VALUE);
            throw new java.io.IOException("An established connection was aborted");
        }
        @PostMapping("/file")
        void file() throws java.io.IOException {
            throw new java.io.IOException("disk failure");
        }
        @PostMapping("/upload")
        void upload() {
            throw new org.springframework.web.multipart.MultipartException("Failed to parse multipart servlet request");
        }
        @PostMapping("/upload-too-large")
        void uploadTooLarge() {
            throw new org.springframework.web.multipart.MaxUploadSizeExceededException(1);
        }
    }

    @Test
    void unreadableMultipartIsABadRequestWhileOversizedUploadStaysPayloadTooLarge() throws Exception {
        mvc.perform(post("/upload"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_REQUEST"));
        mvc.perform(post("/upload-too-large"))
                .andExpect(status().isPayloadTooLarge())
                .andExpect(jsonPath("$.code").value("FILE_TOO_LARGE"));
    }

    @Test
    void closedEventStreamIsNotRethrownButOtherIoFailuresStillAre() {
        // E2E 2026-12-01: trình duyệt đóng luồng SSE làm Tomcat ghi ERROR kèm stack trace mỗi lần.
        org.assertj.core.api.Assertions.assertThatCode(() -> mvc.perform(post("/stream")))
                .doesNotThrowAnyException();
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> mvc.perform(post("/file")))
                .isInstanceOf(java.io.IOException.class).hasMessage("disk failure");
    }

    @Test
    void databaseLockTimeoutReturnsSafeRetryableError() throws Exception {
        mvc.perform(post("/locked"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("SYSTEM_BUSY"))
                .andExpect(jsonPath("$.detail").value("Hệ thống tạm bận, vui lòng thử lại sau"));
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings = {"55P03", "57014"})
    void unclassifiedPostgresTimeoutReturnsSafeRetryableError(String state) throws Exception {
        mvc.perform(post("/sql/" + state))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("SYSTEM_BUSY"))
                .andExpect(jsonPath("$.detail").value("Hệ thống tạm bận, vui lòng thử lại sau"));
    }

    @Test
    void unrelatedSqlFailureIsNotMisreportedAsTimeoutOrLeaked() throws Exception {
        mvc.perform(post("/sql/XX000"))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.code").value("INTERNAL_ERROR"))
                .andExpect(jsonPath("$.detail").value("Không thể xử lý yêu cầu lúc này"));
    }
}

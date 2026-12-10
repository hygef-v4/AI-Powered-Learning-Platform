package edu.aiplatform.ai.integration;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import edu.aiplatform.ai.service.IProviderGateway;
import edu.aiplatform.ai.contract.AiImage;
import edu.aiplatform.ai.contract.AiProvider;
import java.io.IOException;
import java.net.ConnectException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpConnectTimeoutException;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Gọi REST trực tiếp Gemini, OpenAI, Anthropic tới địa chỉ cố định (NFR-U06-32); ép kết quả JSON theo schema bằng
 * structured output của từng hãng; chuẩn hóa usage; phân loại lỗi (BR-U06-14). Không log key, prompt hay kết quả.
 */
@Component
public class HttpProviderGateway implements IProviderGateway {

    static final Map<AiProvider, String> BASE_URLS = Map.of(
            AiProvider.GEMINI, "https://generativelanguage.googleapis.com",
            AiProvider.OPENAI, "https://api.openai.com",
            AiProvider.CLAUDE, "https://api.anthropic.com");
    static final String RESULT_TOOL = "return_result";
    static final String IMAGES_NOT_SUPPORTED = "Model đang dùng không đọc được ảnh; hãy chọn model khác";
    static final String EMPTY_OUTPUT = "Nhà cung cấp AI không trả nội dung";
    /** Lý do dừng bình thường: không phải chặn, chữ rỗng thì báo chung {@link #EMPTY_OUTPUT}. */
    private static final Set<String> NORMAL_STOPS = Set.of("", "STOP", "stop", "end_turn", "tool_use", "tool_calls",
            "FINISH_REASON_UNSPECIFIED", "BLOCKED_REASON_UNSPECIFIED", "stop_sequence");
    private static final Logger log = LoggerFactory.getLogger(HttpProviderGateway.class);

    private final ObjectMapper json;
    private final Map<AiProvider, String> baseUrls;
    private final HttpClient http;

    @Autowired
    public HttpProviderGateway(ObjectMapper json) {
        this(json, BASE_URLS);
    }

    /** Chỉ test dùng để trỏ tới HTTP server giả; người dùng không đổi được địa chỉ provider. */
    HttpProviderGateway(ObjectMapper json, Map<AiProvider, String> baseUrls) {
        this.json = json;
        this.baseUrls = baseUrls;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    }

    @Override
    public Response call(AiProvider provider, Request request) {
        return switch (provider) {
            case GEMINI -> callGemini(request);
            case OPENAI -> openAi(request);
            case CLAUDE -> callClaude(request);
        };
    }

    private Response callGemini(Request r) {
        ObjectNode body = json.createObjectNode();
        if (r.system() != null) {
            body.putObject("systemInstruction").putArray("parts").addObject().put("text", r.system());
        }
        ArrayNode parts = body.putArray("contents").addObject().put("role", "user").putArray("parts");
        for (AiImage image : r.images()) {
            parts.addObject().putObject("inline_data").put("mime_type", image.mediaType()).put("data", encodeBase64(image));
        }
        parts.addObject().put("text", r.user());
        ObjectNode config = body.putObject("generationConfig");
        config.put("maxOutputTokens", r.maxOutputTokens());
        if (r.reasoningEffort() != null) {
            // Gemini tính token suy nghĩ chung trần đầu ra. Gemini 2.x giới hạn bằng số token; từ Gemini 3 dùng mức
            // suy nghĩ (đo 2026-11-20: gemini-3.5 bỏ qua thinkingBudget).
            ObjectNode thinking = config.putObject("thinkingConfig");
            if (r.model() != null && r.model().startsWith("gemini-2")) {
                thinking.put("thinkingBudget", r.reasoningTokens());
            } else {
                thinking.put("thinkingLevel", r.reasoningEffort());
            }
        }
        if (r.outputSchema() != null) {
            config.put("responseMimeType", "application/json");
            JsonNode schema = readSchema(r.outputSchema());
            omitGeminiArrayMaxima(schema);
            config.set("responseJsonSchema", schema);
        }
        String url = baseUrls.get(AiProvider.GEMINI) + "/v1beta/models/"
                + URLEncoder.encode(r.model(), StandardCharsets.UTF_8) + ":generateContent";
        JsonNode reply = sendRequest(HttpRequest.newBuilder(URI.create(url)).header("x-goog-api-key", r.apiKey()), body, r);
        JsonNode meta = reply.path("usageMetadata");
        // Gemini đếm token suy nghĩ riêng ngoài candidatesTokenCount nhưng vẫn tính tiền: gộp vào token ra như OpenAI
        // (completion_tokens đã gồm reasoning) để quota quyết toán đủ.
        Long thoughts = readNumber(meta, "thoughtsTokenCount");
        Long candidates = readNumber(meta, "candidatesTokenCount");
        Long output = candidates == null && thoughts == null ? null
                : (candidates == null ? 0 : candidates) + (thoughts == null ? 0 : thoughts);
        Usage usage = new Usage(readNumber(meta, "promptTokenCount"), output, readNumber(meta, "cachedContentTokenCount"),
                thoughts);
        String finishReason = reply.path("candidates").path(0).path("finishReason").asText("");
        StringBuilder text = new StringBuilder();
        for (JsonNode part : reply.path("candidates").path(0).path("content").path("parts")) {
            text.append(part.path("text").asText(""));
        }
        String answer = r.outputSchema() == null ? text.toString()
                : trimGeminiArraysToSchema(text.toString(), readSchema(r.outputSchema()));
        // Gemini chặn ngay đầu vào thì không có candidate, lý do nằm ở promptFeedback.blockReason.
        String blockReason = reply.path("promptFeedback").path("blockReason").asText("");
        return buildResponse(AiProvider.GEMINI, r.model(), answer, reply.path("responseId").asText(null), usage,
                blockReason.isEmpty() || NORMAL_STOPS.contains(blockReason) ? finishReason : blockReason,
                !blockReason.isEmpty() && !NORMAL_STOPS.contains(blockReason));
    }

    private Response openAi(Request r) {
        ObjectNode body = json.createObjectNode();
        body.put("model", r.model());
        ArrayNode messages = body.putArray("messages");
        if (r.system() != null) {
            messages.addObject().put("role", "system").put("content", r.system());
        }
        if (r.images().isEmpty()) {
            messages.addObject().put("role", "user").put("content", r.user());
        } else {
            ArrayNode content = messages.addObject().put("role", "user").putArray("content");
            for (AiImage image : r.images()) {
                content.addObject().put("type", "image_url").putObject("image_url")
                        .put("url", "data:" + image.mediaType() + ";base64," + encodeBase64(image)).put("detail", "high");
            }
            content.addObject().put("type", "text").put("text", r.user());
        }
        body.put("max_completion_tokens", r.maxOutputTokens());
        if (r.reasoningEffort() != null) {
            body.put("reasoning_effort", r.reasoningEffort());
        }
        ObjectNode strict = r.outputSchema() == null ? null : OpenAiStrictSchema.convert(readSchema(r.outputSchema()));
        if (r.outputSchema() != null) {
            setOpenAiSchema(body, strict == null ? readSchema(r.outputSchema()) : strict, strict != null);
        }
        JsonNode reply;
        try {
            reply = sendOpenAi(body, r);
        } catch (ProviderException e) {
            // Strict mode từ chối schema (HTTP 400) thì gửi lại không strict thay vì làm hỏng cả yêu cầu.
            if (strict == null || e.readStatus() != 400 || IMAGES_NOT_SUPPORTED.equals(e.getMessage())) {
                throw e;
            }
            log.warn("OpenAI rejected strict schema, retrying without strict model={}", r.model());
            setOpenAiSchema(body, readSchema(r.outputSchema()), false);
            reply = sendOpenAi(body, r);
        }
        JsonNode u = reply.path("usage");
        Usage usage = new Usage(readNumber(u, "prompt_tokens"), readNumber(u, "completion_tokens"),
                readNumber(u.path("prompt_tokens_details"), "cached_tokens"),
                readNumber(u.path("completion_tokens_details"), "reasoning_tokens"));
        String finishReason = reply.path("choices").path(0).path("finish_reason").asText("");
        JsonNode message = reply.path("choices").path(0).path("message");
        // Model từ chối trả lời: OpenAI để lời từ chối ở message.refusal thay vì content.
        String reason = message.path("refusal").asText("").isBlank() ? finishReason : "refusal";
        return buildResponse(AiProvider.OPENAI, r.model(), message.path("content").asText(""),
                reply.path("id").asText(null), usage, reason, false);
    }

    private static void setOpenAiSchema(ObjectNode body, JsonNode schema, boolean strict) {
        ObjectNode format = body.putObject("response_format");
        format.put("type", "json_schema");
        ObjectNode spec = format.putObject("json_schema");
        spec.put("name", "result");
        spec.put("strict", strict);
        spec.set("schema", schema);
    }

    private JsonNode sendOpenAi(ObjectNode body, Request r) {
        return sendRequest(HttpRequest.newBuilder(URI.create(baseUrls.get(AiProvider.OPENAI) + "/v1/chat/completions"))
                .header("Authorization", "Bearer " + r.apiKey()), body, r);
    }

    private Response callClaude(Request r) {
        ObjectNode body = json.createObjectNode();
        body.put("model", r.model());
        body.put("max_tokens", r.maxOutputTokens());
        if (r.system() != null) {
            body.put("system", r.system());
        }
        if (r.images().isEmpty()) {
            body.putArray("messages").addObject().put("role", "user").put("content", r.user());
        } else {
            ArrayNode content = body.putArray("messages").addObject().put("role", "user").putArray("content");
            for (AiImage image : r.images()) {
                content.addObject().put("type", "image").putObject("source").put("type", "base64")
                        .put("media_type", image.mediaType()).put("data", encodeBase64(image));
            }
            content.addObject().put("type", "text").put("text", r.user());
        }
        if (r.outputSchema() != null) {
            ObjectNode tool = body.putArray("tools").addObject();
            tool.put("name", RESULT_TOOL);
            tool.put("description", "Trả kết quả theo đúng schema");
            tool.set("input_schema", readSchema(r.outputSchema()));
            body.putObject("tool_choice").put("type", "tool").put("name", RESULT_TOOL);
        }
        JsonNode reply = sendRequest(HttpRequest.newBuilder(URI.create(baseUrls.get(AiProvider.CLAUDE) + "/v1/messages"))
                .header("x-api-key", r.apiKey()).header("anthropic-version", "2023-06-01"), body, r);
        JsonNode u = reply.path("usage");
        Usage usage = new Usage(readNumber(u, "input_tokens"), readNumber(u, "output_tokens"),
                readNumber(u, "cache_read_input_tokens"), null);
        String stopReason = reply.path("stop_reason").asText("");
        String output = "";
        for (JsonNode block : reply.path("content")) {
            if ("tool_use".equals(block.path("type").asText()) && RESULT_TOOL.equals(block.path("name").asText())) {
                output = block.path("input").toString();
                break;
            }
            if ("text".equals(block.path("type").asText())) {
                output += block.path("text").asText("");
            }
        }
        return buildResponse(AiProvider.CLAUDE, r.model(), output, reply.path("id").asText(null), usage, stopReason, false);
    }

    private JsonNode sendRequest(HttpRequest.Builder builder, ObjectNode body, Request r) {
        HttpRequest request = builder.timeout(r.timeout())
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body.toString(), StandardCharsets.UTF_8))
                .build();
        HttpResponse<String> response;
        try {
            response = http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        } catch (HttpConnectTimeoutException | ConnectException e) {
            if (isUnresolvedHost(e)) {
                throw new ProviderException(FailureKind.REJECTED, 0,
                        "Không kết nối được nhà cung cấp AI vì không phân giải được tên miền", null, "AI_PROVIDER_DNS_FAILED");
            }
            throw new ProviderException(FailureKind.REJECTED, 0, "Không kết nối được nhà cung cấp AI",
                    null, "AI_PROVIDER_CONNECT_FAILED");
        } catch (HttpTimeoutException e) {
            throw new ProviderException(FailureKind.UNKNOWN, 0, "Nhà cung cấp AI không trả lời kịp",
                    null, "AI_PROVIDER_TIMEOUT");
        } catch (IOException e) {
            throw new ProviderException(FailureKind.UNKNOWN, 0, "Mất kết nối với nhà cung cấp AI",
                    null, "AI_PROVIDER_CONNECTION_LOST");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ProviderException(FailureKind.UNKNOWN, 0, "Lời gọi AI bị dừng",
                    null, "AI_PROVIDER_INTERRUPTED");
        }
        int status = response.statusCode();
        if (status >= 200 && status < 300) {
            try {
                return json.readTree(response.body());
            } catch (JsonProcessingException e) {
                throw new ProviderException(FailureKind.UNKNOWN, status, "Phản hồi của nhà cung cấp AI không đọc được",
                        null, "AI_OUTPUT_INVALID");
            }
        }
        if (status == 400 && !r.images().isEmpty() && mentionsImage(response.body())) {
            throw new ProviderException(FailureKind.REJECTED, status, IMAGES_NOT_SUPPORTED, null, "AI_IMAGES_UNSUPPORTED");
        }
        ProviderDiagnostic diagnostic = describeHttpFailure(status, response.body());
        throw new ProviderException(classifyFailure(status), status, diagnostic.message(), null, diagnostic.code());
    }

    private static boolean isUnresolvedHost(Throwable error) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof java.net.UnknownHostException
                    || cause instanceof java.nio.channels.UnresolvedAddressException) {
                return true;
            }
        }
        return false;
    }

    private static String encodeBase64(AiImage image) {
        return Base64.getEncoder().encodeToString(image.bytes());
    }

    /** Body chỉ dùng để phân loại lỗi model không nhận ảnh, không đưa vào thông báo (BR-U06-59, 60). */
    private static boolean mentionsImage(String body) {
        return body != null && body.toLowerCase(Locale.ROOT).contains("image");
    }

    /** 4xx và quá tải là từ chối, không tính token; lỗi 5xx khác không rõ đã xử lý chưa (BR-U06-14). */
    static FailureKind classifyFailure(int status) {
        if (status < 500 || status == 503 || status == 529) {
            return FailureKind.REJECTED;
        }
        return FailureKind.UNKNOWN;
    }

    /**
     * Gemini trả HTTP 400 (không phải 401) khi key sai; nhận ra qua mã lỗi trong body để báo đúng "key không hợp lệ".
     * Body chỉ dùng để phân loại, không đưa vào thông báo.
     */
    record ProviderDiagnostic(String code, String message) {
    }

    ProviderDiagnostic describeHttpFailure(int status, String body) {
        if (status == 400 && body != null && (body.contains("API_KEY_INVALID") || body.contains("API key not valid"))) {
            return new ProviderDiagnostic("AI_PROVIDER_AUTH_FAILED", "Key API không hợp lệ (HTTP 400)");
        }
        if (status == 429 && body != null && !body.isBlank()) {
            try {
                JsonNode error = json.readTree(body).path("error");
                String code = error.path("code").asText("");
                String type = error.path("type").asText("");
                if ("insufficient_quota".equals(code) || "insufficient_quota".equals(type)) {
                    return new ProviderDiagnostic("AI_PROVIDER_QUOTA_EXHAUSTED",
                            "Tài khoản API đã hết hạn mức hoặc số dư. Kiểm tra hạn mức và thanh toán của nhà cung cấp.");
                }
                if ("rate_limit_exceeded".equals(code) || "rate_limit_error".equals(type)) {
                    return new ProviderDiagnostic("AI_PROVIDER_RATE_LIMITED",
                            "Nhà cung cấp AI đang giới hạn tần suất gọi. Vui lòng chờ rồi thử lại.");
                }
            } catch (JsonProcessingException ignored) {
                // HTTP429 alone cannot distinguish rate limits from exhausted quota.
            }
        }
        return switch (status) {
            case 400 -> new ProviderDiagnostic("AI_PROVIDER_REQUEST_REJECTED",
                    "Nhà cung cấp AI từ chối yêu cầu (HTTP 400): model hoặc tham số không hợp lệ");
            case 401, 403 -> new ProviderDiagnostic("AI_PROVIDER_AUTH_FAILED",
                    "Key API không hợp lệ hoặc không có quyền (HTTP " + status + ")");
            case 404 -> new ProviderDiagnostic("AI_PROVIDER_MODEL_UNAVAILABLE",
                    "Model không tồn tại hoặc key không dùng được model này (HTTP 404)");
            case 429 -> new ProviderDiagnostic("AI_PROVIDER_RATE_OR_QUOTA",
                    "Nhà cung cấp AI báo vượt giới hạn tần suất hoặc hết hạn mức (HTTP 429)");
            case 503, 529 -> new ProviderDiagnostic("AI_PROVIDER_OVERLOADED",
                    "Nhà cung cấp AI đang quá tải (HTTP " + status + ")");
            default -> new ProviderDiagnostic("AI_PROVIDER_ERROR", "Nhà cung cấp AI lỗi (HTTP " + status + ")");
        };
    }

    private static void requireCompleteOutput(String reason, Usage usage, String output) {
        if ("MAX_TOKENS".equals(reason) || "length".equals(reason) || "max_tokens".equals(reason)) {
            throw new OutputLimitException(usage, output);
        }
    }

    /**
     * Chữ rỗng: báo lý do nhà cung cấp dừng hoặc chặn (mã lý do kèm giải thích) thay vì câu chung, ghi log mã lý do
     * không kèm nội dung. {@code promptBlocked}: chặn ngay đầu vào (Gemini {@code promptFeedback.blockReason}).
     */
    private Response buildResponse(AiProvider provider, String model, String output, String requestId, Usage usage,
                              String reason, boolean promptBlocked) {
        if (!promptBlocked) {
            requireCompleteOutput(reason, usage, output);
        }
        if (promptBlocked || !NORMAL_STOPS.contains(reason) || output == null || output.isBlank()) {
            log.warn("AI provider returned unusable output provider={} model={} requestId={} reason={} promptBlocked={}",
                    provider, model, requestId, reason.isEmpty() ? "-" : reason, promptBlocked);
            throw new ProviderException(FailureKind.CHARGED, 200, describeEmptyOutput(reason, promptBlocked), usage,
                    "AI_OUTPUT_UNUSABLE");
        }
        return new Response(output, requestId, usage);
    }

    /** Câu báo lỗi khi không có chữ; chỉ dùng mã lý do do nhà cung cấp trả, không dùng nội dung phản hồi. */
    static String describeEmptyOutput(String reason, boolean promptBlocked) {
        if (reason == null || NORMAL_STOPS.contains(reason)) {
            return EMPTY_OUTPUT;
        }
        String head = promptBlocked ? "Nhà cung cấp AI chặn nội dung gửi lên" : "Nhà cung cấp AI dừng mà không trả nội dung";
        String why = switch (reason) {
            case "SAFETY", "IMAGE_SAFETY" -> "bộ lọc an toàn chặn nội dung";
            case "RECITATION", "IMAGE_RECITATION" ->
                    "nội dung trùng văn bản có sẵn nên bị chặn chép lại; thử model hoặc nhà cung cấp khác";
            case "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "IMAGE_PROHIBITED_CONTENT" ->
                    "nội dung bị chính sách của nhà cung cấp chặn";
            case "LANGUAGE" -> "ngôn ngữ không được hỗ trợ";
            case "content_filter" -> "bộ lọc nội dung chặn";
            case "refusal" -> "model từ chối trả lời";
            case "OTHER" -> "nhà cung cấp không nêu lý do";
            default -> null;
        };
        return head + " (" + reason + (why == null ? "" : ": " + why) + ")";
    }

    /** Large nested array bounds (maxItems and minItems) exceed Gemini's decoding complexity limit.
     * Only the wire copy is relaxed; AiTaskJobHandler validates the original schema after generation.
     */
    private static void omitGeminiArrayMaxima(JsonNode schema) {
        if (schema instanceof ObjectNode object && "array".equals(object.path("type").asText())) {
            object.remove("maxItems");
            object.remove("minItems");
        }
        schema.forEach(HttpProviderGateway::omitGeminiArrayMaxima);
    }

    /**
     * Gemini không thấy {@code maxItems} (đã bỏ khỏi schema gửi đi) nên có lúc trả thừa phần tử, ví dụ 7 ý cải thiện khi
     * giới hạn là 5 (đánh giá AI chấm 2026-11-15). Cắt về đúng giới hạn của schema gốc, giữ các phần tử đầu, để kết quả
     * không bị loại chỉ vì vượt số lượng. Output không phải JSON được trả nguyên để bước kiểm schema báo lỗi.
     */
    String trimGeminiArraysToSchema(String output, JsonNode schema) {
        JsonNode value;
        try {
            value = json.readTree(output);
        } catch (JsonProcessingException e) {
            return output;
        }
        if (value == null || !trimArraysToSchema(value, schema)) {
            return output;
        }
        try {
            return json.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            return output;
        }
    }

    private static boolean trimArraysToSchema(JsonNode value, JsonNode schema) {
        boolean changed = false;
        if (value instanceof ArrayNode array) {
            int max = schema.path("maxItems").asInt(-1);
            while (max >= 0 && array.size() > max) {
                array.remove(array.size() - 1);
                changed = true;
            }
            JsonNode itemSchema = schema.path("items");
            for (JsonNode element : array) {
                changed |= trimArraysToSchema(element, itemSchema);
            }
        } else if (value instanceof ObjectNode object) {
            JsonNode properties = schema.path("properties");
            var names = object.fieldNames();
            while (names.hasNext()) {
                String name = names.next();
                if (properties.has(name)) {
                    changed |= trimArraysToSchema(object.get(name), properties.get(name));
                }
            }
        }
        return changed;
    }

    private JsonNode readSchema(String schema) {
        try {
            return json.readTree(schema);
        } catch (JsonProcessingException e) {
            throw new IllegalArgumentException("outputSchema không phải JSON", e);
        }
    }

    private static Long readNumber(JsonNode node, String field) {
        JsonNode value = node.path(field);
        return value.isNumber() ? value.asLong() : null;
    }
}

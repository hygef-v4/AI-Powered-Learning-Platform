package edu.aiplatform.ai.integration;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * Bản schema gửi OpenAI ở strict mode (yêu cầu 2026-12-09: không strict thì OpenAI chỉ coi schema là gợi ý, mô hình bỏ
 * {@code title} của rubric nên kết quả bị loại AI_OUTPUT_INVALID). Strict mode bắt mọi field nằm trong {@code required}
 * và {@code additionalProperties:false}: field tùy chọn đổi thành cho phép {@code null}; {@code null} đó được bỏ lại
 * trước khi kiểm schema gốc ({@code AiJsonRecovery.conformToSchema}). Từ khóa strict mode không nhận được bỏ khỏi bản gửi
 * đi; schema gốc vẫn kiểm sau khi sinh.
 */
public final class OpenAiStrictSchema {

    /** Từ khóa strict mode không nhận (OpenAI structured outputs, "Supported schemas"). */
    private static final Set<String> UNSUPPORTED = Set.of("minLength", "maxLength", "uniqueItems", "default", "examples",
            "patternProperties", "propertyNames", "minProperties", "maxProperties", "contains", "minContains",
            "maxContains", "unevaluatedProperties", "unevaluatedItems", "if", "then", "else", "not",
            "dependentRequired", "dependentSchemas", "$schema", "$id", "prefixItems");
    private static final Set<String> FORMATS = Set.of("date-time", "time", "date", "duration", "email", "hostname",
            "ipv4", "ipv6", "uuid");
    /** OpenAI giới hạn 10 tầng lồng nhau; sâu hơn thì gửi không strict. */
    static final int MAX_DEPTH = 10;

    private OpenAiStrictSchema() {
    }

    /** Bản sao strict của {@code schema}; {@code null} khi strict mode không biểu diễn được (object tự do, allOf, gốc không phải object). */
    public static ObjectNode convert(JsonNode schema) {
        if (schema == null || !schema.isObject() || !isObject(schema) || schema.has("anyOf") || schema.has("oneOf")) {
            return null;
        }
        ObjectNode copy = schema.deepCopy();
        return convertNode(copy, 0) ? copy : null;
    }

    private static boolean convertNode(ObjectNode node, int depth) {
        if (depth > MAX_DEPTH || node.has("allOf")) {
            return false;
        }
        node.remove(UNSUPPORTED);
        if (node.has("format") && !FORMATS.contains(node.path("format").asText())) {
            node.remove("format");
        }
        if (node.has("oneOf")) {
            node.set("anyOf", node.remove("oneOf"));
        }
        for (JsonNode branch : node.path("anyOf")) {
            if (!(branch instanceof ObjectNode object) || !convertNode(object, depth + 1)) {
                return false;
            }
        }
        for (JsonNode definition : node.path("$defs")) {
            if (!(definition instanceof ObjectNode object) || !convertNode(object, depth + 1)) {
                return false;
            }
        }
        JsonNode items = node.get("items");
        if (items != null && (!(items instanceof ObjectNode object) || !convertNode(object, depth + 1))) {
            return false;
        }
        if (!isObject(node)) {
            return true;
        }
        JsonNode additional = node.get("additionalProperties");
        boolean closed = additional != null && additional.isBoolean() && !additional.asBoolean();
        if (!node.path("properties").isObject() || node.path("properties").isEmpty() && !closed) {
            return false;
        }
        if (additional != null && !closed) {
            return false;
        }
        node.put("additionalProperties", false);
        Set<String> required = new java.util.HashSet<>();
        node.path("required").forEach(name -> required.add(name.asText()));
        ArrayNode allRequired = node.putArray("required");
        List<String> names = new ArrayList<>();
        node.path("properties").fieldNames().forEachRemaining(names::add);
        ObjectNode properties = (ObjectNode) node.get("properties");
        for (String name : names) {
            if (!(properties.get(name) instanceof ObjectNode property) || !convertNode(property, depth + 1)) {
                return false;
            }
            if (!required.contains(name)) {
                properties.set(name, nullable(property));
            }
            allRequired.add(name);
        }
        return true;
    }

    private static boolean isObject(JsonNode schema) {
        JsonNode type = schema.path("type");
        if (type.isTextual()) {
            return "object".equals(type.asText());
        }
        if (type.isArray()) {
            for (JsonNode t : type) {
                if ("object".equals(t.asText())) {
                    return true;
                }
            }
            return false;
        }
        return schema.has("properties");
    }

    /** Field tùy chọn: thêm {@code null} vào kiểu (và vào enum nếu có); không có kiểu đơn thì bọc anyOf. */
    static ObjectNode nullable(ObjectNode property) {
        JsonNode type = property.get("type");
        if (type != null && type.isTextual() && !property.has("anyOf") && !property.has("const")) {
            if (!"null".equals(type.asText())) {
                property.putArray("type").add(type.asText()).add("null");
            }
        } else if (type != null && type.isArray() && !property.has("anyOf") && !property.has("const")) {
            if (!containsText(type, "null")) {
                ((ArrayNode) type).add("null");
            }
        } else if (property.has("anyOf") && property.size() == 1) {
            if (!hasNullBranch(property.get("anyOf"))) {
                ((ArrayNode) property.get("anyOf")).addObject().put("type", "null");
            }
            return property;
        } else {
            ObjectNode wrapper = JsonNodeFactory.instance.objectNode();
            wrapper.putArray("anyOf").add(property).addObject().put("type", "null");
            return wrapper;
        }
        JsonNode values = property.get("enum");
        if (values instanceof ArrayNode array && !containsNull(array)) {
            array.addNull();
        }
        return property;
    }

    private static boolean containsText(JsonNode array, String text) {
        for (JsonNode value : array) {
            if (text.equals(value.asText())) {
                return true;
            }
        }
        return false;
    }

    private static boolean containsNull(ArrayNode array) {
        for (JsonNode value : array) {
            if (value.isNull()) {
                return true;
            }
        }
        return false;
    }

    private static boolean hasNullBranch(JsonNode branches) {
        for (JsonNode branch : branches) {
            if ("null".equals(branch.path("type").asText())) {
                return true;
            }
        }
        return false;
    }
}

package edu.aiplatform.grading.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import edu.aiplatform.assignments.contract.DocumentBlock;
import edu.aiplatform.assignments.contract.DocumentModel;
import edu.aiplatform.assignments.contract.RubricView;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Mã ngắn thay UUID trong prompt và đầu ra chấm AI trên web: model viết UUID 36 ký tự chậm và hay chép sai. Bảng mã dựng
 * theo thứ tự rubric đã khóa và block của bài nộp đầy đủ, nên lúc gửi và lúc nhận dựng ra cùng một bảng. MCP vẫn dùng UUID.
 */
public final class GradingShortIds {

    private final Map<String, String> rubricCodes = new HashMap<>();
    private final Map<String, String> itemCodes = new HashMap<>();
    private final Map<String, String> partCodes = new HashMap<>();
    private final Map<String, String> blockCodes = new HashMap<>();
    private final Map<String, String> decoded = new HashMap<>();

    public GradingShortIds(List<RubricView> rubrics, DocumentModel document) {
        int rubricNo = 0;
        for (RubricView rubric : rubrics == null ? List.<RubricView>of() : rubrics) {
            String rubricCode = "R" + ++rubricNo;
            put(rubricCodes, rubric.rubricId().toString(), rubricCode);
            int itemNo = 0;
            for (var criterion : rubric.criteria() == null ? List.<edu.aiplatform.assignments.contract.RubricCriterion>of()
                    : rubric.criteria()) {
                for (var item : criterion.items()) {
                    put(itemCodes, item.itemId().toString(), rubricCode + "." + ++itemNo);
                }
            }
            if (rubric.partId() != null && !partCodes.containsKey(rubric.partId())) {
                put(partCodes, rubric.partId(), "P" + (partCodes.size() + 1));
            }
        }
        if (document != null && document.blocks() != null) {
            for (DocumentBlock block : document.blocks()) {
                if (block.id() != null) {
                    put(blockCodes, block.id().toString(), "B" + (blockCodes.size() + 1));
                }
            }
        }
    }

    private void put(Map<String, String> codes, String id, String code) {
        codes.put(id, code);
        decoded.put(code, id);
    }

    public String encodeRubric(UUID rubricId) {
        return rubricCodes.getOrDefault(rubricId.toString(), rubricId.toString());
    }

    public String encodeItem(UUID itemId) {
        return itemCodes.getOrDefault(itemId.toString(), itemId.toString());
    }

    public String encodePart(String partId) {
        return partCodes.getOrDefault(partId, partId);
    }

    /** Mã của block; heading cũng là block nên mã B của nó trỏ về đúng id dùng làm partId. */
    public String encodeBlock(String blockId) {
        return blockCodes.getOrDefault(blockId, blockId);
    }

    /** Mã ngắn về id gốc; mã lạ hoặc id gốc giữ nguyên. */
    public String decodeText(String value) {
        return decoded.getOrDefault(value, value);
    }

    /**
     * Đổi mã ngắn trong đầu ra về UUID và dựng {@code itemScoresByRubric} từ {@code points} của từng mục, để đề xuất lưu
     * đúng dạng cũ. Mã lạ giữ nguyên cho validator xử lý; đầu ra dạng UUID (task tạo trước khi đổi) đi qua không đổi.
     */
    public JsonNode decode(JsonNode output) {
        if (!(output instanceof ObjectNode proposal)) {
            return output;
        }
        boolean hasScores = proposal.has("itemScoresByRubric");
        ObjectNode scores = hasScores ? null : proposal.objectNode();
        if (proposal.at("/structuredFeedback/items") instanceof ArrayNode items) {
            for (JsonNode node : items) {
                if (!(node instanceof ObjectNode item)) {
                    continue;
                }
                replaceText(item, "rubricId");
                replaceText(item, "itemId");
                replaceText(item, "evidenceBlockId");
                JsonNode points = item.remove("points");
                if (scores != null && points != null && item.path("rubricId").isTextual() && item.path("itemId").isTextual()) {
                    ObjectNode rubricScores = scores.has(item.get("rubricId").asText())
                            ? (ObjectNode) scores.get(item.get("rubricId").asText())
                            : scores.putObject(item.get("rubricId").asText());
                    rubricScores.set(item.get("itemId").asText(), points);
                }
            }
        }
        if (proposal.get("sections") instanceof ArrayNode sections) {
            sections.forEach(section -> {
                if (section instanceof ObjectNode part) {
                    replaceText(part, "partId");
                }
            });
        }
        if (scores != null && !scores.isEmpty()) {
            proposal.set("itemScoresByRubric", scores);
        } else if (hasScores && proposal.get("itemScoresByRubric") instanceof ObjectNode existing) {
            proposal.set("itemScoresByRubric", decodeKeys(existing));
        }
        return proposal;
    }

    private void replaceText(ObjectNode node, String field) {
        if (node.get(field) != null && node.get(field).isTextual()) {
            node.put(field, decodeText(node.get(field).asText()));
        }
    }

    private ObjectNode decodeKeys(ObjectNode scores) {
        ObjectNode result = scores.objectNode();
        for (Iterator<Map.Entry<String, JsonNode>> it = scores.fields(); it.hasNext();) {
            var rubric = it.next();
            JsonNode value = rubric.getValue();
            if (value instanceof ObjectNode items) {
                ObjectNode decodedItems = result.putObject(decodeText(rubric.getKey()));
                items.fields().forEachRemaining(item -> decodedItems.set(decodeText(item.getKey()), item.getValue()));
            } else {
                result.set(decodeText(rubric.getKey()), value);
            }
        }
        return result;
    }
}

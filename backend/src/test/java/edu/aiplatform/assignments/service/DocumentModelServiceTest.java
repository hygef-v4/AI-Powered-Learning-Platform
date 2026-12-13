package edu.aiplatform.assignments.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import edu.aiplatform.assignments.contract.BlockOrigin;
import edu.aiplatform.assignments.contract.BlockType;
import edu.aiplatform.assignments.contract.DiagramType;
import edu.aiplatform.assignments.contract.DocumentBlock;
import edu.aiplatform.assignments.contract.DocumentModel;
import edu.aiplatform.assignments.contract.ValidationIssue;
import java.io.ByteArrayOutputStream;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.zip.Deflater;
import org.junit.jupiter.api.Test;

/** BR-U07-12, 15; NFR-U07-30: kiểm khung, bài làm không đụng khung, đủ sơ đồ khi nộp, XML an toàn, SVG sạch. */
class DocumentModelServiceTest {

    static final String DIAGRAM = "<mxfile><diagram id=\"p\" name=\"Trang 1\"><mxGraphModel><root><mxCell id=\"0\"/>"
            + "<mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"User\" style=\"shape=umlActor\" vertex=\"1\" parent=\"1\"/>"
            + "</root></mxGraphModel></diagram></mxfile>";
    static final String EMPTY = "<mxfile><diagram id=\"p\"><mxGraphModel><root><mxCell id=\"0\"/></root></mxGraphModel>"
            + "</diagram></mxfile>";

    private final DocumentModelService service = new DocumentModelService(new ObjectMapper());

    static DocumentBlock paragraph(BlockOrigin origin, String text) {
        ObjectNode content = JsonNodeFactory.instance.objectNode();
        content.putArray("runs").addObject().put("text", text);
        return new DocumentBlock(UUID.randomUUID(), origin, BlockType.PARAGRAPH, content);
    }

    static DocumentBlock diagram(BlockOrigin origin, String xml, String svg) {
        ObjectNode content = JsonNodeFactory.instance.objectNode().put("diagramType", "CLASS").put("xml", xml);
        if (svg != null) {
            content.put("svgPreview", svg);
        }
        return new DocumentBlock(UUID.randomUUID(), origin, BlockType.DIAGRAM, content);
    }

    static DocumentBlock heading(BlockOrigin origin) {
        return heading(origin, "H1", "Mục");
    }

    static DocumentBlock heading(BlockOrigin origin, String style, String text) {
        return new DocumentBlock(UUID.randomUUID(), origin, BlockType.HEADING,
                JsonNodeFactory.instance.objectNode().put("style", style).put("text", text));
    }

    private static DocumentBlock redrawn(DocumentBlock diagram, String xml) {
        ObjectNode content = ((ObjectNode) diagram.content()).deepCopy().put("xml", xml);
        return new DocumentBlock(diagram.id(), diagram.origin(), diagram.type(), content);
    }

    private static List<String> codes(List<ValidationIssue> issues) {
        return issues.stream().map(ValidationIssue::code).toList();
    }

    @Test
    void skeletonRejectsStudentBlocksAndUnsafeXml() {
        String doctype = "<!DOCTYPE x [<!ENTITY e SYSTEM \"file:///etc/passwd\">]><mxfile>&e;</mxfile>";
        DocumentModel skeleton = new DocumentModel(List.of(paragraph(BlockOrigin.STUDENT, "a"),
                diagram(BlockOrigin.TEACHER, doctype, null), diagram(BlockOrigin.TEACHER, "<svg/>", null)));
        assertThat(codes(service.validateSkeleton(skeleton).errors()))
                .contains("STUDENT_BLOCK_IN_SKELETON", "DIAGRAM_XML_INVALID");
    }

    @Test
    void studentCannotChangeMoveRemoveOrAddTeacherBlocks() {
        DocumentBlock first = paragraph(BlockOrigin.TEACHER, "Đề 1");
        DocumentBlock second = paragraph(BlockOrigin.TEACHER, "Đề 2");
        DocumentModel skeleton = new DocumentModel(List.of(first, second));
        DocumentBlock changed = new DocumentBlock(first.id(), BlockOrigin.TEACHER, BlockType.PARAGRAPH,
                paragraph(BlockOrigin.TEACHER, "sửa").content());
        assertThat(codes(service.validateForSave(skeleton, new DocumentModel(List.of(changed, second))).errors()))
                .contains("TEACHER_BLOCK_CHANGED");
        assertThat(codes(service.validateForSave(skeleton, new DocumentModel(List.of(second, first))).errors()))
                .contains("TEACHER_BLOCK_MOVED");
        assertThat(codes(service.validateForSave(skeleton, new DocumentModel(List.of(first))).errors()))
                .contains("TEACHER_BLOCK_MISSING");
        assertThat(codes(service.validateForSave(skeleton,
                new DocumentModel(List.of(first, paragraph(BlockOrigin.TEACHER, "lạ"), second))).errors()))
                .contains("TEACHER_BLOCK_ADDED");
        assertThat(codes(service.validateForSave(skeleton,
                new DocumentModel(List.of(first, heading(BlockOrigin.STUDENT), second))).errors()))
                .contains("STUDENT_HEADING_NOT_ALLOWED");
        assertThat(service.validateForSave(skeleton,
                new DocumentModel(List.of(paragraph(BlockOrigin.STUDENT, "bài"), first, second))).ok()).isTrue();
    }

    @Test
    void studentWritesOnlyInsideLeafParts() {
        DocumentBlock intro = paragraph(BlockOrigin.TEACHER, "Phần chung");
        DocumentBlock analysis = heading(BlockOrigin.TEACHER, "H1", "Phân tích");
        DocumentBlock analysisIntro = paragraph(BlockOrigin.TEACHER, "Dẫn nhập của mục cha");
        DocumentBlock useCase = heading(BlockOrigin.TEACHER, "H2", "Use case");
        DocumentBlock design = heading(BlockOrigin.TEACHER, "H1", "Thiết kế");
        DocumentModel skeleton = new DocumentModel(List.of(intro, analysis, analysisIntro, useCase, design));
        DocumentBlock common = paragraph(BlockOrigin.STUDENT, "ở phần chung");
        DocumentBlock parent = paragraph(BlockOrigin.STUDENT, "dưới mục cha");
        DocumentBlock leaf = paragraph(BlockOrigin.STUDENT, "trong mục lá");
        DocumentBlock last = paragraph(BlockOrigin.STUDENT, "cuối bài");
        List<ValidationIssue> errors = service.validateForSave(skeleton, new DocumentModel(List.of(intro, common,
                analysis, analysisIntro, parent, useCase, leaf, design, last))).errors();
        assertThat(errors).filteredOn(issue -> issue.code().equals("STUDENT_BLOCK_OUTSIDE_PART"))
                .extracting(ValidationIssue::blockId).containsExactly(common.id(), parent.id());
        assertThat(service.validateForSave(skeleton, new DocumentModel(List.of(intro, analysis, analysisIntro, useCase,
                leaf, design, last))).ok()).isTrue();
    }

    @Test
    void studentDrawsIntoTeacherDiagramsInsideParts() {
        DocumentBlock outside = diagram(BlockOrigin.TEACHER, DIAGRAM, null);
        DocumentBlock leaf = heading(BlockOrigin.TEACHER, "H1", "Use case");
        DocumentBlock slot = diagram(BlockOrigin.TEACHER, EMPTY, null);
        DocumentModel skeleton = new DocumentModel(List.of(outside, leaf, slot));
        assertThat(codes(service.validateForSubmit(skeleton, skeleton, Map.of()).errors())).contains("DIAGRAM_EMPTY");
        DocumentModel drawn = new DocumentModel(List.of(outside, leaf, redrawn(slot, DIAGRAM)));
        assertThat(service.validateForSave(skeleton, drawn).ok()).isTrue();
        assertThat(service.validateForSubmit(skeleton, drawn, Map.of(DiagramType.CLASS, 1)).ok())
                .as("ô sơ đồ đã vẽ tính là bài làm và đủ sơ đồ bắt buộc").isTrue();
        assertThat(codes(service.validateForSave(skeleton, new DocumentModel(List.of(redrawn(outside, EMPTY), leaf, slot)))
                .errors())).as("sơ đồ ở phần chung vẫn khóa").contains("TEACHER_BLOCK_CHANGED");
        DocumentBlock retyped = new DocumentBlock(slot.id(), BlockOrigin.TEACHER, BlockType.DIAGRAM,
                ((ObjectNode) slot.content()).deepCopy().put("diagramType", "USE_CASE").put("xml", DIAGRAM));
        assertThat(service.validateForSave(skeleton, new DocumentModel(List.of(outside, leaf, retyped))).ok())
                .as("loại sơ đồ đi theo hình vẽ").isTrue();
        DocumentBlock recaptioned = new DocumentBlock(slot.id(), BlockOrigin.TEACHER, BlockType.DIAGRAM,
                ((ObjectNode) slot.content()).deepCopy().put("alt", "mô tả khác").put("xml", DIAGRAM));
        assertThat(codes(service.validateForSave(skeleton, new DocumentModel(List.of(outside, leaf, recaptioned)))
                .errors())).as("mô tả của đề giữ nguyên").contains("TEACHER_BLOCK_CHANGED");
    }

    private static String drawing(String... styles) {
        StringBuilder cells = new StringBuilder();
        for (int i = 0; i < styles.length; i++) {
            boolean edge = styles[i].startsWith("edge:");
            String style = edge ? styles[i].substring(5) : styles[i];
            cells.append("<mxCell id=\"c").append(i).append("\" style=\"").append(style).append(edge ? "\" edge=\"1\"" : "\" vertex=\"1\"")
                    .append(" parent=\"1\"/>");
        }
        return "<mxfile><diagram id=\"p\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/>" + cells
                + "</root></mxGraphModel></diagram></mxfile>";
    }

    @Test
    void diagramTypeIsDetectedFromTheDrawing() {
        assertThat(DiagramXml.detectType(drawing("shape=umlActor;html=1;", "ellipse;whiteSpace=wrap;")))
                .isEqualTo(DiagramType.USE_CASE);
        assertThat(DiagramXml.detectType(drawing("shape=umlLifeline;participant=umlActor;", "shape=umlLifeline;")))
                .isEqualTo(DiagramType.SEQUENCE);
        assertThat(DiagramXml.detectType(drawing("swimlane;fontStyle=1;childLayout=stackLayout;", "text;html=1;")))
                .isEqualTo(DiagramType.CLASS);
        assertThat(DiagramXml.detectType(drawing("shape=table;childLayout=tableLayout;",
                "edge:edgeStyle=entityRelationEdgeStyle;endArrow=ERmany;"))).isEqualTo(DiagramType.ER);
        assertThat(DiagramXml.detectType(drawing("rounded=0;", "rhombus;", "ellipse;", "edge:endArrow=none;")))
                .as("ER ký pháp Chen").isEqualTo(DiagramType.ER);
        assertThat(DiagramXml.detectType(drawing("ellipse;shape=startState;", "rhombus;", "ellipse;shape=endState;",
                "edge:html=1;"))).isEqualTo(DiagramType.ACTIVITY);
        assertThat(DiagramXml.detectType(drawing("ellipse;shape=startState;", "rounded=1;arcSize=40;")))
                .isEqualTo(DiagramType.STATE);
        assertThat(DiagramXml.detectType(drawing("shape=component;align=left;"))).isEqualTo(DiagramType.COMPONENT);
        assertThat(DiagramXml.detectType(drawing("rounded=0;whiteSpace=wrap;"))).isEqualTo(DiagramType.OTHER);
        assertThat(DiagramXml.detectType("không phải xml")).isEqualTo(DiagramType.OTHER);
        DocumentBlock sent = new DocumentBlock(UUID.randomUUID(), BlockOrigin.STUDENT, BlockType.DIAGRAM,
                JsonNodeFactory.instance.objectNode().put("diagramType", "OTHER").put("xml", DIAGRAM));
        assertThat(service.sanitize(new DocumentModel(List.of(sent))).blocks().get(0).content().path("diagramType").asText())
                .as("lưu là lấy loại theo hình vẽ").isEqualTo("USE_CASE");
        DocumentBlock empty = new DocumentBlock(UUID.randomUUID(), BlockOrigin.TEACHER, BlockType.DIAGRAM,
                JsonNodeFactory.instance.objectNode().put("diagramType", "CLASS").put("xml", EMPTY));
        assertThat(service.sanitize(new DocumentModel(List.of(empty))).blocks().get(0).content().path("diagramType").asText())
                .as("chưa vẽ thì giữ loại gửi lên").isEqualTo("CLASS");
    }

    @Test
    void unknownDiagramsFillMissingRequiredTypes() {
        DocumentBlock teacher = paragraph(BlockOrigin.TEACHER, "Đề");
        DocumentModel skeleton = new DocumentModel(List.of(teacher));
        DocumentBlock other = new DocumentBlock(UUID.randomUUID(), BlockOrigin.STUDENT, BlockType.DIAGRAM,
                JsonNodeFactory.instance.objectNode().put("diagramType", "OTHER").put("xml", DIAGRAM));
        DocumentModel work = new DocumentModel(List.of(teacher, other));
        assertThat(service.validateForSubmit(skeleton, work, Map.of(DiagramType.USE_CASE, 1)).ok()).isTrue();
        assertThat(codes(service.validateForSubmit(skeleton, work, Map.of(DiagramType.USE_CASE, 1, DiagramType.OTHER, 1))
                .errors())).as("sơ đồ OTHER đủ yêu cầu của chính OTHER trước").contains("REQUIRED_DIAGRAMS_MISSING");
        DocumentModel classOnly = new DocumentModel(List.of(teacher, diagram(BlockOrigin.STUDENT, DIAGRAM, null)));
        assertThat(codes(service.validateForSubmit(skeleton, classOnly, Map.of(DiagramType.USE_CASE, 1)).errors()))
                .as("sơ đồ đã nhận ra loại không tính cho loại khác").contains("REQUIRED_DIAGRAMS_MISSING");
    }

    @Test
    void statechartsWithAChoiceStillCountAsStateDiagrams() {
        // Hình thoi choice làm statechart bị đoán là ACTIVITY nên bài bị chặn nộp (recheck 2026-12-01).
        String statechart = drawing("ellipse;shape=startState;", "rounded=1;arcSize=40;", "rhombus;");
        DocumentBlock chosen = new DocumentBlock(UUID.randomUUID(), BlockOrigin.STUDENT, BlockType.DIAGRAM,
                JsonNodeFactory.instance.objectNode().put("diagramType", "STATE").put("xml", statechart));
        assertThat(service.sanitize(new DocumentModel(List.of(chosen))).blocks().get(0).content()
                .path("diagramType").asText()).as("giữ STATE đã chọn").isEqualTo("STATE");
        DocumentBlock teacher = paragraph(BlockOrigin.TEACHER, "Đề");
        DocumentModel skeleton = new DocumentModel(List.of(teacher));
        DocumentBlock guessed = new DocumentBlock(UUID.randomUUID(), BlockOrigin.STUDENT, BlockType.DIAGRAM,
                JsonNodeFactory.instance.objectNode().put("diagramType", "ACTIVITY").put("xml", statechart));
        DocumentModel work = new DocumentModel(List.of(teacher, guessed));
        assertThat(service.validateForSubmit(skeleton, work, Map.of(DiagramType.STATE, 1)).ok()).isTrue();
        assertThat(codes(service.validateForSubmit(skeleton, work,
                Map.of(DiagramType.STATE, 1, DiagramType.ACTIVITY, 1)).errors()))
                .as("một sơ đồ không đủ cho cả hai loại").contains("REQUIRED_DIAGRAMS_MISSING");
    }

    /** Bảng thử: ô bắt đầu bằng "+" là ô người học thêm (cờ {@code added}). */
    private static DocumentBlock table(UUID id, boolean headerRow, String[]... rows) {
        ObjectNode content = JsonNodeFactory.instance.objectNode().put("headerRow", headerRow);
        var array = content.putArray("rows");
        for (String[] row : rows) {
            var cells = array.addArray();
            for (String cell : row) {
                ObjectNode next = cells.addObject();
                next.putArray("runs").addObject().put("text", cell.startsWith("+") ? cell.substring(1) : cell);
                if (cell.startsWith("+")) {
                    next.put("added", true);
                }
            }
        }
        return new DocumentBlock(id, BlockOrigin.TEACHER, BlockType.TABLE, content);
    }

    @Test
    void studentFillsTeacherTablesInsideParts() {
        UUID commonId = UUID.randomUUID();
        UUID slotId = UUID.randomUUID();
        DocumentBlock common = table(commonId, true, new String[]{"A"}, new String[]{""});
        DocumentBlock leaf = heading(BlockOrigin.TEACHER, "H1", "Kiểm thử");
        DocumentBlock slot = table(slotId, true, new String[]{"Ca", "Kết quả"}, new String[]{"", ""});
        DocumentModel skeleton = new DocumentModel(List.of(common, leaf, slot));
        DocumentBlock filled = table(slotId, true, new String[]{"Ca", "Kết quả"}, new String[]{"Đăng nhập", "Đạt"},
                new String[]{"Thêm", "", ""});
        DocumentModel work = new DocumentModel(List.of(common, leaf, filled));
        assertThat(service.validateForSave(skeleton, work).ok()).as("sửa ô, thêm hàng, thêm cột").isTrue();
        assertThat(service.validateForSubmit(skeleton, work, Map.of()).ok()).as("bảng đã điền là bài làm").isTrue();
        assertThat(codes(service.validateForSubmit(skeleton, skeleton, Map.of()).errors())).contains("SUBMISSION_EMPTY");
        assertThat(codes(service.validateForSave(skeleton, new DocumentModel(List.of(common, leaf,
                table(slotId, true, new String[]{"Ca", "Kết quả"})))).errors())).as("không bớt hàng của đề")
                .contains("TEACHER_BLOCK_CHANGED");
        assertThat(codes(service.validateForSave(skeleton, new DocumentModel(List.of(common, leaf,
                table(slotId, false, new String[]{"Ca", "Kết quả"}, new String[]{"", ""})))).errors()))
                .as("không đổi hàng tiêu đề").contains("TEACHER_BLOCK_CHANGED");
        assertThat(codes(service.validateForSave(skeleton, new DocumentModel(List.of(
                table(commonId, true, new String[]{"A"}, new String[]{"x"}), leaf, slot))).errors()))
                .as("bảng ở phần chung vẫn khóa").contains("TEACHER_BLOCK_CHANGED");
        DocumentModel inserted = new DocumentModel(List.of(common, leaf, table(slotId, true,
                new String[]{"Ca", "+Ghi chú", "Kết quả"}, new String[]{"+Mới", "+", "+"}, new String[]{"", "+", ""})));
        assertThat(service.validateForSave(skeleton, inserted).ok()).as("chèn hàng, cột ở giữa bảng").isTrue();
        DocumentModel relabelled = new DocumentModel(List.of(common, leaf, table(slotId, true,
                new String[]{"Ca", "Kết quả"}, new String[]{"+", "+"})));
        assertThat(codes(service.validateForSave(skeleton, relabelled).errors()))
                .as("đánh dấu ô của đề là ô thêm để xóa thì không được").contains("TEACHER_BLOCK_CHANGED");
        DocumentBlock sanitized = service.sanitize(inserted).blocks().get(2);
        assertThat(sanitized.content().path("rows").get(1).get(0).path("added").asBoolean()).as("lưu giữ cờ ô thêm").isTrue();
        assertThat(sanitized.content().path("rows").get(0).get(0).has("added")).isFalse();
    }

    @Test
    void submitChecksRequiredDiagramsEmptyDiagramsAndStudentContent() {
        DocumentBlock teacher = paragraph(BlockOrigin.TEACHER, "Đề");
        DocumentModel skeleton = new DocumentModel(List.of(teacher));
        assertThat(codes(service.validateForSubmit(skeleton, skeleton, Map.of()).errors())).contains("SUBMISSION_EMPTY");
        DocumentModel withEmpty = new DocumentModel(List.of(teacher, diagram(BlockOrigin.STUDENT, EMPTY, null)));
        assertThat(codes(service.validateForSubmit(skeleton, withEmpty, Map.of(DiagramType.CLASS, 1)).errors()))
                .contains("DIAGRAM_EMPTY", "REQUIRED_DIAGRAMS_MISSING");
        DocumentModel done = new DocumentModel(List.of(teacher, diagram(BlockOrigin.STUDENT, DIAGRAM, null)));
        assertThat(service.validateForSubmit(skeleton, done, Map.of(DiagramType.CLASS, 1)).ok()).isTrue();
    }

    @Test
    void sanitizeRemovesScriptsEventHandlersAndExternalLinks() {
        String svg = "<?xml version=\"1.0\"?><!DOCTYPE svg PUBLIC \"-//W3C//DTD SVG 1.1//EN\" "
                + "\"http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd\"><svg xmlns=\"http://www.w3.org/2000/svg\" "
                + "xmlns:xlink=\"http://www.w3.org/1999/xlink\" content=\"x\" onload=\"alert(1)\"><script>alert(2)</script>"
                + "<a xlink:href=\"https://evil.example\"><rect width=\"1\" height=\"1\" onclick=\"x()\"/></a></svg>";
        DocumentModel clean = service.sanitize(new DocumentModel(List.of(diagram(BlockOrigin.TEACHER, DIAGRAM, svg))));
        String result = clean.blocks().get(0).content().path("svgPreview").asText();
        assertThat(result).contains("<rect").doesNotContain("script", "onload", "onclick", "evil.example", "content=");
    }

    @Test
    void sanitizeKeepsAValidDiagramPngAndDropsAnythingElse() {
        String png = "data:image/png;base64,"
                + java.util.Base64.getEncoder().encodeToString(PngChunks.drawDiagramPlaceholder(null, false));
        DocumentBlock kept = diagram(BlockOrigin.TEACHER, DIAGRAM, null);
        ((ObjectNode) kept.content()).put("pngPreview", png);
        DocumentBlock dropped = diagram(BlockOrigin.TEACHER, DIAGRAM, null);
        ((ObjectNode) dropped.content()).put("pngPreview", "data:image/png;base64,PHN2Zy8+");

        DocumentModel clean = service.sanitize(new DocumentModel(List.of(kept, dropped)));

        assertThat(clean.blocks().get(0).content().path("pngPreview").asText()).isEqualTo(png);
        assertThat(clean.blocks().get(1).content().has("pngPreview")).isFalse();
    }

    @Test
    void sanitizeKeepsTheStudentEditedMarkOnlyWhenTrue() {
        DocumentBlock edited = diagram(BlockOrigin.TEACHER, DIAGRAM, null);
        ((ObjectNode) edited.content()).put("studentEdited", true);
        DocumentBlock other = diagram(BlockOrigin.TEACHER, DIAGRAM, null);
        ((ObjectNode) other.content()).put("studentEdited", "yes");

        DocumentModel clean = service.sanitize(new DocumentModel(List.of(edited, other)));

        assertThat(clean.blocks().get(0).content().path("studentEdited").asBoolean()).isTrue();
        assertThat(clean.blocks().get(1).content().has("studentEdited")).isFalse();
    }

    @Test
    void formattedTitleIsKeptCleanedAndValidated() throws Exception {
        ObjectMapper json = new ObjectMapper();
        DocumentModel skeleton = json.readValue("{\"blocks\":[],\"title\":{\"runs\":[{\"text\":\"Bài\",\"bold\":true,\"font\":\"x\"}],\"align\":\"CENTER\",\"x\":1}}", DocumentModel.class);
        DocumentModel clean = service.sanitize(skeleton);
        assertThat(clean.title().toString()).isEqualTo("{\"runs\":[{\"text\":\"Bài\",\"bold\":true}],\"align\":\"CENTER\"}");
        assertThat(json.writeValueAsString(new DocumentModel(List.of()))).isEqualTo("{\"blocks\":[]}");
        DocumentModel bad = json.readValue("{\"blocks\":[],\"title\":{\"runs\":[{\"text\":\"x\"}],\"align\":\"MIDDLE\"}}", DocumentModel.class);
        assertThat(codes(service.validateSkeleton(bad).errors())).contains("DOCUMENT_INVALID");
    }

    @Test
    void headingRunsAndTableWidthsAreKept() {
        ObjectNode headingContent = JsonNodeFactory.instance.objectNode().put("style", "H1").put("text", "Đề");
        headingContent.putArray("runs").addObject().put("text", "Đề").put("bold", true);
        DocumentBlock heading = new DocumentBlock(UUID.randomUUID(), BlockOrigin.TEACHER, BlockType.HEADING, headingContent);
        ObjectNode tableContent = JsonNodeFactory.instance.objectNode();
        tableContent.putArray("widths").add(70).add(30);
        ObjectNode row = tableContent.putArray("rows").addArray().addObject();
        row.putArray("runs").addObject().put("text", "Ô");
        DocumentBlock table = new DocumentBlock(UUID.randomUUID(), BlockOrigin.TEACHER, BlockType.TABLE, tableContent);
        DocumentModel clean = service.sanitize(new DocumentModel(List.of(heading, table)));
        assertThat(clean.blocks().get(0).content().path("runs").get(0).path("bold").asBoolean()).isTrue();
        assertThat(clean.blocks().get(1).content().path("widths").get(0).asInt()).isEqualTo(70);
        tableContent.putArray("widths").add(0);
        assertThat(codes(service.validateSkeleton(new DocumentModel(List.of(table))).errors())).contains("TABLE_INVALID");
    }

    @Test
    void tableCellsKeepAlignAndRejectBadValues() {
        ObjectNode content = JsonNodeFactory.instance.objectNode();
        ObjectNode cell = content.putArray("rows").addArray().addObject().put("align", "CENTER");
        cell.putArray("runs").addObject().put("text", "Ô");
        DocumentBlock table = new DocumentBlock(UUID.randomUUID(), BlockOrigin.TEACHER, BlockType.TABLE, content);
        DocumentModel skeleton = new DocumentModel(List.of(table));
        assertThat(service.sanitize(skeleton).blocks().get(0).content().path("rows").get(0).get(0).path("align").asText())
                .isEqualTo("CENTER");
        cell.put("align", "MIDDLE");
        assertThat(codes(service.validateSkeleton(skeleton).errors())).contains("TABLE_INVALID");
    }

    @Test
    void paragraphAfterSubPartsKeepsUnderAndLeavesTheLastPart() {
        DocumentBlock problem = heading(BlockOrigin.TEACHER, "H1", "Đề 1");
        DocumentBlock question = heading(BlockOrigin.TEACHER, "H2", "Câu 1");
        DocumentBlock note = paragraph(BlockOrigin.TEACHER, "Ghi chú cuối đề");
        ((ObjectNode) note.content()).put("under", 1);
        DocumentModel skeleton = new DocumentModel(List.of(problem, question, note));
        assertThat(service.sanitize(skeleton).blocks().get(2).content().path("under").asInt()).isEqualTo(1);
        assertThat(DocumentModelService.collectBlocksInParts(skeleton)).contains(question.id()).doesNotContain(note.id());
        ((ObjectNode) note.content()).put("under", 9);
        assertThat(codes(service.validateSkeleton(skeleton).errors())).contains("BLOCK_INVALID");
    }

    @Test
    void formattingKeepsStrikeColorsAlignAndRejectsBadValues() {
        ObjectNode content = JsonNodeFactory.instance.objectNode().put("align", "CENTER").put("extra", "x");
        content.putArray("runs").addObject().put("text", "Chữ").put("strike", true).put("color", "#C5221F")
                .put("highlight", "#FFF475").put("font", "Comic");
        DocumentBlock block = new DocumentBlock(UUID.randomUUID(), BlockOrigin.TEACHER, BlockType.PARAGRAPH, content);
        DocumentBlock clean = service.sanitize(new DocumentModel(List.of(block))).blocks().get(0);
        assertThat(clean.content().toString()).isEqualTo(
                "{\"runs\":[{\"text\":\"Chữ\",\"strike\":true,\"color\":\"#C5221F\",\"highlight\":\"#FFF475\"}],\"align\":\"CENTER\"}");
        ObjectNode bad = JsonNodeFactory.instance.objectNode().put("align", "MIDDLE");
        bad.putArray("runs").addObject().put("text", "x").put("color", "red");
        assertThat(codes(service.validateSkeleton(new DocumentModel(List.of(new DocumentBlock(UUID.randomUUID(),
                BlockOrigin.TEACHER, BlockType.PARAGRAPH, bad)))).errors())).contains("BLOCK_INVALID", "TEXT_INVALID");
    }

    @Test
    void compactDiagramXmlReadsCompressedPagesAndLabels() {
        String model = "<mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/>"
                + "<mxCell id=\"a\" value=\"&lt;b&gt;Order&lt;/b&gt;\" vertex=\"1\" parent=\"1\"/>"
                + "<mxCell id=\"b\" value=\"Item\" vertex=\"1\" parent=\"1\"/>"
                + "<mxCell id=\"e\" value=\"has\" edge=\"1\" source=\"a\" target=\"b\" parent=\"1\"/></root></mxGraphModel>";
        String packed = "<mxfile><diagram id=\"p\" name=\"Lớp\">" + deflate(model) + "</diagram></mxfile>";
        String compact = service.compactDiagramXml(packed);
        assertThat(compact).contains("Trang 1 \"Lớp\"", "hình a (chữ nhật): Order",
                "nối \"Order\" [a] — \"Item\" [b] (nét liền; đầu \"Item\" [b]: mũi tên nhọn đặc): has");
        assertThat(DiagramXml.countCells(packed)).isEqualTo(3);
    }

    @Test
    void diagramPagesShareOneExpansionBudget() {
        String model = "<mxGraphModel><root><!--" + "a".repeat(500) + "--></root></mxGraphModel>";
        String page = "<diagram>" + deflate(model) + "</diagram>";
        String single = "<mxfile>" + page + "</mxfile>";
        String multiple = "<mxfile>" + page.repeat(2) + "</mxfile>";
        assertThat(DiagramXml.listGraphModels(single, 1000)).hasSize(1);
        assertThatThrownBy(() -> DiagramXml.listGraphModels(multiple, 1000))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void diagramPageLimitAppliesToEveryReadPath() {
        assertThat(DiagramXml.countCells(null)).isZero();
        String xml = "<mxfile>" + "<diagram><mxGraphModel/></diagram>".repeat(101) + "</mxfile>";
        assertThat(DiagramXml.validate(xml)).contains("DIAGRAM_XML_INVALID");
        assertThat(DiagramXml.detectType(xml)).isEqualTo(DiagramType.OTHER);
        assertThat(DiagramXml.countCells(xml)).isZero();
        assertThat(DiagramXml.compactXml(xml, 100)).isEqualTo("(sơ đồ không đọc được)");
    }

    @Test
    void compactDiagramXmlKeepsStereotypeLabelsAndMarksDashedEdges() {
        String model = "<mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/>"
                + "<mxCell id=\"a\" value=\"Book\" vertex=\"1\" parent=\"1\"/>"
                + "<mxCell id=\"b\" value=\"Pay\" vertex=\"1\" parent=\"1\"/>"
                + "<mxCell id=\"c\" value=\"Cancel\" vertex=\"1\" parent=\"1\"/>"
                + "<mxCell id=\"e1\" value=\"&lt;&lt;include&gt;&gt;\" style=\"endArrow=open;dashed=1;\" edge=\"1\""
                + " source=\"a\" target=\"b\" parent=\"1\"/>"
                + "<mxCell id=\"e2\" value=\"&lt;div&gt;&amp;lt;&amp;lt;extend&amp;gt;&amp;gt;&lt;/div&gt;\""
                + " style=\"endArrow=open;html=1;\" edge=\"1\" source=\"c\" target=\"b\" parent=\"1\"/>"
                + "</root></mxGraphModel>";
        String compact = service.compactDiagramXml(model);
        assertThat(compact).contains(
                "nối \"Book\" [a] — \"Pay\" [b] (nét đứt; đầu \"Pay\" [b]: mũi tên mở): <<include>>"
                        + " (chiều đã vẽ: \"Book\" [a] include \"Pay\" [b])",
                "nối \"Cancel\" [c] — \"Pay\" [b] (nét liền; đầu \"Pay\" [b]: mũi tên mở): <<extend>>"
                        + " (chiều đã vẽ: \"Cancel\" [c] extend \"Pay\" [b])");
        assertThat(DiagramXml.clean("<b>Đặt</b> sân<br/>&lt;i&gt;")).isEqualTo("Đặt sân <i>");
    }

    @Test
    void compactDiagramXmlStatesDrawnExtendDirectionFromArrowhead() {
        String edge = "<mxCell id=\"e\" value=\"extend\" style=\"%s\" edge=\"1\" source=\"a\" target=\"b\" parent=\"1\"/>";
        String model = "<mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/>"
                + "<mxCell id=\"a\" value=\"Book\" vertex=\"1\" parent=\"1\"/>"
                + "<mxCell id=\"b\" value=\"Cancel\" vertex=\"1\" parent=\"1\"/>" + edge + "</root></mxGraphModel>";
        // Kéo từ Book sang Cancel nhưng mũi tên nằm ở Book: Cancel mới là use case mở rộng.
        assertThat(service.compactDiagramXml(model.formatted("startArrow=open;endArrow=none;dashed=1;")))
                .contains("(chiều đã vẽ: \"Cancel\" [b] extend \"Book\" [a])");
        assertThat(service.compactDiagramXml(model.formatted("endArrow=none;dashed=1;"))).doesNotContain("chiều đã vẽ");
    }

    @Test
    void compactDiagramXmlSaysWhenNoShapeEnclosesTheUseCases() {
        String model = "<mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/>%s"
                + "<mxCell id=\"a\" value=\"Guest\" style=\"shape=umlActor;\" vertex=\"1\" parent=\"1\"/>"
                + "<mxCell id=\"u\" value=\"Book\" style=\"ellipse;\" vertex=\"1\" parent=\"%s\"/>"
                + "</root></mxGraphModel>";
        String frame = "<mxCell id=\"f\" value=\"Shop\" vertex=\"1\" parent=\"1\"/>";
        assertThat(service.compactDiagramXml(model.formatted("", "1"))).contains(
                "Trang 1 (sơ đồ chỉ có 1 trang):", "không hình nào bao quanh các ellipse");
        assertThat(service.compactDiagramXml(model.formatted(frame, "f"))).doesNotContain("không hình nào bao quanh");
    }

    @Test
    void compactDiagramXmlDescribesEdgeEndsFromMarkersNotDrawingOrder() {
        // Thoi aggregation ở startArrow (thư viện UML 2.5) và ở endArrow (thư viện UML chung) đều phải ra đúng đầu whole.
        String model = "<mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/>"
                + "<mxCell id=\"o\" value=\"Order\" vertex=\"1\" parent=\"1\"/>"
                + "<mxCell id=\"i\" value=\"Item\" vertex=\"1\" parent=\"1\"/>"
                + "<mxCell id=\"s\" value=\"Shape\" vertex=\"1\" parent=\"1\"/>"
                + "<mxCell id=\"agg\" style=\"endArrow=open;startArrow=diamondThin;startFill=0;\" edge=\"1\""
                + " source=\"o\" target=\"i\" parent=\"1\"><mxGeometry relative=\"1\" as=\"geometry\"/></mxCell>"
                + "<mxCell id=\"m1\" value=\"1\" style=\"edgeLabel;\" vertex=\"1\" connectable=\"0\" parent=\"agg\">"
                + "<mxGeometry x=\"-1\" relative=\"1\" as=\"geometry\"/></mxCell>"
                + "<mxCell id=\"m2\" value=\"0..*\" style=\"edgeLabel;\" vertex=\"1\" connectable=\"0\" parent=\"agg\">"
                + "<mxGeometry x=\"1\" relative=\"1\" as=\"geometry\"/></mxCell>"
                + "<mxCell id=\"m3\" value=\"contains\" style=\"edgeLabel;\" vertex=\"1\" parent=\"agg\">"
                + "<mxGeometry x=\"0.1\" relative=\"1\" as=\"geometry\"/></mxCell>"
                + "<mxCell id=\"comp\" style=\"endArrow=diamondThin;endFill=1;\" edge=\"1\""
                + " source=\"i\" target=\"o\" parent=\"1\"/>"
                + "<mxCell id=\"gen\" style=\"endArrow=block;endFill=0;\" edge=\"1\" source=\"i\" target=\"s\" parent=\"1\"/>"
                + "<mxCell id=\"filled\" style=\"endArrow=block;\" edge=\"1\" source=\"o\" target=\"s\" parent=\"1\"/>"
                + "<mxCell id=\"plain\" style=\"endArrow=none;\" edge=\"1\" source=\"o\" target=\"s\" parent=\"1\"/>"
                + "</root></mxGraphModel>";

        String compact = service.compactDiagramXml(model);

        assertThat(compact).contains(
                "nối \"Order\" [o] — \"Item\" [i] (nét liền; đầu \"Order\" [o]: thoi rỗng, nhãn 1;"
                        + " đầu \"Item\" [i]: mũi tên mở, nhãn 0..*): contains",
                "nối \"Item\" [i] — \"Order\" [o] (nét liền; đầu \"Order\" [o]: thoi đặc)",
                "nối \"Item\" [i] — \"Shape\" [s] (nét liền; đầu \"Shape\" [s]: tam giác rỗng)",
                // Draw.io tô đặc khi thiếu endFill nên block không ghi endFill=0 không phải generalization.
                "nối \"Order\" [o] — \"Shape\" [s] (nét liền; đầu \"Shape\" [s]: tam giác đặc)",
                "nối \"Order\" [o] — \"Shape\" [s] (nét liền; không đầu nào có ký hiệu)");
        assertThat(compact).doesNotContain("hình m1", "hình m2", "hình m3");
    }

    @Test
    void compactDiagramXmlFlagsDetachedEndsAndNamesActivationBarsByTheirLifeline() {
        String model = "<mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/>"
                + "<mxCell id=\"ui\" value=\":UI\" style=\"shape=umlLifeline;container=1;\" vertex=\"1\" parent=\"1\"/>"
                + "<mxCell id=\"svc\" value=\":Service\" style=\"shape=umlLifeline;container=1;\" vertex=\"1\" parent=\"1\"/>"
                + "<mxCell id=\"bar\" value=\"\" style=\"html=1;\" vertex=\"1\" parent=\"svc\"/>"
                + "<mxCell id=\"call\" value=\"book()\" style=\"endArrow=block;\" edge=\"1\" source=\"ui\" target=\"bar\""
                + " parent=\"1\"/>"
                + "<mxCell id=\"loose\" value=\"&lt;&lt;include&gt;&gt;\" style=\"endArrow=open;dashed=1;\" edge=\"1\""
                + " source=\"ui\" parent=\"1\"><mxGeometry relative=\"1\" as=\"geometry\">"
                + "<mxPoint x=\"300\" y=\"40\" as=\"targetPoint\"/></mxGeometry></mxCell>"
                + "</root></mxGraphModel>";

        String compact = service.compactDiagramXml(model);

        assertThat(compact).contains(
                "nối \":UI\" [ui] — \":Service\" [svc] qua hình con bar (nét liền;"
                        + " đầu \":Service\" [svc] qua hình con bar: tam giác đặc): book()",
                "nối \":UI\" [ui] — (không gắn hình) (nét đứt; đầu (không gắn hình): mũi tên mở): <<include>>");
    }

    @Test
    void cleanKeepsHtmlClassCompartmentsAndMarksTruncatedLabels() {
        assertThat(DiagramXml.clean("<p><b>Order</b></p><hr size=\"1\"/><p>+ id: UUID</p><hr/><p>+ pay(): void</p>"))
                .isEqualTo("Order | + id: UUID | + pay(): void");
        assertThat(DiagramXml.clean("a".repeat(1001))).endsWith("…(nhãn bị cắt)").startsWith("a".repeat(1000));
        assertThat(DiagramXml.clean("a".repeat(1000))).doesNotContain("nhãn bị cắt");
    }

    @Test
    void compactDiagramXmlShowsRenderedMessagePositionsAndContainingFrame() throws Exception {
        String resource = "/ai-eval/grading/swd392-workshop-registration/diagrams/registration-sequence.xml";
        String xml;
        try (var fixture = getClass().getResourceAsStream(resource)) {
            xml = new String(java.util.Objects.requireNonNull(fixture).readAllBytes(), StandardCharsets.UTF_8);
        }
        // Đảo vị trí cell của hai message, giữ tọa độ và cấu trúc của hình vẽ.
        String sent = xml.substring(xml.indexOf("    <mxCell id=\"post\""), xml.indexOf("    <mxCell id=\"check-permission\""));
        String denied = xml.substring(xml.indexOf("    <mxCell id=\"denied\""), xml.indexOf("    <mxCell id=\"persist\""));
        String shuffled = xml.replace(sent, "SWAP-CELL").replace(denied, sent).replace("SWAP-CELL", denied);

        String compact = service.compactDiagramXml(shuffled);
        assertThat(compact).contains(
                "[cạnh post] [y nguồn/đích 120/120]",
                "[cạnh denied] [y nguồn/đích 264.5/264.5, khung permission-break]");
        assertThat(compact.indexOf("[cạnh denied]")).isLessThan(compact.indexOf("[cạnh post]"));

        String routed = denied.replace("<mxGeometry as=\"geometry\" relative=\"1\" y=\"0\" />",
                "<mxGeometry as=\"geometry\" relative=\"1\"><Array as=\"points\">"
                        + "<mxPoint x=\"400\" y=\"400\"/></Array></mxGeometry>");
        assertThat(service.compactDiagramXml(shuffled.replace(denied, routed)))
                .contains("[cạnh denied] [y nguồn/đích 264.5/264.5]")
                .doesNotContain("[cạnh denied] [y nguồn/đích 264.5/264.5, khung permission-break]");

        String withoutAnchor = shuffled.replace("entryY=0.54", "entryY=unknown");
        assertThat(service.compactDiagramXml(withoutAnchor))
                .contains("[cạnh denied] [chưa rõ thứ tự dọc]");
    }

    @Test
    void compactDiagramXmlKeepsNotationAndEdgeReferencesAndReportsUnavailableEvidence() {
        String xml = """
                <mxGraphModel><root>
                  <mxCell id="0"/>
                  <mxCell id="layer" parent="0"/>
                  <mxCell id="hidden" parent="0" visible="0"/>
                  <mxCell id="a" vertex="1" parent="layer" value="&lt;i&gt;Booking&lt;/i&gt;"/>
                  <mxCell id="b" vertex="1" parent="layer" value="Member" style="fontStyle=4;rounded=1;"/>
                  <mxCell id="c" vertex="1" parent="layer" value="Receipt"/>
                  <mxCell id="d" vertex="1" parent="hidden" value="Hidden evidence"/>
                  <mxCell id="r" edge="1" parent="layer" source="a" target="b" style="endArrow=none;"/>
                  <mxCell id="ac" edge="1" parent="layer" source="c" target="r" style="endArrow=none;dashed=1;"/>
                  <mxCell id="unknown" edge="1" parent="layer" source="a" target="d" style="endArrow=none;"/>
                  <mxCell id="number" vertex="1" parent="layer" value="0..*" style="text;"/>
                </root></mxGraphModel>
                """;

        assertThat(service.compactDiagramXml(xml)).contains(
                "có phần tử ẩn hoặc chưa xác định được khả năng hiển thị",
                "Booking [nhãn có đoạn in nghiêng]", "Member [nhãn gạch chân, góc bo]",
                "nối \"Receipt\" [c] — cạnh [r] (nét đứt",
                "d (không thấy hình)", "0..* [nhãn rời, chưa gắn đầu cạnh]")
                .doesNotContain("Hidden evidence");
    }

    @Test
    void compactDiagramXmlMarksUnlabelledDarkFilledShapesAsSolid() {
        String xml = """
                <mxGraphModel><root>
                  <mxCell id="0"/>
                  <mxCell id="1" parent="0"/>
                  <mxCell id="initial" vertex="1" parent="1" value="" style="ellipse;fillColor=#000000;"/>
                  <mxCell id="bar" vertex="1" parent="1" value="" style="fillColor=black;"/>
                  <mxCell id="short" vertex="1" parent="1" value="" style="ellipse;fillColor=#000;"/>
                  <mxCell id="emptyHtml" vertex="1" parent="1" value="&lt;div&gt;&lt;br&gt;&lt;/div&gt;"
                      style="html=1;fillColor=#000000;"/>
                  <mxCell id="light" vertex="1" parent="1" value="" style="ellipse;fillColor=#fff;"/>
                  <mxCell id="plain" vertex="1" parent="1" value="" style="ellipse;fillColor=#FFFFFF;"/>
                  <mxCell id="none" vertex="1" parent="1" value="" style="ellipse;fillColor=none;"/>
                  <mxCell id="titled" vertex="1" parent="1" value="Header" style="fillColor=#1A1A1A;"/>
                </root></mxGraphModel>
                """;

        assertThat(service.compactDiagramXml(xml))
                .contains("hình initial (ellipse) [tô đặc]", "hình bar (chữ nhật) [tô đặc]",
                        "hình short (ellipse) [tô đặc]", "hình emptyHtml (chữ nhật) [tô đặc]")
                .doesNotContain("hình plain (ellipse) [", "hình none (ellipse) [", "hình light (ellipse) [",
                        "Header [tô đặc]");
    }

    @Test
    void compactDiagramXmlSpellsOutCrowsFootCardinalityPerEnd() {
        String xml = """
                <mxGraphModel><root>
                  <mxCell id="0"/>
                  <mxCell id="1" parent="0"/>
                  <mxCell id="d" vertex="1" parent="1" value="Donor"/>
                  <mxCell id="b" vertex="1" parent="1" value="Booking"/>
                  <mxCell id="e" edge="1" parent="1" source="d" target="b"
                      style="startArrow=ERzeroToMany;endArrow=ERmandOne;"/>
                  <mxCell id="plain" edge="1" parent="1" source="d" target="b" style="endArrow=open;"/>
                </root></mxGraphModel>
                """;

        String compact = service.compactDiagramXml(xml);

        assertThat(compact).contains("đầu \"Donor\" [d]: ER không hoặc nhiều; đầu \"Booking\" [b]: ER bắt buộc một; "
                + "mỗi \"Booking\" [b] có 0..* \"Donor\" [d]; mỗi \"Donor\" [d] có 1 \"Booking\" [b]) [cạnh e]");
        assertThat(compact.lines().filter(line -> line.contains("[cạnh plain]")).findFirst().orElseThrow())
                .doesNotContain("mỗi");
    }

    @Test
    void compactDiagramXmlShowsWhichShapesLieInsideTheSystemBoundary() {
        // Khung system boundary thường chỉ nằm đè lên use case (cùng parent="1"), nên phải xét theo tọa độ.
        String model = "<mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/>"
                + "<mxCell id=\"sys\" value=\"Hệ thống\" style=\"rounded=0;html=1;\" vertex=\"1\" parent=\"1\">"
                + "<mxGeometry x=\"200\" y=\"20\" width=\"400\" height=\"400\" as=\"geometry\"/></mxCell>"
                + "<mxCell id=\"uc\" value=\"Đặt sân\" style=\"ellipse;html=1;\" vertex=\"1\" parent=\"1\">"
                + "<mxGeometry x=\"300\" y=\"100\" width=\"140\" height=\"60\" as=\"geometry\"/></mxCell>"
                + "<mxCell id=\"actor\" value=\"Khách\" style=\"shape=umlActor;html=1;\" vertex=\"1\" parent=\"1\">"
                + "<mxGeometry x=\"60\" y=\"100\" width=\"30\" height=\"60\" as=\"geometry\"/></mxCell>"
                + "<mxCell id=\"cls\" value=\"Order\" style=\"swimlane;childLayout=stackLayout;\" vertex=\"1\" parent=\"1\">"
                + "<mxGeometry x=\"700\" y=\"20\" width=\"160\" height=\"80\" as=\"geometry\"/></mxCell>"
                + "<mxCell id=\"attr\" value=\"+ id: UUID\" style=\"text;html=1;\" vertex=\"1\" parent=\"cls\">"
                + "<mxGeometry y=\"26\" width=\"160\" height=\"26\" as=\"geometry\"/></mxCell>"
                + "</root></mxGraphModel>";

        String compact = service.compactDiagramXml(model);

        assertThat(compact).contains("hình sys (chữ nhật): Hệ thống", "hình uc (ellipse) trong sys: Đặt sân",
                "hình actor (umlActor): Khách", "hình attr (text) trong cls: + id: UUID");
        assertThat(compact).doesNotContain("actor (umlActor) trong", "sys (chữ nhật) trong");
    }

    @Test
    void compactDiagramXmlDescribesPositionsLanesTableBordersAndDashedLines() {
        // Nhánh bằng chứng của bản tóm tắt chưa có test (review PR #174).
        String xml = """
                <mxGraphModel><root>
                  <mxCell id="0"/>
                  <mxCell id="1" parent="0"/>
                  <mxCell id="lane" vertex="1" parent="1" value="Customer" style="swimlane;horizontal=0;">
                    <mxGeometry x="0" y="0" width="400" height="200" as="geometry"/></mxCell>
                  <mxCell id="pin" vertex="1" parent="lane" value="Pin" style="ellipse;">
                    <mxGeometry x="0.5" y="0.25" width="10" height="10" relative="1" as="geometry"/></mxCell>
                  <mxCell id="tbl" vertex="1" parent="1" value="Orders" style="shape=table;childLayout=tableLayout;">
                    <mxGeometry x="500" y="0" width="200" height="100" as="geometry"/></mxCell>
                  <mxCell id="pk" vertex="1" parent="tbl" value="PK" style="shape=partialRectangle;top=0;right=1;bottom=0;left=1;">
                    <mxGeometry x="0" y="30" width="40" height="30" as="geometry"/></mxCell>
                  <mxCell id="sep" vertex="1" parent="1" value="Divider" style="line;dashed=1;">
                    <mxGeometry x="0" y="300" width="100" height="10" as="geometry"/></mxCell>
                </root></mxGraphModel>
                """;

        assertThat(service.compactDiagramXml(xml)).contains("horizontal=0", "[vị trí tương đối x/y 0.5/0.25]",
                "[vị trí trong bảng x/y 0/30]", "viền trên/phải/dưới/trái 0/1/0/1", "Divider [nét đứt]");
    }

    @Test
    void plainTextMarksTeacherBlocksWhenMixed() {
        DocumentModel document = new DocumentModel(new ArrayList<>(List.of(paragraph(BlockOrigin.TEACHER, "Đề"),
                paragraph(BlockOrigin.STUDENT, "Bài làm"))));
        assertThat(service.toPlainText(document)).isEqualTo("> Đề\n\nBài làm");
    }

    @Test
    void plainTextTreatsATemplateDiagramTheStudentDrewOnAsWork() {
        // Sơ đồ mẫu học viên đã vẽ lên không bị đánh dấu là chữ của đề trong prompt AI (2026-12-01).
        DocumentBlock drawn = new DocumentBlock(UUID.randomUUID(), BlockOrigin.TEACHER, BlockType.DIAGRAM,
                JsonNodeFactory.instance.objectNode().put("diagramType", "STATE").put("xml", DIAGRAM)
                        .put("studentEdited", true));
        String text = service.toPlainText(new DocumentModel(List.of(paragraph(BlockOrigin.TEACHER, "Đề"), drawn)));
        assertThat(text).startsWith("> Đề\n\n[Sơ đồ").doesNotContain("> [Sơ đồ");
    }

    @Test
    void plainTextWithBlockIdsLabelsEveryBlockAndKeepsTeacherMarks() {
        DocumentBlock teacher = paragraph(BlockOrigin.TEACHER, "Đề");
        DocumentBlock student = paragraph(BlockOrigin.STUDENT, "Bài làm");
        DocumentModel document = new DocumentModel(new ArrayList<>(List.of(teacher, student)));
        assertThat(service.toPlainTextWithBlockIds(document)).isEqualTo(
                "[block " + teacher.id() + "]\n> Đề\n\n[block " + student.id() + "]\nBài làm");
        assertThat(service.toPlainText(document)).doesNotContain("[block ");
    }

    private static String deflate(String text) {
        byte[] input = URLEncoder.encode(text, StandardCharsets.UTF_8).replace("+", "%20").getBytes(StandardCharsets.UTF_8);
        Deflater deflater = new Deflater(Deflater.DEFAULT_COMPRESSION, true);
        deflater.setInput(input);
        deflater.finish();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[1024];
        while (!deflater.finished()) {
            out.write(buffer, 0, deflater.deflate(buffer));
        }
        return Base64.getEncoder().encodeToString(out.toByteArray());
    }
}

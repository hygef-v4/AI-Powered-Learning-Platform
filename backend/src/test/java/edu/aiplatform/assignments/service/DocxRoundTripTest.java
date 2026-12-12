package edu.aiplatform.assignments.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import edu.aiplatform.assignments.contract.BlockOrigin;
import edu.aiplatform.assignments.contract.BlockType;
import edu.aiplatform.assignments.contract.CriterionKind;
import edu.aiplatform.assignments.contract.DocumentBlock;
import edu.aiplatform.assignments.contract.DocumentModel;
import edu.aiplatform.assignments.contract.DocxImportPreview;
import edu.aiplatform.assignments.contract.IDiagramLinker;
import edu.aiplatform.assignments.contract.RubricCriterion;
import edu.aiplatform.assignments.contract.RubricItem;
import edu.aiplatform.assignments.contract.ValidationIssue;
import edu.aiplatform.files.contract.ArtifactPurpose;
import edu.aiplatform.files.contract.FileRef;
import edu.aiplatform.files.contract.IArtifact;
import edu.aiplatform.identity.contract.Actor;
import edu.aiplatform.identity.contract.Role;
import edu.aiplatform.shared.error.ApiException;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFParagraph;
import org.apache.poi.xwpf.usermodel.XWPFTable;
import org.junit.jupiter.api.Test;

/** F7; BR-U07-60…62; P4: xuất có alt text, hyperlink, chunk mxfile; nhập khôi phục sơ đồ theo thứ tự ưu tiên. */
class DocxRoundTripTest {

    private final IArtifact artifacts = mock(IArtifact.class);
    private final DocxExporter exporter = new DocxExporter(artifacts);
    private final DocxImporter importer = new DocxImporter(artifacts);
    private final Actor teacher = new Actor(UUID.randomUUID(), Role.TEACHER);
    private final UUID assignmentId = UUID.randomUUID();

    private final IDiagramLinker linker = new IDiagramLinker() {
        @Override
        public String linkFor(UUID blockId) {
            return assignmentId + "/" + blockId;
        }

        @Override
        public String viewUrlFor(UUID blockId) {
            return "https://lms.example/assignments/" + assignmentId + "/diagrams/" + blockId;
        }
    };

    private DocumentModel skeleton(DocumentBlock diagram) {
        ObjectNode list = JsonNodeFactory.instance.objectNode().put("ordered", true);
        list.putArray("items").addObject().put("level", 0).putArray("runs").addObject().put("text", "Bước một");
        ObjectNode table = JsonNodeFactory.instance.objectNode().put("headerRow", true);
        var row = table.putArray("rows").addArray();
        row.addObject().putArray("runs").addObject().put("text", "Cột A");
        row.addObject().putArray("runs").addObject().put("text", "Cột B");
        return new DocumentModel(List.of(AssignmentFixtures.heading("H1", "Phân tích"),
                AssignmentFixtures.heading("H2", "Use case"), AssignmentFixtures.paragraph("Mô tả hệ thống"),
                new DocumentBlock(UUID.randomUUID(), BlockOrigin.TEACHER, BlockType.LIST, list),
                new DocumentBlock(UUID.randomUUID(), BlockOrigin.TEACHER, BlockType.TABLE, table), diagram));
    }

    @Test
    void exportedDiagramComesBackByCodeWithStylesPreserved() {
        DocumentBlock diagram = AssignmentFixtures.diagram(DocumentModelServiceTest.DIAGRAM);
        byte[] docx = exporter.export("Đề 1", "Làm theo nhóm mục", skeleton(diagram), linker);
        DocxImportPreview preview = importer.preview(teacher, docx, BlockOrigin.TEACHER, true,
                ref -> ref.equals(assignmentId + "/" + diagram.id()) ? Optional.of(DocumentModelServiceTest.DIAGRAM) : Optional.empty());
        List<DocumentBlock> blocks = preview.document().blocks();
        assertThat(blocks).extracting(DocumentBlock::type).contains(BlockType.HEADING, BlockType.PARAGRAPH, BlockType.LIST,
                BlockType.TABLE, BlockType.DIAGRAM);
        assertThat(blocks).filteredOn(b -> b.type() == BlockType.HEADING).extracting(b -> b.content().path("style").asText())
                .containsExactly("H1", "H2"); // Tên bài (Title, không đánh số) thành văn bản thường.
        assertThat(blocks).filteredOn(b -> b.type() == BlockType.DIAGRAM).singleElement().satisfies(b -> {
            assertThat(b.content().path("xml").asText()).isEqualTo(DocumentModelServiceTest.DIAGRAM);
            assertThat(b.content().path("alt").asText()).isEqualTo("Lớp");
        });
        assertThat(preview.warnings()).extracting(ValidationIssue::code).contains("DIAGRAM_RESTORED_BY_CODE");
        assertThat(blocks).allMatch(b -> b.origin() == BlockOrigin.TEACHER);
    }

    @Test
    void importKeepsTheRealDiagramPngButNotTheGeneratedPlaceholder() {
        DocumentBlock placeholder = AssignmentFixtures.diagram(DocumentModelServiceTest.DIAGRAM);
        DocumentBlock real = AssignmentFixtures.diagram(DocumentModelServiceTest.DIAGRAM);
        // Ảnh thật của sơ đồ (ở đây là ảnh trắng 480x270 không trùng ảnh hệ thống tự dựng vì không có chunk mxfile).
        byte[] saved = PngChunks.drawDiagramPlaceholder(null, false);
        ((ObjectNode) real.content()).put("pngPreview", "data:image/png;base64," + java.util.Base64.getEncoder().encodeToString(saved));

        List<DocumentBlock> fromPlaceholder = importer.preview(teacher, exporter.export("Đề", null, skeleton(placeholder), linker),
                BlockOrigin.TEACHER, true, ref -> Optional.empty()).document().blocks();
        List<DocumentBlock> fromReal = importer.preview(teacher, exporter.export("Đề", null, skeleton(real), linker),
                BlockOrigin.TEACHER, true, ref -> Optional.empty()).document().blocks();

        assertThat(fromPlaceholder).filteredOn(b -> b.type() == BlockType.DIAGRAM).singleElement()
                .satisfies(b -> assertThat(b.content().has("pngPreview")).isFalse());
        assertThat(fromReal).filteredOn(b -> b.type() == BlockType.DIAGRAM).singleElement()
                .satisfies(b -> assertThat(b.content().path("pngPreview").asText()).startsWith("data:image/png;base64,"));
    }

    @Test
    void withoutAccessToSourceTheDiagramComesFromThePngChunk() {
        DocumentBlock diagram = AssignmentFixtures.diagram(DocumentModelServiceTest.DIAGRAM);
        byte[] docx = exporter.export("Đề", null, skeleton(diagram), linker);
        DocxImportPreview preview = importer.preview(teacher, docx, BlockOrigin.TEACHER, true, ref -> Optional.empty());
        assertThat(preview.warnings()).extracting(ValidationIssue::code).contains("DIAGRAM_RESTORED_BY_PNG");
        assertThat(preview.document().blocks()).filteredOn(b -> b.type() == BlockType.DIAGRAM).singleElement()
                .satisfies(b -> assertThat(DiagramXml.countCells(b.content().path("xml").asText())).isEqualTo(1));
    }

    @Test
    void diagramBecomesImageWhenAssignmentHasDiagramsOff() {
        when(artifacts.store(eq(teacher), eq(ArtifactPurpose.DOCUMENT_IMAGE), any())).thenReturn(new FileRef("ref-1"));
        DocumentBlock diagram = AssignmentFixtures.diagram(DocumentModelServiceTest.DIAGRAM);
        byte[] docx = exporter.export("Đề", null, skeleton(diagram), linker);
        DocxImportPreview preview = importer.preview(teacher, docx, BlockOrigin.STUDENT, false, ref -> Optional.empty());
        assertThat(preview.document().blocks()).noneMatch(b -> b.type() == BlockType.DIAGRAM);
        assertThat(preview.document().blocks()).filteredOn(b -> b.type() == BlockType.IMAGE).singleElement()
                .satisfies(b -> assertThat(b.content().path("fileRef").asText()).isEqualTo("ref-1"));
        assertThat(preview.warnings()).extracting(ValidationIssue::code).contains("DIAGRAM_KEPT_AS_IMAGE");
    }

    @Test
    void rubricIsExportedAsItsOwnDocumentWithoutTheSkeleton() throws Exception {
        RubricCriterion criterion = new RubricCriterion(UUID.randomUUID(), "Đủ actor", "", CriterionKind.TEXT,
                List.of(new RubricItem(UUID.randomUUID(), "Đủ actor", new BigDecimal("1.5"))));
        byte[] docx = exporter.exportRubric("Đề 1", List.of(new DocxExporter.RubricSection("Use case", List.of(criterion),
                new BigDecimal("1.5"))));
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            assertThat(doc.getParagraphs()).extracting(XWPFParagraph::getText)
                    .contains("Đề 1", "Rubric", "Use case (1.5 điểm)").doesNotContain("Mô tả hệ thống");
            XWPFTable table = doc.getTables().get(0);
            assertThat(table.getRow(0).getCell(0).getText()).isEqualTo("Mục chấm");
            assertThat(table.getRow(1).getCell(0).getText()).isEqualTo("Đủ actor");
            assertThat(table.getRow(1).getCell(1).getText()).isEqualTo("1.5");
        }
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(exporter.exportRubric("Đề 1", List.of())))) {
            assertThat(doc.getTables()).isEmpty();
            assertThat(doc.getParagraphs()).extracting(XWPFParagraph::getText).contains("Chưa có mục chấm.");
        }
    }

    @Test
    void rubricExportSurvivesMissingTitlesAndPointsAndShowsTheTotal() throws Exception {
        RubricCriterion untitled = new RubricCriterion(UUID.randomUUID(), null, null, CriterionKind.TEXT,
                List.of(new RubricItem(UUID.randomUUID(), null, null),
                        new RubricItem(UUID.randomUUID(), "Đúng quan hệ", new BigDecimal("2.00"))));
        byte[] docx = exporter.exportRubric(null, List.of(
                new DocxExporter.RubricSection(null, List.of(untitled), null),
                new DocxExporter.RubricSection("I.1. Sơ đồ lớp", List.of(untitled), new BigDecimal("2.00"))));
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            assertThat(doc.getParagraphs()).extracting(XWPFParagraph::getText)
                    .contains("Tổng điểm: 2", "I.1. Sơ đồ lớp (2 điểm)");
            assertThat(doc.getTables()).hasSize(2);
            assertThat(doc.getTables().get(1).getRow(2).getCell(1).getText()).isEqualTo("2");
        }
    }

    @Test
    void emptyTableFillsThePageAndAnUndrawnDiagramIsAnEmptyFrame() throws Exception {
        ObjectNode table = JsonNodeFactory.instance.objectNode();
        var rows = table.putArray("rows");
        for (int i = 0; i < 3; i++) {
            var row = rows.addArray();
            for (int j = 0; j < 4; j++) {
                row.addObject().putArray("runs");
            }
        }
        DocumentBlock undrawn = AssignmentFixtures.diagram("");
        byte[] docx = exporter.export("Đề", null, new DocumentModel(List.of(AssignmentFixtures.heading("H1", "Câu 1"),
                new DocumentBlock(UUID.randomUUID(), BlockOrigin.TEACHER, BlockType.TABLE, table), undrawn)), linker);
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            XWPFTable exported = doc.getTables().get(0);
            assertThat(exported.getRows()).hasSize(3);
            assertThat(exported.getWidthType()).isEqualTo(org.apache.poi.xwpf.usermodel.TableWidthType.PCT);
            assertThat(exported.getRow(0).getTableCells()).hasSize(4)
                    .allSatisfy(cell -> assertThat(cell.getWidthType())
                            .isEqualTo(org.apache.poi.xwpf.usermodel.TableWidthType.PCT));
            assertThat(doc.getParagraphs()).extracting(XWPFParagraph::getText)
                    .anySatisfy(text -> assertThat(text).contains("Chưa có sơ đồ"))
                    .noneSatisfy(text -> assertThat(text).contains("bấm vào ảnh"));
        }
        assertThat(PngChunks.drawDiagramPlaceholder(null, false)).isNotEqualTo(PngChunks.drawDiagramPlaceholder(null, true));
    }

    @Test
    void exportUsesTheSavedDiagramPngAndAWhiteImageForAnEmptyDiagram() throws Exception {
        byte[] saved = PngChunks.drawDiagramPlaceholder(null, false);
        DocumentBlock drawn = AssignmentFixtures.diagram(DocumentModelServiceTest.DIAGRAM);
        ((ObjectNode) drawn.content()).put("pngPreview",
                "data:image/png;base64," + java.util.Base64.getEncoder().encodeToString(saved));
        DocumentBlock empty = AssignmentFixtures.diagram(
                "<mxfile><diagram id=\"p\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/>"
                        + "</root></mxGraphModel></diagram></mxfile>");
        // Draw.io xuất SVG cả khi sơ đồ trống: không vì thế mà dùng hình đại diện.
        ((ObjectNode) empty.content()).put("svgPreview", "<svg xmlns=\"http://www.w3.org/2000/svg\"/>");

        byte[] docx = exporter.export("Đề", null, new DocumentModel(List.of(drawn, empty)), linker);

        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            List<byte[]> pictures = doc.getAllPictures().stream()
                    .map(org.apache.poi.xwpf.usermodel.XWPFPictureData::getData).toList();
            assertThat(pictures).hasSize(2);
            assertThat(PngChunks.readMxfile(pictures.get(0))).contains(DocumentModelServiceTest.DIAGRAM);
            assertThat(pictures.get(0)).hasSizeGreaterThan(saved.length);
            assertThat(java.util.Arrays.equals(pictures.get(0), PngChunks.drawDiagramPlaceholder(DocumentModelServiceTest.DIAGRAM)))
                    .isFalse();
            assertThat(pictures.get(1)).isNotEqualTo(PngChunks.drawDiagramPlaceholder(null, false));
            assertThat(PngChunks.readMxfile(pictures.get(1))).isPresent();
        }
        assertThat(PngChunks.readPngDataUri("data:image/png;base64,bm90IGEgcG5n")).isEmpty();
        assertThat(PngChunks.readPngDataUri("data:image/svg+xml;base64,AAAA")).isEmpty();
    }

    @Test
    void exportKeepsTheFormattingShownInTheEditor() throws Exception {
        ObjectNode title = JsonNodeFactory.instance.objectNode().put("align", "CENTER");
        title.putArray("runs").addObject().put("text", "Đề giữa kỳ").put("italic", true);
        ObjectNode heading = JsonNodeFactory.instance.objectNode().put("style", "H1").put("text", "Phân tích")
                .put("align", "RIGHT");
        heading.putArray("runs").addObject().put("text", "Phân tích").put("underline", true).put("color", "#C00000");
        ObjectNode paragraph = JsonNodeFactory.instance.objectNode();
        // Ký tự điều khiển dán từ nơi khác vào: phải bỏ, nếu còn thì Word báo tệp hỏng.
        paragraph.putArray("runs").addObject().put("text", "Tô nền").put("highlight", "#FFF2CC")
                .put("color", "not-a-color");
        ObjectNode table = JsonNodeFactory.instance.objectNode();
        table.putArray("widths").add(70).add(30);
        var row = table.putArray("rows").addArray();
        row.addObject().put("align", "CENTER").putArray("runs").addObject().put("text", "A");
        row.addObject().putArray("runs").addObject().put("text", "B");
        DocumentModel model = new DocumentModel(List.of(
                new DocumentBlock(UUID.randomUUID(), BlockOrigin.TEACHER, BlockType.HEADING, heading),
                new DocumentBlock(UUID.randomUUID(), BlockOrigin.TEACHER, BlockType.PARAGRAPH, paragraph),
                new DocumentBlock(UUID.randomUUID(), BlockOrigin.TEACHER, BlockType.TABLE, table)), title);

        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(exporter.export("Tên thuần", null, model, linker)))) {
            XWPFParagraph first = doc.getParagraphs().get(0);
            assertThat(first.getText()).isEqualTo("Đề giữa kỳ");
            assertThat(first.getAlignment()).isEqualTo(org.apache.poi.xwpf.usermodel.ParagraphAlignment.CENTER);
            assertThat(first.getRuns().get(0).isItalic()).isTrue();
            XWPFParagraph exportedHeading = doc.getParagraphs().get(1);
            assertThat(exportedHeading.getText()).isEqualTo("I. Phân tích");
            assertThat(exportedHeading.getAlignment()).isEqualTo(org.apache.poi.xwpf.usermodel.ParagraphAlignment.RIGHT);
            assertThat(exportedHeading.getRuns().get(1).getColor()).isEqualTo("C00000");
            XWPFParagraph body = doc.getParagraphs().get(2);
            assertThat(body.getText()).isEqualTo("Tô nền");
            assertThat(body.getRuns().get(0).getCTR().xmlText()).contains("w:fill=\"FFF2CC\"");
            XWPFTable exported = doc.getTables().get(0);
            assertThat(exported.getRow(0).getCell(0).getWidth()).isGreaterThan(exported.getRow(0).getCell(1).getWidth());
            assertThat(exported.getRow(0).getCell(0).getParagraphs().get(0).getAlignment())
                    .isEqualTo(org.apache.poi.xwpf.usermodel.ParagraphAlignment.CENTER);
        }
    }

    @Test
    void importKeepsBoldItalicAndHighlightOfExportedAndWordFormattedText() {
        ObjectNode paragraph = JsonNodeFactory.instance.objectNode();
        var runs = paragraph.putArray("runs");
        runs.addObject().put("text", "Đậm tô nền").put("bold", true).put("highlight", "#FFF2CC");
        runs.addObject().put("text", " thường");
        DocumentModel model = new DocumentModel(List.of(AssignmentFixtures.heading("H1", "Phân tích"),
                new DocumentBlock(UUID.randomUUID(), BlockOrigin.STUDENT, BlockType.PARAGRAPH, paragraph)));
        List<DocumentBlock> exported = importer.preview(teacher, exporter.export("Đề 1", "", model, linker), BlockOrigin.STUDENT,
                true, ref -> Optional.empty()).document().blocks();
        var back = exported.stream().filter(b -> b.type() == BlockType.PARAGRAPH
                && b.content().path("runs").get(0).path("text").asText().equals("Đậm tô nền")).findFirst().orElseThrow();
        assertThat(back.content().path("runs").get(0).path("bold").asBoolean()).isTrue();
        assertThat(back.content().path("runs").get(0).path("highlight").asText()).isEqualTo("#FFF2CC");
        assertThat(back.content().path("runs").get(1).has("highlight")).isFalse();

        // Tệp viết trong Word: bút highlight và kiểu ký tự Strong, Emphasis.
        byte[] word = docx(doc -> {
            XWPFParagraph p = doc.createParagraph();
            var marked = p.createRun();
            marked.setText("Vàng");
            marked.getCTR().addNewRPr().addNewHighlight().setVal(org.openxmlformats.schemas.wordprocessingml.x2006.main.STHighlightColor.YELLOW);
            var strong = p.createRun();
            strong.setText(" mạnh");
            strong.setStyle("Strong");
            var emphasis = p.createRun();
            emphasis.setText(" nghiêng");
            emphasis.setStyle("Emphasis");
        });
        var fromWord = importer.preview(teacher, word, BlockOrigin.STUDENT, true, ref -> Optional.empty()).document().blocks()
                .get(0).content().path("runs");
        assertThat(fromWord.get(0).path("highlight").asText()).isEqualTo("#FFFF00");
        assertThat(fromWord.get(1).path("bold").asBoolean()).isTrue();
        assertThat(fromWord.get(2).path("italic").asBoolean()).isTrue();
    }

    @Test
    void exportedPngCarriesMxfileChunk() {
        byte[] png = PngChunks.drawDiagramPlaceholder(DocumentModelServiceTest.DIAGRAM);
        assertThat(PngChunks.isPng(png)).isTrue();
        assertThat(PngChunks.readMxfile(png)).contains(DocumentModelServiceTest.DIAGRAM);
        assertThat(PngChunks.readSize(png)).hasValueSatisfying(size -> assertThat(size).containsExactly(480, 270));
    }

    private static byte[] docx(java.util.function.Consumer<XWPFDocument> build) {
        try (XWPFDocument doc = new XWPFDocument(); java.io.ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            build.accept(doc);
            doc.write(out);
            return out.toByteArray();
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private static void para(XWPFDocument doc, String style, String text, boolean bold) {
        XWPFParagraph p = doc.createParagraph();
        if (style != null) {
            p.setStyle(style);
        }
        var run = p.createRun();
        run.setText(text);
        run.setBold(bold);
    }

    @Test
    void numberedHeadingsBecomeTheSectionTreeWithoutTheirOriginalNumbers() {
        byte[] file = docx(doc -> {
            para(doc, "Heading1", "ĐỀ THI CUỐI KỲ", false);
            para(doc, "Heading1", "Bối cảnh", false);
            para(doc, "Heading1", "I. Phân tích", false);
            para(doc, "Heading2", "1. Use case", false);
            para(doc, "Heading2", "2) Class diagram", false);
            para(doc, null, "II. THIẾT KẾ", true);
            para(doc, null, "1.1 Kiến trúc", true);
            para(doc, null, "1. Đây là một ý thường, không in đậm", false);
        });
        List<DocumentBlock> blocks = importer.preview(teacher, file, BlockOrigin.TEACHER, true, ref -> Optional.empty())
                .document().blocks();
        assertThat(blocks).extracting(b -> b.type() + ":" + (b.type() == BlockType.HEADING
                        ? b.content().path("style").asText() + " " + b.content().path("text").asText()
                        : b.content().path("runs").get(0).path("text").asText()))
                .containsExactly("PARAGRAPH:ĐỀ THI CUỐI KỲ", "PARAGRAPH:Bối cảnh", "HEADING:H1 Phân tích",
                        "HEADING:H2 Use case", "HEADING:H2 Class diagram", "HEADING:H1 THIẾT KẾ", "HEADING:H2 Kiến trúc",
                        "PARAGRAPH:1. Đây là một ý thường, không in đậm");
        // Tiêu đề không đánh số thành văn bản thường in đậm.
        assertThat(blocks.get(0).content().path("runs").get(0).path("bold").asBoolean()).isTrue();
    }

    @Test
    void questionLabelsBecomeSectionsWithoutTheLabelBecauseTheEditorRenumbersThem() {
        byte[] file = docx(doc -> {
            para(doc, "Heading1", "Phần I: Phân tích", false);
            para(doc, "Heading2", "Câu 1: Vẽ use case", false);
            para(doc, null, "Câu 2. Class diagram", true);
            para(doc, null, "Câu 3 (2 điểm): Sequence", true);
            para(doc, "Heading2", "Lưu ý: Nộp đúng mẫu", false);
            para(doc, "Heading1", "Phần II: Thiết kế", false);
            para(doc, "Heading2", "Câu 4:", false);
            para(doc, null, "Đề bài nằm ở đoạn sau nhãn.", false);
            para(doc, null, "a) Actor", true);
            para(doc, null, "Câu 5: không in đậm vẫn là mục", false);
            para(doc, "Heading2", "Phần CLI: Giao diện dòng lệnh", false);
        });
        DocumentModel model = importer.preview(teacher, file, BlockOrigin.TEACHER, true, ref -> Optional.empty())
                .document();
        assertThat(model.blocks()).extracting(b -> b.type() + ":" + (b.type() == BlockType.HEADING
                        ? b.content().path("style").asText() + " " + b.content().path("text").asText()
                        : b.content().path("runs").get(0).path("text").asText()))
                .containsExactly("HEADING:H1 Phân tích", "HEADING:H2 Vẽ use case", "HEADING:H2 Class diagram",
                        "HEADING:H2 Sequence", "PARAGRAPH:Lưu ý: Nộp đúng mẫu", "HEADING:H1 Thiết kế",
                        "HEADING:H2 ", "PARAGRAPH:Đề bài nằm ở đoạn sau nhãn.", "HEADING:H3 Actor",
                        "HEADING:H2 không in đậm vẫn là mục",
                        "PARAGRAPH:Phần CLI: Giao diện dòng lệnh");
    }

    @Test
    void handwrittenNumberFollowedByALabelLosesBoth() {
        byte[] file = docx(doc -> {
            para(doc, "Heading1", "1. Câu 1: Vẽ use case", false);
            para(doc, "Heading1", "2. Câu 2:", false);
            para(doc, null, "2.1. Actor", false);
        });
        List<DocumentBlock> blocks = importer.preview(teacher, file, BlockOrigin.TEACHER, true, ref -> Optional.empty())
                .document().blocks();
        assertThat(blocks).extracting(b -> b.content().path("style").asText() + " " + b.content().path("text").asText())
                .containsExactly("H1 Vẽ use case", "H1 ", "H2 Actor");
    }

    /** Danh sách số tự động một cấp "%1." để thử đoạn đánh số tự động của Word. */
    private static java.math.BigInteger decimalList(XWPFDocument doc) {
        var abstractNum = org.openxmlformats.schemas.wordprocessingml.x2006.main.CTAbstractNum.Factory.newInstance();
        abstractNum.setAbstractNumId(java.math.BigInteger.ONE);
        var lvl = abstractNum.addNewLvl();
        lvl.setIlvl(java.math.BigInteger.ZERO);
        lvl.addNewNumFmt().setVal(org.openxmlformats.schemas.wordprocessingml.x2006.main.STNumberFormat.DECIMAL);
        lvl.addNewLvlText().setVal("%1.");
        var numbering = doc.createNumbering();
        return numbering.addNum(numbering.addAbstractNum(new org.apache.poi.xwpf.usermodel.XWPFAbstractNum(abstractNum)));
    }

    private static void autoNumbered(XWPFDocument doc, java.math.BigInteger numId, String text, boolean bold) {
        para(doc, null, text, bold);
        XWPFParagraph p = doc.getLastParagraph();
        p.setNumID(numId);
        p.setNumILvl(java.math.BigInteger.ZERO);
    }

    @Test
    void wordAutoNumberingIsNeverASectionButThePatternAfterItIs() {
        byte[] file = docx(doc -> {
            java.math.BigInteger numId = decimalList(doc);
            autoNumbered(doc, numId, "Q1 (0.5 point):", false);
            autoNumbered(doc, numId, "Class Diagram", true);
            autoNumbered(doc, numId, "Q2 (2.5 points):", false);
            para(doc, null, "2.1. Context diagram", false);
            autoNumbered(doc, numId, "Draw external entities", false);
            autoNumbered(doc, numId, "Draw the data flows", false);
        });
        List<DocumentBlock> blocks = importer.preview(teacher, file, BlockOrigin.TEACHER, true, ref -> Optional.empty())
                .document().blocks();
        assertThat(blocks).extracting(b -> b.type() + (b.type() == BlockType.HEADING
                        ? ":" + b.content().path("style").asText() + " " + b.content().path("text").asText()
                        : ":" + b.content().path("items").size()))
                .containsExactly("HEADING:H1 ", "LIST:1", "HEADING:H1 ", "HEADING:H2 Context diagram", "LIST:2");
    }

    @Test
    void typedListNumberBeforeAPatternIsOnlyDecoration() {
        byte[] file = docx(doc -> {
            para(doc, null, "1. Q1 (0.5 point):", false);
            para(doc, null, "2. Q2 (2.5 points):", false);
            para(doc, null, "a) 2.1. Context diagram", false);
            para(doc, null, "• 2.2. Use case", false);
            para(doc, null, "1. Draw external entities", false);
        });
        List<DocumentBlock> blocks = importer.preview(teacher, file, BlockOrigin.TEACHER, true, ref -> Optional.empty())
                .document().blocks();
        assertThat(blocks).extracting(DocxRoundTripTest::describe)
                .containsExactly("HEADING:H1 ", "HEADING:H1 ", "HEADING:H2 Context diagram", "HEADING:H2 Use case",
                        "PARAGRAPH:1. Draw external entities");
        assertThat(DocxImporter.parseMarker("1. Q1 (0.5 point):"))
                .isEqualTo(new DocxImporter.Marker("q DEC", "", List.of("1")));
        assertThat(DocxImporter.parseMarker("2.1 Vẽ")).isEqualTo(new DocxImporter.Marker("DEC", "Vẽ", List.of("2", "1")));
    }

    private static void boldLead(XWPFDocument doc, String bold, String plain) {
        XWPFParagraph p = doc.createParagraph();
        var lead = p.createRun();
        lead.setText(bold);
        lead.setBold(true);
        p.createRun().setText(plain);
    }

    private static String describe(DocumentBlock b) {
        return b.type() + ":" + (b.type() == BlockType.HEADING
                ? b.content().path("style").asText() + " " + b.content().path("text").asText()
                : b.content().path("runs").get(0).path("text").asText());
    }

    @Test
    void paragraphWithOnlyABoldLabelBecomesASectionFollowedByItsQuestionText() {
        String longBold = "Câu 4: " + "x".repeat(250);
        byte[] file = docx(doc -> {
            boldLead(doc, "Câu 1:", " Vẽ use case cho hệ thống đặt phòng.");
            boldLead(doc, "Câu 2: Class diagram.", " Vẽ class diagram.");
            boldLead(doc, "a)", " Actor chính");
            boldLead(doc, "Lưu ý:", " nộp đúng mẫu.");
            para(doc, null, longBold, true);
            boldLead(doc, "Câu", " 5: số không in đậm.");
        });
        List<DocumentBlock> blocks = importer.preview(teacher, file, BlockOrigin.TEACHER, true, ref -> Optional.empty())
                .document().blocks();

        // Nhãn có từ khóa không cần in đậm số (yêu cầu 2026-12-06); in đậm cả đoạn dài thì mục không tên.
        assertThat(blocks).extracting(DocxRoundTripTest::describe).containsExactly(
                "HEADING:H1 ", "PARAGRAPH:Vẽ use case cho hệ thống đặt phòng.",
                "HEADING:H1 Class diagram.", "PARAGRAPH:Vẽ class diagram.",
                "HEADING:H2 ", "PARAGRAPH:Actor chính",
                "PARAGRAPH:Lưu ý:", "HEADING:H1 ", "PARAGRAPH:" + "x".repeat(250),
                "HEADING:H1 ", "PARAGRAPH:số không in đậm.");
        assertThat(blocks.get(1).content().at("/runs/0/bold").asBoolean(false)).as("đề bài giữ chữ thường").isFalse();
    }

    @Test
    void boldQuestionNumberWithPointsInPlainTextIsALabel() {
        byte[] file = docx(doc -> {
            boldLead(doc, "Question 1", " (0.5 point): Complete all parts.");
            boldLead(doc, "1.", " Câu 2: Đọc đề.");
        });
        List<DocumentBlock> blocks = importer.preview(teacher, file, BlockOrigin.TEACHER, true, ref -> Optional.empty())
                .document().blocks();

        assertThat(blocks).extracting(DocxRoundTripTest::describe).containsExactly(
                "HEADING:H1 ", "PARAGRAPH:Complete all parts.", "HEADING:H2 ", "PARAGRAPH:Đọc đề.");
    }

    @Test
    void questionLabelKindKeepsTheKeywordAndSubNumbersGoOneLevelDeeper() {
        assertThat(DocxImporter.parseQuestionLabel("Bài 1.a: State"))
                .isEqualTo(new DocxImporter.Marker("bài DEC", "State", List.of("1", "a")));
        assertThat(DocxImporter.parseQuestionLabel("Phần II: Thiết kế"))
                .isEqualTo(new DocxImporter.Marker("phần ROMAN", "Thiết kế", List.of("2")));
        assertThat(DocxImporter.parseQuestionLabel("Part A: Analysis"))
                .isEqualTo(new DocxImporter.Marker("part UPPER", "Analysis", List.of("a")));
        assertThat(DocxImporter.parseQuestionLabel("Câu b) Vẽ"))
                .isEqualTo(new DocxImporter.Marker("câu LOWER", "Vẽ", List.of("b")));
        assertThat(DocxImporter.parseQuestionLabel("Q 03 (4.0 point):"))
                .isEqualTo(new DocxImporter.Marker("q DEC", "", List.of("3")));
        assertThat(DocxImporter.parseQuestionLabel("Lưu ý: Nộp đúng mẫu")).isNull();
    }

    @Test
    void handwrittenNumbersKeepTheirNumberPath() {
        assertThat(DocxImporter.parseMarker("2.1. Login").path()).containsExactly("2", "1");
        assertThat(DocxImporter.parseMarker("II.1.a. Actor").path()).containsExactly("2", "1", "a");
        assertThat(DocxImporter.parseMarker("IV. Thiết kế").path()).containsExactly("4");
        assertThat(DocxImporter.parseMarker("b) Actor").path()).containsExactly("b");
    }

    @Test
    void examTemplateWithoutHeadingsNestsSubNumbersUnderTheirQuestion() {
        // Đề mẫu SWR302: nhãn câu ở kiểu Title hoặc in đậm, 2.1. 2.2. 2.3. viết thường dưới Q2 (yêu cầu 2026-12-06).
        byte[] file = docx(doc -> {
            para(doc, "Title", "Q1 (0.5 point):", false);
            para(doc, "Title", "Software Requirements Specification", false);
            para(doc, null, "Version 1.0 approved", false);
            para(doc, "Title", "Q2 (2.5 points):", false);
            para(doc, null, "<Student must replace this line, answer Q2 by drawing 1 context diagram>", false);
            para(doc, null, "1. Draw the correct syntax", false);
            para(doc, null, "2.1.", false);
            para(doc, null, "2.2.", false);
            para(doc, null, "2.3.", false);
            para(doc, "Title", "Q 3 (4.0 point):", false);
            para(doc, null, "Q 4  (3.0 points): ", true);
        });
        List<DocumentBlock> blocks = importer.preview(teacher, file, BlockOrigin.TEACHER, true, ref -> Optional.empty())
                .document().blocks();

        assertThat(blocks).extracting(DocxRoundTripTest::describe).containsExactly(
                "HEADING:H1 ", "PARAGRAPH:Software Requirements Specification", "PARAGRAPH:Version 1.0 approved",
                "HEADING:H1 ", "PARAGRAPH:<Student must replace this line, answer Q2 by drawing 1 context diagram>",
                "PARAGRAPH:1. Draw the correct syntax", "HEADING:H2 ", "HEADING:H2 ", "HEADING:H2 ",
                "HEADING:H1 ", "HEADING:H1 ");
    }

    @Test
    void plainQuestionLabelsBuildTheTreeFromTheirNumbers() {
        byte[] file = docx(doc -> {
            para(doc, null, "Question 1 (3.0 points) – Class Diagram", false);
            para(doc, null, "Question 2 (4.0 points) – Sequence Diagram", false);
            para(doc, null, "2.1. Login", false);
            para(doc, null, "2.2. Booking", false);
            para(doc, null, "2.2.1 Pay deposit", false);
            para(doc, null, "a) Detail", true);
            para(doc, null, "Question 3 (3.0 points) – Activity Diagram", false);
            para(doc, null, "3.1. Check in", false);
            para(doc, null, "1.1. Không có mục 1 đang mở nên là đoạn văn", false);
        });
        List<DocumentBlock> blocks = importer.preview(teacher, file, BlockOrigin.TEACHER, true, ref -> Optional.empty())
                .document().blocks();

        assertThat(blocks).extracting(DocxRoundTripTest::describe).containsExactly(
                "HEADING:H1 Class Diagram", "HEADING:H1 Sequence Diagram", "HEADING:H2 Login", "HEADING:H2 Booking",
                "HEADING:H3 Pay deposit", "HEADING:H4 Detail", "HEADING:H1 Activity Diagram", "HEADING:H2 Check in",
                "PARAGRAPH:1.1. Không có mục 1 đang mở nên là đoạn văn");
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource(delimiter = '|', value = {
            "Câu 1: Vẽ use case|Vẽ use case",
            "CÂU 12 : Vẽ use case|Vẽ use case",
            "Câu 1：Vẽ use case|Vẽ use case",
            "Câu hỏi 2: Class|Class",
            "Bài tập 3.a: State|State",
            "Bài 1.a): State|State",
            "Phần II: Thiết kế|Thiết kế",
            "Phần I. Giới thiệu|Giới thiệu",
            "Question 3: Sequence|Sequence",
            "Part A: Analysis|Analysis",
            "Part A. Analysis|Analysis",
            "Q4: ERD|ERD",
            "Q 1: ERD|ERD",
            "Q1. Use case|Use case",
            "Q1) Use case|Use case",
            "Câu 1. Vẽ use case|Vẽ use case",
            "Câu 1 - Vẽ use case|Vẽ use case",
            "Câu 1 – Vẽ use case|Vẽ use case",
            "Q1. A user books a room|A user books a room",
            "Câu 1 (2 điểm): Vẽ|Vẽ",
            "Câu 1 (2đ). Vẽ|Vẽ",
            "Câu 1 [0,5 điểm]: Vẽ|Vẽ",
            "Question 1 (0.5 point): Complete all parts.|Complete all parts.",
            "Exercise 1: Use case: Login|Use case: Login",
            "Câu 1 (tiếp theo): Vẽ|Vẽ",
            "Câu 1 [xem hình 2]: Vẽ|Vẽ",
            "Câu 1:|''",
            "Câu 1|''",
            "Q1.|''",
            "Câu 1 -|''",
            "Câu 1 (2 điểm):|''",
            "Câu 1 (2 điểm)|''",
            "Part IV: Use case|Use case",
            "Phần XXXIX: Ôn tập|Ôn tập",
            "Phần CLI: Giao diện|Phần CLI: Giao diện",
            "Task CI: Pipeline|Task CI: Pipeline",
            "Part civil: Luật|Part civil: Luật",
            "Câu hỏi: Vẽ gì?|Câu hỏi: Vẽ gì?",
            "Lưu ý: Nộp đúng mẫu|Lưu ý: Nộp đúng mẫu",
            "Tasks: Draw|Tasks: Draw",
            "Bài toán: Đặt phòng|Bài toán: Đặt phòng",
            "Phần mềm quản lý|Phần mềm quản lý",
            "Part of speech: noun|Part of speech: noun",
            "Q&A: hỏi đáp|Q&A: hỏi đáp",
            "Q4 2025: Kế hoạch|Q4 2025: Kế hoạch",
            "Q1 Use case|Q1 Use case",
            "Q1-2 Use case|Q1-2 Use case",
            "Câu 1.5kg gạo|Câu 1.5kg gạo",
            "Câu 1.5 Vẽ|Câu 1.5 Vẽ",
            "Câu 1 (tiếp theo) Vẽ|Câu 1 (tiếp theo) Vẽ",
            "Use case|Use case"})
    void stripsOnlyALeadingQuestionLabelFollowedByASeparator(String title, String expected) {
        assertThat(DocxImporter.stripQuestionLabel(title)).isEqualTo(expected);
    }

    @Test
    void decomposedVietnameseLabelIsStillRecognised() {
        String nfd = java.text.Normalizer.normalize("Câu 1: Vẽ", java.text.Normalizer.Form.NFD);

        assertThat(DocxImporter.stripQuestionLabel(nfd)).isEqualTo("Vẽ");
    }

    @Test
    void exportedSectionNumbersRoundTripIntoTheSameTree() {
        DocumentModel model = new DocumentModel(List.of(AssignmentFixtures.heading("H1", "Phân tích"),
                AssignmentFixtures.heading("H2", "Use case"), AssignmentFixtures.heading("H3", "Actor"),
                AssignmentFixtures.heading("H4", "Khách"), AssignmentFixtures.heading("H4", "Nhân viên"),
                AssignmentFixtures.heading("H2", "Class"), AssignmentFixtures.heading("H1", "Thiết kế"),
                AssignmentFixtures.heading("H2", "Kiến trúc")));
        byte[] file = exporter.export("Đề 1", "", model, linker);
        List<DocumentBlock> blocks = importer.preview(teacher, file, BlockOrigin.TEACHER, true, ref -> Optional.empty())
                .document().blocks().stream().filter(b -> b.type() == BlockType.HEADING).toList();
        assertThat(blocks).extracting(b -> b.content().path("style").asText() + " " + b.content().path("text").asText())
                .containsExactly("H1 Phân tích", "H2 Use case", "H3 Actor", "H4 Khách", "H4 Nhân viên", "H2 Class",
                        "H1 Thiết kế", "H2 Kiến trúc");
    }

    @Test
    void notADocxIsRejected() {
        assertThatThrownBy(() -> importer.preview(teacher, "không phải zip".getBytes(), BlockOrigin.TEACHER, true, ref -> Optional.empty()))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("DOCX_INVALID");
    }

    /** System test 2026-12-12 (TC-SEC-056): hai giới hạn chống bom nén có mã riêng để giao diện báo đúng lý do. */
    @Test
    void archiveBombsAreRejectedWithTheirOwnCodes() throws Exception {
        var manyParts = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(manyParts)) {
            for (int i = 0; i <= DocxImporter.MAX_ENTRIES; i++) {
                zip.putNextEntry(new ZipEntry("word/e" + i + ".xml"));
                zip.closeEntry();
            }
        }
        assertThatThrownBy(() -> DocxImporter.checkZip(manyParts.toByteArray()))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("DOCX_TOO_MANY_PARTS");

        var unpacksLarge = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(unpacksLarge)) {
            zip.putNextEntry(new ZipEntry("word/media/padding.bin"));
            byte[] zeros = new byte[1 << 20];
            for (long written = 0; written <= DocxImporter.MAX_UNPACKED_BYTES; written += zeros.length) {
                zip.write(zeros);
            }
            zip.closeEntry();
        }
        assertThatThrownBy(() -> DocxImporter.checkZip(unpacksLarge.toByteArray()))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("DOCX_UNPACKED_TOO_LARGE");
    }
}

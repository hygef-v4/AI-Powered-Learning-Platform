package edu.aiplatform.assignments.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import edu.aiplatform.assignments.contract.BlockOrigin;
import edu.aiplatform.assignments.contract.BlockType;
import edu.aiplatform.assignments.contract.CriterionKind;
import edu.aiplatform.assignments.contract.DocumentBlock;
import edu.aiplatform.assignments.contract.DocumentModel;
import edu.aiplatform.assignments.contract.DocumentPart;
import edu.aiplatform.assignments.contract.RubricCriterion;
import edu.aiplatform.assignments.contract.RubricItem;
import edu.aiplatform.assignments.dto.AssignmentViews;
import edu.aiplatform.assignments.model.Assignment;
import edu.aiplatform.assignments.model.AssignmentOrigin;
import edu.aiplatform.assignments.model.AssignmentRubric;
import edu.aiplatform.assignments.contract.AssignmentScope;
import edu.aiplatform.assignments.contract.AssignmentStatus;
import edu.aiplatform.assignments.contract.GradingMode;
import edu.aiplatform.assignments.contract.SubmissionMode;
import edu.aiplatform.files.contract.IArtifact;
import edu.aiplatform.identity.contract.Actor;
import edu.aiplatform.identity.contract.Role;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFTable;
import org.junit.jupiter.api.Test;

/** Tải rubric liệt kê mọi phần, rồi nhập lại đúng tệp đó (yêu cầu 2026-11-29). */
class DocxServiceRubricImportTest {
    private final ObjectMapper json = new ObjectMapper();
    private final Actor actor = new Actor(UUID.randomUUID(), Role.TEACHER);
    private final UUID q1 = UUID.randomUUID();
    private final UUID q2 = UUID.randomUUID();
    private final AssignmentSupport support = mock(AssignmentSupport.class);
    private final RubricService rubrics = mock(RubricService.class);
    private final Assignment assignment = buildAssignment();
    private final DocxService service = new DocxService(mock(IArtifact.class), support, mock(AssignmentAccess.class), rubrics,
            new DocumentModelService(json), null, "http://localhost:8088");

    private Assignment buildAssignment() {
        var heading1 = new DocumentBlock(q1, BlockOrigin.TEACHER, BlockType.HEADING,
                json.createObjectNode().put("style", "H1").put("text", "Class Diagram"));
        var heading2 = new DocumentBlock(q2, BlockOrigin.TEACHER, BlockType.HEADING,
                json.createObjectNode().put("style", "H1").put("text", "Sequence Diagram"));
        var parts = List.of(new DocumentPart(q1.toString(), q1, List.of(), "Class Diagram"),
                new DocumentPart(q2.toString(), q2, List.of(), "Sequence Diagram"));
        return new Assignment(UUID.randomUUID(), AssignmentScope.CLASS, UUID.randomUUID(), UUID.randomUUID(), null,
                AssignmentOrigin.MANUAL, 1, SubmissionMode.INDIVIDUAL, true, GradingMode.GRADED, "Đề 1", "",
                new DocumentModel(List.of(heading1, heading2)), parts, Map.of(), List.of(), false, null,
                AssignmentStatus.DRAFT, null, null, null, null, null, UUID.randomUUID(), Instant.now(), Instant.now(), 0);
    }

    private static RubricCriterion criterion(String text, String points) {
        return new RubricCriterion(UUID.randomUUID(), text, "", CriterionKind.TEXT,
                List.of(new RubricItem(UUID.randomUUID(), text, new BigDecimal(points))));
    }

    @Test
    void downloadListsEveryPartWithABlankRowWhereThereIsNoRubricAndReimportsTheSameFile() throws Exception {
        when(support.loadReadable(eq(actor), eq(assignment.id()), anyString())).thenReturn(assignment);
        when(support.loadManageable(eq(actor), eq(assignment.id()), anyString())).thenReturn(assignment);
        var q1Rubric = new AssignmentRubric(UUID.randomUUID(), assignment.id(), q1.toString(),
                List.of(criterion("Inheritance is correct", "2"), criterion("Multiplicities", "1.5")),
                new BigDecimal("3.5"), null, Instant.now(), Instant.now(), 0);
        when(rubrics.listRubricModels(assignment.id())).thenReturn(List.of(q1Rubric));

        byte[] docx = service.exportRubric(actor, assignment.id()).bytes();
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            // Toàn bài, câu 1, câu 2: ba bảng; phần không có rubric chỉ có tiêu đề cột và một dòng trống.
            assertThat(doc.getTables()).hasSize(3);
            XWPFTable whole = doc.getTables().get(0);
            assertThat(whole.getRows()).hasSize(2);
            assertThat(whole.getRow(1).getCell(0).getText()).isEmpty();
            assertThat(doc.getTables().get(1).getRows()).hasSize(3);
            assertThat(doc.getTables().get(2).getRows()).hasSize(2);
            assertThat(doc.getParagraphs()).extracting(p -> p.getText())
                    .contains("Toàn bài", "I. Class Diagram (3.5 điểm)", "II. Sequence Diagram")
                    .doesNotContain("Chưa có mục chấm.");

            // Giảng viên điền vào câu 2 rồi nhập lại.
            XWPFTable q2Table = doc.getTables().get(2);
            q2Table.getRow(1).getCell(0).setText("Lifelines for each layer");
            q2Table.getRow(1).getCell(1).setText("2,5");
            q2Table.createRow().getCell(0).setText("Alt fragment for payment");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            doc.write(out);
            docx = out.toByteArray();
        }

        AssignmentViews.RubricImport imported = service.importRubric(actor, assignment.id(), docx);
        assertThat(imported.parts()).extracting(AssignmentViews.RubricImportPart::partId)
                .containsExactly(RubricService.WHOLE, q1.toString(), q2.toString());
        assertThat(imported.parts().get(0).criteria()).isEmpty();
        assertThat(imported.parts().get(1).criteria()).extracting(c -> c.items().get(0).text(), c -> c.items().get(0).points())
                .containsExactly(org.assertj.core.groups.Tuple.tuple("Inheritance is correct", new BigDecimal("2")),
                        org.assertj.core.groups.Tuple.tuple("Multiplicities", new BigDecimal("1.5")));
        assertThat(imported.parts().get(2).criteria()).extracting(c -> c.items().get(0).text(), c -> c.items().get(0).points())
                .containsExactly(org.assertj.core.groups.Tuple.tuple("Lifelines for each layer", new BigDecimal("2.5")),
                        org.assertj.core.groups.Tuple.tuple("Alt fragment for payment", null));
        assertThat(imported.warnings()).extracting(AssignmentViews.RubricImportWarning::code, AssignmentViews.RubricImportWarning::row)
                .containsExactly(org.assertj.core.groups.Tuple.tuple("MISSING_POINTS", 3));
    }

    @Test
    void matchesRenamedQuestionsByNumberAndReportsSectionsThatMatchNothing() throws Exception {
        when(support.loadManageable(eq(actor), eq(assignment.id()), anyString())).thenReturn(assignment);
        byte[] docx;
        try (XWPFDocument doc = new XWPFDocument(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            doc.createParagraph().createRun().setText("II. Tên câu đã đổi (4 điểm)");
            XWPFTable table = doc.createTable(2, 2);
            table.getRow(0).getCell(0).setText("Mục chấm");
            table.getRow(0).getCell(1).setText("Điểm");
            table.getRow(1).getCell(0).setText("Repository calls");
            table.getRow(1).getCell(1).setText("4");
            doc.createParagraph().createRun().setText("Câu không có trong đề");
            XWPFTable other = doc.createTable(1, 2);
            other.getRow(0).getCell(0).setText("x");
            other.getRow(0).getCell(1).setText("1");
            doc.write(out);
            docx = out.toByteArray();
        }
        var imported = service.importRubric(actor, assignment.id(), docx);
        assertThat(imported.parts()).extracting(AssignmentViews.RubricImportPart::partId).containsExactly(q2.toString());
        assertThat(imported.warnings()).extracting(AssignmentViews.RubricImportWarning::code, AssignmentViews.RubricImportWarning::section)
                .containsExactly(org.assertj.core.groups.Tuple.tuple("UNMATCHED_SECTION", "Câu không có trong đề"));
    }
}

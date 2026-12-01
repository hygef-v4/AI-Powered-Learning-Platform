package edu.aiplatform.assignmentwork.service;

import edu.aiplatform.assignmentwork.dto.WorkViews;

import static edu.aiplatform.assignmentwork.service.WorkFixtures.NOW;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import edu.aiplatform.assignments.contract.AssignmentContent;
import edu.aiplatform.assignments.contract.AssignmentStatus;
import edu.aiplatform.assignments.contract.BlockOrigin;
import edu.aiplatform.assignments.contract.BlockType;
import edu.aiplatform.assignments.contract.DocumentBlock;
import edu.aiplatform.assignments.contract.DocumentModel;
import edu.aiplatform.assignments.contract.DocumentPart;
import edu.aiplatform.assignments.contract.GradingMode;
import edu.aiplatform.assignments.contract.SubmissionMode;
import edu.aiplatform.assignments.contract.SubmissionWindow;
import edu.aiplatform.assignments.contract.ValidationIssue;
import edu.aiplatform.assignments.contract.ValidationResult;
import edu.aiplatform.assignmentwork.contract.AttemptStatus;
import edu.aiplatform.assignmentwork.contract.SubmitMode;
import edu.aiplatform.assignmentwork.model.AssignmentAttempt;
import edu.aiplatform.identity.contract.AuthorizationDecision;
import edu.aiplatform.shared.error.ApiException;
import java.time.Clock;
import java.time.Duration;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** F3–F7; BR-U08-10…16, 20…23, 60, 61. */
class AttemptServiceTest {

    private final WorkFixtures f = new WorkFixtures();

    @Test
    void closingSubmitsSavedWorkEvenIfTheOriginalDeadlineWasExtended() {
        AssignmentAttempt attempt = f.attempt(1, AttemptStatus.IN_PROGRESS, NOW.minusSeconds(60), false);
        f.view = f.view(AssignmentStatus.CLOSED, SubmissionMode.INDIVIDUAL, GradingMode.GRADED,
                NOW.plus(Duration.ofDays(2)), null, null);
        assertThat(code(() -> f.attemptService.saveAttempt(f.student, attempt.id(), 0, attempt.content())))
                .isEqualTo("SUBMISSION_CLOSED");
        new AssignmentRetiredListener(f.attempts, f.submitter, f.clock).onClosed(f.assignmentId);
        assertThat(f.store.get(attempt.id()).status()).isEqualTo(AttemptStatus.SUBMITTED);
        assertThat(f.store.get(attempt.id()).content()).isEqualTo(attempt.content());
        verify(f.listener).onSubmitted(attempt.id());
    }

    private static String code(Runnable action) {
        try {
            action.run();
        } catch (ApiException e) {
            return e.readCode();
        }
        throw new AssertionError("Cần lỗi nghiệp vụ");
    }

    private DocumentModel withStudentWork() {
        return new DocumentModel(List.of(WorkFixtures.paragraph(BlockOrigin.STUDENT, "Bài làm"), f.teacherBlock));
    }

    @Test
    void notEnrolledStudentGetsNotFoundAndDeniedAudit() {
        when(f.authorization.authorize(any(), anyString(), any())).thenReturn(AuthorizationDecision.deny("NOT_ENROLLED"));
        assertThat(code(() -> f.attemptService.start(f.student, f.assignmentId, f.classId))).isEqualTo("NOT_FOUND");
        assertThat(f.store).isEmpty();
    }

    @Test
    void startChecksGroupWindowAndAttemptsLeft() {
        f.view = f.view(AssignmentStatus.OPEN, SubmissionMode.GROUP, GradingMode.GRADED, NOW.plus(Duration.ofDays(1)), null, 1);
        assertThat(code(() -> f.attemptService.start(f.student, f.assignmentId, f.classId))).isEqualTo("GROUP_ASSIGNMENT");
        f.view = f.view(AssignmentStatus.OPEN, SubmissionMode.INDIVIDUAL, GradingMode.GRADED, NOW.plus(Duration.ofDays(1)), null, 1);
        f.window = SubmissionWindow.CLOSED;
        assertThat(code(() -> f.attemptService.start(f.student, f.assignmentId, f.classId))).isEqualTo("SUBMISSION_CLOSED");
        f.window = SubmissionWindow.ON_TIME;
        AssignmentAttempt first = f.attempt(1, AttemptStatus.SUBMITTED, NOW, false);
        DocumentModel answered = new DocumentModel(List.of(f.teacherBlock, WorkFixtures.paragraph(BlockOrigin.STUDENT, "Bài làm")));
        f.store.put(first.id(), new AssignmentAttempt(first.id(), first.assignmentId(), first.classId(), first.accountId(),
                first.attemptNo(), first.snapshot(), answered, first.contentVersion(), first.status(), first.submitMode(),
                first.late(), first.startedAt(), first.deadlineAt(), first.lastSavedAt(), first.submittedAt(),
                first.receiptHash(), first.submitWarnings()));
        // Bài có chấm nộp lại bao nhiêu lần cũng được khi còn hạn; chỉ bài Luyện tập hết lượt (yêu cầu 2026-11-10).
        f.view = f.view(AssignmentStatus.OPEN, SubmissionMode.INDIVIDUAL, GradingMode.PRACTICE, NOW.plus(Duration.ofDays(1)), null, 1);
        assertThat(code(() -> f.attemptService.start(f.student, f.assignmentId, f.classId))).isEqualTo("ATTEMPTS_EXHAUSTED");
        f.view = f.view(AssignmentStatus.OPEN, SubmissionMode.INDIVIDUAL, GradingMode.GRADED, NOW.plus(Duration.ofDays(1)), null, 1);
        AttemptService.Started again = f.attemptService.start(f.student, f.assignmentId, f.classId);
        assertThat(again.created()).isTrue();
        // Lần nộp lại bắt đầu từ bài nộp gần nhất, không phải đề trống.
        assertThat(again.attempt().content()).isEqualTo(answered);
    }

    @Test
    void startReturnsOpenAttemptOrCreatesNextFromSkeleton() {
        f.view = f.view(AssignmentStatus.OPEN, SubmissionMode.INDIVIDUAL, GradingMode.GRADED, NOW.plus(Duration.ofDays(1)),
                NOW.plus(Duration.ofDays(3)), 3);
        f.attempt(1, AttemptStatus.SUBMITTED, NOW, false);
        AttemptService.Started started = f.attemptService.start(f.student, f.assignmentId, f.classId);
        assertThat(started.created()).isTrue();
        assertThat(started.attempt().attemptNo()).isEqualTo(2);
        assertThat(started.attempt().deadlineAt()).isEqualTo(NOW.plus(Duration.ofDays(3)));
        assertThat(started.attempt().content().blocks()).extracting(b -> b.id()).containsExactly(f.teacherBlock.id());
        AttemptService.Started again = f.attemptService.start(f.student, f.assignmentId, f.classId);
        assertThat(again.created()).isFalse();
        assertThat(again.attempt().attemptId()).isEqualTo(started.attempt().attemptId());
    }

    @Test
    void saveNeedsMatchingContentVersionAndDeadlinePlusGrace() {
        AssignmentAttempt a = f.attempt(1, AttemptStatus.IN_PROGRESS, NOW.minusSeconds(10), false);
        f.view = f.view(AssignmentStatus.OPEN, SubmissionMode.INDIVIDUAL, GradingMode.GRADED, NOW.minusSeconds(10), null, 2);
        assertThat(code(() -> f.attemptService.saveAttempt(f.student, a.id(), 5, withStudentWork()))).isEqualTo("CONTENT_VERSION_CONFLICT");
        WorkViews.Saved saved = f.attemptService.saveAttempt(f.student, a.id(), 0, withStudentWork());
        assertThat(saved.contentVersion()).isEqualTo(1);
        AssignmentAttempt late = f.attempt(2, AttemptStatus.IN_PROGRESS, NOW.minusSeconds(31), false);
        f.view = f.view(AssignmentStatus.OPEN, SubmissionMode.INDIVIDUAL, GradingMode.GRADED, NOW.minusSeconds(31), null, 2);
        assertThat(code(() -> f.attemptService.saveAttempt(f.student, late.id(), 0, withStudentWork()))).isEqualTo("DEADLINE_PASSED");
    }

    @Test
    void saveValidatesBeforeTheWriteTransactionAndRechecksTheVersionUnderLock() {
        AssignmentAttempt a = f.attempt(1, AttemptStatus.IN_PROGRESS, NOW.plus(Duration.ofDays(1)), false);
        // Kiểm tài liệu (CPU) xong rồi mới mở transaction ghi, khóa lượt và lưu (TC-PERF-004).
        var order = org.mockito.Mockito.inOrder(f.documents, f.transactions, f.attempts);
        assertThat(f.attemptService.saveAttempt(f.student, a.id(), 0, withStudentWork()).contentVersion()).isEqualTo(1);
        order.verify(f.documents).validateForSave(any(), any());
        order.verify(f.transactions).getTransaction(any());
        order.verify(f.attempts).findForUpdate(a.id());
        order.verify(f.attempts).saveContent(org.mockito.ArgumentMatchers.eq(a.id()), any(),
                org.mockito.ArgumentMatchers.eq(0L), any());
        order.verify(f.transactions).commit(any());

        // Một tab khác lưu trong lúc tab này đang kiểm: bước ghi thấy phiên bản đã đổi dưới khóa, báo xung đột, không ghi đè.
        var concurrent = new java.util.concurrent.atomic.AtomicBoolean();
        when(f.documents.validateForSave(any(), any())).thenAnswer(i -> {
            if (concurrent.compareAndSet(false, true)) {
                f.attemptService.saveAttempt(f.student, a.id(), 1, withStudentWork());
            }
            return new ValidationResult(List.of(), List.of());
        });
        assertThat(code(() -> f.attemptService.saveAttempt(f.student, a.id(), 1, withStudentWork())))
                .isEqualTo("CONTENT_VERSION_CONFLICT");
        assertThat(f.store.get(a.id()).contentVersion()).isEqualTo(2);
        verify(f.transactions, times(1)).rollback(any());
    }

    @Test
    void docxPreviewKeepsHeadingsSoTheWorkspaceCanMatchParts() {
        AssignmentAttempt a = f.attempt(1, AttemptStatus.IN_PROGRESS, NOW.plus(Duration.ofDays(1)), false);
        DocumentBlock heading = new DocumentBlock(UUID.randomUUID(), BlockOrigin.STUDENT, BlockType.HEADING,
                JsonNodeFactory.instance.objectNode().put("style", "H1").put("text", "Phân tích"));
        when(f.docx.importPreview(any(), any(), any(), org.mockito.ArgumentMatchers.anyBoolean(), any()))
                .thenReturn(new edu.aiplatform.assignments.contract.DocxImportPreview(new DocumentModel(List.of(heading)), List.of()));
        WorkViews.ImportPreview preview = f.attemptService.importPreview(f.student, a.id(), new byte[] {1});
        assertThat(preview.document().blocks()).containsExactly(heading);
    }

    @Test
    void teacherBlocksAreStoredFromSkeleton() {
        AssignmentAttempt a = f.attempt(1, AttemptStatus.IN_PROGRESS, NOW.plus(Duration.ofDays(1)), false);
        f.attemptService.saveAttempt(f.student, a.id(), 0, withStudentWork());
        assertThat(f.store.get(a.id()).content().blocks()).contains(f.teacherBlock);
    }

    @Test
    void drawingOnTeacherDiagramIsKeptOtherFieldsComeFromSkeleton() {
        ObjectNode slotContent = JsonNodeFactory.instance.objectNode().put("diagramType", "CLASS").put("xml", "<mxfile/>")
                .put("alt", "Vẽ sơ đồ lớp");
        DocumentBlock slot = new DocumentBlock(UUID.randomUUID(), BlockOrigin.TEACHER, BlockType.DIAGRAM, slotContent);
        DocumentModel skeleton = new DocumentModel(List.of(f.teacherBlock, slot));
        when(f.assignments.getContent(any())).thenAnswer(i -> Optional.of(new AssignmentContent(f.view.assignmentId(), 1,
                "Hướng dẫn", skeleton, List.of(new DocumentPart("DOCUMENT", null, List.of(), "Toàn bài")), Map.of(),
                List.of())));
        AssignmentAttempt a = f.attempt(1, AttemptStatus.IN_PROGRESS, NOW.plus(Duration.ofDays(1)), false);
        ObjectNode drawn = slotContent.deepCopy().put("xml", "<mxfile><diagram id=\"p\"/></mxfile>")
                .put("svgPreview", "<svg/>").put("alt", "mô tả bị sửa").put("diagramType", "USE_CASE");
        f.attemptService.saveAttempt(f.student, a.id(), 0, new DocumentModel(List.of(f.teacherBlock,
                new DocumentBlock(slot.id(), BlockOrigin.TEACHER, BlockType.DIAGRAM, drawn))));
        DocumentBlock stored = f.store.get(a.id()).content().blocks().get(1);
        assertThat(stored.content().path("xml").asText()).isEqualTo("<mxfile><diagram id=\"p\"/></mxfile>");
        assertThat(stored.content().path("svgPreview").asText()).isEqualTo("<svg/>");
        assertThat(stored.content().path("alt").asText()).as("mô tả giữ theo đề").isEqualTo("Vẽ sơ đồ lớp");
        assertThat(stored.content().path("diagramType").asText()).as("loại theo hình vẽ").isEqualTo("USE_CASE");
    }

    @Test
    void receiptCountsADiagramDrawnOnTheTeacherTemplate() {
        // E2E 2026-12-01: chỉ vẽ trên sơ đồ mẫu của đề thì biên nhận báo 0 sơ đồ, 0 khối.
        ObjectNode slotContent = JsonNodeFactory.instance.objectNode().put("diagramType", "STATE").put("xml", "<mxfile/>");
        DocumentBlock slot = new DocumentBlock(UUID.randomUUID(), BlockOrigin.TEACHER, BlockType.DIAGRAM, slotContent);
        DocumentModel skeleton = new DocumentModel(List.of(f.teacherBlock, slot));
        when(f.assignments.getContent(any())).thenAnswer(i -> Optional.of(new AssignmentContent(f.view.assignmentId(), 1,
                "Hướng dẫn", skeleton, List.of(new DocumentPart("DOCUMENT", null, List.of(), "Toàn bài")), Map.of(),
                List.of())));
        AssignmentAttempt a = f.attempt(1, AttemptStatus.IN_PROGRESS, NOW.plus(Duration.ofDays(1)), false);
        ObjectNode drawn = slotContent.deepCopy().put("xml", "<mxfile><diagram id=\"p\"/></mxfile>")
                .put("studentEdited", true);
        // Đoạn trả lời trống tự sinh không tính là khối bài làm (E2E vòng 5).
        DocumentBlock blank = WorkFixtures.paragraph(BlockOrigin.STUDENT, " ");
        when(f.documents.toPlainText(any())).thenAnswer(i -> ((DocumentModel) i.getArgument(0)).blocks().contains(blank)
                ? "" : "chữ");
        f.attemptService.saveAttempt(f.student, a.id(), 0, new DocumentModel(List.of(f.teacherBlock,
                new DocumentBlock(slot.id(), BlockOrigin.TEACHER, BlockType.DIAGRAM, drawn), blank)));
        WorkViews.Receipt receipt = f.attemptService.submit(f.student, a.id(), 1);
        assertThat(receipt.diagramCount()).isEqualTo(1);
        assertThat(receipt.blockCount()).isEqualTo(1);
    }

    @Test
    void fillingTeacherTableKeepsStudentCellsOtherFieldsComeFromSkeleton() {
        ObjectNode tableContent = JsonNodeFactory.instance.objectNode().put("headerRow", true);
        tableContent.putArray("rows").addArray().addObject().putArray("runs").addObject().put("text", "Ca");
        DocumentBlock slot = new DocumentBlock(UUID.randomUUID(), BlockOrigin.TEACHER, BlockType.TABLE, tableContent);
        DocumentModel skeleton = new DocumentModel(List.of(f.teacherBlock, slot));
        when(f.assignments.getContent(any())).thenAnswer(i -> Optional.of(new AssignmentContent(f.view.assignmentId(), 1,
                "Hướng dẫn", skeleton, List.of(new DocumentPart("DOCUMENT", null, List.of(), "Toàn bài")), Map.of(),
                List.of())));
        AssignmentAttempt a = f.attempt(1, AttemptStatus.IN_PROGRESS, NOW.plus(Duration.ofDays(1)), false);
        ObjectNode filled = tableContent.deepCopy().put("headerRow", false);
        filled.withArray("rows").addArray().addObject().putArray("runs").addObject().put("text", "Đăng nhập");
        f.attemptService.saveAttempt(f.student, a.id(), 0, new DocumentModel(List.of(f.teacherBlock,
                new DocumentBlock(slot.id(), BlockOrigin.TEACHER, BlockType.TABLE, filled))));
        DocumentBlock stored = f.store.get(a.id()).content().blocks().get(1);
        assertThat(stored.content().path("rows")).hasSize(2);
        assertThat(stored.content().path("rows").get(1).get(0).path("runs").get(0).path("text").asText()).isEqualTo("Đăng nhập");
        assertThat(stored.content().path("headerRow").asBoolean()).as("hàng tiêu đề giữ theo đề").isTrue();
    }

    @Test
    void submitValidatesThenStoresReceiptAndRepeatsSameReceipt() {
        AssignmentAttempt a = f.attempt(1, AttemptStatus.IN_PROGRESS, NOW.plus(Duration.ofDays(1)), false);
        WorkViews.Receipt receipt = f.attemptService.submit(f.student, a.id(), 0);
        assertThat(receipt.receiptHash()).hasSize(64);
        assertThat(receipt.late()).isFalse();
        assertThat(receipt.submitMode()).isEqualTo(SubmitMode.MANUAL);
        WorkViews.Receipt again = f.attemptService.submit(f.student, a.id(), 7);
        assertThat(again.receiptHash()).isEqualTo(receipt.receiptHash());
        verify(f.listener, times(1)).onSubmitted(a.id());
    }

    @Test
    void attemptAndSaveCarrySameSubmitCheckAsSubmit() {
        AssignmentAttempt a = f.attempt(1, AttemptStatus.IN_PROGRESS, NOW.plus(Duration.ofDays(1)), false);
        ValidationIssue empty = new ValidationIssue("SUBMISSION_EMPTY", null, "Bài làm chưa có nội dung của bạn");
        f.submitResult = new ValidationResult(List.of(empty), List.of());
        assertThat(f.attemptService.loadAttempt(f.student, a.id()).submitIssues()).containsExactly(empty);
        assertThat(f.attemptService.saveAttempt(f.student, a.id(), 0, withStudentWork()).submitIssues()).containsExactly(empty);
        f.submitResult = new ValidationResult(List.of(), List.of());
        assertThat(f.attemptService.saveAttempt(f.student, a.id(), 1, withStudentWork()).submitIssues()).isEmpty();
    }

    @Test
    void submittedAttemptHasNoSubmitIssues() {
        AssignmentAttempt a = f.attempt(1, AttemptStatus.SUBMITTED, NOW, false);
        f.submitResult = new ValidationResult(List.of(new ValidationIssue("SUBMISSION_EMPTY", null, "Trống")), List.of());
        assertThat(f.attemptService.loadAttempt(f.student, a.id()).submitIssues()).isEmpty();
    }

    @Test
    void submittingAfterClosesAtButBeforeLateUntilIsLate() {
        f.view = f.view(AssignmentStatus.OPEN, SubmissionMode.INDIVIDUAL, GradingMode.GRADED, NOW.minus(Duration.ofHours(1)),
                NOW.plus(Duration.ofDays(1)), 2);
        AssignmentAttempt a = f.attempt(1, AttemptStatus.IN_PROGRESS, NOW.plus(Duration.ofDays(1)), false);
        assertThat(f.attemptService.submit(f.student, a.id(), 0).late()).isTrue();
    }

    @Test
    void submittingWithinThirtySecondGraceWithoutLateWindowIsNotLate() {
        f.view = f.view(AssignmentStatus.OPEN, SubmissionMode.INDIVIDUAL, GradingMode.GRADED,
                NOW.minusSeconds(15), null, 2);
        AssignmentAttempt a = f.attempt(1, AttemptStatus.IN_PROGRESS, NOW.minusSeconds(15), false);
        assertThat(f.attemptService.submit(f.student, a.id(), 0).late()).isFalse();
    }

    @Test
    void autoSubmitAtDeadlineKeepsWarningsAndRunsOnce() {
        AssignmentAttempt a = f.attempt(1, AttemptStatus.IN_PROGRESS, NOW.minus(Duration.ofMinutes(2)), false);
        f.view = f.view(AssignmentStatus.OPEN, SubmissionMode.INDIVIDUAL, GradingMode.GRADED, NOW.minus(Duration.ofMinutes(2)), null, 2);
        f.submitResult = new ValidationResult(List.of(new ValidationIssue("SUBMISSION_EMPTY", null, "Rỗng")), List.of());
        AutoSubmitScanner scanner = new AutoSubmitScanner(f.attempts, f.submitter, f.transactions);
        scanner.scan(NOW);
        scanner.scan(NOW);
        AssignmentAttempt submitted = f.store.get(a.id());
        assertThat(submitted.status()).isEqualTo(AttemptStatus.SUBMITTED);
        assertThat(submitted.submitMode()).isEqualTo(SubmitMode.AUTO_DEADLINE);
        assertThat(submitted.submitWarnings()).extracting(ValidationIssue::code).containsExactly("SUBMISSION_EMPTY");
        verify(f.listener, times(1)).onSubmitted(a.id());
    }

    @Test
    void extendedDeadlineMovesAttemptDeadlineInsteadOfSubmitting() {
        AssignmentAttempt a = f.attempt(1, AttemptStatus.IN_PROGRESS, NOW.minus(Duration.ofMinutes(5)), false);
        f.view = f.view(AssignmentStatus.OPEN, SubmissionMode.INDIVIDUAL, GradingMode.GRADED, NOW.plus(Duration.ofDays(2)), null, 2);
        assertThat(f.submitter.submitAutomatically(a.id(), SubmitMode.AUTO_DEADLINE, NOW)).isFalse();
        assertThat(f.store.get(a.id()).deadlineAt()).isEqualTo(NOW.plus(Duration.ofDays(2)));
        verify(f.listener, never()).onSubmitted(any());
    }

    @Test
    void retiringAssignmentSubmitsAttemptsInProgress() {
        AssignmentAttempt a = f.attempt(1, AttemptStatus.IN_PROGRESS, NOW.plus(Duration.ofDays(1)), false);
        new AssignmentRetiredListener(f.attempts, f.submitter, Clock.fixed(NOW, ZoneOffset.UTC)).onRetired(f.assignmentId);
        assertThat(f.store.get(a.id()).submitMode()).isEqualTo(SubmitMode.AUTO_RETIRED);
        verify(f.listener).onSubmitted(a.id());
    }

    @Test
    void otherStudentsAttemptIsNotFound() {
        AssignmentAttempt a = f.attempt(1, AttemptStatus.IN_PROGRESS, NOW.plus(Duration.ofDays(1)), false);
        assertThat(code(() -> f.attemptService.loadAttempt(new edu.aiplatform.identity.contract.Actor(java.util.UUID.randomUUID(),
                edu.aiplatform.identity.contract.Role.STUDENT), a.id()))).isEqualTo("NOT_FOUND");
    }
}

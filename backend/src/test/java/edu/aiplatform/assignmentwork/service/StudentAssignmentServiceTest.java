package edu.aiplatform.assignmentwork.service;

import edu.aiplatform.assignmentwork.dto.WorkViews;

import static edu.aiplatform.assignmentwork.service.WorkFixtures.NOW;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

import edu.aiplatform.assignments.contract.AssignmentScope;
import edu.aiplatform.assignments.contract.AssignmentStatus;
import edu.aiplatform.assignments.contract.AssignmentView;
import edu.aiplatform.assignments.contract.DocumentPart;
import edu.aiplatform.assignments.contract.RubricView;
import edu.aiplatform.assignments.contract.GradingMode;
import edu.aiplatform.assignments.contract.SubmissionMode;
import edu.aiplatform.assignmentwork.contract.AttemptStatus;
import edu.aiplatform.assignmentwork.contract.StudentSubmissionStatus;
import edu.aiplatform.assignmentwork.model.AssignmentAttempt;
import edu.aiplatform.identity.contract.Actor;
import edu.aiplatform.identity.contract.Role;
import edu.aiplatform.shared.error.ApiException;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** F1, F2, F8, F13; BR-U08-01…03, 30…32; BR-U07-37. */
class StudentAssignmentServiceTest {

    private final WorkFixtures f = new WorkFixtures();

    private AssignmentView other(UUID id, AssignmentStatus status, Instant closesAt) {
        return new AssignmentView(id, AssignmentScope.SUBJECT, null, f.subjectId, 1, "Bài " + status, SubmissionMode.INDIVIDUAL,
                GradingMode.GRADED, false, status, NOW.minus(Duration.ofDays(3)), closesAt, null, 1, false, null, List.of());
    }

    @Test
    void listShowsOnlyVisibleAssignmentsSortedByDeadline() {
        UUID draft = UUID.randomUUID();
        UUID retired = UUID.randomUUID();
        UUID closed = UUID.randomUUID();
        when(f.assignments.listForClass(any())).thenReturn(List.of(f.view,
                other(draft, AssignmentStatus.SCHEDULED, NOW.plus(Duration.ofDays(9))),
                other(retired, AssignmentStatus.RETIRED, NOW.plus(Duration.ofDays(9))),
                other(closed, AssignmentStatus.CLOSED, NOW.minus(Duration.ofDays(1)))));
        List<WorkViews.Row> rows = f.studentAssignments.listAssignments(f.student, null);
        assertThat(rows).extracting(WorkViews.Row::assignmentId).containsExactly(closed, f.assignmentId);
        assertThat(rows).extracting(WorkViews.Row::myStatus).containsExactly("MISSED", "NOT_STARTED");
        assertThat(rows.get(0).scope()).isEqualTo(AssignmentScope.SUBJECT);
    }

    @Test
    void partCountIsTheNumberOfTopLevelBranchesWithARubric() {
        UUID chapter1 = UUID.randomUUID();
        UUID chapter2 = UUID.randomUUID();
        UUID leaf1 = UUID.randomUUID();
        UUID leaf2 = UUID.randomUUID();
        UUID leaf3 = UUID.randomUUID();
        UUID appendix = UUID.randomUUID();
        // Cây: Chương 1 › (1.1, 1.2), Chương 2 › 2.1 › a, Phụ lục (không có con) → 3 nhánh con trực tiếp của gốc.
        List<DocumentPart> parts = List.of(
                new DocumentPart(leaf1.toString(), leaf1, List.of(chapter1), "Chương 1 › 1.1"),
                new DocumentPart(leaf2.toString(), leaf2, List.of(chapter1), "Chương 1 › 1.2"),
                new DocumentPart(leaf3.toString(), leaf3, List.of(chapter2, UUID.randomUUID()), "Chương 2 › 2.1 › a"),
                new DocumentPart(appendix.toString(), appendix, List.of(), "Phụ lục"));
        // Rubric ở 1.1, 1.2 và 2.1 › a; Phụ lục không có rubric nên không tính.
        List<RubricView> rubrics = List.of(rubric(leaf1), rubric(leaf2), rubric(leaf3));
        assertThat(StudentAssignmentService.countTopLevelParts(parts, rubrics)).isEqualTo(2);
        assertThat(StudentAssignmentService.countTopLevelParts(parts, List.of())).isZero();
        DocumentPart whole = new DocumentPart("DOCUMENT", null, List.of(), "Toàn bài");
        assertThat(StudentAssignmentService.countTopLevelParts(List.of(whole),
                List.of(new RubricView(UUID.randomUUID(), f.assignmentId, "DOCUMENT", List.of(), BigDecimal.TEN)))).isEqualTo(1);
    }

    private RubricView rubric(UUID partId) {
        return new RubricView(UUID.randomUUID(), f.assignmentId, partId.toString(), List.of(), BigDecimal.TEN);
    }

    @Test
    void statusReflectsAttempts() {
        f.attempt(1, AttemptStatus.SUBMITTED, NOW, true);
        assertThat(f.studentAssignments.listAssignments(f.student, f.classId).get(0).myStatus()).isEqualTo("SUBMITTED_LATE");
        AssignmentAttempt working = f.attempt(2, AttemptStatus.IN_PROGRESS, NOW.plus(Duration.ofDays(1)), false);
        WorkViews.Row row = f.studentAssignments.listAssignments(f.student, f.classId).get(0);
        assertThat(row.myStatus()).isEqualTo("IN_PROGRESS");
        assertThat(row.inProgressAttemptId()).isEqualTo(working.id());
        assertThat(row.submittedCount()).isEqualTo(1);
    }

    @Test
    void practiceShowsTheEstimatedScoreOfTheNewestSubmittedAttemptThatHasOne() {
        AssignmentAttempt first = f.attempt(1, AttemptStatus.SUBMITTED, NOW, false);
        AssignmentAttempt second = f.attempt(2, AttemptStatus.SUBMITTED, NOW, false);
        var practice = new AssignmentView(UUID.randomUUID(), AssignmentScope.CLASS, f.classId, f.subjectId, 1, "Luyện tập",
                SubmissionMode.INDIVIDUAL, GradingMode.PRACTICE, false, AssignmentStatus.OPEN, NOW, NOW, null, 3, false, null, List.of());
        var older = new WorkViews.PracticeScore(new BigDecimal("6"), new BigDecimal("10"));
        var newer = new WorkViews.PracticeScore(new BigDecimal("8.5"), new BigDecimal("10"));
        // Lượt mới nhất chưa có góp ý có điểm thì lấy lượt trước.
        assertThat(StudentAssignmentService.resolvePracticeScore(practice, List.of(first, second),
                java.util.Map.of(first.id(), older))).isEqualTo(older);
        assertThat(StudentAssignmentService.resolvePracticeScore(practice, List.of(first, second),
                java.util.Map.of(first.id(), older, second.id(), newer))).isEqualTo(newer);
        // Bài có chấm không có điểm ước tính.
        assertThat(StudentAssignmentService.resolvePracticeScore(other(UUID.randomUUID(), AssignmentStatus.OPEN, NOW),
                List.of(first), java.util.Map.of(first.id(), older))).isNull();
    }

    @Test
    void detailExplainsWhyStartIsBlockedAndMarksGradedAttempt() {
        f.attempt(1, AttemptStatus.SUBMITTED, NOW, false);
        AssignmentAttempt last = f.attempt(2, AttemptStatus.SUBMITTED, NOW, false);
        WorkViews.Detail detail = f.studentAssignments.loadAssignment(f.student, f.assignmentId, f.classId);
        // Bài có chấm: đã nộp vẫn nộp lại được khi còn hạn (yêu cầu 2026-11-10).
        assertThat(detail.canStart()).isTrue();
        assertThat(detail.startBlockedReason()).isNull();
        assertThat(detail.latestAttempt().attemptId()).isEqualTo(last.id());
        assertThat(f.studentAssignments.listHistory(f.student, f.assignmentId, f.classId))
                .filteredOn(WorkViews.AttemptSummary::graded).extracting(WorkViews.AttemptSummary::attemptId)
                .containsExactly(last.id());
    }

    @Test
    void groupDetailReturnsTheStudentsPublishedReceiptWithoutAWorkspace() {
        var group = new AssignmentView(f.assignmentId, AssignmentScope.CLASS, f.classId, f.subjectId,
                1, "Bài nhóm", SubmissionMode.GROUP, GradingMode.GRADED, false,
                AssignmentStatus.CLOSED, NOW.minusSeconds(60), NOW, null, null, false, null, List.of());
        when(f.assignments.loadAssignment(f.assignmentId)).thenReturn(java.util.Optional.of(group));
        when(f.groupEvaluation.findPublishedMemberReceipt(f.classId, f.assignmentId, f.student.accountId()))
                .thenReturn(java.util.Optional.of("graded-receipt"));

        var detail = f.studentAssignments.loadAssignment(f.student, f.assignmentId, f.classId);

        assertThat(detail.publishedGroupReceipt()).isEqualTo("graded-receipt");
        assertThat(detail.latestAttempt()).isNull();
        assertThat(detail.canStart()).isFalse();
    }

    @Test
    void teachersCannotUseStudentScreens() {
        try {
            f.studentAssignments.listAssignments(new Actor(UUID.randomUUID(), Role.TEACHER), null);
            throw new AssertionError("Cần 404");
        } catch (ApiException e) {
            assertThat(e.readCode()).isEqualTo("NOT_FOUND");
        }
    }

    @Test
    void groupSubmissionDependencyFailureDoesNotInventNonSubmitters() {
        AssignmentView groupAssignment = new AssignmentView(f.assignmentId, AssignmentScope.CLASS,
                f.classId, f.subjectId, 1, "Group task", SubmissionMode.GROUP,
                GradingMode.GRADED, false, AssignmentStatus.OPEN, NOW.minusSeconds(60),
                NOW.plusSeconds(86400), null, null, false, null, List.of());
        when(f.assignments.loadAssignment(f.assignmentId)).thenReturn(java.util.Optional.of(groupAssignment));
        when(f.classes.listActiveStudents(f.classId)).thenReturn(List.of(f.student.accountId()));
        var failure = new IllegalStateException("Group submission dependency unavailable");
        when(f.groupWork.statusFor(f.student.accountId(), List.of(f.assignmentId))).thenThrow(failure);
        var query = new SubmissionQueryService(f.attempts, f.assignments, f.classes, f.groupWork);
        org.assertj.core.api.Assertions.assertThatThrownBy(
                () -> query.listStudentsWithoutSubmission(f.assignmentId, f.classId)).isSameAs(failure);
    }

    @Test
    void submissionQueryGivesGradedAttemptAndMissingStudents() {
        SubmissionQueryService query = new SubmissionQueryService(f.attempts, f.assignments, f.classes, f.groupWork);
        UUID absent = UUID.randomUUID();
        when(f.classes.listActiveStudents(f.classId)).thenReturn(List.of(f.student.accountId(), absent));
        f.attempt(1, AttemptStatus.SUBMITTED, NOW, false);
        AssignmentAttempt last = f.attempt(2, AttemptStatus.SUBMITTED, NOW, true);
        List<StudentSubmissionStatus> statuses = query.listSubmissions(f.assignmentId, f.classId);
        assertThat(statuses).filteredOn(s -> s.accountId().equals(f.student.accountId())).singleElement().satisfies(s -> {
            assertThat(s.gradedAttemptId()).isEqualTo(last.id());
            assertThat(s.attemptCount()).isEqualTo(2);
            assertThat(s.late()).isTrue();
        });
        assertThat(query.listStudentsWithoutSubmission(f.assignmentId, f.classId)).containsExactly(absent);
        AssignmentAttempt working = f.attempt(3, AttemptStatus.IN_PROGRESS, NOW.plus(Duration.ofDays(1)), false);
        assertThat(query.getSubmission(working.id())).isEmpty();
        assertThat(query.getSubmission(last.id())).isPresent();
    }

    @Test
    void batchedSubmissionStatusesMatchPerAssignmentQueryInInputOrder() {
        SubmissionQueryService query = new SubmissionQueryService(f.attempts, f.assignments, f.classes, f.groupWork);
        UUID absent = UUID.randomUUID(), empty = UUID.randomUUID();
        when(f.classes.listActiveStudents(f.classId)).thenReturn(List.of(f.student.accountId(), absent));
        when(f.assignments.listForClass(f.classId)).thenReturn(List.of(f.view));
        f.attempt(1, AttemptStatus.SUBMITTED, NOW, false);
        f.attempt(2, AttemptStatus.IN_PROGRESS, NOW.plus(Duration.ofDays(1)), false);
        var batched = query.listSubmissionsByAssignment(List.of(empty, f.assignmentId), f.classId);
        assertThat(batched.keySet()).containsExactly(empty, f.assignmentId);
        assertThat(batched.get(f.assignmentId)).isEqualTo(query.listSubmissions(f.assignmentId, f.classId));
        assertThat(batched.get(empty)).isEqualTo(query.listSubmissions(empty, f.classId));
        assertThat(query.listSubmissionsByAssignment(List.of(), f.classId)).isEmpty();
    }

    @Test
    void gradedAttemptOfOneStudentMatchesTheClassListing() {
        SubmissionQueryService query = new SubmissionQueryService(f.attempts, f.assignments, f.classes, f.groupWork);
        UUID absent = UUID.randomUUID();
        when(f.classes.listActiveStudents(f.classId)).thenReturn(List.of(f.student.accountId(), absent));
        assertThat(query.findGradedAttemptId(f.assignmentId, f.classId, f.student.accountId())).isEmpty();
        f.attempt(1, AttemptStatus.SUBMITTED, NOW, false);
        AssignmentAttempt last = f.attempt(2, AttemptStatus.SUBMITTED, NOW, true);
        f.attempt(3, AttemptStatus.IN_PROGRESS, NOW.plus(Duration.ofDays(1)), false);
        assertThat(query.findGradedAttemptId(f.assignmentId, f.classId, f.student.accountId())).contains(last.id());
        for (UUID account : List.of(f.student.accountId(), absent)) {
            UUID expected = query.listSubmissions(f.assignmentId, f.classId).stream()
                    .filter(s -> s.accountId().equals(account)).findFirst().orElseThrow().gradedAttemptId();
            assertThat(query.findGradedAttemptId(f.assignmentId, f.classId, account).orElse(null)).isEqualTo(expected);
        }
        // Đọc gộp cả lớp cho lượt chốt/công bố hàng loạt khớp từng dòng listSubmissions; bài không chấm thì rỗng.
        java.util.Map<UUID, UUID> expectedAll = new java.util.HashMap<>();
        query.listSubmissions(f.assignmentId, f.classId).stream().filter(s -> s.gradedAttemptId() != null)
                .forEach(s -> expectedAll.put(s.accountId(), s.gradedAttemptId()));
        assertThat(query.findGradedAttemptIds(f.assignmentId, GradingMode.GRADED, f.classId))
                .isEqualTo(expectedAll).containsEntry(f.student.accountId(), last.id()).doesNotContainKey(absent);
        assertThat(query.findGradedAttemptIds(f.assignmentId, GradingMode.PRACTICE, f.classId)).isEmpty();
    }
}

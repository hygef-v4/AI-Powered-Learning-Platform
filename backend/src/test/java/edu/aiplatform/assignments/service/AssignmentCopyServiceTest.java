package edu.aiplatform.assignments.service;

import edu.aiplatform.assignments.dto.AssignmentViews;

import static edu.aiplatform.assignments.service.AssignmentFixtures.heading;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import edu.aiplatform.assignments.contract.AssignmentScope;
import edu.aiplatform.assignments.contract.AssignmentStatus;
import edu.aiplatform.assignments.contract.DocumentModel;
import edu.aiplatform.assignments.model.Assignment;
import edu.aiplatform.assignments.model.AssignmentOrigin;
import edu.aiplatform.assignments.model.AssignmentRubric;
import edu.aiplatform.identity.contract.AuthorizationDecision;
import edu.aiplatform.identity.contract.ResourceRef;
import edu.aiplatform.shared.error.ApiException;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** F12, F13; BR-U07-25, 40…43. */
class AssignmentCopyServiceTest {

    private final AssignmentFixtures f = new AssignmentFixtures();

    private static String code(Runnable action) {
        try {
            action.run();
        } catch (ApiException e) {
            return e.readCode();
        }
        throw new AssertionError("Cần lỗi nghiệp vụ");
    }

    @Test
    void cloneCopiesContentAndNewUnlockedRubricsButNotSchedule() {
        Assignment open = f.put(AssignmentScope.CLASS, AssignmentStatus.OPEN, new DocumentModel(List.of(heading("H1", "Mục"))), true);
        AssignmentViews.Detail copy = f.copies.cloneAssignment(f.teacher, open.id());
        assertThat(copy.status()).isEqualTo(AssignmentStatus.DRAFT);
        assertThat(copy.origin()).isEqualTo(AssignmentOrigin.CLONE);
        assertThat(copy.title()).as("nhân bản giữ nguyên tên như bài thường").isEqualTo(open.title());
        assertThat(copy.opensAt()).isNull();
        assertThat(copy.maxAttempts()).isNull();
        assertThat(copy.skeleton().blocks()).hasSize(1);
        List<AssignmentRubric> rubrics = f.rubricsOf(copy.id());
        assertThat(rubrics).hasSize(1).allSatisfy(r -> {
            assertThat(r.hasLocked()).isFalse();
            assertThat(r.complete()).isTrue();
        });
        assertThat(rubrics.get(0).id()).isNotIn(f.rubricsOf(open.id()).stream().map(AssignmentRubric::id).toList());
    }

    @Test
    void newVersionOnlyFromClosedOrRetiredAndOneOpenVersion() {
        Assignment open = f.put(AssignmentScope.CLASS, AssignmentStatus.OPEN, new DocumentModel(List.of()), true);
        assertThat(code(() -> f.copies.createNewVersion(f.teacher, open.id()))).isEqualTo("ASSIGNMENT_STATUS_INVALID");
        Assignment closed = f.put(AssignmentScope.CLASS, AssignmentStatus.CLOSED, new DocumentModel(List.of()), true);
        AssignmentViews.Detail next = f.copies.createNewVersion(f.teacher, closed.id());
        assertThat(next.versionNo()).isEqualTo(closed.versionNo() + 1);
        assertThat(next.sourceAssignmentId()).isEqualTo(closed.id());
        assertThat(code(() -> f.copies.createNewVersion(f.teacher, closed.id()))).isEqualTo("VERSION_ALREADY_OPEN");
    }

    @Test
    void copyTakesTheKindChosenWhenCreatingAndKeepsTheSourceKindOtherwise() {
        Assignment source = f.put(AssignmentScope.CLASS, AssignmentStatus.CLOSED, new DocumentModel(List.of()), true);
        UUID target = UUID.randomUUID();

        AssignmentViews.Detail practice = f.copies.copyToClass(f.teacher, target, source.id(), "Luyện tập 1",
                edu.aiplatform.assignments.contract.SubmissionMode.INDIVIDUAL,
                edu.aiplatform.assignments.contract.GradingMode.PRACTICE);
        AssignmentViews.Detail same = f.copies.copyToClass(f.teacher, target, source.id(), "Bản sao");

        assertThat(practice.gradingMode()).isEqualTo(edu.aiplatform.assignments.contract.GradingMode.PRACTICE);
        assertThat(same.gradingMode()).isEqualTo(source.gradingMode());
        assertThat(same.submissionMode()).isEqualTo(source.submissionMode());
    }

    @Test
    void copyBetweenClassesNeedsTeachingBothClasses() {
        Assignment source = f.put(AssignmentScope.CLASS, AssignmentStatus.CLOSED, new DocumentModel(List.of()), true);
        UUID target = UUID.randomUUID();
        when(f.authorization.authorize(any(), any(), any())).thenAnswer(i -> {
            ResourceRef ref = i.getArgument(2);
            return target.equals(ref.id()) ? AuthorizationDecision.allow() : AuthorizationDecision.deny("OUT");
        });
        assertThat(code(() -> f.copies.copyToClass(f.teacher, target, source.id(), null))).isEqualTo("ASSIGNMENT_NOT_FOUND");
        doReturn(AuthorizationDecision.allow()).when(f.authorization).authorize(any(), any(), any());
        AssignmentViews.Detail copy = f.copies.copyToClass(f.teacher, target, source.id(), null);
        assertThat(copy.classId()).isEqualTo(target);
        assertThat(copy.origin()).isEqualTo(AssignmentOrigin.CLASS_COPY);
        AssignmentViews.Detail sameClass = f.copies.copyToClass(f.teacher, source.classId(), source.id(), "Lab 2",
                edu.aiplatform.assignments.contract.SubmissionMode.INDIVIDUAL,
                edu.aiplatform.assignments.contract.GradingMode.PRACTICE);
        assertThat(sameClass.classId()).as("copy được bài của chính lớp này").isEqualTo(source.classId());
        assertThat(sameClass.gradingMode()).isEqualTo(edu.aiplatform.assignments.contract.GradingMode.PRACTICE);
    }

    @Test
    void copyRefusesAClassAssignmentOfAnotherSubject() {
        Assignment source = f.put(AssignmentScope.CLASS, AssignmentStatus.CLOSED, new DocumentModel(List.of()), true);
        UUID target = UUID.randomUUID();
        when(f.classes.getClassRef(target)).thenReturn(java.util.Optional.of(new edu.aiplatform.academics.contract.ClassRef(
                target, UUID.randomUUID(), "C9", "Lớp khác môn", edu.aiplatform.academics.contract.ClassStatus.OPEN,
                f.teacher.accountId(), false)));
        assertThat(code(() -> f.copies.copyToClass(f.teacher, target, source.id(), null))).isEqualTo("ASSIGNMENT_NOT_FOUND");
    }

    @Test
    void classCopySourcesListOwnAssignmentsOfThisClassAndSameSubjectClassesOnly() {
        UUID sameSubject = UUID.randomUUID();
        UUID otherSubject = UUID.randomUUID();
        when(f.classScope.listTaughtClasses(f.teacher.accountId())).thenReturn(List.of(sameSubject, f.classId, otherSubject));
        when(f.classes.getClassRef(otherSubject)).thenReturn(java.util.Optional.of(new edu.aiplatform.academics.contract.ClassRef(
                otherSubject, UUID.randomUUID(), "C9", "Lớp khác môn", edu.aiplatform.academics.contract.ClassStatus.OPEN,
                f.teacher.accountId(), false)));
        Assignment mine = f.put(AssignmentScope.CLASS, AssignmentStatus.DRAFT, new DocumentModel(List.of()), true);
        Assignment byOther = f.put(AssignmentScope.CLASS, AssignmentStatus.DRAFT, new DocumentModel(List.of()), true);
        f.store.put(byOther.id(), copyWithCreator(byOther, UUID.randomUUID()));
        moveTo(f.put(AssignmentScope.CLASS, AssignmentStatus.CLOSED, new DocumentModel(List.of()), true), sameSubject);
        moveTo(f.put(AssignmentScope.CLASS, AssignmentStatus.CLOSED, new DocumentModel(List.of()), true), otherSubject);

        List<AssignmentViews.CopySource> sources = f.copies.copySources(f.teacher, f.classId);

        assertThat(sources).extracting(AssignmentViews.CopySource::classId).as("lớp này trước, bỏ lớp khác môn")
                .containsExactly(f.classId, sameSubject);
        assertThat(sources.get(0).assignments()).extracting(AssignmentViews.Row::id).as("chỉ bài mình tạo")
                .containsExactly(mine.id());
    }

    private void moveTo(Assignment a, UUID classId) {
        f.store.put(a.id(), a.copyAsDraft(a.id(), classId, f.subjectId, a.origin(), a.versionNo(), a.title(),
                a.referenceMaterialIds(), f.teacher.accountId(), a.createdAt()));
    }

    private static Assignment copyWithCreator(Assignment a, UUID creator) {
        return a.copyAsDraft(a.id(), a.classId(), a.subjectId(), a.origin(), a.versionNo(), a.title(),
                a.referenceMaterialIds(), creator, a.createdAt());
    }

    @Test
    void classCopySourcesListSubjectTemplatesFirst() {
        f.put(AssignmentScope.SUBJECT, AssignmentStatus.OPEN, new DocumentModel(List.of()), true);
        f.put(AssignmentScope.SUBJECT, AssignmentStatus.DRAFT, new DocumentModel(List.of()), true);
        f.put(AssignmentScope.SUBJECT, AssignmentStatus.RETIRED, new DocumentModel(List.of()), true);
        UUID other = UUID.randomUUID();
        when(f.classScope.listTaughtClasses(f.teacher.accountId())).thenReturn(List.of(f.classId, other));
        f.put(AssignmentScope.CLASS, AssignmentStatus.CLOSED, new DocumentModel(List.of()), true);
        List<AssignmentViews.CopySource> sources = f.copies.copySources(f.teacher, other);
        assertThat(sources).extracting(AssignmentViews.CopySource::kind).containsExactly("SUBJECT", "CLASS");
        assertThat(sources.get(0).assignments()).as("đề mẫu của môn, trừ bài đã ngưng giao").hasSize(2);
        assertThat(sources.get(1).classId()).isEqualTo(f.classId);
    }

    @Test
    void copySubjectTemplateIntoClassWithNewTitleButNotRetired() {
        Assignment template = f.put(AssignmentScope.SUBJECT, AssignmentStatus.DRAFT, new DocumentModel(List.of()), true);
        AssignmentViews.Detail copy = f.copies.copyToClass(f.teacher, f.classId, template.id(), "  Bài lab 1  ");
        assertThat(copy.scope()).isEqualTo(AssignmentScope.CLASS);
        assertThat(copy.classId()).isEqualTo(f.classId);
        assertThat(copy.status()).isEqualTo(AssignmentStatus.DRAFT);
        assertThat(copy.title()).isEqualTo("Bài lab 1");
        assertThat(f.copies.copyToClass(f.teacher, f.classId, template.id(), " ").title())
                .as("tiêu đề trống thì giữ tên đề mẫu").isEqualTo(template.title());
        Assignment retired = f.put(AssignmentScope.SUBJECT, AssignmentStatus.RETIRED, new DocumentModel(List.of()), true);
        assertThat(code(() -> f.copies.copyToClass(f.teacher, f.classId, retired.id(), null)))
                .isEqualTo("ASSIGNMENT_NOT_FOUND");
    }

    @Test
    void copyIntoSubjectFromSameSubjectOrTaughtClass() {
        Assignment sibling = f.put(AssignmentScope.SUBJECT, AssignmentStatus.DRAFT, new DocumentModel(List.of()), true);
        AssignmentViews.Detail fromSubject = f.copies.copyToSubject(f.manager, f.subjectId, sibling.id(), null);
        assertThat(fromSubject.scope()).isEqualTo(AssignmentScope.SUBJECT);
        assertThat(fromSubject.classId()).isNull();
        assertThat(fromSubject.subjectId()).isEqualTo(f.subjectId);
        Assignment ofClass = f.put(AssignmentScope.CLASS, AssignmentStatus.CLOSED, new DocumentModel(List.of()), true);
        assertThat(f.copies.copyToSubject(f.manager, f.subjectId, ofClass.id(), null).scope()).isEqualTo(AssignmentScope.SUBJECT);
        assertThat(code(() -> f.copies.copyToSubject(f.manager, UUID.randomUUID(), sibling.id(), null)))
                .isEqualTo("ASSIGNMENT_NOT_FOUND");
    }
}

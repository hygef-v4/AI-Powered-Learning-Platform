package edu.aiplatform.grading.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import edu.aiplatform.academics.contract.IClassAccess;
import edu.aiplatform.assignments.contract.GradingMode;
import edu.aiplatform.assignments.contract.IAssignmentQuery;
import edu.aiplatform.assignments.contract.IRubric;
import edu.aiplatform.assignments.contract.SubmissionMode;
import edu.aiplatform.assignmentwork.contract.ISubmissionListener;
import edu.aiplatform.assignmentwork.contract.ISubmissionQuery;
import edu.aiplatform.grading.contract.IGroupEvaluation;
import edu.aiplatform.grading.model.Evaluation;
import edu.aiplatform.grading.model.EvaluationKind;
import edu.aiplatform.grading.model.EvaluationStatus;
import edu.aiplatform.grading.repository.IEvaluationRepository;
import edu.aiplatform.shared.error.ApiException;
import java.math.BigDecimal;
import java.time.Clock;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Tạo hoặc cập nhật bản đánh giá khi nhận bài nộp cá nhân hoặc nhóm. */
@Service
public class EvaluationLifecycleService implements ISubmissionListener, IGroupEvaluation {
    private final IClassAccess classAccess;
    private final IEvaluationRepository evaluationRepository;
    private final ISubmissionQuery submissionQuery;
    private final IAssignmentQuery assignmentQuery;
    private final IRubric rubric;
    private final ObjectMapper objectMapper;
    private final Clock clock;

    /** Creates the lifecycle listener with submission, assignment, rubric, and evaluation services. */
    public EvaluationLifecycleService(IEvaluationRepository evaluationRepository,
            ISubmissionQuery submissionQuery, IAssignmentQuery assignmentQuery, IRubric rubric,
            ObjectMapper objectMapper, Clock clock, IClassAccess classAccess) {
        this.classAccess = classAccess;
        this.evaluationRepository = evaluationRepository;
        this.submissionQuery = submissionQuery;
        this.assignmentQuery = assignmentQuery;
        this.rubric = rubric;
        this.objectMapper = objectMapper;
        this.clock = clock;
    }

    /**
     * Handles individual student attempt submissions by superseding prior attempts and registering a pending evaluation.
     */
    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void onSubmitted(UUID attemptId) {
        // Step 1: Fetch submission and assignment details, ensuring assignment is graded and individual
        var submission = submissionQuery.getSubmission(attemptId).orElseThrow(() -> ApiException
                .createUnavailable("SUBMISSION_UNAVAILABLE", "Submitted snapshot unavailable"));
        var assignment = assignmentQuery.loadAssignment(submission.assignmentId()).orElseThrow(
                () -> ApiException.createUnavailable("ASSIGNMENT_UNAVAILABLE", "Assignment unavailable"));
        if (assignment.gradingMode() != GradingMode.GRADED)
            return;
        if (assignment.submissionMode() == SubmissionMode.GROUP)
            throw ApiException.createBadRequest("INVALID_SUBMISSION_KIND",
                    "Group submission requires group listener");

        // Step 2: Lock submission identity and avoid duplicate evaluation for same attemptId
        evaluationRepository.lockIdentity(submission.classId(), submission.assignmentId(),
                submission.accountId());
        if (evaluationRepository.findByAttemptId(attemptId).isPresent())
            return;

        // Step 3: Supersede any previous attempt evaluations for this student
        for (var previous : evaluationRepository
                .findForAssignmentAndClass(submission.assignmentId(), submission.classId()))
            if (previous.kind == EvaluationKind.ATTEMPT
                    && submission.accountId().equals(previous.accountId)) {
                var locked = evaluationRepository.lockById(previous.id).orElseThrow();
                locked.supersedeEvaluation();
                evaluationRepository.saveEvaluation(locked);
            }

        // Step 4: Create new PENDING evaluation with locked rubric snapshot
        evaluationRepository.saveEvaluation(Evaluation.createPendingEvaluation(attemptId,
                submission.assignmentId(), submission.classId(), submission.accountId(),
                submission.receiptHash(), rubric.maxPoints(submission.assignmentId()), GradingJson
                        .writeSnapshot(objectMapper, rubric.listRubrics(submission.assignmentId())),
                clock.instant()));
    }

    /**
     * Handles group document submissions by creating/updating the root group evaluation and syncing member evaluations.
     */
    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void onGroupSubmitted(UUID documentId, String hash, UUID assignmentId, UUID classId,
            List<UUID> members) {
        // Step 1: Validate group assignment, class reference, and members list
        var assignment = assignmentQuery.loadAssignment(assignmentId).orElseThrow(
                () -> ApiException.createUnavailable("ASSIGNMENT_UNAVAILABLE", "Assignment unavailable"));
        if (assignment.gradingMode() != GradingMode.GRADED
                || assignment.submissionMode() != SubmissionMode.GROUP)
            throw ApiException.createBadRequest("INVALID_GROUP_ASSIGNMENT", "Invalid group assignment");
        SubmissionReviewService.requireAssignment(assignment,
                classAccess.getClassRef(classId).orElseThrow(
                        () -> ApiException.createUnavailable("CLASS_UNAVAILABLE", "Class unavailable")));
        if (hash == null || hash.isBlank() || members == null || members.isEmpty()
                || members.stream().anyMatch(Objects::isNull)
                || new HashSet<>(members).size() != members.size())
            throw ApiException.createBadRequest("INVALID_GROUP_SUBMISSION", "Invalid group snapshot");

        // Step 2: Lock group document identity and load existing group evaluations
        members.stream().sorted().forEach(member ->
                evaluationRepository.lockIdentity(classId, assignmentId, member));
        evaluationRepository.lockIdentity(classId, assignmentId, documentId);
        var allEvaluations = evaluationRepository.findForAssignmentAndClass(assignmentId, classId);
        var previousEvaluations = allEvaluations.stream()
                .filter(evaluation -> documentId.equals(evaluation.groupDocumentId))
                .sorted(Comparator.comparing(evaluation -> evaluation.id)).toList();
        var root = previousEvaluations.stream()
                .filter(evaluation -> evaluation.kind == EvaluationKind.GROUP_DOCUMENT).findFirst();
        var group = root.map(evaluation -> evaluationRepository.lockById(evaluation.id).orElseThrow())
                .orElse(null);
        if (group != null && group.hasOfficialGrade()) {
            return;
        }
        boolean sameSubmission = group != null && hash.equals(group.submissionHash);
        String rubricSnapshot;
        BigDecimal maxScore;
        if (sameSubmission) {
            rubricSnapshot = group.rubricSnapshot;
            maxScore = group.maxScore;
        } else {
            rubricSnapshot = GradingJson.writeSnapshot(objectMapper, rubric.listRubrics(assignmentId));
            maxScore = rubric.maxPoints(assignmentId);
            if (group == null) {
                group = Evaluation.createPendingEvaluation(null, assignmentId, classId, null,
                        hash, maxScore, rubricSnapshot, clock.instant());
            }
            group.kind = EvaluationKind.GROUP_DOCUMENT;
            group.groupDocumentId = documentId;
            resetEvaluation(group, hash, maxScore, rubricSnapshot);
            evaluationRepository.saveEvaluation(group);
        }
        for (var previous : allEvaluations.stream().sorted(Comparator.comparing(e -> e.id)).toList()) {
            if (previous.kind == EvaluationKind.MEMBER && members.contains(previous.accountId)
                    && !documentId.equals(previous.groupDocumentId)) {
                var locked = evaluationRepository.lockById(previous.id).orElseThrow();
                if (!locked.hasOfficialGrade() && locked.state != EvaluationStatus.SUPERSEDED) {
                    locked.supersedeEvaluation();
                    evaluationRepository.saveEvaluation(locked);
                }
            }
        }
        // Step 4: Synchronize member evaluations (reset retained members, supersede removed ones, add new ones)
        Set<UUID> retained = new HashSet<>();
        for (var previous : previousEvaluations)
            if (previous.kind == EvaluationKind.MEMBER) {
                var evaluation = evaluationRepository.lockById(previous.id).orElseThrow();
                if (evaluation.hasOfficialGrade()) {
                    retained.add(evaluation.accountId);
                    continue;
                }
                if (members.contains(evaluation.accountId)) {
                    retained.add(evaluation.accountId);
                    if (!hash.equals(evaluation.submissionHash) || evaluation.state == EvaluationStatus.SUPERSEDED) {
                        resetEvaluation(evaluation, hash, maxScore, rubricSnapshot);
                        evaluationRepository.saveEvaluation(evaluation);
                    }
                } else if (evaluation.state != EvaluationStatus.SUPERSEDED) {
                    evaluation.supersedeEvaluation();
                    evaluationRepository.saveEvaluation(evaluation);
                }
            }
        for (var member : members)
            if (!retained.contains(member)) {
                var evaluation = Evaluation.createPendingEvaluation(null, assignmentId, classId,
                        member, hash, maxScore, rubricSnapshot, clock.instant());
                evaluation.kind = EvaluationKind.MEMBER;
                evaluation.groupDocumentId = documentId;
                evaluationRepository.saveEvaluation(evaluation);
            }
    }

    @Override
    public Optional<String> findPublishedMemberReceipt(UUID classId, UUID assignmentId, UUID accountId) {
        return evaluationRepository.findPublishedMemberReceipt(classId, assignmentId, accountId);
    }

    /**
     * Resets evaluation state and refreshes submission hash, max score, and rubric snapshot for a new group submission.
     */
    private void resetEvaluation(Evaluation evaluation, String hash, BigDecimal maxScore,
            String rubricSnapshot) {
        evaluation.resetForGroupSubmission(hash, maxScore, rubricSnapshot, clock.instant());
    }
}

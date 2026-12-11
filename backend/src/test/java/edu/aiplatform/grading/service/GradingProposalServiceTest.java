package edu.aiplatform.grading.service;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import edu.aiplatform.ai.contract.*;
import edu.aiplatform.assignments.contract.*;
import edu.aiplatform.grading.service.GradingCommands.*;
import edu.aiplatform.grading.model.*;
import edu.aiplatform.grading.repository.*;
import edu.aiplatform.identity.contract.*;
import java.math.BigDecimal;
import java.time.Clock;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import edu.aiplatform.shared.error.ApiException;
import org.mockito.ArgumentCaptor;

class GradingProposalServiceTest {
    @Test
    void replaysTheExistingPendingProposalWhenDispatchWasInterrupted() {
        var actor = new Actor(UUID.randomUUID(), Role.TEACHER);
        var evaluations = mock(IEvaluationRepository.class);
        var proposals = mock(IGradingProposalRepository.class);
        var assignments = mock(IAssignmentQuery.class);
        var promptBuilder = mock(GradingPromptBuilder.class);
        var json = new ObjectMapper().findAndRegisterModules();
        var evaluation = new Evaluation();
        evaluation.id = UUID.randomUUID();
        evaluation.assignmentId = UUID.randomUUID();
        evaluation.submissionHash = "submitted";
        var rubrics = List.of(new RubricView(UUID.randomUUID(), evaluation.assignmentId, "DOCUMENT",
                List.of(new RubricCriterion(UUID.randomUUID(), "Answer", "", CriterionKind.TEXT,
                        List.of(new RubricItem(UUID.randomUUID(), "Answer", BigDecimal.ONE)))), BigDecimal.ONE));
        evaluation.rubricSnapshot = GradingJson.writeSnapshot(json, rubrics);
        when(evaluations.lockById(evaluation.id)).thenReturn(Optional.of(evaluation));
        when(assignments.getContent(evaluation.assignmentId)).thenReturn(Optional.of(new AssignmentContent(
                evaluation.assignmentId, 1, "", null, List.of(), Map.of(), rubrics)));
        when(promptBuilder.findActiveRubrics(null, null, rubrics)).thenReturn(rubrics);

        var proposal = new GradingProposal();
        proposal.id = UUID.randomUUID();
        proposal.evaluationId = evaluation.id;
        proposal.requesterId = actor.accountId();
        proposal.submissionHash = evaluation.submissionHash;
        proposal.rubricFingerprint = evaluation.rubricSnapshot;
        proposal.source = "SHARED";
        var request = new AiRequest(AiSource.SHARED, null, UUID.randomUUID().toString());
        when(proposals.findByRequestRef(request.requestRef())).thenReturn(Optional.of(proposal));
        var transactions = new GradingProposalTransactions(evaluations, proposals, mock(GradingService.class),
                mock(GradingAccess.class), mock(SubmissionReviewService.class), assignments, promptBuilder,
                new GradingProposalValidator(json), json, Clock.systemUTC());

        var prepared = transactions.prepareProposal(actor, evaluation.id, request);

        assertThat(prepared.proposal()).isSameAs(proposal);
        assertThat(prepared.dispatch()).isTrue();
        verify(proposals, never()).saveProposal(any());
    }

    @Test
    void aNewRequestReusesTheProposalStillWaitingForAi() {
        // Gửi lại lô từ tab khác khi bài còn chờ từng gọi AI hai lần (retest 2026-12-11).
        var actor = new Actor(UUID.randomUUID(), Role.TEACHER);
        var evaluations = mock(IEvaluationRepository.class);
        var proposals = mock(IGradingProposalRepository.class);
        var evaluation = new Evaluation();
        evaluation.id = UUID.randomUUID();
        evaluation.submissionHash = "submitted";
        evaluation.rubricSnapshot = "rubric";
        when(evaluations.lockById(evaluation.id)).thenReturn(Optional.of(evaluation));
        var waiting = new GradingProposal();
        waiting.id = UUID.randomUUID();
        waiting.taskId = UUID.randomUUID();
        waiting.submissionHash = "submitted";
        waiting.rubricFingerprint = "rubric";
        when(proposals.findForEvaluation(evaluation.id)).thenReturn(List.of(waiting));
        var assignments = mock(IAssignmentQuery.class);
        when(assignments.getContent(any())).thenReturn(Optional.empty());
        var transactions = new GradingProposalTransactions(evaluations, proposals, mock(GradingService.class),
                null, null, assignments, null, null, new ObjectMapper(), Clock.systemUTC());
        var request = new AiRequest(AiSource.SHARED, null, "another-tab");

        var prepared = transactions.prepareProposal(actor, evaluation.id, request);

        assertThat(prepared.proposal()).isSameAs(waiting);
        assertThat(prepared.dispatch()).isFalse();
        // Bài nộp đã đổi: không dùng lại đề xuất của bản cũ.
        waiting.submissionHash = "older";
        assertThatThrownBy(() -> transactions.prepareProposal(actor, evaluation.id, request))
                .isInstanceOfSatisfying(ApiException.class,
                        e -> assertThat(e.readCode()).isEqualTo("ASSIGNMENT_UNAVAILABLE"));
    }

    @Test
    void aFinishedTaskWithALostCallbackDoesNotBlockANewRequest() {
        var tx = mock(GradingProposalTransactions.class);
        var ai = mock(IAiTask.class);
        var waiting = new GradingProposal();
        waiting.id = UUID.randomUUID();
        waiting.taskId = UUID.randomUUID();
        var task = mock(AiTaskView.class);
        when(task.state()).thenReturn(AiTaskState.FAILED);
        when(ai.loadTask(waiting.taskId)).thenReturn(Optional.of(task));
        var fresh = new GradingProposal();
        when(tx.prepareProposal(any(), any(), any(), any())).thenReturn(
                new GradingProposalTransactions.Prepared(waiting, null, false, null),
                new GradingProposalTransactions.Prepared(fresh, new AiPrompt(null, "u"), true, "{}"));
        when(tx.dispatchPreparedProposal(any(), any())).thenReturn(fresh);
        var service = new GradingProposalService(tx, ai, mock(IEvaluationRepository.class),
                mock(IGradingProposalRepository.class), mock(GradingAccess.class));

        var result = service.requestProposal(new Actor(UUID.randomUUID(), Role.TEACHER), UUID.randomUUID(),
                new AiRequest(AiSource.SHARED, null, "again"));

        verify(tx).recordDispatch(waiting.id, task, null);
        assertThat(result).isSameAs(fresh);
    }

    @Test
    void delayedDispatchFailureMarksAChangedSnapshotStale() {
        var evaluations = mock(IEvaluationRepository.class);
        var proposals = mock(IGradingProposalRepository.class);
        var evaluation = new Evaluation();
        evaluation.id = UUID.randomUUID();
        evaluation.submissionHash = "updated";
        evaluation.rubricSnapshot = "rubric";
        var proposal = new GradingProposal();
        proposal.id = UUID.randomUUID();
        proposal.evaluationId = evaluation.id;
        proposal.submissionHash = "original";
        proposal.rubricFingerprint = evaluation.rubricSnapshot;
        when(proposals.findEvaluationId(proposal.id)).thenReturn(Optional.of(evaluation.id));
        when(evaluations.lockById(evaluation.id)).thenReturn(Optional.of(evaluation));
        when(proposals.findById(proposal.id)).thenReturn(Optional.of(proposal));
        when(proposals.saveProposal(proposal)).thenReturn(proposal);
        var transactions = new GradingProposalTransactions(evaluations, proposals, null, null, null,
                null, null, null, new ObjectMapper(), Clock.systemUTC());

        var result = transactions.recordDispatch(proposal.id, null, "AI_SERVICE_UNAVAILABLE");

        assertThat(result.status).isEqualTo("STALE");
        assertThat(result.safeError).isNull();
    }

    @Test
    void oldRejectedProposalsGetReadableMessagesWithoutRewritingStoredHistory() {
        var transactions = mock(GradingProposalTransactions.class);
        var ai = mock(IAiTask.class);
        var evaluations = mock(IEvaluationRepository.class);
        var proposals = mock(IGradingProposalRepository.class);
        var access = mock(GradingAccess.class);
        var evaluation = new Evaluation();
        evaluation.id = UUID.randomUUID();
        evaluation.classId = UUID.randomUUID();
        when(evaluations.findById(evaluation.id)).thenReturn(Optional.of(evaluation));
        var proposal = new GradingProposal();
        proposal.status = "REJECTED";
        proposal.safeError = "Phản hồi AI chưa hợp lệ (PROPOSAL_TOTAL_MISMATCH). Bạn vẫn có thể chấm thủ công.";
        when(proposals.findForEvaluation(evaluation.id)).thenReturn(List.of(proposal));
        var service = new GradingProposalService(transactions, ai, evaluations, proposals, access);
        var actor = new Actor(UUID.randomUUID(), Role.TEACHER);
        assertThat(service.listProposals(actor, evaluation.id).get(0).safeError)
                .contains("Tổng điểm", "không khớp").doesNotContain("PROPOSAL_");
        verify(proposals, never()).saveProposal(any());
        verifyNoInteractions(ai);
    }

    @ParameterizedTest
    @ValueSource(ints = {-1, 0, 201})
    void invalidBatchSizeFailsBeforeProposalOrEstimateWork(int size) {
        var transactions = mock(GradingProposalTransactions.class);
        var aiTask = mock(IAiTask.class);
        var evaluations = mock(IEvaluationRepository.class);
        var proposals = mock(IGradingProposalRepository.class);
        var access = mock(GradingAccess.class);
        var service = new GradingProposalService(transactions, aiTask, evaluations, proposals, access);
        var actor = new Actor(UUID.randomUUID(), Role.TEACHER);
        List<ItemVersion> items = size < 0 ? null
                : Collections.nCopies(size, new ItemVersion(UUID.randomUUID(), 0));

        assertThatThrownBy(() -> service.requestProposals(actor,
                new AiBatch(items, new AiRequest(null, null, "batch"))))
                .isInstanceOfSatisfying(ApiException.class, error -> {
                    assertThat(error.readStatus().value()).isEqualTo(400);
                    assertThat(error.readCode()).isEqualTo("INVALID_BATCH");
                    assertThat(error.getMessage()).isEqualTo("Batch must contain 1–200 items");
                });
        assertThatThrownBy(() -> service.estimateProposalTokens(actor, new Batch(items)))
                .isInstanceOfSatisfying(ApiException.class, error -> {
                    assertThat(error.readStatus().value()).isEqualTo(400);
                    assertThat(error.readCode()).isEqualTo("INVALID_BATCH");
                    assertThat(error.getMessage()).isEqualTo("Batch must contain 1–200 items");
                });
        verifyNoInteractions(transactions, aiTask, evaluations, proposals, access);
    }

    @ParameterizedTest
    @ValueSource(ints = {1, 200})
    void boundaryBatchSizesPreserveProposalAndEstimateResults(int size) {
        var transactions = mock(GradingProposalTransactions.class);
        var aiTask = mock(IAiTask.class);
        var evaluations = mock(IEvaluationRepository.class);
        var proposal = new GradingProposal();
        proposal.status = "READY";
        when(transactions.prepareProposal(any(), any(), any(), anyLong())).thenReturn(
                new GradingProposalTransactions.Prepared(proposal, null, false, null));
        when(transactions.estimateTokens(any(), any(), anyLong())).thenReturn(5L);
        var items = java.util.stream.IntStream.range(0, size).mapToObj(index -> {
            var evaluation = new Evaluation();
            evaluation.id = UUID.randomUUID();
            evaluation.classId = UUID.randomUUID();
            when(evaluations.findById(evaluation.id)).thenReturn(Optional.of(evaluation));
            return new ItemVersion(evaluation.id, 0);
        }).toList();
        var service = new GradingProposalService(transactions, aiTask, evaluations,
                mock(IGradingProposalRepository.class), mock(GradingAccess.class));
        var actor = new Actor(UUID.randomUUID(), Role.TEACHER);

        var result = service.requestProposals(actor,
                new AiBatch(items, new AiRequest(null, null, "batch")));
        var estimate = service.estimateProposalTokens(actor, new Batch(items));

        assertThat(result.items()).hasSize(size)
                .allSatisfy(item -> assertThat(item.outcome()).isEqualTo("READY"));
        assertThat(estimate.items()).isEqualTo(size);
        assertThat(estimate.estimatedTokens()).isEqualTo(size * 5L);
        verify(transactions, times(size)).prepareProposal(eq(actor), any(), any(), eq(0L));
        verify(transactions, times(size)).estimateTokens(eq(actor), any(), eq(0L));
        verifyNoInteractions(aiTask);
    }

    @Test
    @SuppressWarnings("unchecked")
    void batchItemsAreQueuedThroughTheBatchSubmitWhileSingleRequestsUseTheNormalLimit() {
        var tx = mock(GradingProposalTransactions.class);
        var ai = mock(IAiTask.class);
        var evaluations = mock(IEvaluationRepository.class);
        var e = new Evaluation();
        e.id = UUID.randomUUID();
        e.classId = UUID.randomUUID();
        when(evaluations.findById(e.id)).thenReturn(Optional.of(e));
        var p = new GradingProposal();
        p.status = "QUEUED";
        when(tx.prepareProposal(any(), any(), any(), any())).thenReturn(
                new GradingProposalTransactions.Prepared(p, new AiPrompt(null, "u"), true, "{}"));
        when(tx.dispatchPreparedProposal(any(), any())).thenAnswer(inv -> {
            ((java.util.function.Supplier<AiTaskView>) inv.getArgument(1)).get();
            return p;
        });
        var service = new GradingProposalService(tx, ai, evaluations, mock(IGradingProposalRepository.class),
                mock(GradingAccess.class));
        var actor = new Actor(UUID.randomUUID(), Role.TEACHER);

        service.requestProposals(actor, new AiBatch(List.of(new ItemVersion(e.id, 0)),
                new AiRequest(AiSource.SHARED, null, "batch")));
        service.requestProposal(actor, e.id, new AiRequest(AiSource.SHARED, null, "single"));

        verify(ai).submitBatchItem(any());
        verify(ai).submit(any());
    }

    @Test
    void longestBatchReferenceDerivesBoundedStablePerItemReference() {
        var tx = mock(GradingProposalTransactions.class);
        var ai = mock(IAiTask.class);
        var evaluations = mock(IEvaluationRepository.class);
        var proposals = mock(IGradingProposalRepository.class);
        var access = mock(GradingAccess.class);
        var e = new Evaluation();
        e.id = UUID.randomUUID();
        e.classId = UUID.randomUUID();
        when(evaluations.findById(e.id)).thenReturn(Optional.of(e));
        var p = new GradingProposal();
        p.status = "READY";
        when(tx.prepareProposal(any(), any(), any(), anyLong())).thenReturn(new GradingProposalTransactions.Prepared(p, null, false, null));
        var actor = new Actor(UUID.randomUUID(), Role.TEACHER);
        var input = new AiBatch(List.of(new ItemVersion(e.id, 0)),
                new AiRequest(AiSource.SHARED, null, "r".repeat(200)));
        var service = new GradingProposalService(tx, ai, evaluations, proposals, access);
        service.requestProposals(actor, input);
        service.requestProposals(actor, input);
        var captor = ArgumentCaptor.forClass(AiRequest.class);
        verify(tx, times(2)).prepareProposal(eq(actor), eq(e.id), captor.capture(), eq(0L));
        assertThat(captor.getAllValues().get(0).requestRef()).hasSizeLessThanOrEqualTo(200)
                .isEqualTo(captor.getAllValues().get(1).requestRef());
        verifyNoInteractions(ai);
    }

    @Test
    void sourceFailureStopsFurtherBatchDispatchWithoutFallback() {
        var tx = mock(GradingProposalTransactions.class);
        var ai = mock(IAiTask.class);
        var evaluations = mock(IEvaluationRepository.class);
        var p = new GradingProposal();
        p.status = "FAILED";
        p.safeError = "QUOTA_EXHAUSTED";
        when(tx.prepareProposal(any(), any(), any(), anyLong())).thenReturn(new GradingProposalTransactions.Prepared(p, null, false, null));
        var e = new Evaluation();
        e.id = UUID.randomUUID();
        e.classId = UUID.randomUUID();
        when(evaluations.findById(e.id)).thenReturn(Optional.of(e));
        var other = UUID.randomUUID();
        var service = new GradingProposalService(tx, ai, evaluations, mock(IGradingProposalRepository.class),
                mock(GradingAccess.class));
        var result = service.requestProposals(new Actor(UUID.randomUUID(), Role.TEACHER),
                new AiBatch(List.of(new ItemVersion(e.id, 0), new ItemVersion(other, 0)),
                        new AiRequest(AiSource.PERSONAL, AiProvider.OPENAI, "batch")));
        assertThat(result.items()).extracting(v -> v.outcome()).containsExactly("FAILED", "SKIPPED");
        verify(evaluations, never()).findById(other);
        verifyNoInteractions(ai);
    }

    @Test
    void batchEstimateSumsEachDistinctCurrentEvaluationWithoutDispatchingAi() {
        var tx = mock(GradingProposalTransactions.class);
        var ai = mock(IAiTask.class);
        var first = UUID.randomUUID();
        var second = UUID.randomUUID();
        var actor = new Actor(UUID.randomUUID(), Role.TEACHER);
        when(tx.estimateTokens(actor, first, 2)).thenReturn(5_100L);
        when(tx.estimateTokens(actor, second, 4)).thenReturn(6_200L);
        var service = new GradingProposalService(tx, ai, mock(IEvaluationRepository.class),
                mock(IGradingProposalRepository.class), mock(GradingAccess.class));

        var estimate = service.estimateProposalTokens(actor,
                new Batch(List.of(new ItemVersion(first, 2), new ItemVersion(second, 4), new ItemVersion(first, 2))));

        assertThat(estimate.estimatedTokens()).isEqualTo(11_300L);
        assertThat(estimate.items()).isEqualTo(2);
        verify(tx).estimateTokens(actor, first, 2);
        verify(tx).estimateTokens(actor, second, 4);
        verifyNoInteractions(ai);
    }

    @Test
    void listsActualSourceForAnOlderAutoProposalWithoutChangingItsRequestSource() {
        var transactions = mock(GradingProposalTransactions.class);
        var aiTask = mock(IAiTask.class);
        var evaluations = mock(IEvaluationRepository.class);
        var proposals = mock(IGradingProposalRepository.class);
        var service = new GradingProposalService(transactions, aiTask, evaluations, proposals,
                mock(GradingAccess.class));
        var evaluation = new Evaluation();
        evaluation.id = UUID.randomUUID();
        var proposal = new GradingProposal();
        proposal.status = "READY";
        proposal.source = "AUTO";
        proposal.taskId = UUID.randomUUID();
        when(evaluations.findById(evaluation.id)).thenReturn(Optional.of(evaluation));
        when(proposals.findForEvaluation(evaluation.id)).thenReturn(List.of(proposal));
        when(aiTask.loadTask(proposal.taskId)).thenReturn(Optional.of(new AiTaskView(
                proposal.taskId, AiTaskState.READY, AiSource.PERSONAL, AiProvider.GEMINI,
                "gemini-2.5-flash", ApplyOutcome.APPLIED, null, null)));

        var listed = service.listProposals(new Actor(UUID.randomUUID(), Role.TEACHER), evaluation.id).get(0);

        assertThat(listed.resolvedSource).isEqualTo(AiSource.PERSONAL);
        assertThat(listed.source).isEqualTo("AUTO");
    }

    @Test
    void listPopulatesLiveTaskStateWithoutWritingWhilePendingAndReconcilesRejectedOrFailedTasks() {
        var tx = mock(GradingProposalTransactions.class);
        var ai = mock(IAiTask.class);
        var evaluations = mock(IEvaluationRepository.class);
        var proposals = mock(IGradingProposalRepository.class);
        var access = mock(GradingAccess.class);
        var e = new Evaluation();
        e.id = UUID.randomUUID();
        e.classId = UUID.randomUUID();
        when(evaluations.findById(e.id)).thenReturn(Optional.of(e));

        var pendingRunning = new GradingProposal();
        pendingRunning.id = UUID.randomUUID();
        pendingRunning.evaluationId = e.id;
        pendingRunning.status = "PENDING";
        pendingRunning.taskId = UUID.randomUUID();

        var pendingReadyUnapplied = new GradingProposal();
        pendingReadyUnapplied.id = UUID.randomUUID();
        pendingReadyUnapplied.evaluationId = e.id;
        pendingReadyUnapplied.status = "PENDING";
        pendingReadyUnapplied.taskId = UUID.randomUUID();

        when(proposals.findForEvaluation(e.id)).thenReturn(List.of(pendingRunning, pendingReadyUnapplied));
        when(ai.loadTask(pendingRunning.taskId)).thenReturn(Optional.of(new AiTaskView(
                pendingRunning.taskId, AiTaskState.RUNNING, AiSource.PERSONAL, AiProvider.GEMINI,
                "gemini-2.5-flash", null, null, null)));
        when(ai.loadTask(pendingReadyUnapplied.taskId)).thenReturn(Optional.of(new AiTaskView(
                pendingReadyUnapplied.taskId, AiTaskState.READY, AiSource.PERSONAL, AiProvider.GEMINI,
                "gemini-2.5-flash", null, null, null)));

        var service = new GradingProposalService(tx, ai, evaluations, proposals, access);
        var actor = new Actor(UUID.randomUUID(), Role.TEACHER);
        var listed = service.listProposals(actor, e.id);

        assertThat(listed).extracting(p -> p.taskState).containsExactly("RUNNING", "READY");
        verify(tx, never()).recordDispatch(any(), any(), any());

        // When a READY task was rejected at delivery, list() reconciles it via dispatched().
        var rejectedTask = new AiTaskView(
                pendingReadyUnapplied.taskId, AiTaskState.READY, AiSource.PERSONAL, AiProvider.GEMINI,
                "gemini-2.5-flash", ApplyOutcome.REJECTED, "Tài khoản yêu cầu không còn hiệu lực", null);
        when(ai.loadTask(pendingReadyUnapplied.taskId)).thenReturn(Optional.of(rejectedTask));
        service.listProposals(actor, e.id);
        verify(tx).recordDispatch(pendingReadyUnapplied.id, rejectedTask, null);
    }
}

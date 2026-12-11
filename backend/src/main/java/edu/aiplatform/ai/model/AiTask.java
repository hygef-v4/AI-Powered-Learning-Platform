package edu.aiplatform.ai.model;

import edu.aiplatform.ai.contract.AiProvider;
import edu.aiplatform.ai.contract.AiSource;
import edu.aiplatform.ai.contract.AiTaskState;
import edu.aiplatform.ai.contract.ApplyOutcome;
import java.time.Instant;
import java.time.LocalDate;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Task AI của unit khác (domain-entities U06 mục 3). Prompt và kết quả chỉ giữ tới khi task kết thúc và đã chuyển
 * cho handler (BR-U06-24).
 */
public record AiTask(UUID id, String requestRef, String fingerprint, UUID actorId, AiSource source, UUID connectionId,
                     AiProvider provider, String model, String taskType, String targetRef, long inputVersion,
                     AiTaskState state, String inputPayload, String outputSchema, String resultPayload,
                     int maxOutputTokens, Long reservedTokens, LocalDate quotaDay, Instant dispatchedAt,
                     String providerRequestId, ApplyOutcome applyResult, boolean handlerDone, String safeError,
                     Instant createdAt, Instant finishedAt, long version, boolean batch) {

    /** Task đơn lẻ, không thuộc lô chấm hàng loạt. */
    public AiTask(UUID id, String requestRef, String fingerprint, UUID actorId, AiSource source, UUID connectionId,
                  AiProvider provider, String model, String taskType, String targetRef, long inputVersion,
                  AiTaskState state, String inputPayload, String outputSchema, String resultPayload,
                  int maxOutputTokens, Long reservedTokens, LocalDate quotaDay, Instant dispatchedAt,
                  String providerRequestId, ApplyOutcome applyResult, boolean handlerDone, String safeError,
                  Instant createdAt, Instant finishedAt, long version) {
        this(id, requestRef, fingerprint, actorId, source, connectionId, provider, model, taskType, targetRef,
                inputVersion, state, inputPayload, outputSchema, resultPayload, maxOutputTokens, reservedTokens, quotaDay,
                dispatchedAt, providerRequestId, applyResult, handlerDone, safeError, createdAt, finishedAt, version, false);
    }

    /** Chuyển trạng thái hợp lệ (BR-U06-22). */
    private static final Map<AiTaskState, Set<AiTaskState>> NEXT = Map.of(
            AiTaskState.QUEUED, EnumSet.of(AiTaskState.RUNNING, AiTaskState.CANCELLED, AiTaskState.FAILED),
            AiTaskState.RUNNING, EnumSet.of(AiTaskState.READY, AiTaskState.FAILED, AiTaskState.UNKNOWN, AiTaskState.QUEUED),
            AiTaskState.READY, EnumSet.noneOf(AiTaskState.class),
            AiTaskState.FAILED, EnumSet.noneOf(AiTaskState.class),
            AiTaskState.UNKNOWN, EnumSet.noneOf(AiTaskState.class),
            AiTaskState.CANCELLED, EnumSet.noneOf(AiTaskState.class));

    public static boolean canMove(AiTaskState from, AiTaskState to) {
        return NEXT.get(from).contains(to);
    }

    public boolean hasFinished() {
        return NEXT.get(state).isEmpty();
    }

    public boolean hasActiveStatus() {
        return state == AiTaskState.QUEUED || state == AiTaskState.RUNNING;
    }

    public AiTask moveTo(AiTaskState next, Instant now) {
        if (!canMove(state, next)) {
            throw new IllegalStateException("Task " + state + " không chuyển được sang " + next);
        }
        boolean done = NEXT.get(next).isEmpty();
        Instant nextDispatch = switch (next) {
            case RUNNING -> now;
            case QUEUED -> null;
            default -> dispatchedAt;
        };
        return new AiTask(id, requestRef, fingerprint, actorId, source, connectionId, provider, model, taskType, targetRef,
                inputVersion, next, inputPayload, outputSchema, resultPayload, maxOutputTokens, reservedTokens, quotaDay,
                nextDispatch, providerRequestId, applyResult, handlerDone, safeError,
                createdAt, done ? now : finishedAt, version, batch);
    }

    public AiTask completeWithResult(String result, String requestId) {
        return new AiTask(id, requestRef, fingerprint, actorId, source, connectionId, provider, model, taskType, targetRef,
                inputVersion, state, inputPayload, outputSchema, result, maxOutputTokens, reservedTokens, quotaDay,
                dispatchedAt, requestId, applyResult, handlerDone, safeError, createdAt, finishedAt, version, batch);
    }

    public AiTask failWithError(String error) {
        String safe = error == null ? null : error.length() > 500 ? error.substring(0, 500) : error;
        return new AiTask(id, requestRef, fingerprint, actorId, source, connectionId, provider, model, taskType, targetRef,
                inputVersion, state, inputPayload, outputSchema, resultPayload, maxOutputTokens, reservedTokens, quotaDay,
                dispatchedAt, providerRequestId, applyResult, handlerDone, safe, createdAt, finishedAt, version, batch);
    }

    /**
     * Đổi kết nối và quota cho lượt thử tiếp theo; mốc gửi có thể trống nếu lượt này phải chờ.
     */
    public AiTask retryWith(AiSource nextSource, UUID nextConnection, AiProvider nextProvider, String nextModel,
                            int nextMaxOutput, Long reserved, LocalDate day, Instant now) {
        return new AiTask(id, requestRef, fingerprint, actorId, nextSource, nextConnection, nextProvider, nextModel, taskType,
                targetRef, inputVersion, state, inputPayload, outputSchema, resultPayload, nextMaxOutput, reserved, day, now,
                providerRequestId, applyResult, handlerDone, safeError, createdAt, finishedAt, version, batch);
    }

    /** Đã chuyển cho handler: xóa prompt và kết quả, chỉ giữ thông tin task (P6). */
    public AiTask markHandled(ApplyOutcome outcome) {
        return new AiTask(id, requestRef, fingerprint, actorId, source, connectionId, provider, model, taskType, targetRef,
                inputVersion, state, null, null, null, maxOutputTokens, reservedTokens, quotaDay, dispatchedAt,
                providerRequestId, outcome, true, safeError, createdAt, finishedAt, version, batch);
    }
}

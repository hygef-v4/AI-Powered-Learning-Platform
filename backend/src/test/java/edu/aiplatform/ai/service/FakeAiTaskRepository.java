package edu.aiplatform.ai.service;

import edu.aiplatform.ai.contract.AiTaskState;
import edu.aiplatform.ai.model.AiTask;
import edu.aiplatform.ai.repository.AiTaskRepository;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;

/** Bảng {@code ai_tasks} trong bộ nhớ cho unit test; giữ đúng điều kiện {@code version} và {@code request_ref}. */
class FakeAiTaskRepository extends AiTaskRepository {

    final Map<UUID, AiTask> rows = new LinkedHashMap<>();
    final List<AiTaskState> history = new ArrayList<>();

    FakeAiTaskRepository() {
        super(null);
    }

    @Override
    public void insert(AiTask t) {
        if (rows.values().stream().anyMatch(r -> r.requestRef().equals(t.requestRef()))) {
            throw new DuplicateKeyException("request_ref");
        }
        rows.put(t.id(), copy(t, 0));
        history.add(t.state());
    }

    @Override
    public boolean updateTask(AiTask t) {
        AiTask current = rows.get(t.id());
        if (current == null || current.version() != t.version()) {
            return false;
        }
        rows.put(t.id(), copy(t, t.version() + 1));
        history.add(t.state());
        return true;
    }

    @Override
    public Optional<AiTask> findById(UUID id) {
        return Optional.ofNullable(rows.get(id));
    }

    @Override
    public Optional<AiTask> lock(UUID id) {
        return findById(id);
    }

    @Override
    public Optional<AiTask> findByRequestRef(String requestRef) {
        return rows.values().stream().filter(r -> r.requestRef().equals(requestRef)).findFirst();
    }

    @Override
    public void lockActor(UUID actorId) {
        // một luồng trong test: không cần khóa
    }

    @Override
    public int countActive(UUID actorId, boolean batch) {
        return (int) rows.values().stream().filter(r -> r.actorId().equals(actorId) && r.batch() == batch
                && r.hasActiveStatus()).count();
    }

    @Override
    public List<AiTask> listByStateBefore(AiTaskState state, Instant before) {
        return rows.values().stream().filter(r -> r.state() == state && r.createdAt().isBefore(before)).toList();
    }

    @Override
    public List<AiTask> listQueuedBefore(boolean batch, Instant before) {
        return listByStateBefore(AiTaskState.QUEUED, before).stream().filter(r -> r.batch() == batch).toList();
    }

    @Override
    public Optional<UUID> findNextBatchItem(Set<UUID> calledIds) {
        return rows.values().stream().filter(r -> r.batch() && r.state() == AiTaskState.QUEUED).map(AiTask::id)
                .filter(id -> !calledIds.contains(id)).findFirst();
    }

    @Override
    public List<AiTask> listUnhandled(Instant before) {
        return rows.values().stream()
                .filter(r -> List.of(AiTaskState.READY, AiTaskState.FAILED, AiTaskState.UNKNOWN,
                        AiTaskState.CANCELLED).contains(r.state()))
                .filter(r -> !r.handlerDone() && r.finishedAt() != null && r.finishedAt().isBefore(before))
                .sorted(java.util.Comparator.comparing(AiTask::finishedAt)).limit(200).toList();
    }

    static AiTask copy(AiTask t, long version) {
        return new AiTask(t.id(), t.requestRef(), t.fingerprint(), t.actorId(), t.source(), t.connectionId(), t.provider(),
                t.model(), t.taskType(), t.targetRef(), t.inputVersion(), t.state(), t.inputPayload(), t.outputSchema(),
                t.resultPayload(), t.maxOutputTokens(), t.reservedTokens(), t.quotaDay(), t.dispatchedAt(),
                t.providerRequestId(), t.applyResult(), t.handlerDone(), t.safeError(), t.createdAt(), t.finishedAt(),
                version, t.batch());
    }
}

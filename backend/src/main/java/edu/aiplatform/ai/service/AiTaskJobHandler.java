package edu.aiplatform.ai.service;

import edu.aiplatform.ai.config.AiProperties;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import edu.aiplatform.ai.service.IProviderGateway.FailureKind;
import edu.aiplatform.ai.service.IProviderGateway.ProviderException;
import edu.aiplatform.ai.service.IProviderGateway.Request;
import edu.aiplatform.ai.service.IProviderGateway.Response;
import edu.aiplatform.ai.service.IProviderGateway.Usage;
import edu.aiplatform.ai.contract.AiImage;
import edu.aiplatform.ai.contract.AiJsonRecovery;
import edu.aiplatform.ai.contract.AiProvider;
import edu.aiplatform.ai.contract.AiSource;
import edu.aiplatform.ai.contract.AiTaskState;
import edu.aiplatform.ai.contract.AiTokenEstimate;
import edu.aiplatform.ai.model.AiConnection;
import edu.aiplatform.ai.model.AiConnection.Status;
import edu.aiplatform.ai.model.AiSourcePreference;
import edu.aiplatform.ai.repository.AiConnectionRepository;
import edu.aiplatform.ai.repository.AiSourcePreferenceRepository;
import edu.aiplatform.ai.model.AiTask;
import edu.aiplatform.ai.repository.AiTaskRepository;
import edu.aiplatform.ai.model.AiUsageRecord.Source;
import edu.aiplatform.jobs.contract.IJob;
import edu.aiplatform.jobs.contract.IJobHandler;
import edu.aiplatform.jobs.contract.IPendingSweeper;
import edu.aiplatform.jobs.contract.IScheduledScanner;
import edu.aiplatform.jobs.contract.JobMessage;
import edu.aiplatform.jobs.contract.JobQueue;
import edu.aiplatform.jobs.contract.JobTypes;
import edu.aiplatform.jobs.contract.PendingJob;
import edu.aiplatform.jobs.contract.RetryableJobException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.Stream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Chạy task AI trong worker (F12, F13). Ghi mốc gửi và commit {@code RUNNING} trước khi gọi provider; message đến lại
 * thấy mốc gửi mà chưa có kết quả thì {@code UNKNOWN}, không gọi lần hai (BR-U06-22, P2). Kết quả kiểm JSON schema
 * (BR-U06-23); quota quyết toán theo token thật, giải phóng khi provider từ chối, tính phần giữ chỗ khi không rõ
 * (BR-U06-14). Kết quả chuyển cho handler qua {@link AiTaskDelivery} (P3).
 */
@Component
public class AiTaskJobHandler implements IJobHandler, IPendingSweeper, IScheduledScanner {

    private static final Logger log = LoggerFactory.getLogger(AiTaskJobHandler.class);
    static final Duration QUEUE_TIMEOUT = Duration.ofMinutes(30);
    /** Mục của lô chờ tới lượt nên được lâu hơn: 200 mục, 2 mục mỗi lượt, mỗi mục vài phút. */
    static final Duration BATCH_QUEUE_TIMEOUT = Duration.ofHours(12);
    static final Duration STALE_PENDING = Duration.ofMinutes(5);
    static final int MAX_RESULT_CHARS = 1_000_000;
    /** Số lần gọi lại cùng khóa khi kết quả sai schema, trước khi chuyển khóa kế tiếp. */
    static final int MAX_INVALID_RETRIES_SAME_CONNECTION = 1;
    static final int SHARED_CONCURRENCY = 2;
    /** Mục của lô chiếm tối đa 2 trong 4 luồng AI của worker; phần còn lại để yêu cầu đơn lẻ không phải chờ hết lô. */
    static final int BATCH_LANES = 2;
    private static final String SHARED_PROVIDER_BUSY = "API chung của nhà cung cấp đang đủ lời gọi đồng thời";
    static final String MISSING_IMAGES = "Ảnh gửi AI không còn";

    private final AiTaskRepository tasks;
    private final AiConnectionRepository connections;
    private final IProviderGateway gateway;
    private final KeyCipher cipher;
    private final JsonSchemaChecker schemas;
    private final QuotaReservationService quotaReservationService;
    private final AiUsageService aiUsageService;
    private final AiTaskDelivery delivery;
    private final AiProperties properties;
    private final ProviderCatalog catalog;
    private final ObjectMapper json;
    private final TransactionTemplate transactions;
    private final Clock clock;
    /** API chung: tối đa 2 lời gọi đồng thời mỗi provider trong một worker (NFR-U06-03). */
    private final Map<AiProvider, Semaphore> sharedSlots = new EnumMap<>(AiProvider.class);
    private final Semaphore batchLanes = new Semaphore(BATCH_LANES);
    /** Mục lô đã gọi, đang chạy hoặc chờ thử lại: vẫn có thể là QUEUED nên phải nhớ để không gọi trùng. Khóa bằng chính nó. */
    private final Set<UUID> calledBatchItems = new HashSet<>();
    private final IJob jobs;
    private AiImageSourceRegistry imageSources = AiImageSourceRegistry.createRegistry(List.of());
    private AiSourcePreferenceRepository sourcePreferences;

    public AiTaskJobHandler(AiTaskRepository tasks, AiConnectionRepository connections, IProviderGateway gateway,
                            KeyCipher cipher, JsonSchemaChecker schemas, QuotaReservationService quotaReservationService,
                            AiUsageService aiUsageService, AiTaskDelivery delivery, AiProperties properties, ObjectMapper json,
                            PlatformTransactionManager transactionManager, Clock clock, IJob jobs) {
        this.tasks = tasks;
        this.connections = connections;
        this.gateway = gateway;
        this.cipher = cipher;
        this.schemas = schemas;
        this.quotaReservationService = quotaReservationService;
        this.aiUsageService = aiUsageService;
        this.delivery = delivery;
        this.properties = properties;
        this.catalog = new ProviderCatalog(properties);
        this.json = json;
        this.transactions = new TransactionTemplate(transactionManager);
        this.clock = clock;
        this.jobs = jobs;
        for (AiProvider provider : AiProvider.values()) {
            sharedSlots.put(provider, new Semaphore(SHARED_CONCURRENCY, true));
        }
    }

    @Autowired(required = false)
    void setImageSources(AiImageSourceRegistry imageSources) {
        this.imageSources = imageSources;
    }

    @Autowired(required = false)
    void setSourcePreferences(AiSourcePreferenceRepository sourcePreferences) {
        this.sourcePreferences = sourcePreferences;
    }

    // ---- IJobHandler ----------------------------------------------------------------------------------------

    @Override
    public String jobType() {
        return JobTypes.AI_TASK;
    }

    @Override
    public JobQueue queue() {
        return JobQueue.AI;
    }

    @Override
    public Duration timeout() {
        return callWindow();
    }

    @Override
    public Duration timeout(JobMessage message) {
        UUID taskId = UUID.fromString(String.valueOf(message.payload().get("taskId")));
        try {
            AiTask task = tasks.findById(taskId).orElse(null);
            if (task == null) return callWindow();
            long candidates = connections.listPersonal(task.actorId()).size();
            if (task.source() == AiSource.SHARED) candidates += connections.listInstitutional().size();
            return callWindow().plus(resolveSlotWait()).multipliedBy(Math.max(1, candidates + 1));
        } catch (DataAccessException e) {
            throw new RetryableJobException("Không đọc được ngân sách thời gian task AI", e);
        }
    }

    /** Budget for one connection, including transient retries and backoff. */
    private Duration callWindow() {
        Duration window = properties.requestTimeout().multipliedBy(transientWaits.length + 1L).plusSeconds(30);
        for (Duration wait : transientWaits) window = window.plus(wait);
        return window;
    }

    /** Chờ một lời gọi API chung khác xong: tối đa một cửa sổ gọi. */
    private Duration resolveSlotWait() {
        return slotWait == null ? callWindow() : slotWait;
    }

    @Override
    public void handle(JobMessage message) {
        UUID taskId = UUID.fromString(String.valueOf(message.payload().get("taskId")));
        if (!isBatchItem(taskId)) {
            runTask(taskId);
            return;
        }
        // Đủ mục lô đang chạy thì bỏ message này: task vẫn QUEUED, mục đang chạy xong sẽ gọi mục kế tiếp.
        if (!enterBatchLane(taskId)) {
            return;
        }
        try {
            runTask(taskId);
        } finally {
            // Trả chỗ trước khi tìm mục kế tiếp để mục vừa bị bỏ message ở trên không bị sót.
            batchLanes.release();
            enqueueNextBatchItem(taskId);
        }
    }

    private boolean enterBatchLane(UUID taskId) {
        synchronized (calledBatchItems) {
            if (batchLanes.tryAcquire()) {
                calledBatchItems.add(taskId);
                return true;
            }
            calledBatchItems.remove(taskId);
            return false;
        }
    }

    private boolean isBatchItem(UUID taskId) {
        try {
            return tasks.findById(taskId).map(AiTask::batch).orElse(false);
        } catch (DataAccessException e) {
            throw new RetryableJobException("Không đọc được task AI", e);
        }
    }

    /** Gọi mục lô kế tiếp. Mục vừa xử lý còn QUEUED là lỗi tạm, U03 gửi lại sau; lỗi ở đây thì sweeper gọi lại. */
    private void enqueueNextBatchItem(UUID taskId) {
        try {
            synchronized (calledBatchItems) {
                if (tasks.findById(taskId).filter(t -> t.state() == AiTaskState.QUEUED).isPresent()) {
                    return;
                }
                calledBatchItems.remove(taskId);
                tasks.findNextBatchItem(calledBatchItems).ifPresent(next -> {
                    jobs.enqueue(JobTypes.AI_TASK, Map.of("taskId", next.toString()), next.toString());
                    calledBatchItems.add(next);
                });
            }
        } catch (RuntimeException e) {
            log.warn("Could not enqueue next AI batch item after taskId={} errorClass={}", taskId,
                    e.getClass().getSimpleName());
        }
    }

    private void runTask(UUID taskId) {
        ProviderPermit permit = new ProviderPermit();
        try {
            Dispatch dispatch = startOrRetry(taskId, permit);
            // Khóa lỗi thì finish trả lượt gọi bằng khóa kế tiếp (hệ thống rồi cá nhân; Claude, GPT, Gemini; mô hình tốt
            // trước), gọi tiếp ngay tới khi có kết quả hoặc hết khóa.
            int invalidRetries = 0;
            while (dispatch != null) {
                if (dispatch.task().state() == AiTaskState.QUEUED) {
                    // Chờ ngoài transaction, không tính là một lần lỗi; xong thì đọc lại task vì có thể đã bị hủy.
                    if (!permit.awaitSlot(dispatch.connection(), resolveSlotWait())) {
                        throw new RetryableJobException(SHARED_PROVIDER_BUSY);
                    }
                    dispatch = startOrRetry(taskId, permit);
                    continue;
                }
                if (Thread.currentThread().isInterrupted()) {
                    throw new RetryableJobException("AI task interrupted before provider call");
                }
                long callStartNanos = System.nanoTime();
                Outcome outcome = callProvider(dispatch);
                // Quá tải hoặc vượt tần suất (429, 503, 529) thường chỉ thoáng qua: đợi rồi gọi lại cùng khóa vài lần
                // trước khi chuyển khóa (lỗi 2026-11-05: Gemini 503 dù kiểm tra khóa đạt).
                for (int retry = 0; retry < transientWaits.length && isTransientFailure(outcome); retry++) {
                    pause(transientWaits[retry]);
                    outcome = callProvider(dispatch);
                }
                permit.releaseSlot();
                long callDurationMs = Duration.ofNanos(System.nanoTime() - callStartNanos).toMillis();
                Dispatch current = dispatch;
                Outcome result = outcome;
                boolean retrySame = invalidRetries < MAX_INVALID_RETRIES_SAME_CONNECTION;
                AtomicBoolean rejected = new AtomicBoolean();
                dispatch = transactions.execute(status -> finish(taskId, result, permit, retrySame, rejected));
                if (rejected.get() && dispatch != null) {
                    invalidRetries++;
                }
                // Lượt cuối lệch schema không còn lượt gọi tiếp (dispatch null) nhưng vẫn là INVALID_OUTPUT, không phải READY.
                String outcomeKind = result.error() == null ? (rejected.get() ? "INVALID_OUTPUT" : "READY")
                        : result.error().readKind().name() + "/" + result.error().readStatus();
                log.info("AI task provider finished taskId={} requestRef={} taskType={} targetRef={} provider={} outcome={} "
                                + "durationMs={} fallback={}", current.task().id(), current.task().requestRef(),
                        current.task().taskType(), current.task().targetRef(), current.connection().provider(), outcomeKind,
                        callDurationMs, dispatch != null);
            }
        } finally {
            permit.releaseSlot();
        }
        deliverOrRetry(taskId);
    }

    private Dispatch startOrRetry(UUID taskId, ProviderPermit permit) {
        try {
            return transactions.execute(status -> start(taskId, permit));
        } catch (DataAccessException e) {
            // Lỗi trước mốc gửi (database tạm lỗi): cho U03 thử lại (P2).
            throw new RetryableJobException("Không bắt đầu được task AI", e);
        }
    }

    private final class ProviderPermit {
        private Semaphore slot;

        boolean tryAcquireSlot(AiConnection connection) {
            Semaphore wanted = findSlot(connection);
            if (slot == wanted) {
                return true;
            }
            releaseSlot();
            if (wanted != null && !wanted.tryAcquire()) {
                return false;
            }
            slot = wanted;
            return true;
        }

        boolean awaitSlot(AiConnection connection, Duration wait) {
            Semaphore wanted = findSlot(connection);
            try {
                if (wanted != null && !wanted.tryAcquire(wait.toMillis(), TimeUnit.MILLISECONDS)) {
                    return false;
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new RetryableJobException("AI slot wait interrupted", e);
            }
            slot = wanted;
            return true;
        }

        /** Chỉ API chung bị giới hạn; API cá nhân không cần chỗ. */
        private Semaphore findSlot(AiConnection connection) {
            return connection.scope() == AiConnection.Scope.INSTITUTIONAL ? sharedSlots.get(connection.provider()) : null;
        }

        void releaseSlot() {
            if (slot != null) {
                slot.release();
                slot = null;
            }
        }
    }

    @Override
    public void onFailed(JobMessage message, String error) {
        UUID taskId = UUID.fromString(String.valueOf(message.payload().get("taskId")));
        transactions.executeWithoutResult(status -> tasks.lock(taskId).filter(t -> t.state() == AiTaskState.QUEUED)
                .ifPresent(t -> fail(t, "Không chạy được yêu cầu AI, hãy thử lại", false)));
        try {
            delivery.deliver(taskId);
        } finally {
            if (isBatchItem(taskId)) {
                enqueueNextBatchItem(taskId);
            }
        }
    }

    /** Khóa task; trả lượt gọi hoặc lượt chờ suất, rỗng khi không cần gọi. */
    private Dispatch start(UUID taskId, ProviderPermit permit) {
        AiTask task = tasks.lock(taskId).orElse(null);
        if (task == null || task.hasFinished()) {
            return null;
        }
        Instant now = clock.instant();
        if (task.state() == AiTaskState.RUNNING) {
            // Message đến lại sau mốc gửi: không gọi provider lần hai (BR-U06-22). Lần gọi trước có thể vẫn đang chạy
            // (bản trùng do sweeper hoặc retry): chỉ coi là không rõ khi đã quá hạn gọi, không thì để lần gọi đó xong.
            if (task.dispatchedAt() != null && !task.dispatchedAt().plus(callWindow()).isBefore(now)) {
                return null;
            }
            markUnknown(task, "[AI_PROVIDER_RESULT_UNKNOWN] Không rõ kết quả của lần gọi trước");
            return null;
        }
        AiConnection connection = task.connectionId() == null ? null
                : connections.findById(task.connectionId()).orElse(null);
        if (connection == null || connection.status() != Status.ACTIVE) {
            // Khóa đã tắt hoặc thu hồi sau khi gửi: dùng khóa kế tiếp nếu còn.
            if (task.reservedTokens() != null) {
                quotaReservationService.release(task.actorId(), task.quotaDay(), task.reservedTokens());
            }
            AiTask released = task.retryWith(task.source(), task.connectionId(), task.provider(), task.model(),
                    task.maxOutputTokens(), null, null, null);
            Dispatch next = chooseNextDispatch(released, permit, false);
            if (next == null) {
                saveTask(released.moveTo(AiTaskState.FAILED, now)
                        .failWithError("Kết nối AI đã bị tắt hoặc thu hồi"));
            }
            return next;
        }
        List<AiImage> images = loadImages(readPrompt(task.inputPayload()));
        if (images == null) {
            // Ảnh đã bị dọn (bản nháp bị bỏ hoặc quá hạn): không gọi provider, hoàn chỗ quota (BR-U06-55).
            fail(task, MISSING_IMAGES, false);
            return null;
        }
        if (!permit.tryAcquireSlot(connection)) {
            return new Dispatch(task, connection, null);
        }
        AiTask running = task.moveTo(AiTaskState.RUNNING, now);
        saveTask(running);
        return dispatch(running, connection, images);
    }

    private Dispatch dispatch(AiTask task, AiConnection connection, List<AiImage> images) {
        String key = cipher.decryptConnectionKey(connection);
        JsonNode prompt = readPrompt(task.inputPayload());
        // task.maxOutputTokens là phần cho câu trả lời; phần chừa cho suy nghĩ tính lại theo model của kết nối đang dùng.
        return new Dispatch(task, connection, new Request(task.model(), key, readText(prompt, "system"), readText(prompt, "user"),
                task.outputSchema(), catalog.resolveOutputCap(connection.provider(), task.model(), task.maxOutputTokens()),
                properties.requestTimeout(), images, catalog.readReasoningEffort(connection.provider(), task.model()),
                catalog.readReasoningReserveTokens(connection.provider(), task.model())));
    }

    /** Nạp bytes ảnh theo tham chiếu trong prompt; thiếu ảnh nào thì trả {@code null} (BR-U06-55). */
    private List<AiImage> loadImages(JsonNode prompt) {
        List<AiImage> images = new ArrayList<>();
        for (JsonNode ref : prompt.path("images")) {
            Optional<AiImage> image = imageSources.findSource(ref.path("source").asText(""))
                    .flatMap(source -> source.load(ref.path("ref").asText("")));
            if (image.isEmpty() || image.get().bytes() == null || image.get().bytes().length == 0) {
                return null;
            }
            images.add(new AiImage(ref.path("mediaType").asText(image.get().mediaType()), image.get().bytes()));
        }
        return images;
    }

    /** Nguồn mặc định của người gửi, chỉ khi task đang chạy đúng nguồn đó (Tự động thì không có). */
    private Optional<AiSourcePreference> findPinnedSource(AiTask task) {
        if (sourcePreferences == null) {
            return Optional.empty();
        }
        return sourcePreferences.findPreference(task.actorId())
                .filter(p -> p.source() == task.source())
                .filter(p -> p.source() == AiSource.SHARED || p.provider() == task.provider());
    }

    private static boolean isPinnedConnection(AiSourcePreference pinned, AiConnection connection) {
        if (pinned.source() == AiSource.SHARED) {
            return connection.scope() == AiConnection.Scope.INSTITUTIONAL;
        }
        return connection.scope() == AiConnection.Scope.PERSONAL && connection.provider() == pinned.provider();
    }

    /**
     * Khóa kế tiếp sau khóa của task (đã quyết toán quota lần trước): API chung theo thứ tự rồi API cá nhân của người
     * gửi; khóa chung mà hết hạn mức thì bỏ qua. Nếu hết suất gọi, lưu khóa mới ở trạng thái chờ.
     */
    private Dispatch chooseNextDispatch(AiTask task, ProviderPermit permit, boolean includeCurrent) {
        if (Thread.currentThread().isInterrupted()) return null;
        List<AiConnection> order = new ArrayList<>();
        if (task.source() == AiSource.SHARED) {
            order.addAll(ConnectionOrder.filterActive(connections.listInstitutional(), catalog));
        }
        order.addAll(ConnectionOrder.filterActive(connections.listPersonal(task.actorId()), catalog));
        // Người gửi đã chọn nguồn mặc định (FB-U06-01): chỉ thử các khóa của đúng nguồn đó, không đổi sang nguồn khác.
        findPinnedSource(task).ifPresent(pinned -> order.removeIf(c -> !isPinnedConnection(pinned, c)));
        int at = -1;
        for (int i = 0; i < order.size(); i++) {
            if (order.get(i).id().equals(task.connectionId())) {
                at = i;
            }
        }
        if (at < 0 && task.source() == AiSource.PERSONAL) {
            // Khóa cá nhân đang dùng đã tắt: thử các khóa cá nhân xếp sau nó theo nhà cung cấp.
            int rank = ConnectionOrder.rankProvider(task.provider());
            order.removeIf(c -> ConnectionOrder.rankProvider(c.provider()) <= rank);
        }
        JsonNode prompt = readPrompt(task.inputPayload());
        int imageCount = prompt.path("images").size();
        int promptChars = readText(prompt, "system").length() + readText(prompt, "user").length()
                + imageCount * AiTokenEstimate.IMAGE_PROMPT_CHARS;
        List<AiImage> images = imageCount == 0 ? List.of() : loadImages(prompt);
        if (images == null) {
            return null;
        }
        int from = includeCurrent && at >= 0 ? at : at + 1;
        for (AiConnection candidate : order.subList(from, order.size())) {
            if (candidate.id().equals(task.connectionId()) && !(includeCurrent && at >= 0)) {
                continue;
            }
            // Prompt có ảnh: bỏ qua model không đọc được ảnh (BR-U06-58).
            if (imageCount > 0 && !catalog.supportsImages(candidate.provider(), candidate.model())) {
                continue;
            }
            int max = Math.min(task.maxOutputTokens(), catalog.readMaxOutputTokens(candidate.provider()));
            Long reserved = null;
            LocalDate day = null;
            AiSource source = candidate.scope() == AiConnection.Scope.INSTITUTIONAL ? AiSource.SHARED : AiSource.PERSONAL;
            if (source == AiSource.SHARED) {
                try {
                    QuotaReservationService.Reservation reservation = quotaReservationService.reserve(task.actorId(),
                            QuotaReservationService.estimate(promptChars,
                                    catalog.resolveOutputCap(candidate.provider(), candidate.model(), max)));
                    reserved = reservation.tokens();
                    day = reservation.day();
                } catch (QuotaUnavailableException e) {
                    continue;
                }
            }
            Instant now = clock.instant();
            boolean canDispatch = permit.tryAcquireSlot(candidate);
            AiTask selected = task.retryWith(source, candidate.id(), candidate.provider(), candidate.model(), max,
                    reserved, day, canDispatch ? now : null);
            AiTaskState next = canDispatch ? AiTaskState.RUNNING : AiTaskState.QUEUED;
            if (selected.state() != next) {
                selected = selected.moveTo(next, now);
            }
            saveTask(selected);
            return canDispatch ? dispatch(tasks.findById(selected.id()).orElse(selected), candidate, images)
                    : new Dispatch(selected, candidate, null);
        }
        return null;
    }

    /** Thời gian đợi trước mỗi lần gọi lại khi nhà cung cấp quá tải; test đặt rỗng để không đợi. */
    Duration[] transientWaits = {Duration.ofSeconds(2), Duration.ofSeconds(5)};
    /** Thời gian chờ chỗ của API chung; null là một cửa sổ gọi, test đặt ngắn. */
    Duration slotWait;

    private static boolean isTransientFailure(Outcome outcome) {
        ProviderException e = outcome.error();
        return e != null && e.readKind() == FailureKind.REJECTED
                && (e.readStatus() == 429 || e.readStatus() == 503 || e.readStatus() == 529);
    }

    private static void pause(Duration wait) {
        try {
            Thread.sleep(wait.toMillis());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new RetryableJobException("AI retry interrupted", e);
        }
    }

    private Outcome callProvider(Dispatch dispatch) {
        try {
            Response response = gateway.call(dispatch.connection().provider(), dispatch.request());
            return new Outcome(response, null);
        } catch (ProviderException e) {
            return new Outcome(null, e);
        } catch (RuntimeException e) {
            return new Outcome(null, new ProviderException(FailureKind.UNKNOWN, 0, "Lỗi khi gọi nhà cung cấp AI",
                    null, "AI_PROVIDER_ERROR"));
        }
    }

    /**
     * @param retrySame kết quả sai schema thì được gọi lại đúng khóa này một lần trước khi chuyển khóa kế tiếp
     *                  (yêu cầu 2026-12-09: không để một lần mô hình trả sai cấu trúc làm hỏng cả yêu cầu)
     */
    private Dispatch finish(UUID taskId, Outcome outcome, ProviderPermit permit, boolean retrySame,
            AtomicBoolean rejected) {
        AiTask task = tasks.lock(taskId).orElse(null);
        if (task == null || task.state() != AiTaskState.RUNNING) {
            return null;
        }
        if (outcome.error() == null) {
            Response response = outcome.response();
            // Mô hình có lúc bọc JSON trong ```json, chữ dẫn hoặc một chuỗi ở gốc: khôi phục trước khi kiểm schema.
            String output = response.output().length() > MAX_RESULT_CHARS ? response.output()
                    : AiJsonRecovery.recoverOutputText(json, response.output(), task.outputSchema());
            Optional<String> invalid = output.length() > MAX_RESULT_CHARS ? Optional.of("quá dài")
                    : schemas.validateValue(task.outputSchema(), output);
            if (invalid.isPresent() && output.length() <= MAX_RESULT_CHARS) {
                String conformed = conform(output, task.outputSchema());
                if (conformed != null && schemas.validateValue(task.outputSchema(), conformed).isEmpty()) {
                    output = conformed;
                    invalid = Optional.empty();
                }
            }
            settle(task, response.usage(), invalid.isEmpty() ? "READY" : "INVALID_OUTPUT");
            if (invalid.isPresent()) {
                rejected.set(true);
                // Chỉ ghi vị trí lệch schema để chẩn đoán, không ghi nội dung kết quả.
                log.warn("AI task output rejected taskId={} taskType={} reason={}", task.id(), task.taskType(),
                        invalid.get().length() > 300 ? invalid.get().substring(0, 300) : invalid.get());
                AiTask settled = task.retryWith(task.source(), task.connectionId(), task.provider(), task.model(),
                        task.maxOutputTokens(), null, null, task.dispatchedAt());
                Dispatch next = chooseNextDispatch(settled, permit, retrySame);
                if (next != null) {
                    return next;
                }
                saveTask(settled.moveTo(AiTaskState.FAILED, clock.instant()).completeWithResult(null, response.requestId())
                        .failWithError("[AI_OUTPUT_INVALID] Kết quả AI không đúng định dạng yêu cầu"));
            } else {
                saveTask(task.completeWithResult(output, response.requestId()).moveTo(AiTaskState.READY, clock.instant()));
            }
            return null;
        }
        ProviderException e = outcome.error();
        // Quyết toán lần gọi lỗi như trước, rồi thử khóa kế tiếp; hết khóa mới kết thúc task.
        switch (e.readKind()) {
            case REJECTED -> {
                if (task.reservedTokens() != null) {
                    quotaReservationService.release(task.actorId(), task.quotaDay(), task.reservedTokens());
                }
                aiUsageService.recordProvider(task.actorId(), resolveSource(task), task.id(), task.provider(), task.model(), task.taskType(),
                        "REJECTED", null, null);
            }
            case CHARGED -> settle(task, e.readUsage(), "FAILED");
            case UNKNOWN -> {
                if (task.reservedTokens() != null) {
                    quotaReservationService.chargeReserved(task.actorId(), task.quotaDay(), task.reservedTokens());
                }
                aiUsageService.recordProvider(task.actorId(), resolveSource(task), task.id(), task.provider(), task.model(), task.taskType(),
                        "UNKNOWN", null, task.reservedTokens());
            }
        }
        AiTask settled = task.retryWith(task.source(), task.connectionId(), task.provider(), task.model(),
                task.maxOutputTokens(), null, null, task.dispatchedAt());
        Dispatch next = chooseNextDispatch(settled, permit, false);
        if (next != null) {
            return next;
        }
        AiTaskState end = e.readKind() == FailureKind.UNKNOWN ? AiTaskState.UNKNOWN : AiTaskState.FAILED;
        saveTask(settled.moveTo(end, clock.instant()).failWithError(e.readSafeError()));
        return null;
    }

    /** Kết quả đã sửa lệch nhỏ theo schema ({@link AiJsonRecovery#conformToSchema}); null nếu không đọc được. */
    private String conform(String output, String schema) {
        try {
            JsonNode value = json.readTree(output);
            JsonNode fixed = AiJsonRecovery.conformToSchema(value, json.readTree(schema));
            return fixed == null || fixed.equals(value) ? null : json.writeValueAsString(fixed);
        } catch (JsonProcessingException e) {
            return null;
        }
    }

    /** Thất bại không tính token: giải phóng giữ chỗ (BR-U06-14). */
    private void fail(AiTask task, String error, boolean recordUsage) {
        if (task.reservedTokens() != null) {
            quotaReservationService.release(task.actorId(), task.quotaDay(), task.reservedTokens());
        }
        if (recordUsage) {
            aiUsageService.recordProvider(task.actorId(), resolveSource(task), task.id(), task.provider(), task.model(), task.taskType(),
                    "REJECTED", null, null);
        }
        saveTask(task.moveTo(AiTaskState.FAILED, clock.instant()).failWithError(error));
    }

    /** Không rõ kết quả: tính phần giữ chỗ là đã dùng với nhãn {@code ESTIMATED} (BR-U06-14). */
    private void markUnknown(AiTask task, String error) {
        if (task.reservedTokens() != null) {
            quotaReservationService.chargeReserved(task.actorId(), task.quotaDay(), task.reservedTokens());
        }
        aiUsageService.recordProvider(task.actorId(), resolveSource(task), task.id(), task.provider(), task.model(), task.taskType(),
                "UNKNOWN", null, task.reservedTokens());
        saveTask(task.moveTo(AiTaskState.UNKNOWN, clock.instant()).failWithError(error));
    }

    private void settle(AiTask task, Usage measured, String outcome) {
        Long actual = measured == null || (measured.inputTokens() == null && measured.outputTokens() == null) ? null
                : (measured.inputTokens() == null ? 0 : measured.inputTokens())
                        + (measured.outputTokens() == null ? 0 : measured.outputTokens());
        if (task.reservedTokens() != null) {
            if (actual == null) {
                quotaReservationService.chargeReserved(task.actorId(), task.quotaDay(), task.reservedTokens());
            } else {
                quotaReservationService.settle(task.actorId(), task.quotaDay(), task.reservedTokens(), actual);
            }
        }
        aiUsageService.recordProvider(task.actorId(), resolveSource(task), task.id(), task.provider(), task.model(), task.taskType(),
                outcome, measured, actual == null ? task.reservedTokens() : null);
    }

    private void deliverOrRetry(UUID taskId) {
        long startNanos = System.nanoTime();
        try {
            delivery.deliver(taskId);
        } catch (RuntimeException e) {
            long durationMs = Duration.ofNanos(System.nanoTime() - startNanos).toMillis();
            String causeClass = e.getCause() != null ? e.getCause().getClass().getSimpleName() : "none";
            log.warn("AI task delivery failed taskId={} durationMs={} errorClass={} causeClass={}",
                    taskId, durationMs, e.getClass().getSimpleName(), causeClass);
            // Handler lỗi: lượt sau chỉ gọi lại handler (P3).
            throw new RetryableJobException("Handler kết quả AI lỗi", e);
        }
    }

    // ---- IPendingSweeper -------------------------------------------------------------------------------------

    @Override
    public List<PendingJob> findStalePending(Instant olderThan) {
        // Mục của lô tự gọi nhau; chỉ gửi lại vài mục đầu để nối lại khi chuỗi gọi đứt (worker tắt, mất message).
        // Đủ mục đang chạy thì không gửi: message sẽ bị bỏ mà mục đó phải chờ 20 phút mới được gửi lại lần nữa.
        Stream<AiTask> batchItems = batchLanes.availablePermits() == 0 ? Stream.empty()
                : tasks.listQueuedBefore(true, olderThan).stream().limit(BATCH_LANES);
        return Stream.concat(tasks.listQueuedBefore(false, olderThan).stream(), batchItems)
                .map(t -> new PendingJob(t.id().toString(), Map.of("taskId", t.id().toString())))
                .toList();
    }

    // ---- IScheduledScanner -----------------------------------------------------------------------------------

    @Override
    public String name() {
        return "ai-task-timeout";
    }

    /** Chờ quá 30 phút (mục của lô: 12 giờ) thì hủy; chạy quá hạn gọi thì {@code UNKNOWN}; task kết thúc mà handler chưa nhận thì giao lại. */
    @Override
    public void scan(Instant now) {
        cancelExpired(tasks.listQueuedBefore(false, now.minus(QUEUE_TIMEOUT)), "Chờ quá 30 phút, đã hủy");
        cancelExpired(tasks.listQueuedBefore(true, now.minus(BATCH_QUEUE_TIMEOUT)), "Chờ quá 12 giờ, đã hủy");
        Instant runningDeadline = now.minus(callWindow()).minus(Duration.ofMinutes(1));
        for (AiTask running : tasks.listByStateBefore(AiTaskState.RUNNING, runningDeadline)) {
            transactions.executeWithoutResult(status -> tasks.lock(running.id())
                    .filter(t -> t.state() == AiTaskState.RUNNING && t.dispatchedAt() != null
                            && t.dispatchedAt().isBefore(runningDeadline))
                    .ifPresent(t -> markUnknown(t, "[AI_PROVIDER_TIMEOUT] Nhà cung cấp AI không trả lời kịp")));
            deliverQuietly(running.id());
        }
        for (AiTask finished : tasks.listUnhandled(now.minus(Duration.ofMinutes(1)))) {
            deliverQuietly(finished.id());
        }
    }

    private void cancelExpired(List<AiTask> expired, String reason) {
        for (AiTask queued : expired) {
            transactions.executeWithoutResult(status -> tasks.lock(queued.id())
                    .filter(t -> t.state() == AiTaskState.QUEUED).ifPresent(t -> {
                        if (t.reservedTokens() != null) {
                            quotaReservationService.release(t.actorId(), t.quotaDay(), t.reservedTokens());
                        }
                        saveTask(t.moveTo(AiTaskState.CANCELLED, clock.instant()).failWithError(reason));
                    }));
            deliverQuietly(queued.id());
        }
    }

    /** Handler lỗi thì thử lại ở lượt quét sau, không chặn các task khác. */
    private void deliverQuietly(UUID taskId) {
        long startNanos = System.nanoTime();
        try {
            log.info("AI task scanner recovery started taskId={}", taskId);
            delivery.deliver(taskId);
        } catch (RuntimeException e) {
            long durationMs = Duration.ofNanos(System.nanoTime() - startNanos).toMillis();
            String causeClass = e.getCause() != null ? e.getCause().getClass().getSimpleName() : "none";
            log.warn("AI task scanner recovery failed taskId={} durationMs={} errorClass={} causeClass={}",
                    taskId, durationMs, e.getClass().getSimpleName(), causeClass);
        }
    }

    // ---- tiện ích ---------------------------------------------------------------------------------------------

    private void saveTask(AiTask task) {
        if (!tasks.updateTask(task)) {
            throw new IllegalStateException("Task " + task.id() + " vừa bị thay đổi");
        }
    }

    private static Source resolveSource(AiTask task) {
        return task.source() == AiSource.SHARED ? Source.SHARED : Source.PERSONAL;
    }

    private JsonNode readPrompt(String payload) {
        try {
            return json.readTree(payload == null ? "{}" : payload);
        } catch (JsonProcessingException e) {
            return json.createObjectNode();
        }
    }

    private static String readText(JsonNode node, String field) {
        JsonNode value = node.path(field);
        return value.isTextual() ? value.asText() : null;
    }

    private record Dispatch(AiTask task, AiConnection connection, Request request) {
    }

    private record Outcome(Response response, ProviderException error) {
    }
}

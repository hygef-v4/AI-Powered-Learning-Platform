package edu.aiplatform.ai.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import edu.aiplatform.ai.contract.AiImageRef;
import edu.aiplatform.ai.contract.AiPrompt;
import edu.aiplatform.ai.contract.AiProvider;
import edu.aiplatform.ai.contract.AiSource;
import edu.aiplatform.ai.contract.AiSourceChoice;
import edu.aiplatform.ai.contract.AiTaskRequest;
import edu.aiplatform.ai.contract.AiTaskState;
import edu.aiplatform.ai.contract.AiTaskView;
import edu.aiplatform.ai.contract.AiTokenEstimate;
import edu.aiplatform.ai.contract.AiUsageSummary;
import edu.aiplatform.ai.contract.IAiTask;
import edu.aiplatform.ai.contract.IPromptGuardrail;
import edu.aiplatform.ai.contract.UserPromptInput;
import edu.aiplatform.ai.model.AiConnection;
import edu.aiplatform.ai.model.AiConnection.Status;
import edu.aiplatform.ai.model.AiSourcePreference;
import edu.aiplatform.ai.repository.AiConnectionRepository;
import edu.aiplatform.ai.repository.AiSourcePreferenceRepository;
import edu.aiplatform.ai.model.AiTask;
import edu.aiplatform.ai.repository.AiTaskRepository;
import edu.aiplatform.ai.repository.AiUsageRepository;
import edu.aiplatform.identity.contract.Actions;
import edu.aiplatform.identity.contract.Actor;
import edu.aiplatform.jobs.contract.IJob;
import edu.aiplatform.jobs.contract.JobTypes;
import edu.aiplatform.shared.error.ApiException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Cài {@link IAiTask} (F11): nguồn do người dùng chọn, không tự đổi nguồn (BR-U06-10); {@code SHARED} chỉ giảng viên
 * (BR-U06-11); tối đa 3 task đơn lẻ đang chờ hoặc chạy, mục của lô đếm riêng (BR-U06-17); {@code requestRef} chống gửi trùng (BR-U06-21); giữ chỗ
 * quota rồi gửi job {@code AI_TASK} sau commit.
 */
@Service
public class AiTaskService implements IAiTask {

    public static final int MAX_ACTIVE = 3;
    /** Lô chấm tối đa 200 mục (GradingCommands): mục của lô xếp hàng tới mức này thay vì bị chặn ở 3. */
    public static final int MAX_ACTIVE_BATCH = 200;
    static final int MAX_REQUEST_REF = 200;
    static final int MAX_PROMPT_CHARS = 400_000;
    /**
     * Loại task nhận chữ tự do của người dùng: bắt buộc kèm {@link UserPromptInput} để guardrail kiểm lại tập trung,
     * không unit nào gửi được chữ tự do tới AI mà bỏ qua guardrail.
     */
    static final Set<String> FREE_TEXT_TASK_TYPES = Set.of("ASSIGNMENT_DRAFT", "QUIZ_QUESTION_DRAFT");
    static final int MAX_IMAGES = 10;
    static final Set<String> IMAGE_TYPES = Set.of("image/jpeg", "image/png", "image/webp");

    private final AiTaskRepository tasks;
    private final AiConnectionRepository connections;
    private final AiUsageRepository usage;
    private final AiTaskResultHandlerRegistry handlers;
    private final QuotaReservationService quotaReservationService;
    private final ProviderCatalog catalog;
    private final JsonSchemaChecker schemas;
    private final AiAccess access;
    private final IPromptGuardrail promptGuardrail;
    private final AiTaskDelivery delivery;
    private final IJob jobs;
    private final ObjectMapper json;
    private final TransactionTemplate transactions;
    private final Clock clock;
    private AiImageSourceRegistry imageSources = AiImageSourceRegistry.createRegistry(List.of());
    private AiSourcePreferenceRepository sourcePreferences;

    public AiTaskService(AiTaskRepository tasks, AiConnectionRepository connections, AiUsageRepository usage,
                         AiTaskResultHandlerRegistry handlers, QuotaReservationService quotaReservationService, ProviderCatalog catalog,
                         JsonSchemaChecker schemas, AiAccess access, IPromptGuardrail promptGuardrail,
                         AiTaskDelivery delivery, IJob jobs, ObjectMapper json,
                         PlatformTransactionManager transactionManager, Clock clock) {
        this.tasks = tasks;
        this.connections = connections;
        this.usage = usage;
        this.handlers = handlers;
        this.quotaReservationService = quotaReservationService;
        this.catalog = catalog;
        this.schemas = schemas;
        this.access = access;
        this.promptGuardrail = promptGuardrail;
        this.delivery = delivery;
        this.jobs = jobs;
        this.json = json;
        this.transactions = new TransactionTemplate(transactionManager);
        this.clock = clock;
    }

    @Autowired(required = false)
    void setImageSources(AiImageSourceRegistry imageSources) {
        this.imageSources = imageSources;
    }

    @Autowired(required = false)
    void setSourcePreferences(AiSourcePreferenceRepository sourcePreferences) {
        this.sourcePreferences = sourcePreferences;
    }

    @Override
    @Transactional
    public AiTaskView submit(AiTaskRequest requested) {
        return submit(requested, false);
    }

    @Override
    @Transactional
    public AiTaskView submitBatchItem(AiTaskRequest requested) {
        return submit(requested, true);
    }

    private AiTaskView submit(AiTaskRequest requested, boolean batch) {
        validate(requested);
        requireGuardedInput(requested);
        String fingerprint = computeFingerprint(requested);
        Optional<AiTask> existing = tasks.findByRequestRef(requested.requestRef());
        if (existing.isPresent()) {
            return reuseOrConflict(existing.get(), fingerprint);
        }
        AiTaskRequest request = resolveSource(requested);
        Actor actor = request.actor();
        AiConnection connection = resolveConnection(actor, request.source(), request.provider(), request.prompt().hasImages());
        int max = Math.min(request.maxOutputTokens(), catalog.readMaxOutputTokens(connection.provider()));
        tasks.lockActor(actor.accountId());
        int activeTasks = tasks.countActive(actor.accountId(), batch);
        if (batch && activeTasks >= MAX_ACTIVE_BATCH) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "AI_TOO_MANY_BATCH_TASKS",
                    "Bạn đang có 200 bài chờ AI chấm; chờ AI chấm bớt rồi thử lại");
        }
        if (!batch && activeTasks >= MAX_ACTIVE) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "AI_TOO_MANY_TASKS",
                    "Bạn đang có 3 yêu cầu AI chưa xong; chờ hoặc hủy bớt rồi thử lại");
        }
        String input = prompt(request.prompt());
        Long reserved = null;
        LocalDate day = null;
        if (request.source() == AiSource.SHARED) {
            QuotaReservationService.Reservation reservation = quotaReservationService.reserve(actor.accountId(),
                    QuotaReservationService.estimate(promptChars(request.prompt()),
                            catalog.resolveOutputCap(connection.provider(), connection.model(), max)));
            reserved = reservation.tokens();
            day = reservation.day();
        }
        AiTask task = new AiTask(UUID.randomUUID(), request.requestRef(), fingerprint, actor.accountId(), request.source(),
                connection.id(), connection.provider(), connection.model(), request.taskType(), request.targetRef(),
                request.inputVersion(), AiTaskState.QUEUED, input, request.outputSchema(), null, max, reserved, day, null,
                null, null, false, null, clock.instant(), null, 0, batch);
        try {
            tasks.insert(task);
        } catch (DuplicateKeyException e) {
            throw ApiException.createConflict("AI_REQUEST_REF_CONFLICT", "Yêu cầu này đang được xử lý, hãy tải lại");
        }
        jobs.enqueue(JobTypes.AI_TASK, Map.of("taskId", task.id().toString()), task.id().toString());
        return view(task);
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<AiTaskView> loadTask(UUID taskId) {
        return tasks.findById(taskId).map(this::view);
    }

    /** Xem task của chính mình (API {@code GET /api/v1/ai/tasks/{id}}). */
    @Transactional(readOnly = true)
    public AiTaskView getOwn(Actor actor, UUID taskId) {
        return tasks.findById(taskId).filter(t -> actor != null && t.actorId().equals(actor.accountId()))
                .map(this::view).orElseThrow(AiAccess::createNotFoundError);
    }

    /** Người gửi hủy task {@code QUEUED}; giữ chỗ được giải phóng (BR-U06-26). */
    @Override
    public void cancel(Actor actor, UUID taskId) {
        transactions.executeWithoutResult(status -> cancelQueued(actor, taskId));
        delivery.deliver(taskId);
    }

    private void cancelQueued(Actor actor, UUID taskId) {
        AiTask task = tasks.lock(taskId).filter(t -> actor != null && t.actorId().equals(actor.accountId()))
                .orElseThrow(AiAccess::createNotFoundError);
        if (task.state() != AiTaskState.QUEUED) {
            throw ApiException.createConflict("AI_TASK_NOT_CANCELLABLE", "Yêu cầu đã được gửi tới nhà cung cấp, không hủy được");
        }
        if (task.reservedTokens() != null) {
            quotaReservationService.release(task.actorId(), task.quotaDay(), task.reservedTokens());
        }
        if (!tasks.updateTask(task.moveTo(AiTaskState.CANCELLED, clock.instant()).failWithError("Người dùng đã hủy"))) {
            throw ApiException.createConflict("AI_TASK_VERSION_CONFLICT", "Yêu cầu vừa thay đổi, hãy tải lại");
        }
    }

    private AiTaskView reuseOrConflict(AiTask task, String fingerprint) {
        if (!task.fingerprint().equals(fingerprint)) {
            throw ApiException.createConflict("AI_REQUEST_REF_CONFLICT", "Mã yêu cầu đã dùng cho một yêu cầu khác");
        }
        return view(task);
    }

    @Override
    public void requireSource(Actor actor, AiSource source, AiProvider provider) {
        if (actor == null) {
            throw ApiException.createBadRequest("AI_TASK_INVALID", "Yêu cầu AI thiếu thông tin");
        }
        if (source == null || source == AiSource.PERSONAL && provider == null) {
            Optional<AiSourcePreference> preferred = findPreference(actor, source);
            if (preferred.isPresent()) {
                resolveConnection(actor, preferred.get().source(), preferred.get().provider(), false);
                return;
            }
            if (listCandidates(actor, source, new AiPrompt(null, "x"), 1).isEmpty()) {
                throw createUnavailableError();
            }
            return;
        }
        resolveConnection(actor, source, provider, false);
    }

    /**
     * Bên gọi để trống nguồn ({@code PERSONAL} không kèm provider là chỉ khóa cá nhân): dùng nguồn mặc định người dùng
     * đã chọn ở Kết nối AI (FB-U06-01), không dùng được thì báo lỗi chứ không đổi nguồn. Chọn Tự động (chưa có nguồn
     * mặc định) thì tự chọn như yêu cầu 2026-11-05: API chung nếu được dùng và hạn mức còn đủ cho ước tính token của
     * lượt này, không thì khóa cá nhân tốt nhất; lỗi lúc chạy thì worker tự thử các khóa kế tiếp.
     */
    private AiTaskRequest resolveSource(AiTaskRequest request) {
        if (request.source() == AiSource.SHARED || request.provider() != null) {
            return request;
        }
        Optional<AiSourcePreference> preferred = findPreference(request.actor(), request.source());
        if (preferred.isPresent()) {
            return buildRequest(request, preferred.get().source(), preferred.get().provider());
        }
        List<AiSourceChoice> order = listCandidates(request.actor(), request.source(), request.prompt(), request.maxOutputTokens());
        if (order.isEmpty()) {
            throw createUnavailableError();
        }
        AiSourceChoice choice = order.get(0);
        return buildRequest(request, choice.source(), choice.provider());
    }

    private static AiTaskRequest buildRequest(AiTaskRequest request, AiSource source, AiProvider provider) {
        return new AiTaskRequest(request.actor(), source, provider, request.taskType(),
                request.targetRef(), request.inputVersion(), request.requestRef(), request.prompt(), request.outputSchema(),
                request.maxOutputTokens(), request.userInput());
    }

    /**
     * Nguồn mặc định của người gọi khớp phạm vi bên gọi cho phép ({@code only} rỗng là mọi nguồn); API chung mà người
     * gọi không còn quyền dùng thì coi như chưa chọn (BR-U06-11).
     */
    private Optional<AiSourcePreference> findPreference(Actor actor, AiSource only) {
        if (sourcePreferences == null || actor == null) {
            return Optional.empty();
        }
        return sourcePreferences.findPreference(actor.accountId())
                .filter(p -> only == null || p.source() == only)
                .filter(p -> p.source() != AiSource.SHARED || access.canPerform(actor, Actions.AI_SHARED_USE));
    }

    private List<AiSourceChoice> listCandidates(Actor actor, AiSource only, AiPrompt prompt, int maxOutputTokens) {
        List<AiSourceChoice> order = listAutomaticOrder(actor, prompt, maxOutputTokens);
        return only == null ? order : order.stream().filter(choice -> choice.source() == only).toList();
    }

    private static ApiException createUnavailableError() {
        return ApiException.createBadRequest("AI_SOURCE_UNAVAILABLE",
                "Không có nguồn AI dùng được: API chung không đủ hạn mức cho lượt này và chưa có khóa API cá nhân đang bật");
    }

    @Override
    @Transactional(readOnly = true)
    public List<AiSourceChoice> sourceOrder(Actor actor, AiSource only, AiPrompt prompt, int maxOutputTokens) {
        Optional<AiSourcePreference> preferred = findPreference(actor, only);
        if (preferred.isEmpty()) {
            return listCandidates(actor, only, prompt, maxOutputTokens);
        }
        AiSource source = preferred.get().source();
        AiProvider provider = preferred.get().provider();
        if (prompt != null && prompt.hasImages()) {
            List<AiConnection> owned = source == AiSource.SHARED ? connections.listInstitutional()
                    : connections.listPersonal(actor.accountId());
            if (filterUsable(owned, true).stream().noneMatch(c -> provider == null || c.provider() == provider)) {
                return List.of();
            }
        }
        // Nguồn mặc định hết hạn mức hoặc mất khóa thì submit báo đúng lỗi, không đổi nguồn.
        return List.of(new AiSourceChoice(source, provider));
    }

    private List<AiSourceChoice> listAutomaticOrder(Actor actor, AiPrompt prompt, int maxOutputTokens) {
        List<AiSourceChoice> order = new ArrayList<>();
        if (actor == null || prompt == null || prompt.user() == null) {
            return order;
        }
        if (access.canPerform(actor, Actions.AI_SHARED_USE)) {
            Optional<AiConnection> shared = filterUsable(connections.listInstitutional(), prompt.hasImages()).stream()
                    .findFirst();
            if (shared.isPresent()) {
                AiConnection connection = shared.get();
                int max = Math.min(maxOutputTokens, catalog.readMaxOutputTokens(connection.provider()));
                int outputCap = catalog.resolveOutputCap(connection.provider(), connection.model(), max);
                QuotaReservationService.Remaining left = quotaReservationService.calculateRemaining(actor.accountId());
                if (left != null && left.limit() > 0
                        && left.left() >= QuotaReservationService.estimate(promptChars(prompt), outputCap)) {
                    order.add(new AiSourceChoice(AiSource.SHARED, null));
                }
            }
        }
        if (access.canPerform(actor, Actions.AI_PERSONAL)) {
            filterUsable(connections.listPersonal(actor.accountId()), prompt.hasImages())
                    .forEach(c -> order.add(new AiSourceChoice(AiSource.PERSONAL, c.provider())));
        }
        return order;
    }

    /** Nguồn đúng như người dùng chọn; không có hoặc không dùng được thì báo lỗi, không đổi nguồn (BR-U06-10). */
    private AiConnection resolveConnection(Actor actor, AiSource source, AiProvider provider, boolean images) {
        if (source == AiSource.SHARED) {
            if (!access.canPerform(actor, Actions.AI_SHARED_USE)) {
                throw ApiException.createForbidden("AI_SHARED_NOT_ALLOWED");
            }
            // Khóa chung tốt nhất theo thứ tự thử: Claude, GPT, Gemini; mô hình tốt trước (yêu cầu 2026-11-05).
            return filterUsable(connections.listInstitutional(), images).stream().findFirst()
                    .orElseThrow(() -> ApiException.createBadRequest("AI_SHARED_NOT_CONFIGURED",
                            "API của trường chưa được bật; hãy chọn API cá nhân"));
        }
        if (!access.canPerform(actor, Actions.AI_PERSONAL)) {
            throw ApiException.createForbidden("AI_PERSONAL_NOT_ALLOWED");
        }
        if (provider == null) {
            throw ApiException.createBadRequest("AI_PROVIDER_REQUIRED", "Cần chọn nhà cung cấp cho API cá nhân");
        }
        // Khóa cá nhân tốt nhất của provider (một provider có thể có nhiều khóa).
        return filterUsable(connections.listPersonal(actor.accountId()), images).stream()
                .filter(c -> c.provider() == provider).findFirst()
                .filter(c -> c.status() == Status.ACTIVE)
                .orElseThrow(() -> ApiException.createBadRequest("AI_PERSONAL_NOT_CONFIGURED",
                        "Bạn chưa lưu khóa API cho nhà cung cấp này"));
    }

    private void validate(AiTaskRequest request) {
        if (request == null || request.actor() == null || request.prompt() == null
                || request.prompt().user() == null || request.taskType() == null || request.targetRef() == null) {
            throw ApiException.createBadRequest("AI_TASK_INVALID", "Yêu cầu AI thiếu thông tin");
        }
        if (request.requestRef() == null || request.requestRef().isBlank() || request.requestRef().length() > MAX_REQUEST_REF) {
            throw ApiException.createBadRequest("AI_REQUEST_REF_INVALID", "Mã yêu cầu không hợp lệ");
        }
        if (handlers.findHandler(request.taskType()).isEmpty()) {
            throw ApiException.createBadRequest("AI_TASK_TYPE_UNKNOWN", "Loại yêu cầu AI chưa được hỗ trợ");
        }
        if (request.maxOutputTokens() <= 0) {
            throw ApiException.createBadRequest("AI_TASK_INVALID", "Số token ra phải lớn hơn 0");
        }
        if (request.outputSchema() == null || !schemas.isValidSchema(request.outputSchema())) {
            throw ApiException.createBadRequest("AI_TASK_INVALID", "Schema kết quả không hợp lệ");
        }
        validateImages(request.prompt().images());
        if (promptChars(request.prompt()) > MAX_PROMPT_CHARS) {
            throw ApiException.createBadRequest("AI_PROMPT_TOO_LARGE", "Nội dung gửi AI quá dài");
        }
    }

    /**
     * Kiểm lại tập trung chữ tự do (phòng thủ nhiều lớp, unit gọi đã kiểm sớm trước khi lưu bản ghi): chạy trước khi giữ
     * quota hay tạo task nên yêu cầu bị chặn không tốn credit. Chữ tự do phải thuộc đúng người gửi task.
     */
    private void requireGuardedInput(AiTaskRequest request) {
        UserPromptInput userInput = request.userInput();
        if (userInput == null) {
            if (FREE_TEXT_TASK_TYPES.contains(request.taskType())) {
                throw ApiException.createBadRequest(IPromptGuardrail.REJECTED_CODE,
                        "Yêu cầu AI chưa qua bước kiểm duyệt nội dung nên chưa được gửi");
            }
            return;
        }
        if (userInput.actor() == null || !userInput.actor().equals(request.actor())) {
            throw ApiException.createBadRequest(IPromptGuardrail.REJECTED_CODE, "Yêu cầu AI không khớp người gửi");
        }
        promptGuardrail.requireValid(userInput);
    }

    /** Ảnh trong prompt: tối đa 10, JPEG/PNG/WEBP, nguồn đã đăng ký (BR-U06-54). */
    private void validateImages(List<AiImageRef> images) {
        if (images.size() > MAX_IMAGES) {
            throw ApiException.createBadRequest("AI_TASK_INVALID", "Tối đa 10 ảnh mỗi yêu cầu AI");
        }
        for (AiImageRef image : images) {
            if (image == null || image.ref() == null || image.ref().isBlank()
                    || !IMAGE_TYPES.contains(image.mediaType()) || imageSources.findSource(image.source()).isEmpty()) {
                throw ApiException.createBadRequest("AI_TASK_INVALID", "Ảnh gửi AI không hợp lệ");
            }
        }
    }

    /** Kết nối đang bật theo thứ tự thử; prompt có ảnh thì chỉ giữ model đọc được ảnh (BR-U06-58). */
    private List<AiConnection> filterUsable(List<AiConnection> all, boolean images) {
        List<AiConnection> ordered = ConnectionOrder.filterActive(all, catalog);
        return images ? ordered.stream().filter(c -> catalog.supportsImages(c.provider(), c.model())).toList()
                : ordered;
    }

    private static int promptChars(AiPrompt prompt) {
        return (prompt.system() == null ? 0 : prompt.system().length()) + prompt.user().length()
                + prompt.images().size() * AiTokenEstimate.IMAGE_PROMPT_CHARS;
    }

    private String prompt(AiPrompt prompt) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("system", prompt.system());
        body.put("user", prompt.user());
        if (prompt.hasImages()) {
            body.put("images", prompt.images().stream().map(image -> Map.of("source", image.source(),
                    "ref", image.ref(), "mediaType", image.mediaType())).toList());
        }
        try {
            return json.writeValueAsString(body);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Không ghi được prompt", e);
        }
    }

    /** Băm của người gọi, loại task, đích, {@code inputVersion}, nguồn (BR-U06-21). */
    static String computeFingerprint(AiTaskRequest r) {
        String raw = r.actor().accountId() + "|" + r.taskType() + "|" + r.targetRef() + "|" + r.inputVersion() + "|"
                + r.source() + "|" + (r.provider() == null ? "" : r.provider());
        if (r.prompt() != null && r.prompt().hasImages()) {
            raw += "|" + r.prompt().images().stream().map(i -> i.source() + ":" + i.ref()).toList();
        }
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    AiTaskView view(AiTask task) {
        AiUsageSummary summary = usage.findTaskSummary(task.id()).orElse(null);
        return new AiTaskView(task.id(), task.state(), task.source(), task.provider(), task.model(), task.applyResult(),
                task.safeError(), summary);
    }
}

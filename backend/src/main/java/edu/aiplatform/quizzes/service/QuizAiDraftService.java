package edu.aiplatform.quizzes.service;

import com.fasterxml.jackson.databind.JsonNode;
import edu.aiplatform.ai.contract.AiProvider;
import edu.aiplatform.ai.contract.AiSource;
import edu.aiplatform.ai.contract.AiTaskRequest;
import edu.aiplatform.ai.contract.AiTaskState;
import edu.aiplatform.ai.contract.AiTaskView;
import edu.aiplatform.ai.contract.IAiTask;
import edu.aiplatform.ai.contract.IPromptGuardrail;
import edu.aiplatform.ai.contract.MaterialText;
import edu.aiplatform.ai.contract.SelectableMaterial;
import edu.aiplatform.identity.contract.Actions;
import edu.aiplatform.identity.contract.Actor;
import edu.aiplatform.identity.contract.ResourceRef;
import edu.aiplatform.quizzes.service.AiDraftViews.AiDraftView;
import edu.aiplatform.quizzes.service.AiDraftViews.BankAcceptResult;
import edu.aiplatform.quizzes.service.QuizViews.QuizDetail;
import edu.aiplatform.quizzes.contract.QuestionType;
import edu.aiplatform.quizzes.contract.QuizStatus;
import edu.aiplatform.quizzes.model.Difficulty;
import edu.aiplatform.quizzes.model.DraftQuestion;
import edu.aiplatform.quizzes.model.DraftStatus;
import edu.aiplatform.quizzes.model.DraftTarget;
import edu.aiplatform.quizzes.repository.IQuestionRepository;
import edu.aiplatform.quizzes.repository.IQuizAiDraftRepository;
import edu.aiplatform.quizzes.repository.IQuizRepository;
import edu.aiplatform.quizzes.model.Question;
import edu.aiplatform.quizzes.model.QuestionContent;
import edu.aiplatform.quizzes.model.QuestionRules;
import edu.aiplatform.quizzes.model.Quiz;
import edu.aiplatform.quizzes.model.QuizAiDraft;
import edu.aiplatform.quizzes.model.QuizItem;
import edu.aiplatform.quizzes.model.QuizRules;
import edu.aiplatform.quizzes.model.Violation;
import edu.aiplatform.shared.error.ApiException;
import java.time.Clock;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionOperations;

/**
 * Quản lý đề xuất câu hỏi từ AI hoặc MCP cho quiz và ngân hàng câu hỏi.
 *
 * AI soạn câu cho ngân hàng (F4) và cho Quiz (F8), đề xuất từ MCP (F13): mọi câu vào {@code quiz_ai_drafts} trước,
 * chỉ lệnh chấp nhận mới thêm câu (P4, BR-U10-41). Gửi task hai bước (H2): ghi đề xuất {@code PENDING} trong
 * transaction, gọi U06 ngoài transaction, rồi ghi {@code taskId}.
 */
@Service
public class QuizAiDraftService {

    static final String TARGET_PREFIX = "quiz-ai-draft:";
    static final String OBJECT = "QUIZ_AI_DRAFT";
    static final String NOT_FOUND = "AI_DRAFT_NOT_FOUND";
    private static final int MAX_REQUEST_REF = 100;
    private static final Set<AiTaskState> TERMINAL_FAILURES = Set.of(AiTaskState.FAILED, AiTaskState.CANCELLED);

    private final IQuizAiDraftRepository drafts;
    private final IQuizRepository quizzes;
    private final IQuestionRepository questions;
    private final QuizSupport support;
    private final QuizAccess access;
    private final ActiveSubjects activeSubjects;
    private final QuizReferenceMaterials materials;
    private final IAiTask ai;
    private final IPromptGuardrail promptGuardrail;
    private final QuestionDuplicates duplicates;
    private final TransactionOperations transactions;
    private final Clock clock;
    private final QuizSourceRetry sourceRetry;

    public QuizAiDraftService(IQuizAiDraftRepository drafts, IQuizRepository quizzes, IQuestionRepository questions,
                              QuizSupport support, QuizAccess access, ActiveSubjects activeSubjects,
                              QuizReferenceMaterials materials, IAiTask ai, IPromptGuardrail promptGuardrail,
                              QuestionDuplicates duplicates, TransactionOperations transactions, Clock clock, QuizSourceRetry sourceRetry) {
        this.drafts = drafts;
        this.quizzes = quizzes;
        this.questions = questions;
        this.support = support;
        this.access = access;
        this.activeSubjects = activeSubjects;
        this.materials = materials;
        this.ai = ai;
        this.promptGuardrail = promptGuardrail;
        this.duplicates = duplicates;
        this.transactions = transactions;
        this.clock = clock;
        this.sourceRetry = sourceRetry;
    }

    /**
     * Yêu cầu AI (BR-U10-40): số câu 1–50, loại và độ khó tùy chọn, tối đa 10 tài liệu; nguồn AI chọn mỗi lần
     * ({@code provider} chỉ khi {@code PERSONAL}); {@code requestRef} chống gửi trùng.
     */
    public record DraftRequest(String instructions, int count, QuestionType type, Difficulty difficulty,
                               List<UUID> materialIds, AiSource source, AiProvider provider, String requestRef) {

        public DraftRequest {
            materialIds = materialIds == null ? List.of() : List.copyOf(materialIds);
            instructions = instructions == null ? "" : instructions.strip();
            if (instructions.isEmpty() && !materialIds.isEmpty()) instructions = QuizDraftPrompt.DEFAULT_SOURCE_INSTRUCTIONS;
        }
    }

    private record Prepared(QuizAiDraft draft, String target, boolean dispatch) {
    }

    // ---- Gửi yêu cầu ----

    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public AiDraftView requestForQuiz(Actor actor, UUID quizId, DraftRequest request, long version) {
        Prepared prepared = transactions.execute(status -> {
            Quiz quiz = support.loadEditable(actor, quizId, version);
            validate(request);
            promptGuardrail.requireValid(QuizDraftPrompt.buildUserInput(actor, request));
            Optional<QuizAiDraft> existing = findExisting(actor, request, DraftTarget.QUIZ, quizId);
            if (existing.isPresent()) {
                return new Prepared(existing.get(), null, false);
            }
            List<SelectableMaterial> chosen = materials.requireSelectable(actor, QuizReferenceMaterials.resolveScope(quiz),
                    request.materialIds(), true);
            QuizAiDraft draft = QuizAiDraft.createPending(DraftTarget.QUIZ, quizId, quiz.subjectId(), quiz.version(),
                    buildProvenance(request, chosen), actor.accountId(), clock.instant());
            drafts.insert(draft);
            return new Prepared(draft, "quiz \"" + quiz.title() + "\"", true);
        });
        return dispatch(actor, prepared, request);
    }

    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public AiDraftView requestForBank(Actor actor, UUID subjectId, DraftRequest request) {
        Prepared prepared = transactions.execute(status -> {
            access.requireSubject(actor, Actions.QUESTION_BANK_MANAGE, subjectId, "SUBJECT_NOT_FOUND");
            activeSubjects.require(subjectId);
            validate(request);
            promptGuardrail.requireValid(QuizDraftPrompt.buildUserInput(actor, request));
            Optional<QuizAiDraft> existing = findExisting(actor, request, DraftTarget.BANK, subjectId);
            if (existing.isPresent()) {
                return new Prepared(existing.get(), null, false);
            }
            List<SelectableMaterial> chosen = materials.requireSelectable(actor, ResourceRef.subject(subjectId),
                    request.materialIds(), true);
            QuizAiDraft draft = QuizAiDraft.createPending(DraftTarget.BANK, null, subjectId, null,
                    buildProvenance(request, chosen), actor.accountId(), clock.instant());
            drafts.insert(draft);
            return new Prepared(draft, "ngân hàng câu hỏi của môn", true);
        });
        return dispatch(actor, prepared, request);
    }

    private AiDraftView dispatch(Actor actor, Prepared prepared, DraftRequest request) {
        QuizAiDraft draft = prepared.draft();
        if (!prepared.dispatch()) {
            return AiDraftView.createDraftView(draft);
        }
        List<MaterialText> texts;
        try {
            texts = materials.loadTexts(actor, request.materialIds());
        } catch (ApiException failure) {
            return fail(draft, failure.readCode(), failure.getMessage());
        }
        if (!request.materialIds().isEmpty() && texts.stream().noneMatch(text -> !text.text().isBlank())) {
            return fail(draft, "MATERIAL_TEXT_UNAVAILABLE", "Tài liệu đã chọn chưa có nội dung văn bản dùng được. Chọn tài liệu khác hoặc thử lại sau khi trích chữ.");
        }
        List<String> warnings = texts.stream().filter(MaterialText::truncated)
                .map(text -> (text.title() == null ? "Tài liệu" : text.title())
                        + (text.text().isBlank() ? ": không còn ngân sách nội dung nên chưa được dùng."
                        : ": nội dung bị cắt ngắn do giới hạn tổng tài liệu nguồn."))
                .toList();
        if (!warnings.isEmpty()) {
            boolean saved = transactions.execute(status -> drafts.transitionDraft(draft.attachSourceWarnings(warnings), DraftStatus.PENDING));
            if (!saved) {
                return transactions.execute(status -> AiDraftView.createDraftView(drafts.findDraft(draft.id())
                        .orElseThrow(() -> ApiException.createNotFound(NOT_FOUND))));
            }
        }
        AiTaskView task;
        try {
            task = ai.submit(new AiTaskRequest(actor, request.source(), request.provider(), QuizDraftPrompt.TASK_TYPE,
                    TARGET_PREFIX + draft.id(), draft.baseVersion() == null ? 0 : draft.baseVersion(),
                    request.requestRef(), QuizDraftPrompt.prompt(prepared.target(), request, texts),
                    QuizDraftPrompt.buildSchema(request),QuizDraftPrompt.calculateMaxOutputTokens(request.count()),
                    QuizDraftPrompt.buildUserInput(actor, request)));
        } catch (ApiException failure) {
            return fail(draft, failure.readCode(), failure.getMessage());
        } catch (RuntimeException failure) {
            return fail(draft, "AI_SERVICE_UNAVAILABLE", "Chưa gửi được yêu cầu AI, vui lòng thử lại");
        }
        return transactions.execute(status -> {
            if (task.taskId() != null) {
                drafts.attachTask(draft.id(), task.taskId());
            }
            QuizAiDraft current = recordResolvedSource(drafts.findForUpdate(draft.id())
                    .orElseThrow(() -> ApiException.createNotFound(NOT_FOUND)), task);
            if (task.state() != null && TERMINAL_FAILURES.contains(task.state())) {
                current = failIfPending(current, resolveFailureCode(task.state()), task.safeError());
            }
            return AiDraftView.createDraftView(current);
        });
    }

    private AiDraftView fail(QuizAiDraft draft, String code, String message) {
        return transactions.execute(status -> AiDraftView.createDraftView(failIfPending(
                drafts.findDraft(draft.id()).orElseThrow(() -> ApiException.createNotFound(NOT_FOUND)), code, message)));
    }

    // ---- Xem ----

    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public List<AiDraftView> listForQuiz(Actor actor, UUID quizId) {
        List<QuizAiDraft> found = transactions.execute(status -> {
            support.loadManaged(actor, quizId);
            return drafts.listOpenForQuiz(quizId);
        });
        return found.stream().map(draft -> reconcile(actor, draft)).map(AiDraftView::createDraftView).toList();
    }

    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public List<AiDraftView> listForBank(Actor actor, UUID subjectId) {
        List<QuizAiDraft> found = transactions.execute(status -> {
            requireBankManager(actor, subjectId);
            return drafts.listOpenForBank(subjectId);
        });
        return found.stream().map(draft -> reconcile(actor, draft)).map(AiDraftView::createDraftView).toList();
    }

    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public AiDraftView getForQuiz(Actor actor, UUID quizId, UUID draftId) {
        QuizAiDraft found = transactions.execute(status -> {
            support.loadManaged(actor, quizId);
            return loadQuizDraft(quizId, draftId);
        });
        return AiDraftView.createDraftView(reconcile(actor, found));
    }

    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public AiDraftView getForBank(Actor actor, UUID subjectId, UUID draftId) {
        QuizAiDraft found = transactions.execute(status -> {
            requireBankManager(actor, subjectId);
            return loadBankDraft(subjectId, draftId);
        });
        return AiDraftView.createDraftView(reconcile(actor, found));
    }

    /** Kết quả lỗi có thể về trước khi ghi {@code taskId}; hỏi lại U06 khi xem (như U09). */
    private QuizAiDraft reconcile(Actor actor, QuizAiDraft draft) {
        if (draft.needsSourceRetry()) return sourceRetry.retry(actor, draft.id());
        return transactions.execute(status -> reconcileTask(draft));
    }

    private QuizAiDraft reconcileTask(QuizAiDraft draft) {
        if (draft.status() != DraftStatus.PENDING || draft.taskId() == null) {
            return draft;
        }
        Optional<AiTaskView> task;
        try {
            task = ai.loadTask(draft.taskId());
        } catch (RuntimeException unavailable) {
            return draft;
        }
        if (task.isEmpty()) {
            return draft;
        }
        QuizAiDraft current = draft.hasResolvedSource() ? draft : recordResolvedSource(draft, task.get());
        if (task.get().state() != null && TERMINAL_FAILURES.contains(task.get().state())) {
            return failIfPending(current, resolveFailureCode(task.get().state()), task.get().safeError());
        }
        return current;
    }

    /**
     * Ghi nguồn, nhà cung cấp và model U06 thực dùng vào provenance (FR-006, BR-U10-40, KAN-231). Đề xuất đã
     * chuyển trạng thái giữa chừng thì giữ bản đang có.
     */
    private QuizAiDraft recordResolvedSource(QuizAiDraft draft, AiTaskView task) {
        if (task.source() == null) {
            return draft;
        }
        QuizAiDraft next = draft.recordResolvedSource(task.source().name(),
                task.provider() == null ? null : task.provider().name(), task.model());
        return drafts.transitionDraft(next, draft.status()) ? next : draft;
    }

    // ---- Chấp nhận, bỏ ----

    /** Câu chọn (có thể đã sửa) thành câu riêng ở cuối Quiz; {@code version} của Quiz +1 một lần (H4). */
    @Transactional
    public QuizDetail acceptForQuiz(Actor actor, UUID quizId, UUID draftId, List<QuestionContent> picked,
                                    long version) {
        Quiz quiz = support.loadEditable(actor, quizId, version);
        support.requireNoAttemptsWhenOpen(quiz);
        QuizAiDraft draft = requireReady(loadQuizDraft(quizId, draftId));
        validatePicked(picked, draft);
        List<QuizItem> items = new ArrayList<>(quizzes.listItems(quizId));
        if (items.size() + picked.size() > QuizRules.MAX_ITEMS) {
            throw ApiException.createConflict("QUIZ_FULL", "Quiz tối đa 200 câu; còn " + (QuizRules.MAX_ITEMS - items.size())
                    + " chỗ trống");
        }
        for (QuestionContent content : picked) {
            Question inline = Question.createInline(quizId, quiz.subjectId(), content, actor.accountId(), clock.instant());
            questions.insert(inline);
            items.add(new QuizItem(quizId, inline.id(), items.size() + 1, content.defaultPoints()));
        }
        quizzes.replaceItems(quizId, items);
        QuizDetail detail = support.buildDetail(support.saveQuiz(quiz.markEdited(clock.instant())), true);
        close(draft, DraftStatus.ACCEPTED);
        return detail;
    }

    /** Câu chọn thành câu {@code DRAFT} của ngân hàng; AI không tự kích hoạt (BR-U10-41). */
    @Transactional
    public BankAcceptResult acceptForBank(Actor actor, UUID subjectId, UUID draftId, List<QuestionContent> picked) {
        requireBankManager(actor, subjectId);
        activeSubjects.require(subjectId);
        QuizAiDraft draft = requireReady(loadBankDraft(subjectId, draftId));
        validatePicked(picked, draft);
        List<UUID> created = new ArrayList<>();
        for (QuestionContent content : picked) {
            duplicates.requireUnique(subjectId, content, null);
            Question q = Question.createBankDraft(subjectId, content, actor.accountId(), clock.instant());
            questions.insert(q);
            created.add(q.id());
        }
        QuizAiDraft closed = close(draft, DraftStatus.ACCEPTED);
        return new BankAcceptResult(AiDraftView.createDraftView(closed), created);
    }

    @Transactional
    public AiDraftView discardForQuiz(Actor actor, UUID quizId, UUID draftId) {
        support.loadManaged(actor, quizId);
        return AiDraftView.createDraftView(discard(actor, loadQuizDraft(quizId, draftId)));
    }

    @Transactional
    public AiDraftView discardForBank(Actor actor, UUID subjectId, UUID draftId) {
        requireBankManager(actor, subjectId);
        return AiDraftView.createDraftView(discard(actor, loadBankDraft(subjectId, draftId)));
    }

    private QuizAiDraft discard(Actor actor, QuizAiDraft draft) {
        if (!draft.status().isOpen()) {
            throw createClosedConflictError();
        }
        if (draft.status() == DraftStatus.PENDING && draft.taskId() != null) {
            try {
                ai.cancel(actor, draft.taskId());
            } catch (RuntimeException ignored) {
                // Hủy task chỉ để đỡ tốn quota; đề xuất vẫn bỏ được khi U06 lỗi (BR-U10-52).
            }
        }
        return close(draft, DraftStatus.DISCARDED);
    }

    // ---- MCP (F13) ----

    /** {@code read_quiz_context}: Quiz kèm câu, đáp án, giải thích, {@code version}. */
    @Transactional(readOnly = true)
    public QuizDetail loadMcpContext(Actor actor, UUID quizId) {
        return support.buildDetail(support.loadManaged(actor, quizId), true);
    }

    /** {@code save_quiz_draft}: Quiz {@code DRAFT}, {@code expectedVersion} khớp; lưu đề xuất {@code READY}. */
    @Transactional
    public AiDraftView saveFromMcp(Actor actor, UUID quizId, long expectedVersion, JsonNode questionNodes,
                                  String agentLabel) {
        Quiz quiz = support.loadManaged(actor, quizId);
        if (quiz.status() != QuizStatus.DRAFT) {
            throw ApiException.createConflict("QUIZ_NOT_EDITABLE", "Agent chỉ ghi đề xuất cho quiz đang nháp");
        }
        QuizSupport.requireVersion(quiz, expectedVersion);
        support.requireContainerActive(quiz);
        List<DraftQuestion> proposal;
        try {
            proposal = QuizDraftPrompt.parseQuestions(questionNodes);
        } catch (IllegalArgumentException invalid) {
            throw ApiException.createBadRequest("INVALID_MCP_ARGUMENTS", invalid.getMessage());
        }
        Map<String, Object> provenance = new LinkedHashMap<>();
        provenance.put(AiDraftViews.AGENT_LABEL, agentLabel == null || agentLabel.isBlank() ? "Agent" : agentLabel);
        provenance.put(AiDraftViews.REQUESTED_COUNT, proposal.size());
        QuizAiDraft draft = QuizAiDraft.createFromMcp(quizId, quiz.subjectId(), expectedVersion, proposal, provenance,
                actor.accountId(), clock.instant());
        drafts.insert(draft);
        return AiDraftView.createDraftView(draft);
    }

    /** Bank proposals share the same READY review/acceptance flow as provider-generated proposals. */
    @Transactional
    public AiDraftView saveBankFromMcp(Actor actor, UUID subjectId, JsonNode questionNodes, String agentLabel) {
        requireBankManager(actor, subjectId);
        activeSubjects.require(subjectId);
        List<DraftQuestion> proposal;
        try { proposal = QuizDraftPrompt.parseQuestions(questionNodes); }
        catch (IllegalArgumentException invalid) { throw ApiException.createBadRequest("INVALID_MCP_ARGUMENTS", "Invalid questions"); }
        if(agentLabel != null && agentLabel.length()>200)throw ApiException.createBadRequest("INVALID_MCP_ARGUMENTS", "Invalid agent label");
        var draft = new QuizAiDraft(UUID.randomUUID(), DraftTarget.BANK, null, subjectId,
                edu.aiplatform.quizzes.model.DraftOrigin.MCP, null, DraftStatus.READY, proposal,
                Map.of(AiDraftViews.AGENT_LABEL, agentLabel==null||agentLabel.isBlank()?"Agent":agentLabel,
                        AiDraftViews.REQUESTED_COUNT, proposal.size()), null, actor.accountId(), clock.instant(), null);
        drafts.insert(draft);
        return AiDraftView.createDraftView(draft);
    }

    // ---- Phụ ----

    private void requireBankManager(Actor actor, UUID subjectId) {
        access.requireSubject(actor, Actions.QUESTION_BANK_MANAGE, subjectId, "SUBJECT_NOT_FOUND");
    }

    private QuizAiDraft loadQuizDraft(UUID quizId, UUID draftId) {
        return drafts.findDraft(draftId)
                .filter(d -> d.target() == DraftTarget.QUIZ && quizId.equals(d.quizId()))
                .orElseThrow(() -> ApiException.createNotFound(NOT_FOUND));
    }

    private QuizAiDraft loadBankDraft(UUID subjectId, UUID draftId) {
        return drafts.findDraft(draftId)
                .filter(d -> d.target() == DraftTarget.BANK && subjectId.equals(d.subjectId()))
                .orElseThrow(() -> ApiException.createNotFound(NOT_FOUND));
    }

    private static QuizAiDraft requireReady(QuizAiDraft draft) {
        if (draft.status() != DraftStatus.READY) {
            throw draft.status() == DraftStatus.PENDING
                    ? ApiException.createConflict("AI_DRAFT_NOT_READY", "Đề xuất AI chưa xong")
                    : createClosedConflictError();
        }
        return draft;
    }

    private QuizAiDraft close(QuizAiDraft draft, DraftStatus decision) {
        QuizAiDraft closed = draft.recordDecision(decision, clock.instant());
        if (!drafts.transitionDraft(closed, draft.status())) {
            throw createClosedConflictError();
        }
        return closed;
    }

    private QuizAiDraft failIfPending(QuizAiDraft draft, String code, String message) {
        if (draft.status() != DraftStatus.PENDING) {
            return draft;
        }
        QuizAiDraft failed = draft.markFailed(code, message, clock.instant());
        return drafts.transitionDraft(failed, DraftStatus.PENDING) ? failed
                : drafts.findDraft(draft.id()).orElse(draft);
    }

    private static ApiException createClosedConflictError() {
        return ApiException.createConflict("AI_DRAFT_CLOSED", "Đề xuất đã được chấp nhận hoặc bỏ; hãy tải lại");
    }

    static String resolveFailureCode(AiTaskState state) {
        return state == AiTaskState.CANCELLED ? "AI_TASK_CANCELLED" : "AI_TASK_FAILED";
    }

    /** Câu chọn: 1 tới số câu đề xuất; mỗi câu theo BR-U10-02, 03; lỗi trả theo {@code questions[i]}. */
    private static void validatePicked(List<QuestionContent> picked, QuizAiDraft draft) {
        if (picked == null || picked.isEmpty() || picked.size() > draft.proposal().size()) {
            throw ApiException.createBadRequest("AI_DRAFT_SELECTION_INVALID",
                    "Chọn từ 1 đến " + draft.proposal().size() + " câu để chấp nhận");
        }
        List<Violation> violations = new ArrayList<>();
        for (int i = 0; i < picked.size(); i++) {
            for (Violation v : QuestionRules.validate(picked.get(i))) {
                violations.add(new Violation("questions[" + i + "]." + v.field(), v.code(), v.message()));
            }
        }
        if (!violations.isEmpty()) {
            throw new RuleViolationException(HttpStatus.UNPROCESSABLE_ENTITY, "AI_DRAFT_INVALID",
                    "Có câu chưa hợp lệ, hãy sửa trước khi chấp nhận", violations);
        }
    }

    private static void validate(DraftRequest r) {
        if (r.instructions() == null || r.instructions().isEmpty()
                || r.instructions().codePointCount(0, r.instructions().length()) > QuizDraftPrompt.MAX_INSTRUCTIONS) {
            throw createInvalidRequestError("Nhập yêu cầu, tối đa 2.000 ký tự");
        }
        if (r.count() < 1 || r.count() > QuizDraftPrompt.MAX_COUNT) {
            throw createInvalidRequestError("Số câu từ 1 đến 50");
        }
        if (r.materialIds().size() > QuizDraftPrompt.MAX_MATERIALS
                || new HashSet<>(r.materialIds()).size() != r.materialIds().size()) {
            throw createInvalidRequestError("Chọn tối đa 10 tài liệu, không trùng");
        }
        // Nguồn bỏ trống: hệ thống tự chọn (yêu cầu 2026-11-05); nhà cung cấp chỉ đi với API cá nhân.
        if (r.provider() != null && r.source() != AiSource.PERSONAL) {
            throw createInvalidRequestError("Nguồn AI không hợp lệ");
        }
        if (r.requestRef() == null || r.requestRef().isBlank() || r.requestRef().length() > MAX_REQUEST_REF) {
            throw createInvalidRequestError("Mã yêu cầu không hợp lệ");
        }
    }

    private static ApiException createInvalidRequestError(String message) {
        return ApiException.createBadRequest("AI_DRAFT_REQUEST_INVALID", message);
    }

    /** Cùng {@code requestRef} cho đích khác thì từ chối, cho cùng đích thì trả đề xuất cũ. */
    private Optional<QuizAiDraft> findExisting(Actor actor, DraftRequest request, DraftTarget target, UUID targetId) {
        Optional<QuizAiDraft> found = drafts.findByRequest(actor.accountId(), request.requestRef());
        found.ifPresent(d -> {
            UUID id = target == DraftTarget.QUIZ ? d.quizId() : d.subjectId();
            if (d.target() != target || !targetId.equals(id)) {
                throw ApiException.createConflict("AI_REQUEST_REF_REUSED", "Mã yêu cầu đã dùng cho đích khác");
            }
        });
        return found;
    }

    private static Map<String, Object> buildProvenance(DraftRequest request, List<SelectableMaterial> chosen) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put(QuizAiDraft.REQUEST_REF, request.requestRef());
        p.put(AiDraftViews.SOURCE, request.source() == null ? "AUTO" : request.source().name());
        if (request.provider() != null) {
            p.put(AiDraftViews.PROVIDER, request.provider().name());
        }
        p.put(AiDraftViews.REQUESTED_COUNT, request.count());
        if (request.type() != null) p.put("requestedType", request.type().name());
        if (request.difficulty() != null) p.put("requestedDifficulty", request.difficulty().name());
        p.put(AiDraftViews.MATERIALS, chosen.stream()
                .map(m -> Map.of("id", m.materialId().toString(), "title", m.title() == null ? "" : m.title()))
                .toList());
        return p;
    }
}

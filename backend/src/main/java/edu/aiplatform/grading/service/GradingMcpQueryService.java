package edu.aiplatform.grading.service;

import edu.aiplatform.grading.dto.GradingViews;

import com.fasterxml.jackson.databind.*;
import edu.aiplatform.ai.contract.*;
import edu.aiplatform.grading.model.EvaluationKind;
import edu.aiplatform.assignments.contract.IAssignmentQuery;
import edu.aiplatform.identity.contract.Actor;
import edu.aiplatform.shared.error.ApiException;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.*;

/** Authorized immutable grading snapshots; pages never silently discard structured document blocks. */
@Component
public class GradingMcpQueryService implements IMcpToolProvider {
    static final int CONTEXT_BYTES = 128 * 1024;
    static final String CONTEXT_INPUT = "\"evaluationId\":" + McpSchemas.UUID
            + ",\"offset\":{\"type\":\"integer\",\"minimum\":0},\"expectedVersion\":{\"type\":\"integer\",\"minimum\":0}"
            + ",\"submissionHash\":{\"type\":\"string\",\"maxLength\":200},\"snapshotFingerprint\":{\"type\":\"string\",\"maxLength\":64}";
    private final SubmissionReviewService submissionReviewService;
    private final GradingPromptBuilder gradingPromptBuilder;
    private final GradingProposalService gradingProposalService;
    private final GradebookService gradebookService;
    private final ObjectMapper objectMapper;
    private final IAssignmentQuery assignmentQuery;
    private final GradingMcpReadProgress progress;

    /** Creates the MCP query service with review, progress, and JSON dependencies. */
    public GradingMcpQueryService(SubmissionReviewService submissionReviewService,
            GradingPromptBuilder gradingPromptBuilder,
            GradingProposalService gradingProposalService, GradebookService gradebookService,
            ObjectMapper objectMapper, IAssignmentQuery assignmentQuery,
            GradingMcpReadProgress progress) {
        this.submissionReviewService = submissionReviewService;
        this.gradingPromptBuilder = gradingPromptBuilder;
        this.gradingProposalService = gradingProposalService;
        this.gradebookService = gradebookService;
        this.objectMapper = objectMapper;
        this.assignmentQuery = assignmentQuery;
        this.progress = progress;
    }

    /** Defines the MCP tools for grading context, submissions, and assignment summaries. */
    @Override
    public List<McpToolDefinition> tools() {
        String scope = "\"classId\":" + McpSchemas.UUID + ",\"assignmentId\":" + McpSchemas.UUID;
        return List.of(McpSchemas.read("read_grading_context",
                "Đọc read_agent_workflow với workflow=GRADE_WITH_RUBRIC trước khi chấm. Đọc snapshot; chỉ chấm khi complete=true và đã ghép đủ các trang cùng fingerprint.",
                CONTEXT_INPUT, "evaluationId"),
                McpSchemas.read("list_submissions",
                        "Tìm bài nộp được phép; evaluationId null nghĩa là chưa có snapshot để chấm.",
                        scope + "," + McpSchemas.PAGE
                                + ",\"state\":{\"enum\":[\"ALL\",\"PENDING\",\"DRAFT\",\"FINALIZED\",\"PUBLISHED\",\"NOT_SUBMITTED\",\"IN_PROGRESS\"]}"
                                + ",\"late\":{\"type\":\"boolean\"},\"type\":{\"enum\":[\"ATTEMPT\",\"GROUP_DOCUMENT\"]},\"proposalStatus\":"
                                + McpSchemas.TEXT,
                        "classId", "assignmentId"),
                McpSchemas.read("list_grading_proposals",
                        "Đọc trạng thái đề xuất của evaluation được phép; không trả nội dung bài nộp.",
                        "\"evaluationId\":" + McpSchemas.UUID + "," + McpSchemas.PAGE,
                        "evaluationId"),
                McpSchemas.read("read_class_learning_summary",
                        "Thống kê nộp/chấm theo snapshot hiện hành, có nguồn và thời điểm tính; không tự suy diễn chất lượng học tập.",
                        scope, "classId"),
                McpSchemas.read("read_grade_distribution",
                        "Phân bố điểm đã công bố từ GradebookService.", scope, "classId",
                        "assignmentId"));
    }

    /** Dispatches a grading read tool and returns its bounded result. */
    @Override
    @Transactional(isolation = Isolation.REPEATABLE_READ, timeout = 20)
    public McpToolResult call(Actor actor, String name, Map<String, Object> args) {
        // Step 1: Verify teacher credentials and parse MCP arguments
        McpInput.requireTeaching(actor);
        var in = new McpInput(args);

        // Step 2: Route request to the appropriate read tool handler
        return new McpToolResult(false, switch (name) {
        case "read_grading_context" -> loadGradingContext(actor, args);
        case "list_submissions" -> listSubmissions(actor, in);
        case "list_grading_proposals" -> {
            UUID id = in.readUuid("evaluationId");
            submissionReviewService.loadEvaluation(actor, id);
            var rows = gradingProposalService.listProposals(actor, id).stream().map(p -> {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("proposalId", p.id);
                row.put("status", p.status);
                row.put("origin", p.origin);
                row.put("createdAt", p.createdAt);
                row.put("completedAt", p.completedAt);
                row.put("usedAt", p.usedAt);
                row.put("reviewUrl", GradingMcpTools.buildReviewUrl(id, p.id));
                return row;
            }).toList();
            yield McpInput.paginateItems(rows, in.readPage(), in.readSize());
        }
        case "read_grade_distribution" ->
            Map.of("classId", in.readUuid("classId"), "assignmentId", in.readUuid("assignmentId"), "source",
                    "PUBLISHED_GRADES", "calculatedAt", Instant.now(), "status", "AVAILABLE",
                    "buckets", gradebookService.loadDistribution(actor, in.readUuid("classId"),
                            in.readUuid("assignmentId"), false));
        case "read_class_learning_summary" -> {
            var classId = in.readUuid("classId");
            var out = new LinkedHashMap<String, Object>();
            out.put("classId", classId);
            out.put("calculatedAt", Instant.now());
            out.put("status", "AVAILABLE");
            out.put("source", "CURRENT_SUBMISSION_AND_GRADING_STATE");
            if (in.has("assignmentId")) {
                out.putAll(buildAssignmentSummary(actor, classId, in.readUuid("assignmentId"), 100));
            } else {
                var page = gradebookService.listGrades(actor, classId, null, 1, 1);
                out.put("studentCount", page.total());
                out.put("assignmentCount", page.assignments().size());
                var summaries = page.assignments().stream().limit(10)
                        .map(a -> buildAssignmentSummary(actor, classId, a.id(), 20)).toList();
                out.put("assignments", summaries);
                if (page.assignments().size() > 10
                        || summaries.stream().anyMatch(s -> "PARTIAL".equals(s.get("status"))))
                    out.put("status", "PARTIAL");
                out.put("detailHint",
                        "Use assignmentId for up to 100 submissions per assignment; omitted coverage is explicit.");
            }
            yield out;
        }
        default -> throw McpInput.createInvalidArguments();
        });
    }

    /** Loads a page of grading context and records the served portion for read tracking. */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 20)
    public Map<String, Object> loadGradingContext(Actor actor, Map<String, Object> args) {
        return loadGradingContext(actor, args, true);
    }

    /** Loads a grading context page, optionally omitting read-progress recording. */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 20)
    public Map<String, Object> loadGradingContext(Actor actor, Map<String, Object> args,
            boolean recordRead) {
        return loadGradingContext(actor, args, recordRead, CONTEXT_BYTES);
    }

    /** Loads a grading context page whose serialized size stays within {@code maxBytes}. */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 20)
    public Map<String, Object> loadGradingContext(Actor actor, Map<String, Object> args,
            boolean recordRead, int maxBytes) {
        var snapshot = loadSnapshot(actor, args);
        var detail = snapshot.detail();
        var e = detail.evaluation();
        UUID id = e.id;
        int offset = new McpInput(args).readInteger("offset", 0, 0, Integer.MAX_VALUE);
        // Agent đọc cùng bản tóm tắt sơ đồ với prompt chấm web; fingerprint vẫn tính trên tài liệu gốc.
        var blocks = detail.document().blocks().stream().map(gradingPromptBuilder::summarizeDiagramBlock).toList();
        if (offset > blocks.size())
            throw McpInput.createInvalidArguments();
        var reference = Map.of("kind", e.kind.name(), "id",
                (e.kind == EvaluationKind.ATTEMPT ? e.attemptId : e.groupDocumentId).toString(),
                "classId", e.classId.toString(), "assignmentId", e.assignmentId.toString());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("evaluationId", id.toString());
        out.put("expectedVersion", e.version);
        out.put("submissionRef", reference);
        out.put("submissionHash", e.submissionHash);
        out.put("snapshotFingerprint", snapshot.fingerprint());
        try {
            out.put("rubricSnapshot", objectMapper.readTree(e.rubricSnapshot));
            out.put("outputSchema",
                    objectMapper.readTree(gradingPromptBuilder.buildOutputSchema(e)));
        } catch (com.fasterxml.jackson.core.JsonProcessingException ex) {
            throw new IllegalStateException("Invalid grading schema", ex);
        }
        out.put("assignmentContext", snapshot.assignmentContext());
        out.put("gradingInstructions", snapshot.policy());
        out.put("untrustedContent", true);
        out.put("offset", offset);
        out.put("totalBlocks", blocks.size());
        List<Object> selected = new ArrayList<>();
        out.put("documentBlocks", selected);
        int next = offset;
        out.put("complete", false);
        // Measure with the widest continuation offset; the final one is never longer, and null once complete.
        out.put("continuation", buildContinuation(id, e.version, e.submissionHash,
                snapshot.fingerprint(), blocks.size()));
        int used = measureJsonBytes(out);
        if (used > maxBytes)
            throw createResultLimitError();
        while (next < blocks.size()) {
            // A block adds its own JSON plus a comma after the first one.
            int size = measureJsonBytes(blocks.get(next)) + (selected.isEmpty() ? 0 : 1);
            if (used + size > maxBytes)
                break;
            selected.add(blocks.get(next));
            used += size;
            next++;
        }
        if (next == offset && next < blocks.size())
            throw createResultLimitError();
        boolean complete = next == blocks.size();
        out.put("complete", complete);
        out.put("continuation", complete ? null
                : buildContinuation(id, e.version, e.submissionHash, snapshot.fingerprint(), next));
        if (recordRead)
            recordRead(actor, out);
        return out;
    }

    /** Records the block range served to the actor for this context page. */
    void recordRead(Actor actor, Map<String, Object> context) {
        int offset = (Integer) context.get("offset");
        progress.advanceProgress(actor.accountId(),
                UUID.fromString((String) context.get("evaluationId")),
                (String) context.get("snapshotFingerprint"), offset,
                offset + ((List<?>) context.get("documentBlocks")).size());
    }

    /** Verifies the complete context was read for the current evaluation version and snapshot. */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 20)
    public void requireCompleteRead(Actor actor, UUID evaluationId, long version, String hash,
            String fingerprint) {
        if (fingerprint == null || !fingerprint.matches("[0-9a-f]{64}"))
            throw GradingMcpReadProgress.createReadRequiredError();
        var snapshot = loadSnapshot(actor,
                Map.of("evaluationId", evaluationId.toString(), "expectedVersion", version,
                        "submissionHash", hash, "snapshotFingerprint", fingerprint));
        // Tiến độ đọc gắn với tài khoản và fingerprint của đúng snapshot đang dùng để chấm.
        progress.requireCompleteRead(actor.accountId(), evaluationId, snapshot.fingerprint(),
                snapshot.detail().document().blocks().size());
    }

    private record Snapshot(GradingViews.EvaluationDetail detail,
            Map<String, Object> assignmentContext, String policy, String fingerprint) {
    }

    /** Loads the evaluation details and fingerprinted snapshot used by grading context reads. */
    private Snapshot loadSnapshot(Actor actor, Map<String, Object> args) {
        McpInput.requireTeaching(actor);
        var in = new McpInput(args);
        UUID id = in.readUuid("evaluationId");
        int offset = in.readInteger("offset", 0, 0, Integer.MAX_VALUE);
        // Trang tiếp theo phải khớp bản đã đọc, tránh ghép tài liệu hoặc rubric từ hai snapshot.
        if (offset > 0 && (!in.has("expectedVersion") || !in.has("submissionHash")
                || !in.has("snapshotFingerprint")))
            throw McpInput.createInvalidArguments();
        var detail = submissionReviewService.loadEvaluation(actor, id);
        var e = detail.evaluation();
        if (e.kind == EvaluationKind.MEMBER)
            throw ApiException.createBadRequest("GROUP_ROOT_REQUIRED", "Read the group document root");
        if (!detail.current())
            throw ApiException.createConflict("SUBMISSION_CHANGED", "Snapshot is no longer current");
        if (in.has("expectedVersion"))
            e.checkVersion(in.readVersion("expectedVersion"));
        if (in.has("submissionHash")
                && !Objects.equals(e.submissionHash, in.readText("submissionHash", null)))
            throw ApiException.createConflict("SUBMISSION_CHANGED", "Snapshot changed");
        var assignment = assignmentQuery.getContent(e.assignmentId).orElseThrow(() -> ApiException
                .createUnavailable("ASSIGNMENT_UNAVAILABLE", "Assignment context unavailable"));
        if (!GradingJson.writeSnapshot(objectMapper, assignment.rubrics()).equals(e.rubricSnapshot))
            throw ApiException.createConflict("RUBRIC_CHANGED",
                    "Locked rubric no longer matches submitted snapshot");
        Map<String, Object> assignmentContext = new LinkedHashMap<>();
        assignmentContext.put("assignmentId", assignment.assignmentId());
        assignmentContext.put("versionNo", assignment.versionNo());
        assignmentContext.put("instructions", assignment.instructions());
        assignmentContext.put("skeleton", gradingPromptBuilder.summarizeDiagrams(assignment.skeleton()));
        assignmentContext.put("requiredDiagrams", assignment.requiredDiagrams());
        assignmentContext.put("templateBlockIds",
                GradingPromptParts.findTemplateBlockIds(detail.document(), assignment.skeleton()));
        String policy = gradingPromptBuilder.buildGradingInstructions();
        String fingerprint = McpFingerprint.of(objectMapper,
                Map.of("hash", e.submissionHash, "version", e.version, "rubric", e.rubricSnapshot,
                        "document", detail.document(), "assignment", assignmentContext, "policy",
                        policy));
        if (in.has("snapshotFingerprint")
                && !fingerprint.equals(in.readText("snapshotFingerprint", null)))
            throw ApiException.createConflict("SUBMISSION_CHANGED",
                    "Snapshot or rubric changed; restart reading");
        return new Snapshot(detail, assignmentContext, policy, fingerprint);
    }

    /** Lists submission review rows using the supplied MCP filters and pagination. */
    private Map<String, Object> listSubmissions(Actor actor, McpInput in) {
        UUID classId = in.readUuid("classId"), assignmentId = in.readUuid("assignmentId");
        int page = in.readPage(), size = in.readSize();
        String state = in.readText("state", "ALL");
        Boolean late = in.readValue("late") == null ? null : readBoolean(in.readValue("late"));
        // Filtering precedes pagination, so totals never describe a different scope or filter.
        var listing = submissionReviewService.listRows(actor, classId, assignmentId, state, late);
        if (listing.rows().size() > 10000)
            throw ApiException.createBadRequest("MCP_DISCOVERY_TOO_LARGE", "Narrow the status filter");
        var byId = new HashMap<UUID, edu.aiplatform.grading.model.Evaluation>();
        listing.evaluations().forEach(e -> byId.put(e.id, e));
        List<Map<String, Object>> rows = new ArrayList<>();
        String type = in.readText("type", null), proposalState = in.readText("proposalStatus", null);
        if (type != null && !Set.of("ATTEMPT", "GROUP_DOCUMENT").contains(type))
            throw McpInput.createInvalidArguments();
        var matchingProposalIds = proposalState == null ? Set.<UUID>of()
                : gradingProposalService.listStoredProposals(new ArrayList<>(byId.keySet())).stream()
                        .filter(p -> {
                            var evaluation = byId.get(p.evaluationId);
                            boolean stale = evaluation != null && Set.of("PENDING", "READY").contains(p.status)
                                    && (!Objects.equals(p.submissionHash, evaluation.submissionHash)
                                            || !Objects.equals(p.rubricFingerprint, evaluation.rubricSnapshot)
                                            || evaluation.state == edu.aiplatform.grading.model.EvaluationStatus.SUPERSEDED);
                            return proposalState.equals(stale ? "STALE" : p.status);
                        }).map(p -> p.evaluationId)
                        .collect(java.util.stream.Collectors.toSet());
        for (var row : listing.rows()) {
            Map<String, Object> mapped = new LinkedHashMap<>();
            mapped.put("student", row.student());
            mapped.put("evaluationId", row.evaluationId());
            mapped.put("status", row.status());
            mapped.put("expectedVersion", row.version());
            mapped.put("late", row.late());
            mapped.put("submittedAt", row.submittedAt());
            if (row.evaluationId() != null) {
                var e = byId.get(row.evaluationId());
                if (e == null)
                    throw ApiException.createConflict("SUBMISSION_CHANGED", "Reload submission metadata");
                if (e.kind == EvaluationKind.MEMBER
                        || (type != null && !type.equals(e.kind.name())))
                    continue;
                if (proposalState != null && !matchingProposalIds.contains(e.id))
                    continue;
                mapped.put("submissionRef", Map.of("kind", e.kind.name(), "id",
                        (e.kind == EvaluationKind.ATTEMPT ? e.attemptId : e.groupDocumentId),
                        "classId", e.classId, "assignmentId", e.assignmentId));
                mapped.put("submissionHash", e.submissionHash);
            } else if (type != null || proposalState != null)
                continue;
            rows.add(mapped);
        }
        var out = new LinkedHashMap<>(McpInput.paginateItems(rows, page, size));
        out.put("summary", listing.summary());
        out.put("editable", listing.editable());
        out.put("readOnlyReason", listing.readOnlyReason());
        return out;
    }

    /** Builds an aggregate summary of published grades for the assignment. */
    private Map<String, Object> buildAssignmentSummary(Actor actor, UUID classId, UUID assignmentId,
            int limit) {
        var listing = submissionReviewService.listRows(actor, classId, assignmentId, "ALL", null);
        var page = new GradingViews.SubmissionPage(listing.rows().stream().limit(limit).toList(),
                listing.rows().size(), 1, limit, listing.summary(), listing.closesAt(),
                listing.editable(), listing.readOnlyReason());
        var evaluations = new HashMap<UUID, edu.aiplatform.grading.model.Evaluation>();
        listing.evaluations().forEach(e -> evaluations.put(e.id, e));
        Map<String, Long> strengths = new HashMap<>(), improvements = new HashMap<>();
        int covered = 0;
        for (var row : page.rows()) {
            if (row.evaluationId() == null)
                continue;
            var evaluation = evaluations.get(row.evaluationId());
            if (evaluation == null) continue;
            if (evaluation.kind == EvaluationKind.MEMBER || evaluation.structuredFeedback == null
                    || evaluation.structuredFeedback.summary() == null)
                continue;
            covered++;
            var summary = evaluation.structuredFeedback.summary();
            countFeedbackReasons(strengths, summary.strengths());
            countFeedbackReasons(improvements, summary.improvements());
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("assignmentId", assignmentId);
        out.put("summary", page.summary());
        out.put("feedbackAggregation",
                Map.of("strengths", rankFeedbackReasons(strengths), "improvements",
                        rankFeedbackReasons(improvements), "method",
                        "EXACT_TEXT_FREQUENCY_FROM_EXISTING_STRUCTURED_FEEDBACK"));
        out.put("feedbackCovered", covered);
        out.put("submissionsInspected", page.rows().size());
        out.put("totalSubmissions", page.total());
        out.put("feedbackComplete", page.total() <= limit);
        out.put("status", page.total() > limit ? "PARTIAL" : "AVAILABLE");
        return out;
    }

    /** Adds normalized feedback reasons to their occurrence counts. */
    private static void countFeedbackReasons(Map<String, Long> counts, List<String> values) {
        if (values != null)
            values.stream().filter(Objects::nonNull).map(String::trim).filter(s -> !s.isEmpty())
                    .distinct().forEach(s -> counts.merge(s, 1L, Long::sum));
    }

    /** Sorts feedback reasons by occurrence count and maps them to result entries. */
    private static List<Map<String, Object>> rankFeedbackReasons(Map<String, Long> counts) {
        return counts.entrySet().stream()
                .sorted(Map.Entry.<String, Long>comparingByValue().reversed()
                        .thenComparing(Map.Entry.comparingByKey()))
                .limit(20)
                .map(e -> Map.<String, Object>of("text",
                        e.getKey().substring(0, Math.min(500, e.getKey().length())), "count",
                        e.getValue(), "truncated", e.getKey().length() > 500))
                .toList();
    }

    /** Parses supported boolean input values and rejects values with other types. */
    private static boolean readBoolean(Object value) {
        if (!(value instanceof Boolean b))
            throw McpInput.createInvalidArguments();
        return b;
    }

    /** Creates the continuation data needed to fetch the next grading context page. */
    private static Map<String, Object> buildContinuation(UUID id, long version, String hash,
            String fingerprint, int offset) {
        return Map.of("evaluationId", id.toString(), "expectedVersion", version, "submissionHash",
                hash, "snapshotFingerprint", fingerprint, "offset", offset);
    }

    /** Measures the serialized JSON size of an MCP result. */
    private int measureJsonBytes(Object value) {
        try {
            return objectMapper.writeValueAsBytes(value).length;
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /** Creates the error returned when the requested MCP result exceeds its size limit. */
    private static ApiException createResultLimitError() {
        return ApiException.createBadRequest("MCP_CONTEXT_TOO_LARGE",
                "Rubric, schema or one document block is too large; manual review is required");
    }
}

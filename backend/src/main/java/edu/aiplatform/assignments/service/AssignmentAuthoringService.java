package edu.aiplatform.assignments.service;

import edu.aiplatform.assignments.dto.AssignmentViews;

import edu.aiplatform.academics.contract.ClassRef;
import edu.aiplatform.academics.contract.ClassStatus;
import edu.aiplatform.ai.contract.IReferenceMaterial;
import edu.aiplatform.ai.contract.SelectableMaterial;
import edu.aiplatform.assignments.contract.AssignmentScope;
import edu.aiplatform.assignments.contract.AssignmentStatus;
import edu.aiplatform.assignments.contract.BlockType;
import edu.aiplatform.assignments.contract.DiagramType;
import edu.aiplatform.assignments.contract.DocumentBlock;
import edu.aiplatform.assignments.contract.DocumentFiles;
import edu.aiplatform.assignments.contract.DocumentModel;
import edu.aiplatform.assignments.contract.DocumentPart;
import edu.aiplatform.assignments.contract.GradingMode;
import edu.aiplatform.assignments.contract.SubmissionMode;
import edu.aiplatform.assignments.contract.ValidationIssue;
import edu.aiplatform.assignments.contract.ValidationResult;
import edu.aiplatform.assignments.model.Assignment;
import edu.aiplatform.assignments.model.AssignmentOrigin;
import edu.aiplatform.assignments.repository.AssignmentRepository;
import edu.aiplatform.assignments.model.AssignmentRubric;
import edu.aiplatform.assignments.model.PartCalculator;
import edu.aiplatform.files.contract.ArtifactPurpose;
import edu.aiplatform.files.contract.FileRef;
import edu.aiplatform.files.contract.IArtifact;
import edu.aiplatform.identity.contract.Actor;
import edu.aiplatform.identity.contract.ResourceRef;
import edu.aiplatform.shared.error.ApiException;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Danh sách, tạo, soạn đề và khung, rubric, duyệt, xóa (F1–F5, F8, F14). */
@Service
public class AssignmentAuthoringService {

    static final String DEFAULT_TITLE = "Bài tập chưa đặt tên";
    private static final Set<AssignmentStatus> HIDDEN_BY_DEFAULT = Set.of(AssignmentStatus.CLOSED,
            AssignmentStatus.RETIRED);

    private final AssignmentRepository assignments;
    private final RubricService rubricService;
    private final DocumentModelService documentModelService;
    private final AssignmentAccess access;
    private final AssignmentSupport support;
    private final IArtifact artifacts;
    private final IReferenceMaterial materials;
    private final Clock clock;

    public AssignmentAuthoringService(AssignmentRepository assignments, RubricService rubricService,
                                      DocumentModelService documentModelService, AssignmentAccess access,
                                      AssignmentSupport support, IArtifact artifacts,
                                      IReferenceMaterial materials, Clock clock) {
        this.assignments = assignments;
        this.rubricService = rubricService;
        this.documentModelService = documentModelService;
        this.access = access;
        this.support = support;
        this.artifacts = artifacts;
        this.materials = materials;
        this.clock = clock;
    }

    /** F1: bài của lớp và bài của môn chứa lớp (chỉ đọc); mặc định ẩn bài đã đóng, ngưng giao. */
    @Transactional(readOnly = true)
    public AssignmentViews.Page listForClass(Actor actor, UUID classId, Set<AssignmentStatus> statuses,
                                             boolean includeClosed, String query, GradingMode gradingMode) {
        ClassRef ref = access.requireClassManager(actor, classId, "ASSIGNMENT_LIST");
        boolean archived = ref.status() == ClassStatus.ARCHIVED;
        List<Assignment> all = assignments.listForClass(classId, ref.subjectId());
        return buildPage(all, a -> archived || a.scope() == AssignmentScope.SUBJECT, statuses, includeClosed, query,
                gradingMode, support.groupSupported(classId), archived);
    }

    /** F2: bài của môn cho Chủ nhiệm môn. */
    @Transactional(readOnly = true)
    public AssignmentViews.Page listForSubject(Actor actor, UUID subjectId, Set<AssignmentStatus> statuses,
                                               boolean includeClosed, String query, GradingMode gradingMode) {
        access.requireSubjectManager(actor, subjectId, "ASSIGNMENT_LIST");
        boolean archived = support.isSubjectArchived(subjectId);
        return buildPage(assignments.listOfSubject(subjectId), a -> archived, statuses, includeClosed, query, gradingMode,
                false, archived);
    }

    /** F3 bài của lớp (BR-U07-02, 03, 04). */
    @Transactional
    public AssignmentViews.Detail createForClass(Actor actor, UUID classId, AssignmentCommands.Create command) {
        ClassRef ref = access.requireClassManager(actor, classId, "ASSIGNMENT_CREATED");
        if (ref.status() == ClassStatus.ARCHIVED) {
            throw ApiException.createConflict("ASSIGNMENT_READ_ONLY", "Lớp đã lưu trữ, không tạo bài được");
        }
        validateClassModes(command.submissionMode(), command.gradingMode());
        if (command.submissionMode() == SubmissionMode.GROUP && !support.groupSupported(classId)) {
            throw ApiException.createBadRequest("GROUP_NOT_SUPPORTED", "Chưa dùng được bài nhóm cho lớp này");
        }
        return createAssignment(actor, AssignmentScope.CLASS, classId, ref.subjectId(), command);
    }

    /**
     * F3 đề mẫu của môn, Chủ nhiệm môn soạn (BR-U07-02). Đề mẫu không có loại (yêu cầu 2026-11-26): luôn lưu
     * {@code TEMPLATE}, loại gửi lên bị bỏ qua; giảng viên chọn loại khi tạo bài ở lớp từ đề mẫu.
     */
    @Transactional
    public AssignmentViews.Detail createForSubject(Actor actor, UUID subjectId, AssignmentCommands.Create command) {
        access.requireSubjectManager(actor, subjectId, "ASSIGNMENT_CREATED");
        if (support.isSubjectArchived(subjectId)) {
            throw ApiException.createConflict("ASSIGNMENT_READ_ONLY", "Môn đã lưu trữ, không tạo bài được");
        }
        return createAssignment(actor, AssignmentScope.SUBJECT, null, subjectId, command.asTemplate());
    }

    @Transactional(readOnly = true)
    public AssignmentViews.Detail loadAssignment(Actor actor, UUID id) {
        return support.buildDetail(actor, support.loadReadable(actor, id, "ASSIGNMENT_VIEW"), List.of());
    }

    /**
     * F4 bước 2: tiêu đề, hướng dẫn, cài đặt (BR-U07-13, 16, 17). Sơ đồ luôn bật nên {@code diagramEnabled} gửi lên
     * bị bỏ qua (yêu cầu 2026-10-21 thay BR-U07-14).
     */
    @Transactional
    public AssignmentViews.Detail updateDetails(Actor actor, UUID id, AssignmentCommands.Details command) {
        Assignment current = support.lockEditable(actor, id, command.version(), "ASSIGNMENT_UPDATED");
        String title = command.title() == null ? current.title() : normalizeTitle(command.title());
        support.requireUniqueTemplateTitle(current, title);
        String instructions = command.instructions() == null ? current.instructions()
                : normalizeInstructions(command.instructions());
        GradingMode grading = current.scope() == AssignmentScope.SUBJECT ? GradingMode.TEMPLATE
                : command.gradingMode() == null ? current.gradingMode() : command.gradingMode();
        SubmissionMode submission = current.scope() == AssignmentScope.SUBJECT ? SubmissionMode.INDIVIDUAL
                : command.submissionMode() == null ? current.submissionMode() : command.submissionMode();
        if (current.scope() == AssignmentScope.CLASS) {
            validateClassModes(submission, grading);
            if (submission == SubmissionMode.GROUP && current.submissionMode() != SubmissionMode.GROUP
                    && !support.groupSupported(current.classId())) {
                throw ApiException.createBadRequest("GROUP_NOT_SUPPORTED", "Chưa dùng được bài nhóm cho lớp này");
            }
        }
        Map<DiagramType, Integer> required = command.requiredDiagrams() == null ? current.requiredDiagrams()
                : normalizeRequiredDiagrams(command.requiredDiagrams());
        List<UUID> chosen = command.referenceMaterialIds() == null ? current.referenceMaterialIds()
                : resolveMaterials(actor, current, command.referenceMaterialIds());
        boolean activity = command.activityMonitoringEnabled() == null ? current.activityMonitoringEnabled()
                : command.activityMonitoringEnabled();
        String notice = command.activityNotice() == null ? current.activityNotice() : normalizeNotice(command.activityNotice());
        Assignment saved = assignments.saveAssignment(current.changeModes(submission, grading)
                .updateDetails(title, instructions, true, grading, required, chosen, activity, notice, clock.instant()));
        return support.buildDetail(actor, saved, List.of());
    }

    /** F4 bước 4–6: lưu khung, tính lại phần, đồng bộ rubric (BR-U07-10…12, 20; P1). */
    @Transactional
    public AssignmentViews.Detail saveSkeleton(Actor actor, UUID id, AssignmentCommands.Skeleton command) {
        Assignment current = support.lockEditable(actor, id, command.version(), "ASSIGNMENT_SKELETON_SAVED");
        if (command.skeleton() == null || command.skeleton().blocks() == null) {
            throw ApiException.createBadRequest("SKELETON_INVALID", "Khung tài liệu không hợp lệ");
        }
        String instructions = command.instructions() == null ? current.instructions()
                : normalizeInstructions(command.instructions());
        StoredSkeleton stored = storeSkeleton(actor, current, command.skeleton(), instructions, current.title());
        if (command.fromDocx()) {
        }
        return support.buildDetail(actor, stored.saved(), stored.warnings());
    }

    /**
     * Ghi khung nhập từ ảnh/PDF (BR-U07-98): cùng đường lưu với nhập DOCX (kiểm khối, gắn ảnh, tính lại phần, giữ rubric
     * của phần còn khớp); {@code title} khác rỗng thì đổi tên bài trong cùng lần lưu.
     */
    @Transactional
    public AssignmentViews.Detail saveImportedSkeleton(Actor actor, UUID id, long version, DocumentModel skeleton,
                                                       String title) {
        Assignment current = support.lockEditable(actor, id, version, "ASSIGNMENT_IMPORT_APPLIED");
        String nextTitle = title == null || title.isBlank() ? current.title() : normalizeTitle(title);
        StoredSkeleton stored = storeSkeleton(actor, current, skeleton, current.instructions(), nextTitle);
        return support.buildDetail(actor, stored.saved(), stored.warnings());
    }

    private record StoredSkeleton(Assignment saved, int partCount, List<ValidationIssue> warnings) {
    }

    private StoredSkeleton storeSkeleton(Actor actor, Assignment current, DocumentModel skeleton, String instructions,
                                         String title) {
        support.requireUniqueTemplateTitle(current, title);
        DocumentModel pending = DocumentFiles.resolveFiles(current.skeleton(), documentModelService.sanitize(skeleton), null);
        ValidationResult result = documentModelService.validateSkeleton(pending);
        List<ValidationIssue> errors = new ArrayList<>(result.errors());
        if (!current.diagramEnabled()) {
            pending.blocks().stream().filter(b -> b != null && b.type() == BlockType.DIAGRAM).forEach(b -> errors.add(
                    new ValidationIssue("DIAGRAM_DISABLED", b.id(), "Bài chưa bật sơ đồ")));
        }
        if (!errors.isEmpty()) {
            throw AssignmentProblem.createIssuesProblem(HttpStatus.BAD_REQUEST, "SKELETON_INVALID", "Khung tài liệu có lỗi", errors);
        }
        DocumentModel stored = DocumentFiles.resolveFiles(current.skeleton(), pending,
                ref -> artifacts.attach(new FileRef(ref), actor, ArtifactPurpose.DOCUMENT_IMAGE).fileId());
        Instant now = clock.instant();
        List<DocumentPart> parts = PartCalculator.compute(stored);
        Assignment saved = assignments.saveAssignment(current.updateAuthoring(title, instructions, stored, parts, now));
        rubricService.syncParts(saved.id(), parts, now);
        return new StoredSkeleton(saved, parts.size(), result.warnings());
    }

    /** F14 (BR-U07-31): chỉ bài chưa phát hành; rubric, đề xuất AI xóa theo. */
    @Transactional
    public void deleteAssignment(Actor actor, UUID id, long version) {
        Assignment current = support.lockEditable(actor, id, version, "ASSIGNMENT_DELETED");
        if (assignments.deleteAssignment(current.id(), version) != 1) {
            throw AssignmentSupport.createVersionConflictError();
        }
    }

    /**
     * Hoàn tất bài (BR-U07-24, 32; yêu cầu 2026-11-11): kiểm đủ rồi chuyển REVIEWED ("Đã hoàn tất"), lưu bản mới nhất; chỉ
     * bài đã hoàn tất mới xếp lịch giao được. Sửa nội dung, rubric hay cài đặt sau đó thì bài tự về nháp.
     */
    @Transactional
    public AssignmentViews.Detail review(Actor actor, UUID id, long version) {
        Assignment current = support.lockEditable(actor, id, version, "ASSIGNMENT_REVIEWED");
        if (current.status() != AssignmentStatus.DRAFT) {
            throw ApiException.createConflict("ASSIGNMENT_STATUS_INVALID", "Chỉ hoàn tất bài đang nháp");
        }
        List<ValidationIssue> issues = listReadinessIssues(current);
        if (!issues.isEmpty()) {
            throw AssignmentProblem.createIssuesProblem(HttpStatus.CONFLICT, "ASSIGNMENT_NOT_READY", "Bài chưa đủ để hoàn tất", issues);
        }
        Assignment saved = assignments.saveAssignment(current.changeStatus(AssignmentStatus.REVIEWED, clock.instant()));
        return support.buildDetail(actor, saved, List.of());
    }

    /** F5 bước 1: rubric của một phần; bài đã phát hành chỉ xem. */
    @Transactional(readOnly = true)
    public AssignmentViews.Rubric loadRubric(Actor actor, UUID id, String partId) {
        Assignment assignment = support.loadReadable(actor, id, "RUBRIC_VIEW");
        return buildRubricView(actor, assignment, partId);
    }

    /** F5 bước 3–4: ghi đè rubric; bài đã duyệt về nháp (BR-U07-21, 23). */
    @Transactional
    public AssignmentViews.Rubric updateRubric(Actor actor, UUID id, String partId,
                                               AssignmentCommands.RubricUpdate command) {
        Assignment current = support.lockEditable(actor, id, command.version(), "RUBRIC_UPDATED");
        DocumentPart part = findPart(current, partId);
        AssignmentRubric rubric = RubricService.WHOLE.equals(part.partId()) ? rubricService.ensureWhole(current, clock.instant())
                : rubricService.findPartRubric(current, part.partId()).orElseThrow(() -> ApiException.createNotFound("RUBRIC_NOT_FOUND"));
        if (rubric.hasLocked()) {
            throw ApiException.createConflict("RUBRIC_LOCKED", "Rubric đã khóa khi phát hành");
        }
        Instant now = clock.instant();
        rubricService.saveRubric(rubric.replaceCriteria(
                RubricService.normalize(command.criteria(), current.diagramEnabled()), now));
        Assignment saved = assignments.saveAssignment(current.markTouched(now));
        return buildRubricView(actor, saved, part.partId());
    }

    /** Tài liệu tham khảo được chọn (BR-U07-17); chưa có U13 thì rỗng. */
    @Transactional(readOnly = true)
    public List<AssignmentViews.Material> listSelectableMaterials(Actor actor, UUID id) {
        Assignment assignment = support.loadManageable(actor, id, "ASSIGNMENT_MATERIALS_VIEW");
        return mapMaterialViews(listSelectableMaterials(actor, assignment));
    }

    /** Tài liệu tham khảo của lớp khi tạo bài bằng AI, lúc bài chưa có (yêu cầu 2026-11-10). */
    @Transactional(readOnly = true)
    public List<AssignmentViews.Material> listSelectableMaterialsForClass(Actor actor, UUID classId) {
        access.requireClassManager(actor, classId, "ASSIGNMENT_MATERIALS_VIEW");
        return mapMaterialViews(listSelectableMaterials(actor, ResourceRef.courseClass(classId)));
    }

    /** Tài liệu tham khảo của môn khi tạo đề mẫu bằng AI, lúc bài chưa có (yêu cầu 2026-11-10). */
    @Transactional(readOnly = true)
    public List<AssignmentViews.Material> listSelectableMaterialsForSubject(Actor actor, UUID subjectId) {
        access.requireSubjectManager(actor, subjectId, "ASSIGNMENT_MATERIALS_VIEW");
        return mapMaterialViews(listSelectableMaterials(actor, ResourceRef.subject(subjectId)));
    }

    private static List<AssignmentViews.Material> mapMaterialViews(List<SelectableMaterial> list) {
        return list.stream().map(m -> new AssignmentViews.Material(m.materialId(), m.title(), m.hasText())).toList();
    }

    /** Trang xem sơ đồ (link trong DOCX); trang tự kiểm quyền đọc bài. */
    @Transactional(readOnly = true)
    public AssignmentViews.Diagram loadDiagram(Actor actor, UUID id, UUID blockId) {
        Assignment assignment = support.loadReadable(actor, id, "ASSIGNMENT_DIAGRAM_VIEW");
        DocumentBlock block = assignment.skeleton().blocks().stream()
                .filter(b -> blockId.equals(b.id()) && b.type() == BlockType.DIAGRAM).findFirst()
                .orElseThrow(() -> ApiException.createNotFound("DIAGRAM_NOT_FOUND"));
        return new AssignmentViews.Diagram(assignment.id(), blockId, assignment.title(),
                block.content().path("diagramType").asText(), block.content().path("alt").asText(""),
                block.content().path("xml").asText(""), block.content().path("svgPreview").asText(null));
    }

    /** Ảnh trong khung: kiểm quyền đọc bài rồi cấp link tải 5 phút của U03. */
    @Transactional(readOnly = true)
    public String resolveImageUrl(Actor actor, UUID id, UUID blockId) {
        Assignment assignment = support.loadReadable(actor, id, "ASSIGNMENT_IMAGE_VIEW");
        String fileId = DocumentFiles.fileId(assignment.skeleton(), blockId)
                .orElseThrow(() -> ApiException.createNotFound("IMAGE_NOT_FOUND"));
        return artifacts.issueDownloadToken(fileId, actor.accountId()).url();
    }

    /** Lỗi chặn duyệt, phát hành (BR-U07-24, 32). */
    List<ValidationIssue> listReadinessIssues(Assignment assignment) {
        List<ValidationIssue> issues = new ArrayList<>();
        if (assignment.title() == null || assignment.title().isBlank()) {
            issues.add(new ValidationIssue("TITLE_REQUIRED", null, "Bài cần tiêu đề"));
        }
        ValidationResult skeleton = documentModelService.validateSkeleton(assignment.skeleton());
        // Mục chưa đặt tên vẫn có số của trình soạn nên không chặn (yêu cầu 2026-12-03); HEADING_EMPTY chỉ là cảnh báo.
        issues.addAll(skeleton.errors());
        if (!assignment.diagramEnabled()) {
            assignment.skeleton().blocks().stream().filter(b -> b.type() == BlockType.DIAGRAM).forEach(b -> issues.add(
                    new ValidationIssue("DIAGRAM_DISABLED", b.id(), "Bài chưa bật sơ đồ")));
        }
        issues.addAll(rubricService.listReadinessIssues(assignment));
        // Đề mẫu của môn không thuộc lớp nào: lớp nhận bản copy mới kiểm bài nhóm.
        if (assignment.submissionMode() == SubmissionMode.GROUP && assignment.scope() == AssignmentScope.CLASS
                && !support.groupSupported(assignment.classId())) {
            issues.add(new ValidationIssue("GROUP_NOT_SUPPORTED", null, "Chưa dùng được bài nhóm cho lớp này"));
        }
        if (assignment.activityMonitoringEnabled()) {
            if (assignment.activityNotice() == null || assignment.activityNotice().isBlank()) {
                issues.add(new ValidationIssue("ACTIVITY_NOTICE_REQUIRED", null,
                        "Cần lời báo cho sinh viên khi bật ghi nhận hoạt động"));
            }
        }
        return issues;
    }

    private AssignmentViews.Detail createAssignment(Actor actor, AssignmentScope scope, UUID classId, UUID subjectId,
                                          AssignmentCommands.Create command) {
        Instant now = clock.instant();
        DocumentModel skeleton = new DocumentModel(List.of());
        List<DocumentPart> parts = PartCalculator.compute(skeleton);
        String title = command.title() == null || command.title().isBlank() ? DEFAULT_TITLE : normalizeTitle(command.title());
        if (scope == AssignmentScope.SUBJECT) {
            if (command.title() == null || command.title().isBlank()) {
                title = support.resolveTemplateTitle(subjectId, title);
            } else {
                support.requireUniqueTemplateTitle(subjectId, title, null);
            }
        }
        Assignment assignment = new Assignment(UUID.randomUUID(), scope, classId, subjectId, null,
                AssignmentOrigin.MANUAL, 1, command.submissionMode(), true, command.gradingMode(),
                title, "", skeleton, parts, Map.of(), List.of(), false, null, AssignmentStatus.DRAFT, null, null, null,
                null, null, actor.accountId(), now, now, 0);
        assignments.insert(assignment);
        rubricService.syncParts(assignment.id(), parts, now);
        return support.buildDetail(actor, assignment, List.of());
    }

    private AssignmentViews.Page buildPage(List<Assignment> all, Predicate<Assignment> readOnly,
                                      Set<AssignmentStatus> statuses, boolean includeClosed, String query,
                                      GradingMode gradingMode, boolean groupSupported, boolean archived) {
        if (query != null && query.length() > 200) {
            throw ApiException.createBadRequest("INVALID_QUERY", "Từ khóa tối đa 200 ký tự");
        }
        Map<AssignmentStatus, Long> counts = new EnumMap<>(AssignmentStatus.class);
        all.forEach(a -> counts.merge(a.status(), 1L, Long::sum));
        String needle = query == null ? "" : query.strip().toLowerCase(Locale.ROOT);
        boolean explicit = statuses != null && !statuses.isEmpty();
        int hidden = 0;
        List<AssignmentViews.Row> rows = new ArrayList<>();
        for (Assignment a : all) {
            if (gradingMode != null && a.gradingMode() != gradingMode) {
                continue;
            }
            if (!needle.isEmpty() && !a.title().toLowerCase(Locale.ROOT).contains(needle)) {
                continue;
            }
            if (explicit && !statuses.contains(a.status())) {
                continue;
            }
            if (!explicit && !includeClosed && HIDDEN_BY_DEFAULT.contains(a.status())) {
                hidden++;
                continue;
            }
            rows.add(support.buildRow(a, readOnly.test(a)));
        }
        return new AssignmentViews.Page(List.copyOf(rows), hidden, counts, groupSupported, archived);
    }

    private AssignmentViews.Rubric buildRubricView(Actor actor, Assignment assignment, String partId) {
        DocumentPart part = findPart(assignment, partId);
        // Toàn bài của bài cũ chưa có thì coi như trống (tạo khi sửa lần đầu).
        AssignmentRubric rubric = rubricService.findPartRubric(assignment, part.partId())
                .or(() -> RubricService.WHOLE.equals(part.partId())
                        ? java.util.Optional.of(AssignmentRubric.createEmptyRubric(assignment.id(), RubricService.WHOLE, clock.instant()))
                        : java.util.Optional.empty())
                .orElseThrow(() -> ApiException.createNotFound("RUBRIC_NOT_FOUND"));
        boolean editable = assignment.canEdit() && !rubric.hasLocked() && access.canManage(actor, assignment)
                && !access.isOwnerArchived(assignment);
        return new AssignmentViews.Rubric(rubric.id(), assignment.id(), part.partId(), part.title(), rubric.criteria(),
                rubric.totalPoints(), rubric.hasLocked(), rubric.complete(), assignment.diagramEnabled(), editable,
                assignment.version());
    }

    private static DocumentPart findPart(Assignment assignment, String partId) {
        if (RubricService.WHOLE.equals(partId) && RubricService.hasWhole(assignment.parts())) {
            return RubricService.createWholePart();
        }
        return assignment.parts().stream().filter(p -> p.partId().equals(partId)).findFirst()
                .orElseThrow(() -> ApiException.createNotFound("PART_NOT_FOUND"));
    }

    private List<UUID> resolveMaterials(Actor actor, Assignment assignment, List<UUID> requested) {
        Set<UUID> unique = new LinkedHashSet<>(requested);
        if (unique.size() > Assignment.MATERIALS_MAX) {
            throw ApiException.createBadRequest("TOO_MANY_MATERIALS", "Gắn tối đa 10 tài liệu tham khảo");
        }
        if (unique.isEmpty()) {
            return List.of();
        }
        Set<UUID> allowed = listSelectableMaterials(actor, assignment).stream().map(SelectableMaterial::materialId)
                .collect(Collectors.toSet());
        if (!allowed.containsAll(unique)) {
            throw ApiException.createBadRequest("MATERIAL_NOT_ALLOWED", "Có tài liệu ngoài phạm vi của bài");
        }
        return List.copyOf(unique);
    }

    private List<SelectableMaterial> listSelectableMaterials(Actor actor, Assignment assignment) {
        return listSelectableMaterials(actor, assignment.scope() == AssignmentScope.CLASS
                ? ResourceRef.courseClass(assignment.classId()) : ResourceRef.subject(assignment.subjectId()));
    }

    private List<SelectableMaterial> listSelectableMaterials(Actor actor, ResourceRef scope) {
        try {
            List<SelectableMaterial> list = materials.listSelectable(actor, scope);
            return list == null ? List.of() : list;
        } catch (RuntimeException e) {
            return List.of();
        }
    }

    static Map<DiagramType, Integer> normalizeRequiredDiagrams(Map<DiagramType, Integer> requested) {
        Map<DiagramType, Integer> out = new EnumMap<>(DiagramType.class);
        requested.forEach((type, count) -> {
            if (type == null || count == null || count < 1 || count > Assignment.REQUIRED_DIAGRAM_MAX) {
                throw ApiException.createBadRequest("REQUIRED_DIAGRAMS_INVALID", "Số sơ đồ bắt buộc mỗi loại từ 1 đến 20");
            }
            out.put(type, count);
        });
        return out;
    }

    /** Bài của lớp phải có loại thật: đề mẫu ({@code TEMPLATE}) chỉ có ở môn. */
    static void validateClassModes(SubmissionMode submissionMode, GradingMode gradingMode) {
        validateModes(submissionMode, gradingMode);
        if (gradingMode == GradingMode.TEMPLATE) {
            throw ApiException.createBadRequest("MODE_INVALID", "Bài của lớp chọn Graded hoặc Practice");
        }
    }

    static void validateModes(SubmissionMode submissionMode, GradingMode gradingMode) {
        if (submissionMode == null || gradingMode == null) {
            throw ApiException.createBadRequest("MODE_REQUIRED", "Chọn hình thức và chế độ của bài");
        }
        if (submissionMode == SubmissionMode.GROUP && gradingMode != GradingMode.GRADED) {
            throw ApiException.createBadRequest("GROUP_MUST_BE_GRADED", "Bài nhóm chỉ có chế độ Graded");
        }
    }

    static String normalizeTitle(String value) {
        // Tiêu đề đi vào tiêu đề email, tên tệp xuất: ký tự điều khiển (xuống dòng, NUL) đổi thành khoảng trắng (W4-05).
        String title = value == null ? "" : value.replaceAll("\\p{Cntrl}+", " ").strip();
        if (title.isEmpty() || title.length() > Assignment.TITLE_MAX) {
            throw ApiException.createBadRequest("TITLE_INVALID", "Tiêu đề từ 1 đến 200 ký tự");
        }
        return title;
    }

    static String normalizeInstructions(String value) {
        if (value.length() > Assignment.INSTRUCTIONS_MAX) {
            throw ApiException.createBadRequest("INSTRUCTIONS_TOO_LONG", "Hướng dẫn tối đa 20.000 ký tự");
        }
        return value;
    }

    static String normalizeNotice(String value) {
        String notice = value.strip();
        if (notice.length() > Assignment.NOTICE_MAX) {
            throw ApiException.createBadRequest("NOTICE_TOO_LONG", "Lời báo tối đa 1.000 ký tự");
        }
        return notice.isEmpty() ? null : notice;
    }
}

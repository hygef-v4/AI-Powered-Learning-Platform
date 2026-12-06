package edu.aiplatform.assignments.service;

import edu.aiplatform.assignments.dto.AssignmentViews;

import edu.aiplatform.assignments.contract.BlockOrigin;
import edu.aiplatform.assignments.contract.BlockType;
import edu.aiplatform.assignments.contract.CriterionKind;
import edu.aiplatform.assignments.contract.RubricCriterion;
import edu.aiplatform.assignments.contract.RubricItem;
import edu.aiplatform.assignments.contract.DocumentBlock;
import edu.aiplatform.assignments.contract.DocumentModel;
import edu.aiplatform.assignments.contract.DocumentPart;
import edu.aiplatform.assignments.contract.DocxImportPreview;
import edu.aiplatform.assignments.contract.IDiagramLinker;
import edu.aiplatform.assignments.contract.IDiagramResolver;
import edu.aiplatform.assignments.contract.DiagramPngs;
import edu.aiplatform.assignments.contract.IDocx;
import edu.aiplatform.assignments.model.Assignment;
import edu.aiplatform.assignments.repository.AssignmentRepository;
import edu.aiplatform.assignments.model.AssignmentRubric;
import edu.aiplatform.shared.error.ApiException;
import edu.aiplatform.files.contract.IArtifact;
import edu.aiplatform.identity.contract.Actor;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Cài {@link IDocx} cho U08, U12 và xuất, nhập DOCX của đề (F7; BR-U07-60…62). */
@Service
public class DocxService implements IDocx {

    private final DocxExporter exporter;
    private final DocxImporter importer;
    private final AssignmentSupport support;
    private final AssignmentAccess access;
    private final RubricService rubricService;
    private final DocumentModelService documentModelService;
    private final AssignmentRepository assignments;
    private final String publicUrl;

    public DocxService(IArtifact artifacts, AssignmentSupport support, AssignmentAccess access, RubricService rubricService,
                       DocumentModelService documentModelService,
                       AssignmentRepository assignments,
                       @Value("${platform.assignments.public-url:http://localhost:8088}") String publicUrl) {
        this.exporter = new DocxExporter(artifacts);
        this.importer = new DocxImporter(artifacts);
        this.support = support;
        this.access = access;
        this.rubricService = rubricService;
        this.documentModelService = documentModelService;
        this.assignments = assignments;
        this.publicUrl = publicUrl.endsWith("/") ? publicUrl.substring(0, publicUrl.length() - 1) : publicUrl;
    }

    @Override
    public byte[] export(DocumentModel document, String title, IDiagramLinker diagramLinker) {
        return exporter.export(title, null, document, diagramLinker);
    }

    @Override
    public DocxImportPreview importPreview(Actor actor, byte[] docx, BlockOrigin origin, boolean diagramEnabled,
                                           IDiagramResolver diagramResolver) {
        DocxImportPreview preview = importer.preview(actor, docx, origin, diagramEnabled, diagramResolver);
        return new DocxImportPreview(documentModelService.sanitize(preview.document()), preview.warnings());
    }

    /** F7 xuất đề: người đọc được bài; không lưu file. Rubric xuất riêng ({@link #exportRubric}, yêu cầu 2026-10-22). */
    @Transactional(readOnly = true)
    public Export exportAssignment(Actor actor, UUID id) {
        return exportAssignment(actor, id, Map.of());
    }

    /** {@code diagramPngs}: ảnh sơ đồ trình duyệt vẽ cho sơ đồ chưa có ảnh lưu sẵn ({@link DiagramPngs}). */
    @Transactional(readOnly = true)
    public Export exportAssignment(Actor actor, UUID id, Map<String, String> diagramPngs) {
        Assignment assignment = support.loadReadable(actor, id, "ASSIGNMENT_DOCX_EXPORTED");
        // Không xuất phần hướng dẫn cũ (instructions): trang soạn không hiện nó nên tệp tải về cũng không có chữ lạ dưới
        // tên bài (yêu cầu 2026-11-12).
        byte[] bytes = exporter.export(assignment.title(), null, DiagramPngs.fillMissing(assignment.skeleton(), diagramPngs),
                createLinker(assignment.id()));
        return new Export(buildFileName(assignment.title()), bytes);
    }

    /** Rubric các phần thành một tệp DOCX riêng, theo thứ tự phần; người đọc được bài (sinh viên không đọc được). */
    @Transactional(readOnly = true)
    public Export exportRubric(Actor actor, UUID id) {
        Assignment assignment = support.loadReadable(actor, id, "ASSIGNMENT_RUBRIC_EXPORTED");
        Map<String, AssignmentRubric> byPart = rubricService.listRubricModels(assignment.id()).stream()
                .collect(Collectors.toMap(AssignmentRubric::partId, r -> r, (a, b) -> a));
        // Mọi chỗ có thể có rubric đều có mục (yêu cầu 2026-11-29): phần chưa có mục chấm thì bảng một dòng trống, để tệp
        // tải về dùng làm mẫu nhập rubric.
        List<DocxExporter.RubricSection> sections = new ArrayList<>();
        for (RubricTarget target : listRubricTargets(assignment)) {
            AssignmentRubric rubric = byPart.get(target.partId());
            List<RubricCriterion> criteria = rubric == null || rubric.criteria() == null ? List.of() : rubric.criteria();
            sections.add(new DocxExporter.RubricSection(target.title(), criteria,
                    criteria.isEmpty() ? null : rubric.totalPoints()));
        }
        String title = assignment.title() == null ? "" : assignment.title();
        return new Export(buildFileName("Rubric - " + title), exporter.exportRubric(title, sections));
    }

    /** Một chỗ có thể có rubric: Toàn bài (khi đề có câu hỏi) rồi từng phần theo thứ tự, tiêu đề như trong tệp rubric. */
    private record RubricTarget(String partId, String title, List<String> aliases) {
    }

    private static List<RubricTarget> listRubricTargets(Assignment assignment) {
        List<RubricTarget> out = new ArrayList<>();
        List<DocumentPart> parts = assignment.parts() == null ? List.of() : assignment.parts();
        if (RubricService.hasWhole(parts)) {
            out.add(new RubricTarget(RubricService.WHOLE, RubricService.WHOLE_TITLE, List.of("Whole assignment")));
        }
        Map<UUID, String> numbered = numberHeadings(assignment);
        for (DocumentPart part : parts) {
            String title = part.title() == null ? "" : part.title();
            String last = title.contains(" › ") ? title.substring(title.lastIndexOf(" › ") + 3) : title;
            out.add(new RubricTarget(part.partId(), numbered.getOrDefault(part.headingBlockId(), title),
                    List.of(title, last)));
        }
        // Số chỉ ghi tầng của mục (yêu cầu 2026-12-06) nên hai phần có thể cùng tiêu đề ("1." dưới I và dưới II): phần trùng
        // dùng tên đầy đủ có mục cha ("I. › 1.") để tệp rubric vẫn khớp đúng phần.
        Map<String, Long> counts = out.stream().collect(java.util.stream.Collectors.groupingBy(
                target -> RubricDocxReader.normalize(target.title()), java.util.stream.Collectors.counting()));
        for (int i = 0; i < out.size(); i++) {
            RubricTarget target = out.get(i);
            if (counts.get(RubricDocxReader.normalize(target.title())) > 1 && !target.aliases().isEmpty()) {
                out.set(i, new RubricTarget(target.partId(), target.aliases().get(0), target.aliases()));
            }
        }
        return out;
    }

    /**
     * Nhập rubric từ tệp theo mẫu tải xuống (yêu cầu 2026-11-29): chỉ đọc, không lưu; trang soạn đưa mục chấm vào thẻ rubric
     * của từng phần rồi tự lưu như khi sửa tay (rubric đã khóa vẫn bị chặn khi lưu). Phần khớp theo tiêu đề có số (I.1. Tên),
     * tên phần, rồi theo số đầu tiêu đề khi tên đã đổi.
     */
    @Transactional(readOnly = true)
    public AssignmentViews.RubricImport importRubric(Actor actor, UUID id, byte[] docx) {
        Assignment assignment = support.loadManageable(actor, id, "ASSIGNMENT_RUBRIC_IMPORTED");
        access.requireOwnerWritable(assignment);
        List<RubricTarget> targets = listRubricTargets(assignment);
        List<AssignmentViews.RubricImportWarning> warnings = new ArrayList<>();
        Map<String, AssignmentViews.RubricImportPart> matched = new java.util.LinkedHashMap<>();
        List<RubricDocxReader.Section> sections = RubricDocxReader.read(docx);
        if (sections.isEmpty()) {
            warnings.add(new AssignmentViews.RubricImportWarning("NO_SECTIONS", null, null, null));
        }
        for (RubricDocxReader.Section section : sections) {
            RubricTarget target = matchTarget(targets, section.title());
            if (target == null) {
                warnings.add(new AssignmentViews.RubricImportWarning("UNMATCHED_SECTION", section.title(), null, null));
                continue;
            }
            if (matched.containsKey(target.partId())) {
                warnings.add(new AssignmentViews.RubricImportWarning("DUPLICATE_SECTION", section.title(), null, null));
                continue;
            }
            List<RubricCriterion> criteria = new ArrayList<>();
            for (RubricDocxReader.Row row : section.rows()) {
                if (row.text().isEmpty()) {
                    warnings.add(new AssignmentViews.RubricImportWarning("MISSING_TEXT", target.title(), row.rowNo(), row.rawPoints()));
                    continue;
                }
                if (row.points() == null) {
                    warnings.add(new AssignmentViews.RubricImportWarning(row.rawPoints().isEmpty() ? "MISSING_POINTS" : "INVALID_POINTS",
                            target.title(), row.rowNo(), row.rawPoints()));
                }
                String text = row.text();
                criteria.add(new RubricCriterion(UUID.randomUUID(), text.length() > 200 ? text.substring(0, 200) : text, "",
                        CriterionKind.TEXT, List.of(new RubricItem(UUID.randomUUID(), text, row.points()))));
            }
            matched.put(target.partId(), new AssignmentViews.RubricImportPart(target.partId(), target.title(), List.copyOf(criteria)));
        }
        return new AssignmentViews.RubricImport(List.copyOf(matched.values()), List.copyOf(warnings));
    }

    private static RubricTarget matchTarget(List<RubricTarget> targets, String title) {
        String wanted = RubricDocxReader.normalize(title);
        if (wanted.isEmpty()) {
            return null;
        }
        for (RubricTarget target : targets) {
            if (RubricDocxReader.normalize(target.title()).equals(wanted)) {
                return target;
            }
        }
        for (RubricTarget target : targets) {
            for (String alias : target.aliases()) {
                if (RubricDocxReader.normalize(alias).equals(wanted)) {
                    return target;
                }
            }
        }
        // Tên câu đã đổi: khớp theo số đầu tiêu đề (I., 1., a.). Mỗi mục chỉ ghi số tầng mình (yêu cầu 2026-12-06) nên
        // "1." có thể nằm dưới nhiều mục cha: số trùng nhiều phần thì không đoán, để người soạn thấy cảnh báo.
        String number = leadingNumber(wanted);
        RubricTarget found = null;
        if (number != null) {
            for (RubricTarget target : targets) {
                if (number.equals(leadingNumber(RubricDocxReader.normalize(target.title())))) {
                    if (found != null) {
                        return null;
                    }
                    found = target;
                }
            }
        }
        return found;
    }

    private static String leadingNumber(String normalized) {
        int space = normalized.indexOf(' ');
        String token = space < 0 ? normalized : normalized.substring(0, space);
        return token.matches("([0-9]+|[ivxlcdm]+|[a-z]{1,2})(\\.([0-9]+|[ivxlcdm]+|[a-z]{1,2}))*\\.?") && token.endsWith(".")
                ? token : null;
    }

    /** Tiêu đề từng câu hỏi kèm số như trong tệp đề (I., 1.); câu chưa đặt tên chỉ có số. */
    private static Map<UUID, String> numberHeadings(Assignment assignment) {
        Map<UUID, String> out = new java.util.HashMap<>();
        if (assignment.skeleton() == null || assignment.skeleton().blocks() == null) {
            return out;
        }
        DocxExporter.SectionNumbers numbers = new DocxExporter.SectionNumbers();
        for (DocumentBlock block : assignment.skeleton().blocks()) {
            int level = edu.aiplatform.assignments.model.PartCalculator.resolveHeadingLevel(block);
            if (level > 0) {
                out.put(block.id(), (numbers.nextNumber(level) + " " + block.content().path("text").asText("")).strip());
            }
        }
        return out;
    }

    /** F7 nhập: bài nháp, đọc trong bộ nhớ; sơ đồ theo mã chỉ lấy khi người nhập đọc được bài nguồn. */
    @Transactional(readOnly = true)
    public AssignmentViews.ImportPreview importAssignment(Actor actor, UUID id, byte[] docx) {
        Assignment assignment = support.loadManageable(actor, id, "ASSIGNMENT_DOCX_IMPORTED");
        access.requireOwnerWritable(assignment);
        if (!assignment.canEdit()) {
            throw ApiException.createConflict("ASSIGNMENT_NOT_EDITABLE",
                    "Bài đã phát hành, không nhập DOCX được");
        }
        DocxImportPreview preview = importPreview(actor, docx, BlockOrigin.TEACHER, assignment.diagramEnabled(),
                ref -> resolve(actor, ref));
        List<DocumentBlock> blocks = preview.document().blocks();
        int headings = (int) blocks.stream().filter(b -> b.type() == BlockType.HEADING).count();
        int images = (int) blocks.stream().filter(b -> b.type() == BlockType.IMAGE).count();
        int diagrams = (int) blocks.stream().filter(b -> b.type() == BlockType.DIAGRAM).count();
        return new AssignmentViews.ImportPreview(preview.document(), preview.warnings(), headings, images, diagrams);
    }

    /** Mã {@code assignmentId/blockId}: chỉ khi người nhập đọc được bài nguồn (BR-U07-61). */
    Optional<String> resolve(Actor actor, String ref) {
        String[] parts = ref.split("/");
        if (parts.length != 2) {
            return Optional.empty();
        }
        try {
            UUID assignmentId = UUID.fromString(parts[0]);
            UUID blockId = UUID.fromString(parts[1]);
            return assignments.findAssignment(assignmentId).filter(a -> access.canRead(actor, a))
                    .flatMap(a -> a.skeleton().blocks().stream()
                            .filter(b -> blockId.equals(b.id()) && b.type() == BlockType.DIAGRAM).findFirst())
                    .map(b -> b.content().path("xml").asText(null));
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
    }

    IDiagramLinker createLinker(UUID assignmentId) {
        return new IDiagramLinker() {
            @Override
            public String linkFor(UUID blockId) {
                return assignmentId + "/" + blockId;
            }

            @Override
            public String viewUrlFor(UUID blockId) {
                return publicUrl + "/assignments/" + assignmentId + "/diagrams/" + blockId;
            }
        };
    }

    static String buildFileName(String title) {
        String base = title == null ? "bai-tap" : title.replaceAll("[\\\\/:*?\"<>|\\r\\n]+", " ").strip();
        if (base.isEmpty()) {
            base = "bai-tap";
        }
        return (base.length() > 120 ? base.substring(0, 120) : base) + ".docx";
    }

    public record Export(String fileName, byte[] bytes) {
    }
}

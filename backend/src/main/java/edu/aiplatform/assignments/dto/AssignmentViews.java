package edu.aiplatform.assignments.dto;

import com.fasterxml.jackson.databind.JsonNode;
import edu.aiplatform.academics.contract.ClassStatus;
import edu.aiplatform.assignments.contract.AssignmentScope;
import edu.aiplatform.assignments.contract.AssignmentStatus;
import edu.aiplatform.assignments.contract.DiagramType;
import edu.aiplatform.assignments.contract.DocumentModel;
import edu.aiplatform.assignments.contract.GradingMode;
import edu.aiplatform.assignments.contract.RubricCriterion;
import edu.aiplatform.assignments.contract.SubmissionMode;
import edu.aiplatform.assignments.contract.ValidationIssue;
import edu.aiplatform.assignments.model.AssignmentOrigin;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Dữ liệu trả về API U07 (domain-entities mục 6). Khung trả cho frontend không có {@code fileId} của ảnh. */
public final class AssignmentViews {

    private AssignmentViews() {
    }

    public record Row(UUID id, AssignmentScope scope, UUID classId, UUID subjectId, String title,
                      SubmissionMode submissionMode, GradingMode gradingMode, boolean diagramEnabled,
                      AssignmentStatus status, int versionNo, AssignmentOrigin origin, Instant opensAt,
                      Instant closesAt, Instant lateUntil, Integer maxAttempts, Instant createdAt, Instant updatedAt,
                      boolean readOnly) {
    }

    public record Page(List<Row> items, int hiddenCount, Map<AssignmentStatus, Long> counts, boolean groupSupported,
                       boolean ownerArchived) {
    }

    public record Part(String partId, UUID headingBlockId, List<UUID> ancestorHeadingIds, String title, UUID rubricId,
                       int criteriaCount, BigDecimal totalPoints, boolean rubricComplete, boolean locked) {
    }

    public record Permissions(boolean canManage, boolean canEditContent, boolean canChangeSchedule,
                              boolean canRetire, boolean canDelete, boolean canReview, boolean canPublish,
                              boolean canClone, boolean canCreateVersion, boolean ownerArchived) {
    }

    public record Detail(UUID id, AssignmentScope scope, UUID classId, UUID subjectId, String ownerName,
                         UUID sourceAssignmentId, AssignmentOrigin origin, int versionNo,
                         SubmissionMode submissionMode, boolean diagramEnabled, GradingMode gradingMode, String title,
                         String instructions, DocumentModel skeleton, List<Part> parts, BigDecimal totalPoints,
                         Map<DiagramType, Integer> requiredDiagrams, List<UUID> referenceMaterialIds,
                         boolean activityMonitoringEnabled, String activityNotice,
                         AssignmentStatus status, Instant opensAt, Instant closesAt, Instant lateUntil,
                         Integer maxAttempts, String retiredReason, Instant createdAt, Instant updatedAt, long version,
                         Permissions permissions, boolean groupSupported, List<ValidationIssue> warnings) {
        @com.fasterxml.jackson.annotation.JsonProperty("maxAiGradingRubricItems")
        public int maxAiGradingRubricItems() {
            return edu.aiplatform.ai.contract.AiGradingLimits.MAX_RUBRIC_ITEMS;
        }
    }

    public record Rubric(UUID rubricId, UUID assignmentId, String partId, String partTitle,
                         List<RubricCriterion> criteria, BigDecimal totalPoints, boolean locked, boolean complete,
                         boolean diagramEnabled, boolean editable, long assignmentVersion) {
    }

    /**
     * Một nhóm bài để copy: {@code kind = CLASS} là một lớp mình dạy ({@code classId} là lớp), {@code SUBJECT} là bài của
     * cùng môn ({@code classId} là mã môn dùng làm khóa nhóm, {@code status} rỗng). {@code term}: học kỳ của lớp nguồn
     * (D-U04-05), rỗng với nguồn môn.
     */
    public record CopySource(UUID classId, String code, String name, ClassStatus status, List<Row> assignments,
                             String kind, String term) {
        public CopySource(UUID classId, String code, String name, ClassStatus status, List<Row> assignments,
                          String kind) {
            this(classId, code, name, status, assignments, kind, null);
        }

        public CopySource(UUID classId, String code, String name, ClassStatus status, List<Row> assignments) {
            this(classId, code, name, status, assignments, "CLASS", null);
        }
    }

    public record Diagram(UUID assignmentId, UUID blockId, String assignmentTitle, String diagramType, String alt,
                          String xml, String svgPreview) {
    }

    public record AiDraft(UUID draftId, UUID assignmentId, String origin, String status, UUID taskId,
                          JsonNode proposal, JsonNode provenance, String safeError, long baseVersion,
                          Instant createdAt, Instant decidedAt) {
    }

    /**
     * Đề mẫu chọn được khi soạn bằng AI: bài của môn do chủ nhiệm môn tạo (yêu cầu 2026-11-09) hoặc đề cũ người soạn
     * quản lý được (yêu cầu 2026-11-12); {@code subjectTemplate} phân biệt hai nhóm. {@code createdAt} hiện cạnh tên để
     * phân biệt đề cùng tên (yêu cầu 2026-11-27).
     */
    public record AiTemplateOption(UUID assignmentId, String title, boolean subjectTemplate, Instant createdAt) {
    }

    public record AiSourcePreview(String fileName, String previewText, int extractedChars, boolean truncated) {
    }

    public record ImportPreview(DocumentModel document, List<ValidationIssue> warnings, int headingCount,
                                int imageCount, int diagramCount) {
    }

    /**
     * Rubric đọc từ tệp DOCX (yêu cầu 2026-11-29), chưa lưu: {@code parts} là các phần khớp được tiêu đề trong tệp, mỗi phần
     * một danh sách mục chấm thay cho rubric đang có; {@code warnings} báo phần không khớp, dòng thiếu điểm.
     */
    public record RubricImport(List<RubricImportPart> parts, List<RubricImportWarning> warnings) {
    }

    public record RubricImportPart(String partId, String title, List<edu.aiplatform.assignments.contract.RubricCriterion> criteria) {
    }

    /** {@code code}: UNMATCHED_SECTION, DUPLICATE_SECTION, MISSING_POINTS, INVALID_POINTS, MISSING_TEXT, NO_SECTIONS. */
    public record RubricImportWarning(String code, String section, Integer row, String value) {
    }

    public record Material(UUID materialId, String title, boolean hasText) {
    }
}

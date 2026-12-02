package edu.aiplatform.grading.repository;

import edu.aiplatform.grading.model.Evaluation;
import edu.aiplatform.grading.model.EvaluationKind;
import edu.aiplatform.grading.model.EvaluationStatus;
import edu.aiplatform.shared.error.ApiException;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Đọc, khóa và lưu bản đánh giá, đồng thời truy vấn dữ liệu sổ điểm. */
@Repository
public class EvaluationRepository implements IEvaluationRepository {
    private static final Logger log = LoggerFactory.getLogger(EvaluationRepository.class);
    private final NamedParameterJdbcTemplate namedParameterJdbcTemplate;

    /** Creates the repository with named-parameter JDBC access. */
    public EvaluationRepository(NamedParameterJdbcTemplate namedParameterJdbcTemplate) {
        this.namedParameterJdbcTemplate = namedParameterJdbcTemplate;
    }

    /** Loads an evaluation by its identifier. */
    public Optional<Evaluation> findById(UUID id) {
        return namedParameterJdbcTemplate
                .query("select grading_document, version from evaluations where id=:id",
                        Map.of("id", id), EvaluationRepository::mapEvaluation)
                .stream().findFirst();
    }

    /** Locks and loads an evaluation within the current transaction. */
    @Transactional(propagation = Propagation.MANDATORY)
    public Optional<Evaluation> lockById(UUID id) {
        return namedParameterJdbcTemplate
                .query("select grading_document, version from evaluations where id=:id for update",
                        Map.of("id", id), EvaluationRepository::mapEvaluation)
                .stream().findFirst();
    }

    /** Loads the evaluation for a submission attempt. */
    public Optional<Evaluation> findByAttemptId(UUID id) {
        return namedParameterJdbcTemplate
                .query("select grading_document, version from evaluations where attempt_id=:id",
                        Map.of("id", id), EvaluationRepository::mapEvaluation)
                .stream().findFirst();
    }

    /** Lists evaluations for an assignment in a class. */
    public List<Evaluation> findForAssignmentAndClass(UUID assignmentId, UUID classId) {
        return namedParameterJdbcTemplate.query("""
                select grading_document, version from evaluations
                where assignment_id=:assignmentId and class_id=:classId
                """, Map.of("assignmentId", assignmentId, "classId", classId),
                EvaluationRepository::mapEvaluation);
    }

    @Override
    public Optional<String> findPublishedMemberReceipt(UUID classId, UUID assignmentId, UUID accountId) {
        return namedParameterJdbcTemplate.queryForList("""
                select submission_hash from evaluations
                where class_id=:classId and assignment_id=:assignmentId and account_id=:accountId
                  and kind='MEMBER' and status='PUBLISHED'
                order by coalesce(grading_document->>'gradedAt', grading_document->>'createdAt') desc nulls last, id
                limit 1
                """, Map.of("classId", classId, "assignmentId", assignmentId, "accountId", accountId),
                String.class).stream().findFirst();
    }

    /** Lists evaluations in a class. */
    public List<Evaluation> findForClass(UUID classId) {
        return namedParameterJdbcTemplate.query(
                "select grading_document, version from evaluations where class_id=:classId",
                Map.of("classId", classId), EvaluationRepository::mapEvaluation);
    }

    /** Lists current class evaluations with only the gradebook fields. */
    public List<Evaluation> listGradebookEvaluations(UUID classId, Collection<UUID> accountIds) {
        if (accountIds.isEmpty()) {
            return List.of();
        }
        List<UUID> unreadable = new ArrayList<>();
        List<Evaluation> evaluations = new ArrayList<>(namedParameterJdbcTemplate.query("""
                select id, assignment_id, class_id, attempt_id, group_document_id, account_id, kind, status,
                       version,
                       grading_document->>'score' as score,
                       grading_document->>'maxScore' as max_score,
                       grading_document->>'feedback' as feedback,
                       grading_document->>'createdAt' as created_at,
                       grading_document->>'gradedAt' as graded_at,
                       grading_document->>'publishedAt' as published_at
                from evaluations
                where class_id=:classId and account_id in (:accountIds)
                  and status <> 'SUPERSEDED' and kind <> 'GROUP_DOCUMENT'
                """, Map.of("classId", classId, "accountIds", accountIds),
                (rs, index) -> mapGradebookRow(rs, index, unreadable)));
        evaluations.removeIf(Objects::isNull);
        if (!unreadable.isEmpty()) {
            // Một bản chấm có khóa JSON lạ không được làm hỏng cả bảng điểm: đọc riêng các dòng đó qua Jackson.
            evaluations.addAll(namedParameterJdbcTemplate.query(
                    "select grading_document, version from evaluations where id in (:ids)",
                    Map.of("ids", unreadable), EvaluationRepository::mapEvaluation));
        }
        return evaluations;
    }

    /** Dòng không đọc nhanh được thì ghi lại id để đọc đầy đủ, thay vì làm request bảng điểm trả 500. */
    private static Evaluation mapGradebookRow(ResultSet rs, int index, List<UUID> unreadable) throws SQLException {
        try {
            return mapGradebookEvaluation(rs, index);
        } catch (DateTimeException | NumberFormatException | ArithmeticException failure) {
            UUID id = rs.getObject("id", UUID.class);
            log.warn("Gradebook fast read fell back to full read evaluationId={} reason={}", id,
                    failure.getClass().getSimpleName());
            unreadable.add(id);
            return null;
        }
    }

    /** Inserts or updates an evaluation using its current version for concurrency control. */
    @Transactional
    public Evaluation saveEvaluation(Evaluation evaluation) {
        var versions = namedParameterJdbcTemplate.queryForList(
                "select version from evaluations where id=:id", Map.of("id", evaluation.id),
                Long.class);
        if (!versions.isEmpty() && versions.get(0) != evaluation.version)
            throw createVersionConflict();
        var row = new EvaluationRow();
        row.applyEvaluation(evaluation);
        var args = mapParameters(row);
        args.put("expectedVersion", evaluation.version);
        String sql = versions.isEmpty()
                ? """
                        insert into evaluations (id, assignment_id, class_id, attempt_id, group_document_id,
                            account_id, kind, status, submission_hash, score, max_score, grading_document, version)
                        values (:id, :assignmentId, :classId, :attemptId, :groupDocumentId, :accountId,
                            :kind, :status, :submissionHash, :score, :maxScore, cast(:document as jsonb), 0)
                        returning version
                        """
                : """
                        update evaluations set assignment_id=:assignmentId, class_id=:classId, attempt_id=:attemptId,
                            group_document_id=:groupDocumentId, account_id=:accountId, kind=:kind, status=:status,
                            submission_hash=:submissionHash, score=:score, max_score=:maxScore,
                            grading_document=cast(:document as jsonb), version=version+1
                        where id=:id and version=:expectedVersion returning version
                        """;
        var saved = namedParameterJdbcTemplate.query(sql, args,
                (rs, index) -> rs.getLong("version"));
        if (saved.isEmpty())
            throw createVersionConflict();
        row.version = saved.get(0);
        evaluation.version = row.version;
        return row.mapEvaluation();
    }

    /** Locks the identity used to coordinate evaluations for a submission subject. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void lockIdentity(UUID classId, UUID assignmentId, UUID subjectId) {
        String key = classId + ":" + assignmentId + ":" + subjectId;
        namedParameterJdbcTemplate.query(
                "select pg_advisory_xact_lock(hashtextextended(cast(:key as text), 0))",
                Map.of("key", key), (rs, index) -> rs.getObject(1));
    }

    /** Maps a database row to its evaluation document and version. */
    private static Evaluation mapEvaluation(ResultSet rs, int index) throws SQLException {
        var row = new EvaluationRow();
        row.document = rs.getString("grading_document");
        row.version = rs.getLong("version");
        return row.mapEvaluation();
    }

    /** Dựng bản chấm chỉ gồm các trường bảng điểm từ cột chỉ mục và vài khóa JSON. */
    private static Evaluation mapGradebookEvaluation(ResultSet rs, int index) throws SQLException {
        var evaluation = new Evaluation();
        evaluation.id = rs.getObject("id", UUID.class);
        evaluation.assignmentId = rs.getObject("assignment_id", UUID.class);
        evaluation.classId = rs.getObject("class_id", UUID.class);
        evaluation.attemptId = rs.getObject("attempt_id", UUID.class);
        evaluation.groupDocumentId = rs.getObject("group_document_id", UUID.class);
        evaluation.accountId = rs.getObject("account_id", UUID.class);
        evaluation.kind = EvaluationKind.valueOf(rs.getString("kind"));
        evaluation.state = EvaluationStatus.valueOf(rs.getString("status"));
        evaluation.score = parseDecimal(rs.getString("score"));
        evaluation.maxScore = parseDecimal(rs.getString("max_score"));
        evaluation.version = rs.getLong("version");
        evaluation.feedback = rs.getString("feedback");
        evaluation.createdAt = parseEpochInstant(rs.getString("created_at"));
        evaluation.gradedAt = parseEpochInstant(rs.getString("graded_at"));
        evaluation.publishedAt = parseEpochInstant(rs.getString("published_at"));
        return evaluation;
    }

    /**
     * Đọc thời điểm Jackson ghi dạng số giây thập phân ({@code 1795664887.060311689}).
     * Dữ liệu seed cũ lưu chuỗi ISO-8601 ({@code 2026-10-29T14:59:58.922Z}); bản đọc đầy đủ qua
     * Jackson nhận cả hai, nên đường đọc nhanh cũng phải nhận cả hai.
     */
    static Instant parseEpochInstant(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        value = value.strip();
        if (value.indexOf('T') >= 0) {
            return parseIsoInstant(value);
        }
        var decimal = new BigDecimal(value);
        long seconds = decimal.longValue();
        int nanos = decimal.subtract(BigDecimal.valueOf(seconds)).movePointRight(9).intValue();
        return Instant.ofEpochSecond(seconds, nanos);
    }

    /** ISO-8601 có offset ({@code ...Z}, {@code ...+07:00}); không có offset thì coi là UTC như cách Jackson ghi Instant. */
    private static Instant parseIsoInstant(String value) {
        try {
            return OffsetDateTime.parse(value).toInstant();
        } catch (DateTimeParseException withoutOffset) {
            return LocalDateTime.parse(value).toInstant(ZoneOffset.UTC);
        }
    }

    // Lấy điểm từ tài liệu chấm, không từ cột numeric(…,2), để giữ đúng số chữ số như bản đọc đầy đủ (10 chứ không 10.00).
    private static BigDecimal parseDecimal(String value) {
        return value == null ? null : new BigDecimal(value);
    }

    /** Creates the error raised when a concurrent update changes the evaluation version. */
    private static ApiException createVersionConflict() {
        return ApiException.createConflict("GRADE_VERSION_CONFLICT", "Reload evaluation");
    }

    /** Maps indexed evaluation fields to SQL parameters. */
    private static Map<String, Object> mapParameters(EvaluationRow row) {
        var args = new HashMap<String, Object>();
        args.put("id", row.id);
        args.put("assignmentId", row.assignmentId);
        args.put("classId", row.classId);
        args.put("attemptId", row.attemptId);
        args.put("groupDocumentId", row.groupDocumentId);
        args.put("accountId", row.accountId);
        args.put("kind", row.kind);
        args.put("status", row.status);
        args.put("submissionHash", row.submissionHash);
        args.put("score", row.score);
        args.put("maxScore", row.maxScore);
        args.put("document", row.document);
        return args;
    }
}

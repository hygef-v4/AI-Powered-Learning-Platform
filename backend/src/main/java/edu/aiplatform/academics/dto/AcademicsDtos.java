package edu.aiplatform.academics.dto;

import edu.aiplatform.academics.contract.ClassStatus;
import edu.aiplatform.academics.model.*;
import edu.aiplatform.subjects.contract.SubjectStatus;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

/** Định nghĩa dữ liệu phản hồi HTTP cho lớp, sinh viên và kết quả ghi danh. */
public final class AcademicsDtos {
    /** Prevents instantiation of this DTO container. */
    private AcademicsDtos() {
    }

    /** {@code studentCode}: MSSV của sinh viên, rỗng với giảng viên hoặc khi chưa có (BR-U05-60). */
    public record Person(UUID id, String name, String email, String studentCode) {

        // Tạo hồ sơ rút gọn khi nguồn chưa có mã sinh viên.
        public Person(UUID id, String name, String email) {
            this(id, name, email, null);
        }
    }

    public record Subject(UUID id, String code, String name) {
    }

    public record SubjectSummary(UUID id, String code, String name, String description,
            SubjectStatus status, Map<ClassStatus, Long> classCounts) {
    }

    public record Student(UUID accountId, String name, String email, Instant enrolledAt,
            EnrollmentStatus status, String studentCode) {

        // Tạo bản ghi hiển thị từ dữ liệu ghi danh cũ chưa kèm mã sinh viên.
        public Student(UUID accountId, String name, String email, Instant enrolledAt,
                EnrollmentStatus status) {
            this(accountId, name, email, enrolledAt, status, null);
        }
    }

    public record ClassView(UUID id, Subject subject, String code, String name, String description,
            LocalDate startsOn, String term,
            ClassStatus status, Person teacher, long activeStudentCount,
            long removedStudentCount, Instant createdAt, boolean showGradeDistribution,
            long version) {
    }

    /** {@code email} giữ tên trường cũ của API, chứa đúng giá trị đã nhập: email hoặc MSSV (BR-U05-58). */
    public record RowResult(int line, String email, EnrollmentResult result) {
    }
}

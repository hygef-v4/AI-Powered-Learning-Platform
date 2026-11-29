package edu.aiplatform.notifications.service;

import edu.aiplatform.academics.contract.*;
import edu.aiplatform.assignments.contract.*;
import edu.aiplatform.assignmentwork.contract.ISubmissionQuery;
import edu.aiplatform.jobs.contract.IScheduledScanner;
import edu.aiplatform.notifications.model.*;
import edu.aiplatform.notifications.repository.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Component
public class DeadlineReminderScanner implements IScheduledScanner {
    private static final Logger log = LoggerFactory.getLogger(DeadlineReminderScanner.class);
    private final IAssignmentQuery assignmentQuery;
    private final IClassAccess classAccess;
    private final ISubmissionQuery submissionQuery;
    private final INotificationRepository notificationRepository;
    private final NotificationService notificationService;
    private final TransactionTemplate transactionTemplate;

    public DeadlineReminderScanner(
            IAssignmentQuery assignmentQuery,
            IClassAccess classAccess,
            ISubmissionQuery submissionQuery,
            INotificationRepository notificationRepository,
            NotificationService notificationService,
            PlatformTransactionManager transactionManager) {
        this.assignmentQuery = assignmentQuery;
        this.classAccess = classAccess;
        this.submissionQuery = submissionQuery;
        this.notificationRepository = notificationRepository;
        this.notificationService = notificationService;
        this.transactionTemplate = new TransactionTemplate(transactionManager);
        this.transactionTemplate.setTimeout(15);
    }

    public String name() {
        return "u14-deadline-reminders";
    }

    /**
     * Quét mọi bài còn dưới 24 giờ tới hạn, không chỉ 5 phút đầu: worker ngừng lâu hơn một chu kỳ thì lần quét sau
     * vẫn nhắc. Bản ghi {@code deadline_reminders} bảo đảm mỗi (bài, lớp, hạn) chỉ nhắc một lần.
     */
    public void scan(Instant now) {
        for (var candidate :
                assignmentQuery.listClosingBetween(now, now.plus(Duration.ofHours(24)))) {
            try {
                var current = assignmentQuery.loadAssignment(candidate.assignmentId()).orElse(null);
                if (current == null || !isEligible(current, now)) continue;
                List<ClassRef> targets =
                        current.classId() == null
                                ? classAccess.listOpenClassesOfSubject(current.subjectId())
                                : classAccess.getClassRef(current.classId())
                                        .map(List::of)
                                        .orElse(List.of());
                for (var courseClass :
                        targets.stream()
                                .filter(c -> c.status() == ClassStatus.OPEN)
                                .toList()) {
                    try {
                        transactionTemplate.executeWithoutResult(
                                tx -> remindStudents(current, courseClass, now));
                    } catch (RuntimeException failure) {
                        // Catch after transaction rollback; dependency messages may contain private
                        // data.
                        log.warn(
                                "scanner={} assignmentId={} classId={} scanTime={} code=REMINDER_CLASS_FAILED errorType={}",
                                name(),
                                current.assignmentId(),
                                courseClass.classId(),
                                now,
                                failure.getClass().getSimpleName());
                    }
                }
            } catch (RuntimeException failure) {
                log.warn(
                        "scanner={} assignmentId={} scanTime={} code=REMINDER_ASSIGNMENT_FAILED errorType={}",
                        name(),
                        candidate.assignmentId(),
                        now,
                        failure.getClass().getSimpleName());
            }
        }
    }

    /** Bài đang OPEN, chưa tới hạn và đã vào khoảng 24 giờ cuối trước hạn. */
    public static boolean isEligible(AssignmentView assignment, Instant now) {
        if (assignment.status() != AssignmentStatus.OPEN
                || assignment.opensAt() == null
                || assignment.closesAt() == null
                || !assignment.closesAt().isAfter(now)) return false;
        return !now.isBefore(assignment.closesAt().minus(Duration.ofHours(24)));
    }

    /**
     * Nhắc một lớp cho một bài, trong transaction riêng. Đọc lại bài và lớp vì có thể đã đổi từ
     * lúc quét (hạn bị dời thì bỏ, lượt quét sau xử lý với hạn mới).
     */
    private void remindStudents(AssignmentView candidate, ClassRef courseClass, Instant now) {
        var assignment = assignmentQuery.loadAssignment(candidate.assignmentId()).orElse(null);
        var currentClass = classAccess.getClassRef(courseClass.classId()).orElse(null);
        if (assignment == null
                || !Objects.equals(assignment.closesAt(), candidate.closesAt())
                || !isEligible(assignment, now)
                || currentClass == null
                || currentClass.status() != ClassStatus.OPEN) return;
        // late: bài mở khi đã còn dưới 24 giờ, sinh viên vừa nhận thông báo bài mới nên không nhắc.
        // insertReminder là "khóa một lần" theo (bài, lớp, hạn): trả false nếu đã xử lý rồi.
        boolean late =
                assignment.opensAt().isAfter(assignment.closesAt().minus(Duration.ofHours(24)));
        if (!notificationRepository.insertReminder(
                        assignment.assignmentId(),
                        courseClass.classId(),
                        assignment.closesAt(),
                        late ? "SKIPPED" : "SENT",
                        now)
                || late) return;
        Set<UUID> active = new HashSet<>(classAccess.listActiveStudents(courseClass.classId()));
        var recipients =
                submissionQuery
                        .listStudentsWithoutSubmission(
                                assignment.assignmentId(), courseClass.classId())
                        .stream()
                        .filter(active::contains)
                        .distinct()
                        .toList();
        // Không có sự kiện gốc nên tự sinh eventId tất định từ (bài, lớp, hạn): chạy lại vẫn ra
        // cùng id, unique của bảng notifications chặn thông báo trùng.
        UUID event =
                UUID.nameUUIDFromBytes(
                        (assignment.assignmentId()
                                        + ":"
                                        + courseClass.classId()
                                        + ":"
                                        + assignment.closesAt())
                                .getBytes(StandardCharsets.UTF_8));
        notificationService.createNotification(
                event,
                NotificationType.DEADLINE_REMINDER,
                recipients,
                NotificationEventService.resolveTitle(NotificationType.DEADLINE_REMINDER),
                NotificationSummaries.summarizeType(NotificationType.DEADLINE_REMINDER),
                AssignmentNotificationLink.buildStudentLink(
                        assignment.assignmentId(), courseClass.classId()),
                "DEADLINE_REMINDER",
                assignment.closesAt());
    }
}

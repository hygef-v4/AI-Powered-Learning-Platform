package edu.aiplatform.notifications.service;

import edu.aiplatform.jobs.contract.*;
import edu.aiplatform.notifications.model.NotificationType;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class NotificationEventService {
    /**
     * Loại sự kiện U14 xử lý → unit duy nhất được phát loại đó. Sự kiện ghi sourceUnit khác bị
     * coi là giả/sai và bị từ chối. NotificationTopology cũng bind queue theo đúng các key này.
     */
    public static final Map<String, String> SOURCES =
            Map.ofEntries(
                    Map.entry(EventTypes.ENROLLMENT_ACTIVATED, "U05"),
                    Map.entry(EventTypes.ASSIGNMENT_OPENED, "U07"),
                    Map.entry(EventTypes.GRADE_PUBLISHED, "U09"),
                    Map.entry(EventTypes.QUIZ_PUBLISHED, "U10"),
                    Map.entry(EventTypes.QUESTION_PROPOSED, "U10"),
                    Map.entry(EventTypes.QUESTION_REVIEWED, "U10"),
                    Map.entry(EventTypes.GROUP_MEMBERSHIP_CHANGED, "U12"),
                    Map.entry(EventTypes.GROUP_LEADER_CHANGE_REQUESTED, "U12"),
                    Map.entry(EventTypes.GROUP_LEADER_CHANGED, "U12"),
                    Map.entry(EventTypes.GROUP_LEADER_REQUEST_REJECTED, "U12"),
                    Map.entry(EventTypes.GROUP_SUBMITTED, "U12"),
                    Map.entry(EventTypes.GROUP_PROPOSAL_INVITED, "U12"),
                    Map.entry(EventTypes.GROUP_PROPOSAL_SUBMITTED, "U12"),
                    Map.entry(EventTypes.GROUP_PROPOSAL_APPROVED, "U12"),
                    Map.entry(EventTypes.GROUP_PROPOSAL_REJECTED, "U12"),
                    Map.entry(EventTypes.BACKUP_FAILED, "U03"),
                    Map.entry(EventTypes.CLASS_ANNOUNCEMENT_POSTED, "U14"));
    private final RecipientResolver recipientResolver;
    private final NotificationService notificationService;

    public NotificationEventService(
            RecipientResolver recipientResolver, NotificationService notificationService) {
        this.recipientResolver = recipientResolver;
        this.notificationService = notificationService;
    }

    /**
     * Một transaction cho cả sự kiện: lỗi giữa chừng thì rollback hết và listener cho retry; lần
     * chạy lại không tạo trùng nhờ unique (source_event_id, recipient_id, type).
     * IllegalArgumentException = dữ liệu sai, listener reject vào dead-letter, không retry.
     */
    @Transactional(timeout = 15)
    public void handleEvent(DomainEvent event) {
        if (event == null
                || event.schemaVersion() != 1
                || event.eventType() == null
                || !SOURCES.containsKey(event.eventType())) return;
        if (event.eventId() == null
                || event.payload() == null
                || event.payload().size() > 30
                || !SOURCES.get(event.eventType()).equals(event.sourceUnit()))
            throw new IllegalArgumentException("Invalid notification event");
        for (var resolved : recipientResolver.resolveRecipients(event)) {
            notificationService.createNotification(
                    event.eventId(),
                    resolved.type(),
                    resolved.recipients(),
                    resolveTitle(resolved.type()),
                    NotificationSummaries.summarizeType(resolved.type()),
                    resolved.link(),
                    resolved.emailType(),
                    null);
        }
    }

    public static String resolveTitle(NotificationType type) {
        return switch (type) {
            case ENROLLED -> "Bạn đã được ghi danh vào lớp";
            case ASSIGNMENT_OPENED -> "Có bài tập mới mở";
            case QUIZ_PUBLISHED -> "Có Quiz mới";
            case GRADE_PUBLISHED -> "Bạn có điểm mới";
            case DEADLINE_REMINDER -> "Bài tập sắp đến hạn";
            case ANNOUNCEMENT -> "Có thông báo mới của lớp";
            case BACKUP_FAILED -> "Sao lưu hệ thống thất bại";
            case LEADER_CHANGE_REQUESTED -> "Có yêu cầu đổi trưởng nhóm";
            case LEADER_CHANGED -> "Trưởng nhóm đã thay đổi";
            case LEADER_REQUEST_REJECTED -> "Yêu cầu đổi trưởng nhóm bị từ chối";
            case GROUP_MEMBERSHIP_CHANGED -> "Thành viên nhóm đã thay đổi";
            case GROUP_SUBMITTED -> "Nhóm đã nộp bài";
            case GROUP_PROPOSAL_INVITED -> "Bạn được mời vào nhóm";
            case GROUP_PROPOSAL_SUBMITTED -> "Có đề xuất nhóm chờ duyệt";
            case GROUP_PROPOSAL_APPROVED -> "Đề xuất nhóm được duyệt";
            case GROUP_PROPOSAL_REJECTED -> "Đề xuất nhóm bị từ chối";
            case QUESTION_PROPOSED -> "Có câu hỏi chờ duyệt";
            case QUESTION_REVIEWED -> "Câu hỏi đề xuất đã được xử lý";
        };
    }
}

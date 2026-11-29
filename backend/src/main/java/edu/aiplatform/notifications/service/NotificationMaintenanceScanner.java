package edu.aiplatform.notifications.service;

import edu.aiplatform.jobs.contract.IScheduledScanner;
import edu.aiplatform.notifications.repository.INotificationRepository;
import java.time.*;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class NotificationMaintenanceScanner implements IScheduledScanner {
    private final EmailDeliveryService emailDeliveryService;
    private final INotificationRepository notificationRepository;

    public NotificationMaintenanceScanner(
            EmailDeliveryService emailDeliveryService,
            INotificationRepository notificationRepository) {
        this.emailDeliveryService = emailDeliveryService;
        this.notificationRepository = notificationRepository;
    }

    public String name() {
        return "u14-notification-maintenance";
    }

    /**
     * ScheduledScanRunner (U03, profile worker) gọi mỗi U03_SCAN_DELAY_MS (mặc định 15 giây).
     * Thời gian giữ thông báo 180 ngày; mỗi lượt xóa tối đa 10.000 dòng, còn thì
     * lượt sau xóa tiếp. Email của thông báo bị xóa theo nhờ FK ON DELETE CASCADE.
     */
    @Transactional(timeout = 15)
    public void scan(Instant now) {
        emailDeliveryService.releaseDeferredEmails(now);
        notificationRepository.deleteOldNotifications(now.minus(Duration.ofDays(180)));
    }
}

package edu.aiplatform.grading.contract;

import java.time.Instant;
import java.util.UUID;

/** Mang trạng thái nộp và thông tin nhóm sang quy trình theo dõi bài nộp. */
public record GroupSubmissionStatus(UUID groupDocumentId, UUID groupId, String groupName,
        boolean submitted, Instant submittedAt, boolean late) {
}

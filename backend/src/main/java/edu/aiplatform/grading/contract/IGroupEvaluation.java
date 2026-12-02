package edu.aiplatform.grading.contract;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * U12 gọi trong transaction nộp tài liệu nhóm: tạo hoặc đưa về chờ chấm đánh
 * giá nhóm và thành viên.
 */
public interface IGroupEvaluation {

    /** Creates or resets group and member evaluations after a group submission. */
    void onGroupSubmitted(UUID groupDocumentId, String submissionHash, UUID assignmentId,
            UUID classId, List<UUID> memberIds);

    /** Receipt hash of a student's published member grade; the caller checks access to the class. */
    default Optional<String> findPublishedMemberReceipt(UUID classId, UUID assignmentId, UUID accountId) {
        return Optional.empty();
    }
}

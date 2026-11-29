package edu.aiplatform.grading.contract;

import java.util.UUID;

/** Ghi nhận người thực hiện một phần trong bài nộp nhóm. */
public record GroupSectionAuthor(String partId, UUID accountId) {
}

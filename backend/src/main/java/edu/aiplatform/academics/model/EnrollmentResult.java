package edu.aiplatform.academics.model;

/** Biểu diễn kết quả nghiệp vụ của một yêu cầu ghi danh. */
public enum EnrollmentResult {
    ENROLLED, RESTORED, ALREADY_ENROLLED, NOT_FOUND, NOT_STUDENT, DISABLED, IN_OTHER_CLASS,
    INVALID_IDENTIFIER, DUPLICATE_IN_LIST
}

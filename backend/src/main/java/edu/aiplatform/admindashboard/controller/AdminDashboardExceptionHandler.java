package edu.aiplatform.admindashboard.controller;

import edu.aiplatform.shared.error.ApiException;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** Chuyển lỗi của trang tổng quan quản trị thành phản hồi HTTP. */
@RestControllerAdvice(assignableTypes = AdminDashboardController.class)
@Order(Ordered.HIGHEST_PRECEDENCE)
public class AdminDashboardExceptionHandler {
    /**
     * Handles known API exceptions and converts them into RFC 7807 ProblemDetail responses.
     */
    @ExceptionHandler(ApiException.class)
    public ResponseEntity<ProblemDetail> handleApiProblem(ApiException error) {
        ProblemDetail detail = ProblemDetail.forStatusAndDetail(error.readStatus(), error.getMessage());
        detail.setProperty("code", error.readCode());
        return ResponseEntity.status(error.readStatus()).cacheControl(CacheControl.noStore())
                .body(detail);
    }

    /**
     * Catches unexpected runtime exceptions and converts them into a safe DASHBOARD_UNAVAILABLE error.
     */
    @ExceptionHandler(RuntimeException.class)
    public ResponseEntity<ProblemDetail> handleUnexpectedError(RuntimeException error) {
        return handleApiProblem(ApiException.createUnavailable("DASHBOARD_UNAVAILABLE",
                "Không đọc được tổng quan hệ thống"));
    }
}

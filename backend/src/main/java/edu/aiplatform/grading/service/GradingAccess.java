package edu.aiplatform.grading.service;

import edu.aiplatform.academics.contract.IClassAccess;
import edu.aiplatform.identity.contract.Actions;
import edu.aiplatform.identity.contract.Actor;
import edu.aiplatform.identity.contract.AuthorizationDecision;
import edu.aiplatform.identity.contract.IAuthorization;
import edu.aiplatform.identity.contract.ResourceRef;
import edu.aiplatform.shared.error.ApiException;
import java.util.UUID;
import org.springframework.stereotype.Component;

/** Kiểm tra quyền thao tác chấm và xem điểm trong phạm vi lớp học. */
@Component
public class GradingAccess {
    private final IAuthorization auth;
    private final IClassAccess classAccess;

    /** Creates the authorization helper with access, audit, and time dependencies. */
    public GradingAccess(IAuthorization auth, IClassAccess classAccess) {
        this.auth = auth;
        this.classAccess = classAccess;
    }

    /** Requires the actor to have the requested permission for the class. */
    public void requireTeacher(Actor actor, UUID classId, String action) {
        requireAuthorization(actor, classId, action);
        if (Actions.GRADING_WRITE.equals(action) && !isClassWritable(classId)) {
            throw ApiException.createConflict("GRADING_CLASS_READ_ONLY",
                    "Lớp đã lưu trữ hoặc chưa mở. Không thể chỉnh sửa điểm.");
        }
    }

    // Chỉ coi lớp OPEN là có thể ghi, dùng kết quả này để tính quyền chỉnh sửa.
    public boolean isClassWritable(UUID classId) {
        try {
            return classAccess.getClassRef(classId)
                    .orElseThrow(() -> ApiException.createNotFound("CLASS_NOT_FOUND"))
                    .status() == edu.aiplatform.academics.contract.ClassStatus.OPEN;
        } catch (ApiException ex) {
            throw ex;
        } catch (RuntimeException ex) {
            throw ApiException.createUnavailable("GRADING_DEPENDENCY_UNAVAILABLE",
                    "Class service unavailable");
        }
    }

    /** Requires the actor to have grade access and active enrollment in the class. */
    public void requireStudent(Actor actor, UUID classId) {
        requireAuthorization(actor, classId, Actions.MY_GRADE_READ);
        final boolean enrolled;
        try {
            enrolled = classAccess.isActiveStudent(actor.accountId(), classId);
        } catch (RuntimeException ex) {
            throw ApiException.createUnavailable("GRADING_DEPENDENCY_UNAVAILABLE",
                    "Enrollment service unavailable");
        }
        if (!enrolled) {
            throw ApiException.createNotFound("GRADE_NOT_FOUND");
        }
    }

    /** Authorizes a class action and records denied access before returning an error. */
    private void requireAuthorization(Actor actor, UUID classId, String action) {
        final AuthorizationDecision decision;
        try {
            decision = auth.authorize(actor, action, ResourceRef.courseClass(classId));
        } catch (RuntimeException ex) {
            throw ApiException.createUnavailable("GRADING_DEPENDENCY_UNAVAILABLE",
                    "Access service unavailable");
        }
        if (decision == null || "DEPENDENCY_UNAVAILABLE".equals(decision.reason()))
            throw ApiException.createUnavailable("GRADING_DEPENDENCY_UNAVAILABLE",
                    "Access service unavailable");
        if (!decision.allowed()) {
            throw ApiException.createNotFound("GRADE_NOT_FOUND");
        }
    }
}

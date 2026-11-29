package edu.aiplatform.grading.controller;

import edu.aiplatform.grading.service.GradeDistributionVisibilityService;
import edu.aiplatform.identity.contract.Actor;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/** Cung cấp API xem và cập nhật quyền hiển thị phân bố điểm. */
@RestController
@RequestMapping("/api/v1/classes/{classId}/assignments/{assignmentId}/grade-distribution-visibility")
public class GradeDistributionVisibilityController {
    public record Input(@NotNull Boolean enabled, @NotNull @Min(0) Long version) {
    }

    private final GradeDistributionVisibilityService gradeDistributionVisibilityService;

    /** Creates the controller with grade distribution visibility services. */
    public GradeDistributionVisibilityController(
            GradeDistributionVisibilityService gradeDistributionVisibilityService) {
        this.gradeDistributionVisibilityService = gradeDistributionVisibilityService;
    }

    /**
     * Checks whether students are allowed to view the class grade distribution for an assignment.
     */
    @GetMapping
    public GradeDistributionVisibilityService.View loadVisibility(
            @AuthenticationPrincipal Actor actor, @PathVariable UUID classId,
            @PathVariable UUID assignmentId) {
        return gradeDistributionVisibilityService.loadVisibility(actor, classId, assignmentId);
    }

    /**
     * Toggles student visibility for assignment grade distribution using optimistic locking.
     */
    @PutMapping
    public GradeDistributionVisibilityService.View updateVisibility(
            @AuthenticationPrincipal Actor actor, @PathVariable UUID classId,
            @PathVariable UUID assignmentId, @Valid @RequestBody Input input) {
        return gradeDistributionVisibilityService.updateVisibility(actor, classId, assignmentId,
                input.enabled(), input.version());
    }
}

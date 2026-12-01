import { LOAD_FAILED_MESSAGE } from "@/shared/api/messages";
import { ApiError } from "@/shared/api/client";
import { buildTranslator, msg } from "@/i18n/msg";

export const ADJUSTMENT_REASON_MESSAGE = msg("grading.model.format.enterAReasonWhenAdding");
export const ASSIGNMENT_OPEN_MESSAGE = msg("grading.components.BatchActionDialog.theAssignmentIsStillAccepting");

// Ánh xạ lỗi nghiệp vụ chấm sang thông báo UI có hướng xử lý phù hợp.
export function formatErrorMessage(error: unknown) {
  if (error instanceof ApiError && error.problem.code === "ADJUSTMENT_REASON_REQUIRED") {
    return ADJUSTMENT_REASON_MESSAGE;
  }
  if (error instanceof ApiError && error.problem.status === 409) {
    switch (error.problem.code) {
      case "GRADING_ASSIGNMENT_OPEN":
        return ASSIGNMENT_OPEN_MESSAGE;
      case "GRADING_CLASS_READ_ONLY":
        return msg("grading.model.format.theClassIsArchivedOr");
      case "SUBMISSION_CHANGED":
      case "NOT_LATEST_ATTEMPT":
        return msg("grading.model.format.theSubmissionHasChangedOpen");
      case "RUBRIC_CHANGED":
        return msg("grading.model.format.theRubricHasChangedReload");
      case "GRADE_VERSION_CONFLICT":
        return msg("grading.model.format.theDataHasChangedReload");
    }
    if (error.problem.detail) return error.problem.detail;
    if (error.message && error.message !== "Conflict" && error.message !== "HTTP 409") {
      return error.message;
    }
    return msg("grading.model.format.theDataHasChangedReload");
  }
  return error instanceof Error
    ? error.message
    : LOAD_FAILED_MESSAGE;
}

export function describeGradingReadOnlyReason(reason?: string | null): string {
  if (reason === buildTranslator("vi")("grading.model.format.assignmentOpen")) {
    return msg("grading.model.format.assignmentOpen");
  }
  return msg("grading.model.format.assignmentReadOnly");
}

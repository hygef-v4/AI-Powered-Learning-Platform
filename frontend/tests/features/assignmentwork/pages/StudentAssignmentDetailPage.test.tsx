import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { workApi } from "@/features/assignmentwork/api";
import { StudentAssignmentDetailPage } from "@/features/assignmentwork/pages/StudentAssignmentDetailPage";
import { ApiError } from "@/shared/api/client";
import { attemptResultSources } from "@/features/assignmentwork/slots";
import type { Attempt, AttemptSummary, Feedback, StudentDetail } from "@/features/assignmentwork/model/types";

const mocks = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("classId=c1&from=all"),
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/features/assignmentwork/hooks/useStudentAssignments", () => ({
  useStudentAssignments: () => ({ rows: [] }), resolveRowStatus: vi.fn(),
}));

const submitted = { attemptId: "submitted", attemptNo: 2, status: "SUBMITTED", graded: true } as AttemptSummary;
const draft = { attemptId: "draft", attemptNo: 3, status: "IN_PROGRESS", graded: false } as AttemptSummary;
const detail = {
  title: "Đặt sân", scope: "CLASS", gradingMode: "GRADED", submissionMode: "INDIVIDUAL", latestAttempt: draft,
  inProgressAttemptId: "draft", closesAt: "2026-11-14T00:00:00Z", serverTime: "2026-11-10T00:00:00Z",
  referenceMaterialIds: [], partCount: 3,
} as unknown as StudentDetail;

describe("student published result entry", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    mocks.push.mockClear();
  });

  it("explains that the submission window closed after the student loaded the page", async () => {
    vi.spyOn(workApi, "detail").mockResolvedValue({
      ...detail, gradingMode: "PRACTICE", latestAttempt: null, inProgressAttemptId: null, canStart: true,
    });
    vi.spyOn(workApi, "history").mockResolvedValue([]);
    vi.spyOn(workApi, "start").mockRejectedValue(new ApiError({ status: 409, code: "SUBMISSION_CLOSED" }));
    render(<StudentAssignmentDetailPage assignmentId="assignment" />);
    fireEvent.click(await screen.findByTestId("start-attempt"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Bài tập đã hết thời gian nhận bài.");
    expect(screen.queryByTestId("start-attempt")).not.toBeInTheDocument();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it.each([
    ["SUBMISSION_CLOSED", true],
    ["ATTEMPTS_EXHAUSTED", false],
  ])("says the assignment no longer accepts submissions when starting is blocked by %s: %s", async (startBlockedReason, shown) => {
    vi.spyOn(workApi, "detail").mockResolvedValue({
      ...detail, latestAttempt: null, inProgressAttemptId: null, canStart: false, startBlockedReason,
    });
    vi.spyOn(workApi, "history").mockResolvedValue([]);
    render(<StudentAssignmentDetailPage assignmentId="assignment" />);
    await screen.findByTestId("assignment-info");
    expect(screen.queryByText("Bài tập đã hết thời gian nhận bài.") !== null).toBe(shown);
    expect(screen.queryByTestId("start-attempt")).not.toBeInTheDocument();
  });

  it("resumes a subject assignment draft through start before opening the editor", async () => {
    vi.spyOn(workApi, "detail").mockResolvedValue({ ...detail, scope: "SUBJECT" });
    vi.spyOn(workApi, "history").mockResolvedValue([draft]);
    const start = vi.spyOn(workApi, "start").mockResolvedValue({ attemptId: "draft" } as Attempt);

    render(<StudentAssignmentDetailPage assignmentId="assignment" />);
    fireEvent.click(await screen.findByRole("button", { name: "Tiếp tục làm bài" }));

    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/attempts/draft"));
    expect(start).toHaveBeenCalledWith("assignment", "c1");
  });

  it.each([true, false])("keeps the submitted result beside a newer draft, published=%s", async (published) => {
    vi.spyOn(workApi, "detail").mockResolvedValue(detail);
    vi.spyOn(workApi, "history").mockResolvedValue([draft, submitted]);
    vi.spyOn(workApi, "attempt").mockResolvedValue({ parts: [] } as unknown as Attempt);
    const load = vi.fn().mockResolvedValue({ score: published ? 8 : null, maxScore: 10, items: [] });
    vi.spyOn(attemptResultSources, "entries").mockReturnValue([{ key: "test", load }]);

    render(<StudentAssignmentDetailPage assignmentId="assignment" />);

    expect(await screen.findByText(published ? "Tổng điểm" : "Chưa có điểm công bố.")).toBeInTheDocument();
    expect(load).toHaveBeenCalledWith("submitted");
    expect(load).not.toHaveBeenCalledWith("draft");
    expect(screen.getByRole("link", { name: "Tiếp tục làm bài" })).toHaveAttribute("href", "/attempts/draft");
    expect(screen.queryByRole("link", { name: "Xem lịch sử nộp bài" })).not.toBeInTheDocument();
    if (published) {
      expect(screen.getByRole("link", { name: "Xem chi tiết chấm điểm" })).toHaveAttribute(
        "href", "/my-assignments/assignment/history?classId=c1&from=all&attempt=submitted",
      );
    } else {
      expect(screen.queryByRole("link", { name: "Xem chi tiết chấm điểm" })).not.toBeInTheDocument();
    }
  });

  it("shows the lecturer's penalty in the result so the parts add up to the total", async () => {
    vi.spyOn(workApi, "detail").mockResolvedValue(detail);
    vi.spyOn(workApi, "history").mockResolvedValue([submitted]);
    vi.spyOn(workApi, "attempt").mockResolvedValue({ parts: [] } as unknown as Attempt);
    const item = (partId: string, awarded: number) => ({ rubricId: partId, partId, criterionTitle: partId, itemText: "", awarded, max: 5, evidence: null, reason: null, suggestion: null });
    const load = vi.fn().mockResolvedValue({ score: 3, maxScore: 10, items: [item("Q1", 3), item("Q2", 1)] });
    vi.spyOn(attemptResultSources, "entries").mockReturnValue([{ key: "test", load }]);

    render(<StudentAssignmentDetailPage assignmentId="assignment" />);

    expect((await screen.findByText("Điểm cộng/trừ")).closest("li")).toHaveTextContent("-1");
  });

  it("shows the practice result card like a graded result, from the newest scored attempt", async () => {
    const first = { attemptId: "p1", attemptNo: 1, status: "SUBMITTED", graded: false, practiceScore: { score: 6, maxScore: 10 } } as AttemptSummary;
    const second = { attemptId: "p2", attemptNo: 2, status: "SUBMITTED", graded: false, practiceScore: null } as AttemptSummary;
    vi.spyOn(workApi, "detail").mockResolvedValue({ ...detail, gradingMode: "PRACTICE", latestAttempt: second, inProgressAttemptId: null, maxAttempts: 3, attemptsUsed: 2 });
    vi.spyOn(workApi, "history").mockResolvedValue([second, first]);
    vi.spyOn(workApi, "attempt").mockResolvedValue({ parts: [
      { partId: "q1", headingBlockId: "q1", ancestorHeadingIds: [], title: "Class Diagram" },
      { partId: "q2", headingBlockId: "q2", ancestorHeadingIds: [], title: "Sequence Diagram" },
    ] } as unknown as Attempt);
    const feedback = vi.spyOn(workApi, "feedback").mockResolvedValue([{
      feedbackId: "f", attemptId: "p1", origin: "AI_TASK", status: "READY", taskId: null, provenance: {}, safeError: null,
      createdAt: "2026-11-10T00:00:00Z", completedAt: "2026-11-10T00:01:00Z",
      feedback: { label: "", summary: "", strengths: [], suggestions: [], score: 6, maxScore: 10,
        parts: [{ partId: "q1", comment: "", score: 2, maxScore: 3 }, { partId: "q2", comment: "", score: 4, maxScore: 7 }] },
    } as Feedback]);

    render(<StudentAssignmentDetailPage assignmentId="assignment" />);

    expect(await screen.findByText("Tổng điểm")).toBeInTheDocument();
    expect(feedback).toHaveBeenCalledWith("p1", expect.anything());
    const scores = screen.getByTestId("result-scores");
    expect(scores).toHaveTextContent("6");
    expect(scores).toHaveTextContent("/ 10");
    expect(await screen.findByText("Sequence Diagram")).toBeInTheDocument();
    expect(scores).toHaveTextContent("4 / 7");
    expect(screen.queryByText("Điểm cộng/trừ")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Xem chi tiết chấm điểm" })).toHaveAttribute(
      "href", "/my-assignments/assignment/history?classId=c1&from=all&attempt=p1",
    );
  });
});

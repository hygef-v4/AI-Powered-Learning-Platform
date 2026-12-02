import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AssignmentFormPage } from "@/features/assignments/pages/AssignmentFormPage";
import type { AssignmentDetail } from "@/features/assignments/model/types";
import { ApiError } from "@/shared/api/client";

const mocks = vi.hoisted(() => ({ detail: vi.fn(), rubric: vi.fn(), closeAssignment: vi.fn(), updateDetails: vi.fn(),
  review: vi.fn() }));
vi.mock("@/features/assignments/api", async (original) => ({
  ...await original<typeof import("@/features/assignments/api")>(), assignmentsApi: mocks,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams() }));
vi.mock("@/shared/document", async (original) => ({
  ...await original<typeof import("@/shared/document")>(),
  DocumentEditor: ({ titleField }: { titleField: { text: string; onText: (title: string) => void } }) => (
    <div>Đề bài<input aria-label="Tiêu đề" value={titleField.text} onChange={(event) => titleField.onText(event.target.value)} /></div>
  ),
}));

const assignment: AssignmentDetail = {
  id: "a", scope: "CLASS", classId: "c", subjectId: "s", ownerName: "Lớp",
  sourceAssignmentId: null, origin: "MANUAL", versionNo: 1, submissionMode: "INDIVIDUAL",
  diagramEnabled: false, gradingMode: "GRADED", title: "Bài tập", instructions: "",
  skeleton: { blocks: [] }, parts: [], totalPoints: 0, requiredDiagrams: {}, referenceMaterialIds: [],
  activityMonitoringEnabled: false, activityNotice: null, status: "OPEN", opensAt: null,
  closesAt: "2026-12-01T10:00:00Z", lateUntil: null, maxAttempts: null, retiredReason: null,
  createdAt: "2026-11-15T00:00:00Z", updatedAt: "2026-11-15T00:00:00Z", version: 7,
  permissions: { canManage: true, canEditContent: false, canChangeSchedule: true,
    canRetire: true, canDelete: false, canReview: false, canPublish: false,
    canClone: false, canCreateVersion: false, ownerArchived: false }, groupSupported: false, warnings: [],
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.detail.mockResolvedValue(assignment);
  mocks.rubric.mockResolvedValue({ partId: "ASSIGNMENT", criteria: [] });
  mocks.closeAssignment.mockResolvedValue({ ...assignment, status: "CLOSED", version: 8 });
});
afterEach(cleanup);

it("shows the missing rubric in the form and keeps Finalize available for a retry", async () => {
  mocks.detail.mockResolvedValue({ ...assignment, status: "DRAFT",
    permissions: { ...assignment.permissions, canEditContent: true, canReview: true } });
  render(<AssignmentFormPage id="a" />);
  const finalize = await screen.findByTestId("assignment-finalize");
  fireEvent.click(finalize);
  expect(await screen.findByRole("alert")).toHaveTextContent("Bài làm chưa có rubric chấm điểm");
  expect(finalize).toBeEnabled();
});

function mockTwoQuestionDraft(gradingMode: AssignmentDetail["gradingMode"]) {
  const parts = ["p1", "p2"].map((partId) => ({ partId, headingBlockId: partId, ancestorHeadingIds: [],
    title: `Câu hỏi ${partId}`, rubricId: null, criteriaCount: 0, totalPoints: 0, rubricComplete: false, locked: false }));
  const skeleton = { blocks: parts.map((part) => ({ id: part.headingBlockId, origin: "TEACHER", type: "HEADING",
    content: { style: "H1", text: part.title } })) } as AssignmentDetail["skeleton"];
  const draft: AssignmentDetail = { ...assignment, gradingMode, status: "DRAFT", parts, skeleton,
    permissions: { ...assignment.permissions, canEditContent: true, canReview: true } };
  mocks.detail.mockResolvedValue(draft);
  mocks.review.mockResolvedValue({ ...draft, status: "REVIEWED", version: 8 });
  mocks.rubric.mockImplementation(async (_id: string, partId: string) => ({ partId, criteria: partId !== "p1" ? [] : [
    { criterionId: "c", title: "", description: "", kind: "TEXT", items: [{ itemId: "i", text: "Đủ actor", points: 2 }] }] }));
}

it("warns about questions without a rubric and finalizes only after confirmation", async () => {
  mockTwoQuestionDraft("GRADED");
  render(<AssignmentFormPage id="a" />);
  const finalize = await screen.findByTestId("assignment-finalize");
  // Rubric tải riêng sau bài: chờ trang nhận mục chấm rồi mới bấm.
  await waitFor(() => expect(mocks.rubric).toHaveBeenCalledWith("a", "p1", expect.anything()));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  fireEvent.click(finalize);
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByTestId("questions-without-rubric")).toHaveTextContent("Câu hỏi p2");
  expect(dialog).not.toHaveTextContent("Câu hỏi p1");
  expect(mocks.review).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByTestId("assignment-finalize-anyway"));
  await waitFor(() => expect(mocks.review).toHaveBeenCalledExactlyOnceWith("a", 7));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("finalizes a Practice assignment without the rubric warning", async () => {
  mockTwoQuestionDraft("PRACTICE");
  render(<AssignmentFormPage id="a" />);
  fireEvent.click(await screen.findByTestId("assignment-finalize"));
  await waitFor(() => expect(mocks.review).toHaveBeenCalledExactlyOnceWith("a", 7));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("keeps the title dirty after an unverifiable session and lets the user retry saving", async () => {
  const draft = { ...assignment, status: "DRAFT", permissions: { ...assignment.permissions, canEditContent: true } };
  mocks.detail.mockResolvedValue(draft);
  mocks.updateDetails.mockRejectedValueOnce(new ApiError({ status: 403, code: "CSRF_INVALID" }))
    .mockResolvedValueOnce({ ...draft, title: "Bản sửa chưa lưu", version: 8 });
  render(<AssignmentFormPage id="a" />);
  const title = await screen.findByLabelText("Tiêu đề");
  fireEvent.change(title, { target: { value: "Bản sửa chưa lưu" } });
  fireEvent.keyDown(window, { key: "s", ctrlKey: true });
  expect(await screen.findByRole("alert")).toHaveTextContent("Hãy sao chép nội dung chưa lưu");
  expect(title).toHaveValue("Bản sửa chưa lưu");
  fireEvent.keyDown(window, { key: "s", ctrlKey: true });
  await waitFor(() => expect(mocks.updateDetails).toHaveBeenCalledTimes(2));
  expect(mocks.updateDetails).toHaveBeenLastCalledWith("a", 7, expect.objectContaining({ title: "Bản sửa chưa lưu" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
});

it("confirms closing reception separately from retirement and sends the current version", async () => {
  render(<AssignmentFormPage id="a" />);
  fireEvent.click(await screen.findByRole("button", { name: "Đóng nhận bài" }));
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent(/không thể sửa hoặc nộp bài/);
  expect(dialog).toHaveTextContent(/tự động nộp.*đã lưu/);
  expect(mocks.closeAssignment).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button", { name: "Đóng nhận bài" }));
  await waitFor(() => expect(mocks.closeAssignment).toHaveBeenCalledExactlyOnceWith("a", 7));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.getByText("Đã đóng")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Đóng nhận bài" })).not.toBeInTheDocument();
});

it.each([
  { status: "CLOSED" as const }, { status: "SCHEDULED" as const }, { scope: "SUBJECT" as const },
  { permissions: { ...assignment.permissions, canRetire: false } },
  { permissions: { ...assignment.permissions, ownerArchived: true } },
])("does not offer closing outside an active manageable class assignment: %j", async (changes) => {
  mocks.detail.mockResolvedValue({ ...assignment, ...changes });
  render(<AssignmentFormPage id="a" />);
  await screen.findByText("Đề bài");
  expect(screen.queryByRole("button", { name: "Đóng nhận bài" })).not.toBeInTheDocument();
});

it("keeps the confirmation open and exposes version conflict without retrying blindly", async () => {
  mocks.closeAssignment.mockRejectedValue(new ApiError({ status: 409, code: "ASSIGNMENT_VERSION_CONFLICT" }));
  render(<AssignmentFormPage id="a" />);
  fireEvent.click(await screen.findByRole("button", { name: "Đóng nhận bài" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Đóng nhận bài" }));
  await screen.findByText("Bài đã thay đổi ở nơi khác, bản đang sửa chưa lưu");
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Đóng nhận bài" })).toBeDisabled();
  expect(mocks.closeAssignment).toHaveBeenCalledTimes(1);
});

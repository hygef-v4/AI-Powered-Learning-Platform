import { attemptResultSources } from "@/features/assignmentwork/slots";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/shared/ui";
import { workApi } from "@/features/assignmentwork/api";
import { calculateAdjustment, formatAdjustment, groupResultByPart } from "@/features/assignmentwork/model/attemptResult";
import { SubmissionHistoryPage } from "@/features/assignmentwork/pages/SubmissionHistoryPage";
import { useAssignmentOutline } from "@/shared/document/outline";
import type { Attempt, AttemptSummary, Feedback, StudentDetail } from "@/features/assignmentwork/model/types";

const { readSearchParams } = vi.hoisted(() => ({
  readSearchParams: vi.fn(() => new URLSearchParams("classId=c1")),
}));
vi.mock("next/navigation", () => ({ useSearchParams: readSearchParams }));

const summary = (patch: Partial<AttemptSummary>): AttemptSummary => ({
  attemptId: "a1", attemptNo: 1, status: "SUBMITTED", startedAt: "2026-10-25T12:00:00Z", deadlineAt: "2026-10-26T12:00:00Z",
  lastSavedAt: null, submittedAt: "2026-10-25T12:30:00Z", late: false, submitMode: "MANUAL", receiptHash: "h".repeat(64),
  graded: false, feedbackCount: 0, warnings: [], ...patch,
});

const attempt = (attemptId: string) => ({ attemptId, content: { blocks: [] }, parts: [] }) as unknown as Attempt;

/** Bài cá nhân đã qua hạn nộp đúng giờ (lịch sử mở). */
const pastDeadline = { title: "Bài", gradingMode: "GRADED", closesAt: "2026-10-26T00:00:00Z", lateUntil: "2026-10-28T00:00:00Z",
  serverTime: "2026-10-27T00:00:00Z" } as StudentDetail;

describe("SubmissionHistoryPage (yêu cầu 2026-11-10)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("thiếu classId: sidebar có lối về danh sách bài, không treo Loading", async () => {
    readSearchParams.mockReturnValue(new URLSearchParams(""));
    const detail = vi.spyOn(workApi, "detail");
    function OutlineProbe() {
      const outline = useAssignmentOutline();
      return <span data-testid="back">{outline ? `${outline.backHref}|${outline.entries === null}` : "none"}</span>;
    }
    try {
      render(<><SubmissionHistoryPage assignmentId="x" /><OutlineProbe /></>);

      expect(await screen.findByRole("alert")).toBeInTheDocument();
      await waitFor(() => expect(screen.getByTestId("back")).toHaveTextContent("/my-assignments|true"));
      expect(detail).not.toHaveBeenCalled();
    } finally {
      readSearchParams.mockReset();
    }
  });

  it("shows an unavailable attempt instead of silently opening a different submission", async () => {
    readSearchParams.mockReturnValue(new URLSearchParams("classId=c1&attempt=unavailable"));
    vi.spyOn(workApi, "detail").mockResolvedValue(pastDeadline);
    vi.spyOn(workApi, "history").mockResolvedValue([summary({})]);
    const loadAttempt = vi.spyOn(workApi, "attempt");
    try {
      render(<SubmissionHistoryPage assignmentId="x" />);

      expect(await screen.findByRole("alert")).toHaveTextContent("Không tìm thấy hoặc bạn không có quyền.");
      expect(loadAttempt).not.toHaveBeenCalled();
    } finally {
      readSearchParams.mockReset();
    }
  });

  it("bài cá nhân: nộp lại là ghi đè, lịch sử chỉ có bản đúng hạn và bản nộp muộn; chuyển qua lại trên thanh công cụ", async () => {
    vi.spyOn(workApi, "detail").mockResolvedValue(pastDeadline);
    vi.spyOn(workApi, "history").mockResolvedValue([
      summary({ attemptId: "a4", attemptNo: 4, status: "IN_PROGRESS", submittedAt: null }),
      summary({ attemptId: "a3", attemptNo: 3, late: true, submittedAt: "2026-10-26T12:30:00Z" }),
      summary({ attemptId: "a2", attemptNo: 2, late: true, submittedAt: "2026-10-26T10:00:00Z" }),
      summary({ attemptId: "a1", attemptNo: 1 }),
    ]);
    const load = vi.spyOn(workApi, "attempt").mockImplementation((id) => Promise.resolve(attempt(id)));

    render(<SubmissionHistoryPage assignmentId="x" />);

    const picker = await screen.findByRole("combobox", { name: "Chọn bài nộp" });
    const options = within(picker).getAllByRole("option");
    expect(options.map((o) => o.getAttribute("value"))).toEqual(["a3", "a1"]);
    expect(options[0]).toHaveTextContent(/^Bản nộp muộn – /);
    expect(options[1]).toHaveTextContent(/^Bản đúng hạn – /);
    expect(options.map((o) => o.textContent)).not.toContainEqual(expect.stringMatching(/lần|lượt/i));
    expect(picker).toHaveValue("a3");
    expect(load).not.toHaveBeenCalledWith("a4", expect.anything());
    expect(screen.getByRole("button", { name: "Bài nộp sau" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Bài nộp trước" }));
    await waitFor(() => expect(load).toHaveBeenLastCalledWith("a1", expect.anything()));
    // Header như trang làm bài: tên bài, chuyển cách xem ở giữa, Tải DOCX trong menu "…".
    const bar = screen.getByRole("banner");
    expect(within(bar).getByRole("heading", { level: 1 })).toHaveTextContent("Bài");
    expect(within(bar).getByTestId("view-slot")).toBeInTheDocument();
    expect(within(bar).getByText("Tải DOCX")).toBeInTheDocument();
    const toolbar = screen.getByRole("toolbar", { name: "Thanh công cụ" });
    expect(within(toolbar).queryByText("Tải DOCX")).toBeNull();
    expect(within(toolbar).queryByLabelText("Tải DOCX")).toBeNull();
    expect(screen.queryByRole("region", { name: "Góp ý AI" })).not.toBeInTheDocument();
  });

  it("shows a DOCX download failure without replacing the selected submission", async () => {
    vi.spyOn(workApi, "detail").mockResolvedValue(pastDeadline);
    vi.spyOn(workApi, "history").mockResolvedValue([summary({ attemptId: "submitted" })]);
    vi.spyOn(workApi, "attempt").mockResolvedValue(attempt("submitted"));
    const fetchFile = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      detail: "Không thể tạo tệp DOCX",
    }), { status: 403 }));
    vi.stubGlobal("fetch", fetchFile);
    render(<><Toaster /><SubmissionHistoryPage assignmentId="x" /></>);
    await screen.findByTestId("document-editor");
    fireEvent.click(screen.getByLabelText("Thao tác khác"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Tải DOCX" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Không thể tạo tệp DOCX");
    expect(fetchFile).toHaveBeenCalledWith("/api/v1/attempts/submitted/export.docx",
      expect.objectContaining({ credentials: "include" }));
    expect(screen.getByTestId("document-editor")).toBeInTheDocument();
  });

  it.each([true, false])("hiện góp ý Practice đúng lượt và chỉ gửi khi bấm (màn rộng: %s)", async (wide) => {
    vi.stubGlobal("matchMedia", () => ({
      matches: wide, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }));
    vi.spyOn(workApi, "detail").mockResolvedValue({ title: "Bài", gradingMode: "PRACTICE" } as StudentDetail);
    vi.spyOn(workApi, "history").mockResolvedValue([
      summary({ attemptId: "a2", attemptNo: 2 }), summary({}),
    ]);
    vi.spyOn(workApi, "attempt").mockImplementation(async (attemptId) => attempt(attemptId));
    const savedFeedback: Feedback = {
      feedbackId: "f2", attemptId: "a2", origin: "AI_TASK", status: "READY", taskId: null,
      feedback: {
        label: "Nhãn cũ", summary: "Nhận xét lượt 2", strengths: ["Điểm tốt"],
        suggestions: ["Bổ sung ví dụ"], parts: [{ partId: "ASSIGNMENT", comment: "Đọc lại đề" }],
      },
      provenance: {}, safeError: null, createdAt: "2026-10-25T12:30:00Z", completedAt: null,
    };
    vi.spyOn(workApi, "feedback").mockImplementation(async (attemptId) => attemptId === "a2" ? [savedFeedback] : []);
    const requestFeedback = vi.spyOn(workApi, "requestFeedback").mockResolvedValue({
      ...savedFeedback, feedbackId: "f1", attemptId: "a1", status: "PENDING", feedback: null,
    });

    render(<SubmissionHistoryPage assignmentId="x" />);

    const comment = await screen.findByText("Nhận xét lượt 2");
    const panel = screen.getByRole("region", { name: "Tổng quan" });
    expect(panel).toContainElement(comment);
    expect(panel.closest('[data-testid="comment-rail"]') !== null).toBe(wide);
    fireEvent.click(within(panel).getByRole("button", { name: /Điểm mạnh/ }));
    expect(within(panel).getByText("Điểm tốt")).toBeInTheDocument();
    // Nhận xét theo phần nằm ở thẻ riêng, không chen vào thẻ Tổng quan; đã có góp ý thì không còn nút xin lại.
    expect(within(panel).queryByText("Đọc lại đề")).toBeNull();
    expect(screen.getByText("Đọc lại đề").closest("article")).toHaveTextContent("Toàn bài");
    expect(within(panel).queryByRole("button", { name: /Nhận góp ý/ })).toBeNull();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole("combobox", { name: "Chọn bài nộp" }), { target: { value: "a1" } });
    const empty = await screen.findByText("Chưa có góp ý.");
    const nextPanel = screen.getByRole("region", { name: "Tổng quan" });
    expect(nextPanel).toContainElement(empty);
    expect(screen.queryByText("Nhận xét lượt 2")).not.toBeInTheDocument();
    expect(requestFeedback).not.toHaveBeenCalled();

    const requestButton = within(nextPanel).getByRole("button", { name: "Nhận góp ý AI" });
    fireEvent.click(requestButton);
    expect(await within(nextPanel).findByText("AI đang góp ý…")).toBeInTheDocument();
    expect(requestButton).toBeDisabled();
    expect(requestFeedback).toHaveBeenCalledExactlyOnceWith("a1", expect.any(String));
  });

  it("cho tải lại lịch sử góp ý khi đọc lỗi", async () => {
    vi.spyOn(workApi, "detail").mockResolvedValue({ title: "Bài", gradingMode: "PRACTICE" } as StudentDetail);
    vi.spyOn(workApi, "history").mockResolvedValue([summary({})]);
    vi.spyOn(workApi, "attempt").mockResolvedValue(attempt("a1"));
    vi.spyOn(workApi, "feedback").mockRejectedValueOnce(new Error("Mất kết nối")).mockResolvedValue([]);

    render(<SubmissionHistoryPage assignmentId="x" />);

    const retryButton = await screen.findByRole("button", { name: "Tải lại góp ý" });
    const requestButton = screen.getByRole("button", { name: "Nhận góp ý AI" });
    expect(screen.getByRole("alert")).toHaveTextContent("Mất kết nối");
    expect(requestButton).toBeDisabled();

    fireEvent.click(retryButton);
    expect(await screen.findByText("Chưa có góp ý.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(requestButton).toBeEnabled();
  });

  it("không có bản nộp muộn thì chỉ một bản, không có ô chọn", async () => {
    vi.spyOn(workApi, "detail").mockResolvedValue(pastDeadline);
    vi.spyOn(workApi, "history").mockResolvedValue([summary({ attemptId: "a2", attemptNo: 2 }), summary({ attemptId: "a1", attemptNo: 1 })]);
    const load = vi.spyOn(workApi, "attempt").mockImplementation((id) => Promise.resolve(attempt(id)));
    render(<SubmissionHistoryPage assignmentId="x" />);
    await waitFor(() => expect(load).toHaveBeenCalledWith("a2", expect.anything()));
    expect(screen.queryByRole("combobox", { name: "Chọn bài nộp" })).toBeNull();
  });

  it("chưa qua hạn nộp đúng giờ thì chưa có lịch sử", async () => {
    vi.spyOn(workApi, "detail").mockResolvedValue({ ...pastDeadline, serverTime: "2026-10-25T23:00:00Z" });
    vi.spyOn(workApi, "history").mockResolvedValue([summary({ attemptId: "a1" })]);
    const load = vi.spyOn(workApi, "attempt");
    render(<SubmissionHistoryPage assignmentId="x" />);
    expect(await screen.findByText("Lịch sử nộp bài hiện sau khi đã nộp và qua hạn nộp.")).toBeInTheDocument();
    expect(load).not.toHaveBeenCalled();
  });

  it("opens current graded submission before deadline despite a newer draft, without opening older history", async () => {
    vi.spyOn(workApi, "detail").mockResolvedValue({ ...pastDeadline, serverTime: "2026-10-25T23:00:00Z" });
    vi.spyOn(workApi, "history").mockResolvedValue([
      summary({ attemptId: "draft", attemptNo: 3, status: "IN_PROGRESS", graded: false }),
      summary({ attemptId: "graded", attemptNo: 2, graded: true }),
      summary({ attemptId: "old", attemptNo: 1 }),
    ]);
    const load = vi.spyOn(workApi, "attempt").mockImplementation(async (id) => attempt(id));
    vi.spyOn(attemptResultSources, "entries").mockReturnValue([{ key: "test", load: async () => ({
      score: 8, maxScore: 10, publishedAt: "2026-10-25T22:00:00Z", updated: false, memberOverride: false,
      feedback: "Nhận xét đã công bố", summary: null, items: [],
    }) }]);

    render(<SubmissionHistoryPage assignmentId="x" />);

    expect(await screen.findByText("Nhận xét đã công bố")).toBeInTheDocument();
    expect(load).toHaveBeenCalledWith("graded", expect.anything());
    expect(load).not.toHaveBeenCalledWith("draft", expect.anything());
    expect(load).not.toHaveBeenCalledWith("old", expect.anything());
    expect(screen.queryByRole("combobox", { name: "Chọn bài nộp" })).not.toBeInTheDocument();
  });

  it("bài luyện tập: đủ các lượt đã nộp, chỉ ghi giờ, không ghi lượt", async () => {
    vi.spyOn(workApi, "detail").mockResolvedValue({ ...pastDeadline, gradingMode: "PRACTICE", serverTime: "2026-10-25T23:00:00Z" });
    vi.spyOn(workApi, "history").mockResolvedValue([summary({ attemptId: "a2", attemptNo: 2 }), summary({ attemptId: "a1", attemptNo: 1 })]);
    vi.spyOn(workApi, "attempt").mockImplementation((id) => Promise.resolve(attempt(id)));
    render(<SubmissionHistoryPage assignmentId="x" />);
    const picker = await screen.findByRole("combobox", { name: "Chọn bài nộp" });
    const options = within(picker).getAllByRole("option");
    expect(options.map((o) => o.getAttribute("value"))).toEqual(["a2", "a1"]);
    expect(options.map((o) => o.textContent)).not.toContainEqual(expect.stringMatching(/lượt/i));
  });

  it("chưa nộp bài nào thì báo chưa nộp", async () => {
    vi.spyOn(workApi, "detail").mockResolvedValue(pastDeadline);
    vi.spyOn(workApi, "history").mockResolvedValue([summary({ attemptId: "a1", status: "IN_PROGRESS", submittedAt: null })]);
    render(<SubmissionHistoryPage assignmentId="x" />);
    expect(await screen.findByText("Bạn chưa nộp bài nào.")).toBeInTheDocument();
  });
});

describe("calculateAdjustment", () => {
  it("là phần chênh giữa điểm cuối và tổng điểm rubric", () => {
    expect(calculateAdjustment(3, [{ awarded: 3 }, { awarded: 1 }])).toBe(-1);
    expect(calculateAdjustment("0.30", [{ awarded: 0.1 }, { awarded: 0.2 }])).toBe(0);
    expect(calculateAdjustment(10, [{ awarded: 9.5 }])).toBe(0.5);
  });

  it("không có mục rubric, chưa có điểm hoặc chấm riêng thành viên thì không có điểm cộng/trừ", () => {
    expect(calculateAdjustment(3, [])).toBe(0);
    expect(calculateAdjustment(null, [{ awarded: 1 }])).toBe(0);
    expect(calculateAdjustment(3, [{ awarded: 4 }], true)).toBe(0);
  });

  it("luôn kèm dấu", () => {
    expect([formatAdjustment(0.5), formatAdjustment(-1)]).toEqual(["+0.5", "-1"]);
  });
});

it("shows the lecturer's penalty on the total card so the parts add up to the total", async () => {
  vi.spyOn(workApi, "detail").mockResolvedValue({ ...pastDeadline, serverTime: "2026-11-10T00:01:00Z" });
  vi.spyOn(workApi, "history").mockResolvedValue([summary({ graded: true })]);
  vi.spyOn(workApi, "attempt").mockResolvedValue(attempt("a1"));
  vi.spyOn(attemptResultSources, "entries").mockReturnValue([{ key: "test", load: async () => ({
    score: 3, maxScore: 10, publishedAt: "2026-11-10T00:00:00Z", updated: false, memberOverride: false,
    feedback: null, summary: null,
    items: [{ rubricId: "r", partId: "q1", criterionTitle: "Q1", itemText: "Mục", awarded: 4, max: 10, evidence: null, reason: null, suggestion: null }],
  }) }]);
  render(<SubmissionHistoryPage assignmentId="x" />);
  expect((await screen.findByText("Điểm cộng/trừ")).parentElement).toHaveTextContent("-1");
  vi.restoreAllMocks();
});

describe("groupResultByPart", () => {
  it("gom điểm các mục rubric về nhánh con trực tiếp của gốc tài liệu, theo thứ tự trong tài liệu", () => {
    const item = (partId: string, awarded: number, max: number) => ({ rubricId: partId, partId, criterionTitle: "", itemText: partId, awarded, max, evidence: null, reason: null, suggestion: null });
    const parts = [
      { partId: "h11", headingBlockId: "h11", ancestorHeadingIds: ["c1"], title: "Chương 1 › 1.1" },
      { partId: "h12", headingBlockId: "h12", ancestorHeadingIds: ["c1"], title: "Chương 1 › 1.2" },
      { partId: "c2", headingBlockId: "c2", ancestorHeadingIds: [], title: "Chương 2" },
    ];
    expect(groupResultByPart([item("c2", 1, 2), item("h11", 2, 3), item("h12", 1, 1)], parts)).toEqual([
      expect.objectContaining({ title: "Chương 1", awarded: 3, max: 4 }),
      expect.objectContaining({ title: "Chương 2", awarded: 1, max: 2 }),
    ]);
  });
});


it("shows published teacher feedback, summary and rubric evidence", async () => {
  vi.spyOn(workApi, "detail").mockResolvedValue({ ...pastDeadline, serverTime: "2026-11-10T00:01:00Z" });
  vi.spyOn(workApi, "history").mockResolvedValue([summary({ graded: true })]);
  vi.spyOn(workApi, "attempt").mockResolvedValue(attempt("a1"));
  attemptResultSources.register({ key: "feedback-test", order: -1, load: async () => ({
    score: 3, maxScore: 4, publishedAt: "2026-11-10T00:00:00Z", updated: false, memberOverride: false,
    feedback: "Nhận xét của giảng viên", summary: { strengths: ["Thiết kế tốt"], improvements: ["Thiếu liên kết"], nextSteps: ["Thêm quan hệ"] },
    items: [{ rubricId: "r", partId: "ASSIGNMENT", criterionTitle: "Mô hình", itemText: "Quan hệ lớp",
      awarded: 3, max: 4, evidence: "Trích dẫn bài làm", reason: "Còn thiếu", suggestion: "Bổ sung kết nối" }],
  }) });
  render(<SubmissionHistoryPage assignmentId="x" />);
  expect(await screen.findByText("Nhận xét của giảng viên")).toBeInTheDocument();
  expect(screen.getByText("Thiết kế tốt")).toBeInTheDocument();
  expect(screen.getByText("Trích dẫn bài làm")).toBeInTheDocument();
  expect(screen.getByText("Bổ sung kết nối")).toBeInTheDocument();
});

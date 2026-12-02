import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import * as ui from "@/shared/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assignmentsApi } from "@/features/assignments/api";
import { AiDraftDialog } from "@/features/assignments/components/AiDraftDialog";
import type { AiDraft } from "@/features/assignments/model/types";
import * as filesApi from "@/features/files/api";
import { confirmAiSource, mockAiSources } from "./aiSourceFixture";

const MATERIAL = [{ materialId: "m1", title: "UML basics", hasText: true }] as never;

/** Chọn một tài liệu tham khảo (bắt buộc) qua ô tìm. */
async function pickReference(title = "UML basics") {
  const search = screen.getByRole("combobox", { name: "Tài liệu tham khảo" });
  fireEvent.focus(search);
  fireEvent.mouseDown(await within(await screen.findByRole("listbox")).findByRole("option", { name: new RegExp(title) }));
  fireEvent.blur(search);
}

describe("AiDraftDialog", () => {
  beforeEach(() => mockAiSources());
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(["ready", "stale", "applied"] as const)(
    "opens a %s MCP proposal link without submitting a provider request", async (state) => {
    vi.spyOn(assignmentsApi, "materials").mockResolvedValue([]);
    vi.spyOn(filesApi, "getPolicies").mockResolvedValue([]);
    const generate = vi.spyOn(assignmentsApi, "requestAiDraft");
    const load = vi.spyOn(assignmentsApi, "aiDraft").mockResolvedValue({
      draftId: "mcp-proposal", assignmentId: "a1", origin: "MCP",
      status: state === "applied" ? "APPLIED" : "READY", taskId: null,
      proposal: { title: "MCP review title", businessContext: "A QA system", instructions: "Review before applying", sections: [
        { level: 1, title: "MCP section", guidance: "Explain the design", rubric: [] },
      ], validation: { status: "VALID", questionCount: 1, rubricLeafCount: 1, totalPoints: 1, issues: [] }
      }, provenance: {}, safeError: null, baseVersion: 1, createdAt: "now", decidedAt: null,
    });
    const apply = vi.spyOn(assignmentsApi, "applyAiDraft").mockResolvedValue({} as never);
    const onApplied = vi.fn();
    const onClose = vi.fn();
    render(<AiDraftDialog assignmentId="a1" initialDraftId="mcp-proposal"
      version={state === "stale" ? 2 : 1} currentPartCount={0} currentTitle="Old title" currentInstructions=""
      gradingMode="GRADED" onClose={onClose} onApplied={onApplied} />);
    if (state === "ready") {
      await waitFor(() => expect(onApplied).toHaveBeenCalledTimes(1));
      expect(apply).toHaveBeenCalledExactlyOnceWith("a1", "mcp-proposal", 1, true, true);
    } else {
      if (state === "stale") {
        expect(await screen.findByText("MCP review title")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Áp dụng đề xuất" })).toBeDisabled();
      } else {
        await waitFor(() => expect(onClose).toHaveBeenCalled());
      }
      expect(apply).not.toHaveBeenCalled();
    }
    expect(load).toHaveBeenCalledWith("a1", "mcp-proposal", expect.any(AbortSignal));
    expect(generate).not.toHaveBeenCalled();
  });

  it.each([
    { code: "TEMPLATE_CONFLICT", message: "Question 1 names both Order and Dish." },
    { code: "QUESTION_COUNT_CONFLICT", message: "The request says 5 questions; the setting says 4." },
    null,
  ])("requires explicit confirmation for a conflict or template: %j", async (warning) => {
    vi.spyOn(assignmentsApi, "materials").mockResolvedValue([]);
    vi.spyOn(assignmentsApi, "listAiTemplates").mockResolvedValue([]);
    vi.spyOn(filesApi, "getPolicies").mockResolvedValue([]);
    vi.spyOn(assignmentsApi, "aiDraft").mockResolvedValue({
      draftId: "d1", assignmentId: "a1", origin: "AI_TASK", status: "READY", taskId: null,
      proposal: { title: "Order exam", businessContext: "QA system", instructions: "Read the requirements.",
        sections: [{ level: 1, title: "Statechart", guidance: "Draw the lifecycle", rubric: [] }],
        validation: { status: warning ? "NEEDS_REVIEW" : "VALID", questionCount: 1, rubricLeafCount: 1, totalPoints: 11.25,
          issues: warning ? [{ ...warning, severity: "WARNING", path: "authoringWarnings[0]" }] : [] } },
      provenance: { templateReviewRequired: !warning }, safeError: null, baseVersion: 1, createdAt: "now", decidedAt: null,
    });
    const apply = vi.spyOn(assignmentsApi, "applyAiDraft").mockResolvedValue({} as never);
    const onApplied = vi.fn();
    render(<AiDraftDialog assignmentId="a1" initialDraftId="d1" version={1} currentPartCount={0}
      currentTitle="Original title" currentInstructions="" gradingMode="GRADED" onClose={vi.fn()} onApplied={onApplied} />);

    expect(await screen.findByText("Order exam")).toBeInTheDocument();
    if (warning) expect(screen.getByText(warning.message)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sửa yêu cầu và tạo lại" })).toBeInTheDocument();
    expect(screen.getByText("11.25 điểm")).toBeInTheDocument();
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng đề xuất" }));
    await waitFor(() => expect(onApplied).toHaveBeenCalledTimes(1));
    expect(apply).toHaveBeenCalledWith("a1", "d1", 1, true, false);
  });

  it("nothing is required: an empty form still sends, English by default, and the AI decides the rest", async () => {
    vi.spyOn(assignmentsApi, "materials").mockResolvedValue(MATERIAL);
    const requestAiDraft = vi.spyOn(assignmentsApi, "requestAiDraft").mockResolvedValue({
      draftId: "d1", assignmentId: "a1", origin: "AI_TASK", status: "PENDING", taskId: null, proposal: null,
      provenance: {}, safeError: null, baseVersion: 1, createdAt: "now", decidedAt: null,
    });
    render(<AiDraftDialog assignmentId="a1" version={1} currentPartCount={0} currentTitle="" currentInstructions=""
      gradingMode="GRADED" onClose={vi.fn()} onApplied={vi.fn()} />);

    expect(screen.getByLabelText("Ngôn ngữ")).toHaveValue("EN");
    expect(screen.getByLabelText("Số câu hỏi")).toHaveValue(null);
    expect(screen.getByLabelText("Mẫu đề")).toHaveValue("");
    // Không còn "Cấu hình *", chữ "hoặc" hay dấu * ở tài liệu tham khảo (yêu cầu 2026-11-09).
    expect(screen.queryByText("Cấu hình")).toBeNull();
    expect(screen.queryByText("hoặc")).toBeNull();
    expect(screen.queryByText("*")).toBeNull();
    expect(screen.queryByLabelText("Nguồn AI")).not.toBeInTheDocument();
    const instruction = screen.getByLabelText("Yêu cầu");
    fireEvent.change(instruction, { target: { value: "a".repeat(10_001) } });
    expect(instruction).toHaveAccessibleDescription(/rút ngắn 1 ký tự/);
    expect(instruction).toHaveValue("a".repeat(10_001));
    expect(screen.getByTestId("ai-send")).toBeDisabled();
    expect(requestAiDraft).not.toHaveBeenCalled();
    fireEvent.change(instruction, { target: { value: "" } });
    expect(screen.getByTestId("ai-send")).toBeEnabled();
    fireEvent.click(screen.getByTestId("ai-send"));
    expect(requestAiDraft).not.toHaveBeenCalled();
    await confirmAiSource();

    await waitFor(() => expect(requestAiDraft).toHaveBeenCalledWith("a1", expect.objectContaining({
      request: "",
      options: { profile: "AUTO", language: "EN", questionCount: undefined, targetPoints: 10 },
      materialIds: [],
      sourceFileRefs: [],
    })));
    expect(requestAiDraft.mock.calls[0]![1]).toMatchObject({ source: "SHARED", provider: undefined });
  });

  it("an out-of-range question count shows an inline error instead of sending", async () => {
    vi.spyOn(assignmentsApi, "materials").mockResolvedValue([]);
    const requestAiDraft = vi.spyOn(assignmentsApi, "requestAiDraft").mockResolvedValue({
      draftId: "d1", assignmentId: "a1", origin: "AI_TASK", status: "PENDING", taskId: null, proposal: null,
      provenance: {}, safeError: null, baseVersion: 1, createdAt: "now", decidedAt: null,
    });
    render(<AiDraftDialog assignmentId="a1" version={1} currentPartCount={0} currentTitle="" currentInstructions=""
      gradingMode="GRADED" onClose={vi.fn()} onApplied={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Số câu hỏi"), { target: { value: "11" } });
    expect(screen.getByText("Số câu hỏi từ 1 đến 10.")).toBeInTheDocument();
    expect(screen.getByTestId("ai-send")).toBeEnabled();
    fireEvent.click(screen.getByTestId("ai-send"));
    expect(requestAiDraft).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Số câu hỏi"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Ngôn ngữ"), { target: { value: "VI" } });
    // Tổng điểm mặc định 10 (yêu cầu 2026-11-10); sai luật thì báo lỗi và không gửi.
    expect(screen.getByLabelText("Tổng điểm")).toHaveValue(10);
    fireEvent.change(screen.getByLabelText("Tổng điểm"), { target: { value: "0" } });
    fireEvent.click(screen.getByTestId("ai-send"));
    expect(requestAiDraft).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Tổng điểm"), { target: { value: "20" } });
    fireEvent.click(screen.getByTestId("ai-send"));
    await confirmAiSource();
    await waitFor(() => expect(requestAiDraft).toHaveBeenCalledWith("a1", expect.objectContaining({
      options: { profile: "AUTO", language: "VI", questionCount: 3, targetPoints: 20 },
    })));
  });

  it("writes a valid proposal straight onto the page with safe title and instruction defaults", async () => {
    vi.spyOn(assignmentsApi, "materials").mockResolvedValue(MATERIAL);
    const ready: AiDraft = {
      draftId: "d1", assignmentId: "a1", origin: "AI_TASK", status: "READY", taskId: null,
      proposal: { title: "New exam", businessContext: "An event booking platform.", instructions: "Work individually.",
        sections: [{ level: 1, title: "Design the model", guidance: "Describe the domain.", rubric: [] }],
        validation: { status: "VALID", questionCount: 1, rubricLeafCount: 1, totalPoints: 10, issues: [] } },
      provenance: {}, safeError: null, baseVersion: 1, createdAt: "now", decidedAt: null,
    };
    vi.spyOn(assignmentsApi, "requestAiDraft").mockResolvedValue(ready);
    const applyDraft = vi.spyOn(assignmentsApi, "applyAiDraft").mockResolvedValue({} as never);
    const onApplied = vi.fn();
    render(<AiDraftDialog assignmentId="a1" version={4} currentPartCount={0} currentTitle="My existing exam"
      currentInstructions="" gradingMode="GRADED" onClose={vi.fn()} onApplied={onApplied} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Yêu cầu" }), { target: { value: "Create an event exam" } });
    await pickReference();
    fireEvent.change(screen.getByLabelText("Số câu hỏi"), { target: { value: "2" } });
    fireEvent.click(screen.getByTestId("ai-send"));
    await confirmAiSource();

    await waitFor(() => expect(onApplied).toHaveBeenCalled());
    expect(applyDraft).toHaveBeenCalledWith("a1", "d1", 4, true, false);
  });

  it("reads an uploaded source and sends a file-only generation request", async () => {
    vi.spyOn(assignmentsApi, "materials").mockResolvedValue([]);
    vi.spyOn(filesApi, "getPolicies").mockResolvedValue([{ purpose: "ASSIGNMENT_SOURCE", maxSizeMb: 2,
      allowedTypes: ["TXT"], extensions: ["txt"], mediaTypes: ["text/plain"] }]);
    vi.spyOn(filesApi, "uploadFile").mockReturnValue({ abort: vi.fn(), promise: Promise.resolve({
      fileRef: { value: "source-ref" }, mediaType: "text/plain", byteSize: 25,
      originalFileName: "brief.txt", expiresAt: "later",
    }) });
    const preview = vi.spyOn(assignmentsApi, "previewAiSources").mockResolvedValue([
      { fileName: "brief.txt", previewText: "Event booking business case", extractedChars: 27, truncated: false },
    ]);
    const request = vi.spyOn(assignmentsApi, "requestAiDraft").mockResolvedValue({
      draftId: "d1", assignmentId: "a1", origin: "AI_TASK", status: "PENDING", taskId: null, proposal: null,
      provenance: {}, safeError: null, baseVersion: 1, createdAt: "now", decidedAt: null,
    });
    render(<AiDraftDialog assignmentId="a1" version={1} currentPartCount={0} currentTitle="" currentInstructions=""
      gradingMode="GRADED" onClose={vi.fn()} onApplied={vi.fn()} />);
    const input = screen.getByLabelText("Tải tài liệu lên");
    await waitFor(() => expect(filesApi.getPolicies).toHaveBeenCalled());
    fireEvent.change(input, { target: { files: [new File(["Event booking business case"], "brief.txt", { type: "text/plain" })] } });
    expect(await within(screen.getByRole("list", { name: "Tài liệu đã chọn" })).findByText("brief.txt")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Đang đọc…")).toBeNull());
    expect(preview).toHaveBeenCalledWith("a1", ["source-ref"], expect.any(AbortSignal));
    fireEvent.click(screen.getByTestId("ai-send"));
    await confirmAiSource();
    await waitFor(() => expect(request).toHaveBeenCalledWith("a1", expect.objectContaining({ request: "", sourceFileRefs: ["source-ref"] })));
  });

  it("searches reference materials, shows suggestions below and offers upload as the last suggestion", async () => {
    vi.spyOn(assignmentsApi, "materials").mockResolvedValue([
      { materialId: "m1", title: "UML basics", hasText: true },
      { materialId: "m2", title: "Database design", hasText: true },
    ] as never);
    const requestAiDraft = vi.spyOn(assignmentsApi, "requestAiDraft").mockResolvedValue({
      draftId: "d1", assignmentId: "a1", origin: "AI_TASK", status: "PENDING", taskId: null, proposal: null,
      provenance: {}, safeError: null, baseVersion: 1, createdAt: "now", decidedAt: null,
    });
    render(<AiDraftDialog assignmentId="a1" version={1} currentPartCount={0} currentTitle="" currentInstructions=""
      gradingMode="GRADED" onClose={vi.fn()} onApplied={vi.fn()} />);
    const search = screen.getByRole("combobox", { name: "Tài liệu tham khảo" });
    await waitFor(() => expect(search).toBeEnabled());
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: "data" } });
    const options = within(await screen.findByRole("listbox")).getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["Database design", "Tải tài liệu lên"]);
    fireEvent.mouseDown(options[0]!);
    fireEvent.change(search, { target: { value: "" } });
    fireEvent.mouseDown(within(screen.getByRole("listbox")).getByRole("option", { name: /UML basics/ }));
    expect(within(screen.getByRole("list", { name: "Tài liệu đã chọn" })).getAllByRole("listitem")).toHaveLength(2);
    fireEvent.change(screen.getByLabelText("Số câu hỏi"), { target: { value: "2" } });
    fireEvent.click(screen.getByTestId("ai-send"));
    await confirmAiSource();
    await waitFor(() => expect(requestAiDraft).toHaveBeenCalledWith("a1", expect.objectContaining({ materialIds: ["m2", "m1"] })));
  });

  it("shows a separate waiting popup, then returns to the untouched form with a corner toast on failure", async () => {
    vi.spyOn(assignmentsApi, "materials").mockResolvedValue(MATERIAL);
    const toast = vi.spyOn(ui, "showErrorToast").mockImplementation(() => {});
    let fail: (error: Error) => void = () => {};
    vi.spyOn(assignmentsApi, "requestAiDraft").mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
    render(<AiDraftDialog assignmentId="a1" version={1} currentPartCount={0} currentTitle="" currentInstructions=""
      gradingMode="GRADED" onClose={vi.fn()} onApplied={vi.fn()} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Yêu cầu" }), { target: { value: "Create an event exam" } });
    await pickReference();
    fireEvent.change(screen.getByLabelText("Số câu hỏi"), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("Ngôn ngữ"), { target: { value: "VI" } });
    fireEvent.click(screen.getByTestId("ai-send"));
    await confirmAiSource();

    expect(await screen.findByTestId("ai-progress")).toHaveTextContent("Đang tạo bản nháp");
    expect(screen.getByTestId("ai-progress")).toHaveTextContent("trước khi gửi yêu cầu");
    expect(screen.queryByRole("textbox", { name: "Yêu cầu" })).toBeNull();
    await act(async () => { fail(new Error("Máy chủ AI không phản hồi")); });

    expect(await screen.findByRole("textbox", { name: "Yêu cầu" })).toHaveValue("Create an event exam");
    expect(screen.queryByTestId("ai-progress")).toBeNull();
    expect(screen.getByLabelText("Số câu hỏi")).toHaveValue(4);
    expect(screen.getByLabelText("Ngôn ngữ")).toHaveValue("VI");
    expect(within(screen.getByRole("list", { name: "Tài liệu đã chọn" })).getByText("UML basics")).toBeInTheDocument();
    expect(screen.getByTestId("ai-send")).toHaveTextContent("Tạo đề");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(toast).toHaveBeenCalledWith(expect.any(String));
  });

  it("shows queued, running, then a safe personal key error without applying or editing the assignment", async () => {
    const failure = "Key API không hợp lệ hoặc không có quyền (HTTP 401)";
    const pending: AiDraft = {
      draftId: "d1", assignmentId: "a1", origin: "AI_TASK", status: "PENDING",
      taskId: "t1", proposal: null, provenance: {}, safeError: null,
      baseVersion: 3, createdAt: "now", decidedAt: null,
    };
    let taskReads = 0;
    mockAiSources(() => ({
      taskId: "t1", state: taskReads++ === 0 ? "QUEUED" : "RUNNING", source: "PERSONAL",
      provider: "OPENAI", model: "personal-model", applyResult: null, safeError: null, usage: null,
    }));
    vi.spyOn(assignmentsApi, "materials").mockResolvedValue([]);
    vi.spyOn(assignmentsApi, "listAiTemplates").mockResolvedValue([]);
    vi.spyOn(filesApi, "getPolicies").mockResolvedValue([]);
    const submit = vi.spyOn(assignmentsApi, "requestAiDraft").mockResolvedValue(pending);
    vi.spyOn(assignmentsApi, "aiDraft").mockResolvedValue({
      ...pending, status: "FAILED", safeError: failure,
    });
    const apply = vi.spyOn(assignmentsApi, "applyAiDraft");
    const onApplied = vi.fn();
    render(<AiDraftDialog assignmentId="a1" version={3} currentPartCount={2} currentTitle="Saved title"
      currentInstructions="Saved instructions" gradingMode="GRADED" onClose={vi.fn()} onApplied={onApplied} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Yêu cầu" }), { target: { value: "Original request" } });
    fireEvent.click(screen.getByTestId("ai-send"));
    await confirmAiSource(/API cá nhân/);

    expect(await screen.findByText("Đang chờ")).toBeInTheDocument();
    expect(await screen.findByText("Đang chạy")).toBeInTheDocument();
    const alert = await screen.findByRole("alert", undefined, { timeout: 3000 });
    expect(alert).toHaveTextContent("Tạo bản nháp thất bại");
    expect(alert).toHaveTextContent(failure);
    expect(screen.getByRole("textbox", { name: "Yêu cầu" })).toHaveValue("Original request");
    expect(submit).toHaveBeenCalledWith("a1", expect.objectContaining({ source: "PERSONAL", provider: "OPENAI" }));
    expect(apply).not.toHaveBeenCalled();
    expect(onApplied).not.toHaveBeenCalled();
  });

  it("an uploaded template file becomes the format; language and count stay the user's choice", async () => {
    vi.spyOn(assignmentsApi, "materials").mockResolvedValue([]);
    vi.spyOn(assignmentsApi, "listAiTemplates").mockResolvedValue([]);
    const importDocx = vi.spyOn(assignmentsApi, "importDocx").mockResolvedValue({ document: { blocks: [
      { id: "h1", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Phân tích" } },
      { id: "h2", origin: "TEACHER", type: "HEADING", content: { style: "H2", text: "Use case" } },
      { id: "h3", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Thiết kế" } },
    ] }, warnings: [], headingCount: 3, imageCount: 0, diagramCount: 0 } as never);
    const requestAiDraft = vi.spyOn(assignmentsApi, "requestAiDraft").mockResolvedValue({
      draftId: "d1", assignmentId: "a1", origin: "AI_TASK", status: "PENDING", taskId: null, proposal: null,
      provenance: {}, safeError: null, baseVersion: 1, createdAt: "now", decidedAt: null,
    });
    // Tệp lớn hơn 2 MB vẫn dùng được làm mẫu đề.
    const file = new File([new Uint8Array(3 * 1024 * 1024)], "De-mau.docx");
    render(<AiDraftDialog assignmentId="with-template" version={1} currentPartCount={0} currentTitle="" currentInstructions=""
      gradingMode="GRADED" onClose={vi.fn()} onApplied={vi.fn()} />);
    fireEvent.change(screen.getByTestId("ai-format"), { target: { files: [file] } });
    const picker = screen.getByLabelText("Mẫu đề");
    await waitFor(() => expect(picker).toHaveValue("__file__"));
    expect(within(picker).getByRole("option", { name: "De-mau.docx" })).toBeInTheDocument();
    expect(importDocx).toHaveBeenCalledWith("with-template", file);
    // Ngôn ngữ và số câu hỏi không theo đề mẫu.
    expect(screen.getByLabelText("Ngôn ngữ")).toBeEnabled();
    expect(screen.getByLabelText("Ngôn ngữ")).toHaveValue("EN");
    expect(screen.getByLabelText("Số câu hỏi")).toBeEnabled();
    await waitFor(() => expect(screen.queryByText("Đang đọc…")).toBeNull());
    fireEvent.click(screen.getByTestId("ai-send"));
    await confirmAiSource();
    await waitFor(() => expect(requestAiDraft).toHaveBeenCalledWith("with-template", expect.objectContaining({
      options: { profile: "AUTO", language: "EN", questionCount: undefined, targetPoints: 10 },
      formatText: ["I. Phân tích", "I.1. Use case", "II. Thiết kế"].join("\n"),
      templateAssignmentId: undefined,
    })));
  });

  it("the template dropdown lists the subject's templates and can upload one", async () => {
    vi.spyOn(assignmentsApi, "materials").mockResolvedValue([]);
    vi.spyOn(assignmentsApi, "listAiTemplates").mockResolvedValue([{ assignmentId: "t1", title: "Đề mẫu cuối kỳ" , subjectTemplate: true,
      createdAt: "2026-11-20T03:00:00Z" }]);
    const requestAiDraft = vi.spyOn(assignmentsApi, "requestAiDraft").mockResolvedValue({
      draftId: "d1", assignmentId: "a1", origin: "AI_TASK", status: "PENDING", taskId: null, proposal: null,
      provenance: {}, safeError: null, baseVersion: 1, createdAt: "now", decidedAt: null,
    });
    render(<AiDraftDialog assignmentId="a1" version={1} currentPartCount={0} currentTitle="" currentInstructions=""
      gradingMode="GRADED" onClose={vi.fn()} onApplied={vi.fn()} />);
    const picker = screen.getByLabelText("Mẫu đề");
    expect(await within(picker).findByRole("option", { name: "Đề mẫu cuối kỳ · 20/11/2026" })).toBeInTheDocument();
    expect(within(picker).getByRole("option", { name: "Tải đề mẫu lên…" })).toBeInTheDocument();
    fireEvent.change(picker, { target: { value: "t1" } });
    fireEvent.click(screen.getByTestId("ai-send"));
    await confirmAiSource();
    await waitFor(() => expect(requestAiDraft).toHaveBeenCalledWith("a1", expect.objectContaining({
      templateAssignmentId: "t1",
      formatText: undefined,
    })));
  });

  it("blocks empty drafts and lets instructors revise without automatically calling AI again", async () => {
    vi.spyOn(assignmentsApi, "materials").mockResolvedValue(MATERIAL);
    const invalid: AiDraft = {
      draftId: "d1", assignmentId: "a1", origin: "AI_TASK", status: "READY", taskId: null,
      proposal: { title: "Event exam", businessContext: "A long case", instructions: "Work individually", sections: [],
        validation: { status: "INVALID", questionCount: 0, rubricLeafCount: 0, totalPoints: 0,
          issues: [{ severity: "ERROR", code: "PROPOSAL_STRUCTURE_INVALID", path: "sections", message: "No questions" }] } },
      provenance: {}, safeError: null, baseVersion: 1, createdAt: "now", decidedAt: null,
    };
    const request = vi.spyOn(assignmentsApi, "requestAiDraft").mockResolvedValue(invalid);
    const discard = vi.spyOn(assignmentsApi, "discardAiDraft").mockResolvedValue({ ...invalid, status: "DISCARDED" });
    render(<AiDraftDialog assignmentId="a1" version={1} currentPartCount={0} currentTitle="" currentInstructions=""
      gradingMode="GRADED" onClose={vi.fn()} onApplied={vi.fn()} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Yêu cầu" }), { target: { value: "Create an event exam" } });
    await pickReference();
    fireEvent.change(screen.getByLabelText("Số câu hỏi"), { target: { value: "2" } });
    fireEvent.click(screen.getByTestId("ai-send"));
    await confirmAiSource();
    expect(await screen.findByTestId("ai-proposal")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sửa yêu cầu và tạo lại" }));
    await waitFor(() => expect(discard).toHaveBeenCalledWith("a1", "d1"));
    expect(await screen.findByRole("textbox", { name: "Yêu cầu" })).toHaveValue("Create an event exam");
    expect(request).toHaveBeenCalledTimes(1);
  });
});

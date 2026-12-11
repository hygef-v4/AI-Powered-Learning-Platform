import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { CommentRail } from "@/shared/document/CommentRail";
import { decodeSvgDataUri } from "@/shared/document/DiagramEditor";
import { DocumentEditor, convertBlock } from "@/shared/document/DocumentEditor";
import { DocumentViewer } from "@/shared/document/DocumentViewer";
import { DIAGRAM_TEMPLATE_TYPES, buildTemplateSvg, buildTemplateXml } from "@/shared/document/diagramTemplates";
import { readRuns, renderRunsHtml, setCaret } from "@/shared/document/RichText";
import { colorRange, joinLines, runLines, splitRuns, toggleFlagRange } from "@/shared/document/runs";
import { RubricNote, RubricViewer } from "@/shared/document/RubricViewer";
import { SectionNumber } from "@/shared/document/SectionNumber";
import {
  splitAtomicItems,
  computeParts,
  buildCriteria,
  isRubricComplete,
  sumRubricTotal,
  numberSections,
  type DocumentBlock,
  type DocumentModel,
  type RubricCriterion,
} from "@/shared/document/types";

const doc: DocumentModel = {
  blocks: [
    { id: "t1", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Phân tích" } },
    { id: "t2", origin: "TEACHER", type: "PARAGRAPH", content: { runs: [{ text: "Đề bài", bold: true }] } },
  ],
};

describe("DocumentEditor", () => {
  it("measures a wrapped toolbar for the sticky feedback offset", () => {
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(76);
    try {
      render(<DocumentEditor document={doc} onChange={vi.fn()} mode="student" diagramEnabled={false} readOnly toolbarCenter={<button>Lịch sử</button>} />);
      expect(screen.getByTestId("document-editor").style.getPropertyValue("--doc-toolbar-height")).toBe("76px");
    } finally {
      height.mockRestore();
    }
  });
  it("workspace: each question has its answer box, no per-question diagram button; a diagram opens on click", () => {
    const second = { id: "q2", origin: "TEACHER" as const, type: "HEADING" as const, content: { style: "H1" as const, text: "Câu 2" } };
    const drawn = { id: "d1", origin: "STUDENT" as const, type: "DIAGRAM" as const,
      content: { diagramType: null, xml: "", svgPreview: null, alt: "" } } as unknown as DocumentBlock;
    const content = { blocks: [...doc.blocks, drawn, second] };
    render(<DocumentEditor document={content} onChange={vi.fn()} mode="student" diagramEnabled answerGuidance />);
    expect(screen.getAllByText("Bài làm của bạn")).toHaveLength(2);
    // Bỏ nút "Thêm sơ đồ cho câu này" và dòng gợi ý dưới tên bài (yêu cầu 2026-11-05).
    expect(screen.queryByRole("button", { name: "Thêm sơ đồ cho câu này" })).toBeNull();
    expect(screen.queryByText(/Chọn vùng bài làm để định dạng chữ/)).toBeNull();
    // Khung sơ đồ không tự mở Draw.io; bấm vào khung mới mở (yêu cầu 2026-11-04).
    expect(screen.queryByTestId("drawio-panel")).toBeNull();
    fireEvent.click(within(screen.getByTestId("answer-t1")).getByRole("button", { name: "Vẽ sơ đồ" }));
    expect(screen.getByTestId("drawio-panel")).toBeInTheDocument();
    // A diagram-only answer still offers an explicit way to add explanation text.
    expect(within(screen.getByTestId("answer-t1")).getByTestId("write-part-t1")).toHaveTextContent("Viết câu trả lời…");
  });

  it("workspace: a skeleton with only the root still gives the student an answer box under it", () => {
    const onChange = vi.fn();
    const empty: DocumentModel = { blocks: [] };
    const { rerender } = render(<DocumentEditor document={empty} onChange={onChange} mode="student" diagramEnabled={false} answerGuidance />);
    expect(within(screen.getByTestId("answer-DOCUMENT")).getByText("Bài làm của bạn")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("write-part-DOCUMENT"));
    expect((onChange.mock.calls[0]![0] as DocumentModel).blocks[0]).toMatchObject({ origin: "STUDENT", type: "PARAGRAPH" });
    // Bài nhóm: chỉ người giữ phần "Toàn bài" mới có ô viết; chỉ xem thì không có.
    rerender(<DocumentEditor document={empty} onChange={onChange} mode="student" diagramEnabled={false} answerGuidance writableParts={new Set<string>()} />);
    expect(screen.queryByTestId("write-part-DOCUMENT")).toBeNull();
    rerender(<DocumentEditor document={empty} onChange={onChange} mode="student" diagramEnabled={false} answerGuidance readOnly />);
    expect(screen.queryByTestId("write-part-DOCUMENT")).toBeNull();
    rerender(<DocumentEditor document={empty} onChange={onChange} mode="student" diagramEnabled={false} />);
    expect(screen.getByTestId("write-part-DOCUMENT")).toBeInTheDocument();
  });

  it("workspace: guidance is opt-in and cannot enable editing for read-only or author mode", () => {
    const onChange = vi.fn();
    const { rerender } = render(<DocumentEditor document={doc} onChange={onChange} mode="student" diagramEnabled answerGuidance readOnly />);
    expect(screen.queryByRole("button", { name: "Thêm sơ đồ cho câu này" })).toBeNull();
    expect(screen.queryByTestId("write-part-t1")).toBeNull();
    rerender(<DocumentEditor document={doc} onChange={onChange} mode="author" diagramEnabled answerGuidance />);
    expect(screen.queryByText("Bài làm của bạn")).toBeNull();
    rerender(<DocumentEditor document={doc} onChange={onChange} mode="student" diagramEnabled={false} answerGuidance />);
    expect(screen.queryByRole("button", { name: "Thêm sơ đồ cho câu này" })).toBeNull();
    fireEvent.click(screen.getByTestId("write-part-t1"));
    const next = onChange.mock.calls[0]![0] as DocumentModel;
    expect(next.blocks[2]).toMatchObject({ origin: "STUDENT", type: "PARAGRAPH" });
    rerender(<DocumentEditor document={next} onChange={onChange} mode="student" diagramEnabled={false} answerGuidance />);
    const field = screen.getByRole("textbox", { name: "Đoạn văn" });
    expect(field).toHaveTextContent("");
    // Dòng bài làm đầu tiên còn trống có chữ gợi ý ngắn như của giảng viên (yêu cầu 2026-11-10).
    expect(field).toHaveAttribute("data-placeholder", "Viết câu trả lời…");
    expect(next.blocks[2]).toMatchObject({ content: { runs: [{ text: "" }] } });
  });

  it("người học: chữ của giảng viên nhạt, không có nút khóa hay thao tác; viết vào phần trống", () => {
    const onChange = vi.fn();
    render(<DocumentEditor document={doc} onChange={onChange} mode="student" diagramEnabled={false} />);
    const teacherBlock = screen.getByTestId("block-t2");
    expect(teacherBlock).toHaveAttribute("title", "Đề của giảng viên, không sửa được");
    expect(teacherBlock).toHaveClass("opacity-70");
    expect(screen.queryByText(/Không thể chỉnh sửa/)).toBeNull();
    expect(within(teacherBlock).queryByLabelText("Thao tác khối")).toBeNull();
    expect(screen.queryByLabelText("Kiểu đoạn")).toBeNull();
    fireEvent.click(screen.getByTestId("write-part-t1"));
    const next = onChange.mock.calls[0]![0] as DocumentModel;
    expect(next.blocks).toHaveLength(3);
    expect(next.blocks[2]!).toMatchObject({ origin: "STUDENT", type: "PARAGRAPH" });
  });

  it("người soạn thêm mục ngay dòng đang đứng; nút chèn sơ đồ chỉ thêm khung, bấm khung mới mở Draw.io ở cột phải đẩy trang sang trái", () => {
    const onChange = vi.fn();
    const { rerender } = render(<DocumentEditor document={{ blocks: [] }} onChange={onChange} mode="author" diagramEnabled />);
    fireEvent.click(screen.getByLabelText("Chèn sơ đồ Draw.io"));
    fireEvent.click(screen.getByTestId("add-DIAGRAM"));
    const inserted = onChange.mock.calls[0]![0] as DocumentModel;
    expect(inserted.blocks[0]!).toMatchObject({ origin: "TEACHER", type: "DIAGRAM", content: { diagramType: "OTHER" } });
    rerender(<DocumentEditor document={inserted} onChange={onChange} mode="author" diagramEnabled />);
    expect(screen.queryByTestId("drawio-panel")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Vẽ sơ đồ" }));
    expect(screen.getByTestId("drawio-panel")).toBeInTheDocument();
    expect(document.documentElement).toHaveClass("drawio-panel-open");
    expect(screen.queryByRole("dialog", { name: /Draw.io/ })).toHaveAttribute("data-testid", "drawio-panel");
    fireEvent.click(screen.getByRole("button", { name: /Đóng/ }));
    expect(screen.queryByTestId("drawio-panel")).toBeNull();
    expect(document.documentElement).not.toHaveClass("drawio-panel-open");
    rerender(<DocumentEditor document={doc} onChange={onChange} mode="author" diagramEnabled />);
    fireEvent.mouseDown(screen.getByTestId("block-t2"));
    fireEvent.click(screen.getByTestId("add-block"));
    expect((onChange.mock.calls.at(-1)![0] as DocumentModel).blocks.map((b) => b.type === "HEADING" ? b.content.style : b.id))
      .toEqual(["H1", "t2", "H2"]);
  });

  it("thanh công cụ: gạch ngang, màu chữ, căn giữa áp cho cả đoạn; hoàn tác trả lại bản trước", () => {
    const onChange = vi.fn();
    render(<DocumentEditor document={doc} onChange={onChange} mode="author" diagramEnabled />);
    fireEvent.mouseDown(screen.getByTestId("block-t2"));
    fireEvent.click(screen.getByLabelText("Gạch ngang"));
    expect((onChange.mock.calls[0]![0] as DocumentModel).blocks[1]!.content).toEqual({ runs: [{ text: "Đề bài", bold: true, strike: true }] });
    fireEvent.click(screen.getByLabelText("Màu chữ"));
    fireEvent.click(screen.getByLabelText("#C5221F"));
    expect((onChange.mock.calls[1]![0] as DocumentModel).blocks[1]!.content).toEqual({ runs: [{ text: "Đề bài", bold: true, color: "#C5221F" }] });
    fireEvent.click(screen.getByLabelText("Căn giữa"));
    expect((onChange.mock.calls[2]![0] as DocumentModel).blocks[1]!.content).toMatchObject({ align: "CENTER" });
    fireEvent.click(screen.getByLabelText("Hoàn tác"));
    expect(onChange.mock.calls[3]![0]).toEqual(doc);
  });

  it("sửa đoạn văn giữ định dạng của đoạn", () => {
    const onChange = vi.fn();
    render(<DocumentEditor document={doc} onChange={onChange} mode="author" diagramEnabled={false} />);
    const field = screen.getByLabelText("Đoạn văn");
    field.querySelector("span")!.textContent = "Đề mới";
    fireEvent.input(field);
    const next = onChange.mock.calls[0]![0] as DocumentModel;
    expect(next.blocks[1]!.content).toEqual({ runs: [{ text: "Đề mới", bold: true }] });
  });

  it("bôi đen rồi chỉnh thì chỉ đổi phần bôi đen; không còn nút mã; nút + Mục thêm mục cùng tầng, không có menu", () => {
    const onChange = vi.fn();
    render(<DocumentEditor document={doc} onChange={onChange} mode="author" diagramEnabled={false} />);
    fireEvent.mouseDown(screen.getByTestId("block-t2"));
    const field = screen.getByLabelText("Đoạn văn");
    field.focus();
    setCaret(field, 0, 2);
    fireEvent.click(screen.getByLabelText("Nghiêng (Ctrl+I)"));
    expect((onChange.mock.calls[0]![0] as DocumentModel).blocks[1]!.content).toEqual({
      runs: [{ text: "Đề", bold: true, italic: true }, { text: " bài", bold: true }],
    });
    fireEvent.click(screen.getByLabelText("Màu chữ"));
    fireEvent.click(screen.getByLabelText("#C5221F"));
    expect((onChange.mock.calls[1]![0] as DocumentModel).blocks[1]!.content).toEqual({
      runs: [{ text: "Đề", bold: true, color: "#C5221F" }, { text: " bài", bold: true }],
    });
    expect(screen.queryByLabelText("Mã")).toBeNull();
    expect(screen.queryByLabelText("Kiểu đoạn")).toBeNull();
    expect(screen.getByTestId("add-block")).toHaveTextContent("Câu hỏi");
    fireEvent.click(screen.getByTestId("add-block"));
    expect(screen.queryByRole("menuitem")).toBeNull();
  });

  it("mỗi mục có ô văn bản với dòng cuối; mục con nằm trong ô văn bản của mục cha; đáy mỗi ô có nút thêm mục con", () => {
    const onChange = vi.fn();
    const withQuestion: DocumentModel = { blocks: [...doc.blocks, { id: "q1", origin: "TEACHER", type: "HEADING", content: { style: "H2", text: "Câu 1" } }] };
    render(<DocumentEditor document={withQuestion} onChange={onChange} mode="author" diagramEnabled={false} />);
    const problemBox = document.querySelector('[data-section="t1"] > [data-leaf-body]')!;
    // Mục đã có mục con: không còn dòng cuối ở giữa (trên mục con) hay "+" giữa các mục, chỉ một dòng cuối và một "+" ở đáy.
    expect(screen.queryByTestId("tail-t1")).toBeNull();
    expect(document.querySelector('[data-testid^="add-sibling"]')).toBeNull();
    expect(problemBox.querySelector('[data-section="q1"]')).not.toBeNull();
    expect(screen.getByTestId("tail-q1")).toBeInTheDocument();
    expect(screen.getByTestId("number-t1")).toHaveTextContent("I.");
    expect(screen.getByTestId("number-q1")).toHaveTextContent("1.");
    fireEvent.focus(within(screen.getByTestId("tail-end-t1")).getByLabelText("Dòng cuối"));
    const problemRow = screen.getByTestId("quick-add-t1");
    expect(problemRow.parentElement).toBe(problemBox);
    expect(problemRow.previousElementSibling).toBe(screen.getByTestId("tail-end-t1"));
    expect(screen.getByTestId("tail-end-t1").previousElementSibling).toBe(problemBox.querySelector('[data-section="q1"]'));
    expect(screen.getByTestId("tail-end-DOCUMENT")).toBeInTheDocument();
    expect(within(problemRow).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Thêm ý"]);
    fireEvent.click(within(problemRow).getByRole("button", { name: "Thêm ý" }));
    expect((onChange.mock.calls[0]![0] as DocumentModel).blocks.map((b) => b.type === "HEADING" ? b.content.style : b.id)).toEqual(["H1", "t2", "H2", "H2"]);
    // "+" luôn hiện ở đáy mỗi ô văn bản, kể cả khi con trỏ ở mục khác (yêu cầu 2026-11-10).
    fireEvent.focus(within(screen.getByTestId("tail-q1")).getByLabelText("Dòng cuối"));
    expect(screen.getByTestId("quick-add-t1")).toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId("quick-add-q1")).getByRole("button", { name: "Thêm ý" }));
    expect((onChange.mock.calls[1]![0] as DocumentModel).blocks.map((b) => b.type === "HEADING" ? b.content.style : b.id)).toEqual(["H1", "t2", "H2", "H3"]);
  });

  it("nút xóa góc trái trên xóa cả mục: xóa mục con chỉ bỏ mục đó, xóa mục cha bỏ cả mục con bên trong", () => {
    const onChange = vi.fn();
    const withQuestion: DocumentModel = { blocks: [...doc.blocks,
      { id: "q1", origin: "TEACHER", type: "HEADING", content: { style: "H2", text: "Câu 1" } },
      { id: "a1", origin: "TEACHER", type: "PARAGRAPH", content: { runs: [{ text: "Nội dung câu 1" }] } },
      { id: "p2", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Đề 2" } }] };
    render(<DocumentEditor document={withQuestion} onChange={onChange} mode="author" diagramEnabled={false} />);
    expect(screen.getByTestId("number-p2")).toHaveTextContent("II.");
    fireEvent.click(within(document.querySelector<HTMLElement>('[data-section="q1"]')!).getByRole("button", { name: "Xóa câu hỏi" }));
    expect((onChange.mock.calls[0]![0] as DocumentModel).blocks.map((b) => b.id)).toEqual(["t1", "t2", "p2"]);
    fireEvent.click(within(document.querySelector<HTMLElement>('[data-section="t1"]')!).getAllByRole("button", { name: "Xóa câu hỏi" })[0]!);
    expect((onChange.mock.calls[1]![0] as DocumentModel).blocks.map((b) => b.id)).toEqual(["p2"]);
  });

  it("gõ vào dòng cuối thành đoạn mới cuối phần; xóa hết chữ đoạn cuối thì đoạn đó mất", () => {
    const onChange = vi.fn();
    render(<DocumentEditor document={doc} onChange={onChange} mode="author" diagramEnabled={false} />);
    const tail = within(screen.getByTestId("tail-t1")).getByLabelText("Dòng cuối");
    tail.textContent = "Ý mới";
    fireEvent.input(tail);
    const added = onChange.mock.calls[0]![0] as DocumentModel;
    expect(added.blocks).toHaveLength(3);
    expect(added.blocks[2]).toMatchObject({ type: "PARAGRAPH", content: { runs: [{ text: "Ý mới" }] } });
    const last = within(screen.getByTestId("block-t2")).getByLabelText("Đoạn văn");
    last.textContent = "";
    fireEvent.input(last);
    expect((onChange.mock.calls[1]![0] as DocumentModel).blocks.map((b) => b.id)).toEqual(["t1"]);
  });

  it("tài liệu chưa có mục: dòng cuối và nút thêm Mục; xem Từng phần chuyển được giữa các mục", () => {
    const onChange = vi.fn();
    const { rerender } = render(<DocumentEditor document={{ blocks: [] }} onChange={onChange} mode="author" diagramEnabled={false} />);
    fireEvent.focus(within(screen.getByTestId("tail-DOCUMENT")).getByLabelText("Dòng cuối"));
    expect(within(screen.getByTestId("quick-add-DOCUMENT")).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Thêm câu hỏi"]);
    const two: DocumentModel = { blocks: [
      { id: "p1", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Đề 1" } },
      { id: "q1", origin: "TEACHER", type: "HEADING", content: { style: "H2", text: "Câu A" } },
      { id: "q2", origin: "TEACHER", type: "HEADING", content: { style: "H2", text: "Câu B" } },
    ] };
    // Đang xem mục 1 (ở mép trên màn hình), các mục con còn ở dưới.
    const tops: Record<string, number> = { p1: 100, q1: 600, q2: 900 };
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const top = tops[this.dataset.section ?? ""] ?? 0;
      return { top, bottom: top + 100, left: 0, right: 0, width: 0, height: 100, x: 0, y: top, toJSON: () => ({}) };
    });
    rerender(<DocumentEditor document={two} onChange={onChange} mode="author" diagramEnabled={false} />);
    fireEvent.click(screen.getByRole("radio", { name: "Từng phần" }));
    rect.mockRestore();
    // Mỗi mục là một trang: 1. (chỉ văn bản của mục), 1.1., 1.2.; mở đúng trang của mục đang xem.
    expect(screen.getByTestId("step-nav")).toHaveTextContent("1 / 3");
    expect(document.querySelector('[data-section="p1"]')).not.toBeNull();
    expect(document.querySelector('[data-section="q1"]')).toBeNull();
    expect(within(screen.getByTestId("step-nav")).getAllByRole("button").map((b) => b.textContent)).toEqual(["", ""]);
    // Nút chuyển trang có cả ở đầu trang.
    expect(within(screen.getByTestId("step-nav-top")).getByRole("button", { name: "Phần sau" })).toBeEnabled();
    fireEvent.click(within(screen.getByTestId("step-nav")).getByRole("button", { name: "Phần sau" }));
    expect(screen.getByTestId("step-nav")).toHaveTextContent("2 / 3");
    expect(document.querySelector('[data-section="q1"]')).not.toBeNull();
    fireEvent.click(within(screen.getByTestId("step-nav")).getByRole("button", { name: "Phần sau" }));
    expect(document.querySelector('[data-section="q1"]')).toBeNull();
    expect(document.querySelector('[data-section="q2"]')).not.toBeNull();
    // Bấm mục cha chưa có chữ riêng khi đang ở mục con: sang trang mục con đầu tiên (1.1), không ở lại trang mục con khác.
    act(() => { window.dispatchEvent(new CustomEvent("document:show-part", { detail: { headingId: "p1" } })); });
    expect(screen.getByTestId("step-nav")).toHaveTextContent("2 / 3");
    expect(document.querySelector('[data-section="q1"]')).not.toBeNull();
    // Mục cha có chữ riêng thì mở trang của chính nó.
    const withText: DocumentModel = { blocks: [two.blocks[0]!,
      { id: "t", origin: "TEACHER", type: "PARAGRAPH", content: { runs: [{ text: "Bối cảnh" }] } }, ...two.blocks.slice(1)] };
    rerender(<DocumentEditor document={withText} onChange={onChange} mode="author" diagramEnabled={false} />);
    act(() => { window.dispatchEvent(new CustomEvent("document:show-part", { detail: { headingId: "p1" } })); });
    expect(screen.getByTestId("step-nav")).toHaveTextContent("1 / 3");
  });

  it("mục lục chọn mục thấp (không cuộn tới mép trên được): đổi sang Từng phần mở đúng mục đó", () => {
    const two: DocumentModel = { blocks: [
      { id: "p1", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Đề 1" } },
      { id: "p2", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Đề 2" } },
      { id: "p3", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Đề 3" } },
    ] };
    // Trang đã cuộn hết: mục 2 vẫn ở mép trên, mục 3 ở thấp.
    const tops: Record<string, number> = { p1: -500, p2: 100, p3: 600 };
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const top = tops[this.dataset.section ?? ""] ?? 0;
      return { top, bottom: top + 100, left: 0, right: 0, width: 0, height: 100, x: 0, y: top, toJSON: () => ({}) };
    });
    render(<DocumentEditor document={two} onChange={vi.fn()} mode="author" diagramEnabled={false} />);
    act(() => { window.dispatchEvent(new CustomEvent("document:show-part", { detail: { headingId: "p3" } })); });
    act(() => { window.dispatchEvent(new Event("scroll")); });
    fireEvent.click(screen.getByRole("radio", { name: "Từng phần" }));
    rect.mockRestore();
    expect(screen.getByTestId("step-nav")).toHaveTextContent("3 / 3");
  });

  it("tài liệu thay từ ngoài (AI ghi đề): Ctrl+Z về bản trước, Ctrl+Y tiến lại", () => {
    const onChange = vi.fn();
    const ai: DocumentModel = { blocks: [{ id: "a1", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Đề AI" } }] };
    const { rerender } = render(<DocumentEditor document={doc} onChange={onChange} mode="author" diagramEnabled={false} />);
    rerender(<DocumentEditor document={ai} onChange={onChange} mode="author" diagramEnabled={false} externalEdit={{ id: 1, before: doc }} />);
    fireEvent.keyDown(screen.getByTestId("document-editor"), { key: "z", ctrlKey: true });
    expect(onChange).toHaveBeenLastCalledWith(doc);
    // Trang soạn đề nhận ra bản trước AI, bản AI theo tham chiếu để trả lại rubric và hướng dẫn của bản đó.
    expect(onChange.mock.lastCall![0]).toBe(doc);
    rerender(<DocumentEditor document={doc} onChange={onChange} mode="author" diagramEnabled={false} externalEdit={{ id: 1, before: doc }} />);
    fireEvent.keyDown(screen.getByTestId("document-editor"), { key: "y", ctrlKey: true });
    expect(onChange).toHaveBeenLastCalledWith(ai);
    expect(onChange.mock.lastCall![0]).toBe(ai);
  });

  it("chỉ đọc có nút giữa (lịch sử nộp bài) vẫn đổi được Cả trang / Từng phần", () => {
    const two: DocumentModel = { blocks: [
      { id: "p1", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Đề 1" } },
      { id: "p2", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Đề 2" } },
    ] };
    render(<DocumentEditor document={two} onChange={vi.fn()} mode="student" diagramEnabled={false} readOnly
      toolbarCenter={<span>Lượt</span>} />);
    fireEvent.click(screen.getByRole("radio", { name: "Từng phần" }));
    expect(screen.getByTestId("step-nav")).toHaveTextContent(/\/ 2/);
  });

  it("chỉ đọc thì không có thanh thêm khối", () => {
    render(<DocumentEditor document={doc} onChange={vi.fn()} mode="author" diagramEnabled readOnly />);
    expect(screen.queryByTestId("add-PARAGRAPH")).toBeNull();
  });

  it("Enter tách đoạn tại con trỏ, đoạn mới giữ định dạng", () => {
    const onChange = vi.fn();
    render(<DocumentEditor document={doc} onChange={onChange} mode="author" diagramEnabled={false} />);
    const field = screen.getByLabelText("Đoạn văn");
    setCaret(field, 2);
    fireEvent.keyDown(field, { key: "Enter" });
    const next = onChange.mock.calls[0]![0] as DocumentModel;
    expect(next.blocks).toHaveLength(3);
    expect(next.blocks[1]!.content).toEqual({ runs: [{ text: "Đề", bold: true }] });
    expect(next.blocks[2]!).toMatchObject({ origin: "TEACHER", type: "PARAGRAPH", content: { runs: [{ text: " bài", bold: true }] } });
  });

  it("Backspace ở đoạn trống thì xóa đoạn", () => {
    const onChange = vi.fn();
    const empty: DocumentModel = { blocks: [...doc.blocks, { id: "p3", origin: "STUDENT", type: "PARAGRAPH", content: { runs: [{ text: "" }] } }] };
    render(<DocumentEditor document={empty} onChange={onChange} mode="student" diagramEnabled={false} />);
    fireEvent.keyDown(screen.getByLabelText("Đoạn văn"), { key: "Backspace" });
    expect((onChange.mock.calls[0]![0] as DocumentModel).blocks.map((b) => b.id)).toEqual(["t1", "t2"]);
  });

  it("người học chỉ viết trong phần lá; cùng tầng cùng màu, lá khung màu ruột trắng", () => {
    const onChange = vi.fn();
    const tree: DocumentModel = {
      blocks: [
        { id: "intro", origin: "TEACHER", type: "PARAGRAPH", content: { runs: [{ text: "Phần chung" }] } },
        { id: "a", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Phân tích" } },
        { id: "a1", origin: "TEACHER", type: "HEADING", content: { style: "H2", text: "Use case" } },
        { id: "p1", origin: "TEACHER", type: "PARAGRAPH", content: { runs: [{ text: "Vẽ use case" }] } },
        { id: "b", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Thiết kế" } },
      ],
    };
    const { container } = render(<DocumentEditor document={tree} onChange={onChange} mode="student" diagramEnabled />);
    const branch = container.querySelector<HTMLElement>('[data-section="a"]')!;
    const leaf = container.querySelector<HTMLElement>('[data-section="a1"]')!;
    const sibling = container.querySelector<HTMLElement>('[data-section="b"]')!;
    expect(branch.style.backgroundColor).not.toBe("");
    expect(branch.contains(leaf)).toBe(true);
    expect(leaf).toHaveAttribute("data-leaf");
    expect(leaf.style.backgroundColor).not.toBe(branch.style.backgroundColor);
    expect(sibling.style.backgroundColor).toBe(branch.style.backgroundColor);
    expect(leaf.querySelector("[data-leaf-body]")).toHaveClass("bg-surface");
    expect(within(leaf.querySelector<HTMLElement>("[data-leaf-body]")!).getByTestId("block-p1")).toBeInTheDocument();
    expect(screen.getByTestId("write-part-a1").textContent).toBe("");
    fireEvent.mouseDown(screen.getByTestId("block-intro"));
    expect(screen.getByLabelText("Chèn bảng")).toBeDisabled();
    fireEvent.click(screen.getByTestId("write-part-a1"));
    const next = onChange.mock.calls[0]![0] as DocumentModel;
    expect(next.blocks.map((b) => b.id).slice(0, 4)).toEqual(["intro", "a", "a1", "p1"]);
    expect(next.blocks[4]!).toMatchObject({ origin: "STUDENT", type: "PARAGRAPH" });
  });

  it("người học bấm thẳng vào sơ đồ của giảng viên trong phần để vẽ; sơ đồ ở phần chung thì không bấm được", () => {
    const diagram = (id: string): DocumentBlock => ({ id, origin: "TEACHER", type: "DIAGRAM", content: { diagramType: "CLASS", xml: "<mxfile/>" } });
    const tree: DocumentModel = {
      blocks: [diagram("common"), { id: "h", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Thiết kế" } }, diagram("slot")],
    };
    render(<DocumentEditor document={tree} onChange={vi.fn()} mode="student" diagramEnabled />);
    expect(within(screen.getByTestId("block-slot")).getByRole("button", { name: "Vẽ sơ đồ" })).toBeEnabled();
    expect(within(screen.getByTestId("block-common")).getByRole("button")).toBeDisabled();
    // Sơ đồ của đề trong phần: nút ✕ vẫn có nhưng mờ; ở phần chung thì không có.
    expect(within(screen.getByTestId("block-slot")).getByLabelText("Sơ đồ của đề")).toBeDisabled();
    expect(within(screen.getByTestId("block-common")).queryByLabelText("Sơ đồ của đề")).toBeNull();
  });

  it("bảng: ô vuông + − nằm ngoài bảng, của cột ở trên đầu, của hàng bên trái; ✕ ở góc cùng hàng với nút của cột", () => {
    const onChange = vi.fn();
    const table: DocumentModel = { blocks: [{ id: "tb", origin: "TEACHER", type: "TABLE", content: { rows: [[{ runs: [{ text: "a" }] }], [{ runs: [{ text: "b" }] }]] } }] };
    render(<DocumentEditor document={table} onChange={onChange} mode="author" diagramEnabled />);
    // Nút nổi đè lên chỗ xung quanh, không chiếm hàng, cột riêng của bảng.
    expect(screen.getByTestId("column-tools-0")).toHaveClass("absolute", "bottom-full");
    expect(screen.getByTestId("row-tools-0")).toHaveClass("absolute", "right-full");
    const corner = within(screen.getByTestId("block-tb")).getAllByLabelText("Xóa bảng").find((button) => button.textContent === "✕")!;
    expect(corner.parentElement).toHaveClass("absolute", "right-full", "bottom-full");
    expect(screen.getByLabelText("Ô 1-1").closest("tr")!.children).toHaveLength(1);
    expect(screen.queryByText("Hàng tiêu đề")).toBeNull();
    fireEvent.click(screen.getAllByLabelText("Chèn hàng bên dưới")[0]!);
    expect((onChange.mock.calls[0]![0] as DocumentModel).blocks[0]!.content).toMatchObject({ rows: [[{ runs: [{ text: "a" }] }], [{ runs: [{ text: "" }] }], [{ runs: [{ text: "b" }] }]] });
    fireEvent.click(screen.getByLabelText("Chèn cột bên phải"));
    expect((onChange.mock.calls[1]![0] as DocumentModel).blocks[0]!.content).toMatchObject({ rows: [[{ runs: [{ text: "a" }] }, { runs: [{ text: "" }] }], [{ runs: [{ text: "b" }] }, { runs: [{ text: "" }] }]] });
    fireEvent.click(screen.getAllByLabelText("Xóa hàng")[1]!);
    expect((onChange.mock.calls[2]![0] as DocumentModel).blocks[0]!.content).toMatchObject({ rows: [[{ runs: [{ text: "a" }] }]] });
    // Bảng còn một cột: "−" của cột là xóa cả bảng; nút ✕ ở góc trên trái cũng xóa bảng.
    fireEvent.click(within(screen.getByTestId("column-tools-0")).getByLabelText("Xóa bảng"));
    expect((onChange.mock.calls[3]![0] as DocumentModel).blocks).toEqual([]);
    fireEvent.click(corner);
    expect((onChange.mock.calls[4]![0] as DocumentModel).blocks).toEqual([]);
  });

  it("người học điền bảng của đề trong phần: sửa ô, thêm hàng, không xóa; bảng ở phần chung vẫn khóa", () => {
    const onChange = vi.fn();
    const table = (id: string): DocumentBlock => ({ id, origin: "TEACHER", type: "TABLE", content: { headerRow: true, rows: [[{ runs: [{ text: "Ca" }] }], [{ runs: [{ text: "" }] }]] } });
    const tree: DocumentModel = {
      blocks: [table("common"), { id: "h", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Kiểm thử" } }, table("slot")],
    };
    render(<DocumentEditor document={tree} onChange={onChange} mode="student" diagramEnabled />);
    expect(within(screen.getByTestId("block-common")).queryByRole("textbox")).toBeNull();
    const slot = screen.getByTestId("block-slot");
    expect(within(slot).queryByLabelText("Thao tác khối")).toBeNull();
    expect(within(slot).queryByLabelText("Xóa hàng")).toBeNull();
    // Ô bảng là ô chữ định dạng được (contentEditable), không còn là textarea.
    const cell = within(slot).getByLabelText("Ô 2-1");
    cell.textContent = "Đăng nhập";
    fireEvent.input(cell);
    expect((onChange.mock.calls[0]![0] as DocumentModel).blocks[2]!).toMatchObject({
      id: "slot", origin: "TEACHER", content: { headerRow: true, rows: [[{ runs: [{ text: "Ca" }] }], [{ runs: [{ text: "Đăng nhập" }] }]] },
    });
    expect(within(slot).queryByLabelText("Xóa bảng")).toBeNull();
    expect(within(slot).getByLabelText("Bảng của đề")).toBeDisabled();
    // Hàng, cột nào cũng có đủ nút; "−" của hàng, cột của đề bị khóa.
    expect(within(slot).getAllByLabelText("Chèn hàng bên dưới")).toHaveLength(2);
    expect(within(slot).getAllByLabelText("Hàng của đề")).toHaveLength(2);
    within(slot).getAllByLabelText("Hàng của đề").forEach((button) => expect(button).toBeDisabled());
    expect(within(slot).getByLabelText("Cột của đề")).toBeDisabled();
    fireEvent.click(within(slot).getAllByLabelText("Chèn hàng bên dưới")[0]!);
    const inserted = (onChange.mock.calls[1]![0] as DocumentModel).blocks[2]!.content as { rows: { added?: boolean }[][] };
    expect(inserted.rows).toHaveLength(3);
    expect(inserted.rows[1]!.every((cell) => cell.added)).toBe(true);
  });

  it("người học xóa được hàng, cột mình thêm (ô có cờ added), cả khi chèn giữa bảng của đề", () => {
    const onChange = vi.fn();
    const added = (text: string) => ({ runs: [{ text }], added: true });
    const filled: DocumentModel = { blocks: [{ id: "h", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Kiểm thử" } },
      { id: "slot", origin: "TEACHER", type: "TABLE", content: { rows: [[{ runs: [{ text: "Ca" }] }, added("ghi chú")], [added("thêm"), added("")], [{ runs: [{ text: "" }] }, added("")]] } }] };
    render(<DocumentEditor document={filled} onChange={onChange} mode="student" diagramEnabled />);
    expect(screen.getByLabelText("Xóa hàng")).toBeEnabled();
    expect(screen.getByLabelText("Xóa cột")).toBeEnabled();
    fireEvent.click(screen.getByLabelText("Xóa hàng"));
    expect(((onChange.mock.calls[0]![0] as DocumentModel).blocks[1]!.content as { rows: unknown[][] }).rows).toHaveLength(2);
    fireEvent.click(screen.getByLabelText("Xóa cột"));
    expect(((onChange.mock.calls[1]![0] as DocumentModel).blocks[1]!.content as { rows: unknown[][] }).rows.every((row) => row.length === 1)).toBe(true);
  });

  it("không còn menu ba chấm; sơ đồ trải hết bề ngang, có nút ✕ ở góc để xóa", () => {
    const onChange = vi.fn();
    const withDiagram: DocumentModel = { blocks: [...doc.blocks, { id: "d", origin: "TEACHER", type: "DIAGRAM", content: { diagramType: "OTHER", xml: "<mxfile/>" } }] };
    render(<DocumentEditor document={withDiagram} onChange={onChange} mode="author" diagramEnabled />);
    expect(screen.queryByLabelText("Thao tác khối")).toBeNull();
    const canvas = within(screen.getByTestId("block-d")).getByRole("button", { name: "Vẽ sơ đồ" });
    expect(canvas).toHaveClass("w-full");
    expect(canvas.parentElement!.parentElement).not.toHaveClass("items-center");
    fireEvent.click(within(screen.getByTestId("block-d")).getByLabelText("Xóa sơ đồ"));
    expect((onChange.mock.calls[0]![0] as DocumentModel).blocks.map((b) => b.id)).toEqual(["t1", "t2"]);
  });

  it("ô chọn cỡ bảng: lưới cột cố định, mỗi ô một ô vuông riêng", () => {
    const onChange = vi.fn();
    render(<DocumentEditor document={{ blocks: [] }} onChange={onChange} mode="author" diagramEnabled />);
    fireEvent.click(screen.getByLabelText("Chèn bảng"));
    const grid = screen.getByTestId("table-picker").firstElementChild!;
    expect(grid).toHaveClass("grid-cols-[repeat(10,18px)]");
    expect(screen.getByLabelText("3 × 4")).toHaveClass("size-[18px]");
    fireEvent.click(screen.getByLabelText("3 × 4"));
    const rows = ((onChange.mock.calls[0]![0] as DocumentModel).blocks[0]!.content as { rows: unknown[][] }).rows;
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveLength(4);
  });

  it("chèn bảng khi con trỏ ở ô Bài làm còn trống của câu 1 thì bảng vào câu 1, không xuống câu cuối", () => {
    const onChange = vi.fn();
    const two: DocumentModel = { blocks: [
      { id: "q1", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Câu 1" } },
      { id: "q1p", origin: "TEACHER", type: "PARAGRAPH", content: { runs: [{ text: "Đề câu 1" }] } },
      { id: "q2", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Câu 2" } },
      { id: "q2a", origin: "STUDENT", type: "PARAGRAPH", content: { runs: [{ text: "Trả lời câu 2" }] } },
    ] };
    render(<DocumentEditor document={two} onChange={onChange} mode="student" diagramEnabled={false} answerGuidance />);
    // Con trỏ vừa ở câu 2 rồi chuyển sang ô trống của câu 1.
    fireEvent.focus(within(screen.getByTestId("block-q2a")).getByRole("textbox"));
    fireEvent.focus(screen.getByTestId("write-part-q1"));
    fireEvent.click(screen.getByLabelText("Chèn bảng"));
    fireEvent.click(screen.getByLabelText("2 × 2"));
    const blocks = (onChange.mock.calls.at(-1)![0] as DocumentModel).blocks;
    expect(blocks.map((b) => b.type)).toEqual(["HEADING", "PARAGRAPH", "TABLE", "HEADING", "PARAGRAPH"]);
    expect(blocks.findIndex((b) => b.type === "TABLE")).toBeLessThan(blocks.findIndex((b) => b.id === "q2"));
  });

  it("chèn ảnh: trang mất focus khi mở hộp chọn tệp thì ảnh vẫn vào câu đang viết, không xuống câu cuối", async () => {
    const onChange = vi.fn();
    const two: DocumentModel = { blocks: [
      { id: "q1", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Câu 1" } },
      { id: "q1a", origin: "STUDENT", type: "PARAGRAPH", content: { runs: [{ text: "" }] } },
      { id: "q2", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Câu 2" } },
      { id: "q2a", origin: "STUDENT", type: "PARAGRAPH", content: { runs: [{ text: "Trả lời câu 2" }] } },
    ] };
    render(<DocumentEditor document={two} onChange={onChange} mode="student" diagramEnabled={false} answerGuidance
      uploadImage={async () => "file-ref"} />);
    const line = within(screen.getByTestId("block-q1a")).getByRole("textbox");
    act(() => line.focus());
    // Hộp chọn tệp mở ra: ô chữ mất focus, trình soạn thảo xóa chỗ con trỏ.
    act(() => line.blur());
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    fireEvent.change(screen.getByTestId("add-IMAGE"), { target: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
    const blocks = (onChange.mock.calls[0]![0] as DocumentModel).blocks;
    expect(blocks.findIndex((b) => b.type === "IMAGE")).toBe(2);
    expect(blocks.findIndex((b) => b.id === "q2")).toBeGreaterThan(2);
  });

  it("kéo chuột từ đoạn này sang đoạn khác trong ô bài làm thì chọn được nhiều đoạn rồi xóa một lần", () => {
    const onChange = vi.fn();
    const line = (id: string, text: string): DocumentBlock => ({ id, origin: "STUDENT", type: "PARAGRAPH", content: { runs: [{ text }] } });
    const work: DocumentModel = { blocks: [
      { id: "q1", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Câu 1" } },
      { id: "q1t", origin: "TEACHER", type: "PARAGRAPH", content: { runs: [{ text: "Đề câu 1" }] } },
      line("a1", "Dòng 1"), line("a2", "Dòng 2"), line("a3", "Dòng 3"),
      { id: "q2", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Câu 2" } },
      line("b1", "Câu 2 trả lời"),
    ] };
    render(<DocumentEditor document={work} onChange={onChange} mode="student" diagramEnabled={false} answerGuidance />);
    const editable = (id: string) => within(screen.getByTestId(`block-${id}`)).getByRole("textbox");
    const point = vi.fn(() => editable("a3"));
    const original = document.elementFromPoint;
    document.elementFromPoint = point as unknown as typeof document.elementFromPoint;
    try {
      fireEvent.mouseDown(editable("a1"), { button: 0 });
      fireEvent.mouseMove(document, { buttons: 1, clientX: 10, clientY: 200 });
      fireEvent.mouseUp(document);
      // Đoạn đề của giảng viên và câu 2 không bị chọn.
      expect(["a1", "a2", "a3"].map((id) => screen.getByTestId(`block-${id}`).className.includes("bg-primary-soft"))).toEqual([true, true, true]);
      expect(screen.getByTestId("block-q1t").className).not.toContain("bg-primary-soft");
      expect(screen.getByTestId("block-b1").className).not.toContain("bg-primary-soft");
      fireEvent.keyDown(screen.getByTestId("document-paper"), { key: "Delete" });
      const blocks = (onChange.mock.calls.at(-1)![0] as DocumentModel).blocks;
      expect(blocks.map((b) => b.id).filter((id) => ["a1", "a2", "a3"].includes(id))).toEqual([]);
      expect(blocks.map((b) => b.id)).toContain("b1");
    } finally {
      document.elementFromPoint = original;
    }
  });

  it("Từng phần: chưa đặt con trỏ thì bảng chèn vào cuối trang đang xem, con trỏ còn ở trang khác cũng vậy", () => {
    const onChange = vi.fn();
    const two: DocumentModel = { blocks: [
      { id: "q1", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Bài 1" } },
      { id: "q1p", origin: "TEACHER", type: "PARAGRAPH", content: { runs: [{ text: "Đề bài 1" }] } },
      { id: "q2", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Bài 2" } },
      { id: "q2p", origin: "TEACHER", type: "PARAGRAPH", content: { runs: [{ text: "Đề bài 2" }] } },
    ] };
    const { rerender } = render(<DocumentEditor document={two} onChange={onChange} mode="author" diagramEnabled={false} initialView="step" />);
    expect(screen.getByTestId("step-nav")).toHaveTextContent("1 / 2");
    fireEvent.click(screen.getByLabelText("Chèn bảng"));
    fireEvent.click(screen.getByLabelText("2 × 2"));
    let blocks = (onChange.mock.calls.at(-1)![0] as DocumentModel).blocks;
    expect(blocks.findIndex((b) => b.type === "TABLE")).toBe(2);

    // Đặt con trỏ ở bài 2 rồi quay về bài 1: chèn vào bài 1.
    onChange.mockClear();
    rerender(<DocumentEditor document={two} onChange={onChange} mode="author" diagramEnabled={false} initialView="step" />);
    fireEvent.click(within(screen.getByTestId("step-nav")).getByRole("button", { name: "Phần sau" }));
    fireEvent.focus(within(screen.getByTestId("block-q2p")).getByRole("textbox"));
    fireEvent.click(within(screen.getByTestId("step-nav")).getByRole("button", { name: "Phần trước" }));
    fireEvent.click(screen.getByLabelText("Chèn bảng"));
    fireEvent.click(screen.getByLabelText("2 × 2"));
    blocks = (onChange.mock.calls.at(-1)![0] as DocumentModel).blocks;
    expect(blocks.findIndex((b) => b.type === "TABLE")).toBe(2);
  });

  it("dòng trống không có chữ gợi ý", () => {
    const blank: DocumentModel = { blocks: [
      { id: "h", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "" } },
      { id: "p", origin: "TEACHER", type: "PARAGRAPH", content: { runs: [{ text: "" }] } },
      { id: "l", origin: "TEACHER", type: "LIST", content: { ordered: false, items: [{ level: 0, runs: [{ text: "" }] }] } },
    ] };
    const { container } = render(<DocumentEditor document={blank} onChange={vi.fn()} mode="author" diagramEnabled />);
    expect(container.querySelectorAll("textarea[placeholder]")).toHaveLength(0);
  });

  it("chỉ đọc ở chế độ người học: phần chưa có bài làm hiện chữ báo", () => {
    render(<DocumentEditor document={doc} onChange={vi.fn()} mode="student" diagramEnabled readOnly emptyLeafLabel="Sinh viên viết ở đây" />);
    expect(screen.getByTestId("empty-part-t1")).toHaveTextContent("Sinh viên viết ở đây");
  });

  it.each([
    ["sơ đồ mẫu người học đã vẽ lên", "TEACHER", true],
    ["sơ đồ người học tự thêm", "STUDENT", false],
  ] as const)("chỉ đọc: phần chỉ có %s không bị báo chưa làm", (_name, origin, studentEdited) => {
    // E2E 2026-12-01: trang chấm và lịch sử báo "chưa làm" ngay dưới statechart đã vẽ.
    const drawn: DocumentModel = { blocks: [
      { id: "t1", origin: "TEACHER", type: "HEADING", content: { style: "H1", text: "Câu 1" } },
      { id: "d", origin, type: "DIAGRAM", content: { diagramType: "STATE", xml: "<mxfile/>", alt: "", studentEdited } },
    ] };
    render(<DocumentEditor document={drawn} onChange={vi.fn()} mode="student" diagramEnabled readOnly answerGuidance
      emptyLeafLabel="Sinh viên chưa làm" />);
    expect(screen.queryByTestId("empty-part-t1")).toBeNull();
  });

  it("màn hẹp thì ghi chú nằm ngay dưới block của nó", () => {
    render(<DocumentEditor document={doc} onChange={vi.fn()} mode="author" diagramEnabled={false}
      comments={[{ key: "t1", anchorBlockId: "t1", content: <p>Rubric phân tích</p> }, { key: "x", anchorBlockId: "missing", content: <p>Mất neo</p> }]} />);
    expect(within(screen.getByTestId("block-t1")).getByText("Rubric phân tích")).toBeInTheDocument();
    expect(screen.queryByText("Mất neo")).toBeNull();
  });
});

describe("định dạng từng phần", () => {
  const runs = [{ text: "Xin chào", bold: true }, { text: " bạn" }];

  it("bôi đen thì chỉ bật, tắt hoặc tô màu phần đó; phần còn lại giữ định dạng", () => {
    expect(toggleFlagRange(runs, 4, 8, "italic")).toEqual([{ text: "Xin ", bold: true }, { text: "chào", bold: true, italic: true }, { text: " bạn" }]);
    expect(toggleFlagRange(runs, 0, 8, "bold")).toEqual([{ text: "Xin chào bạn" }]);
    expect(colorRange(runs, 8, 12, "color", "#C5221F")).toEqual([{ text: "Xin chào", bold: true }, { text: " bạn", color: "#C5221F" }]);
  });

  it("Enter tách đoạn giữ định dạng hai nửa; dòng ↔ danh sách giữ định dạng", () => {
    expect(splitRuns(runs, 4)).toEqual([[{ text: "Xin ", bold: true }], [{ text: "chào", bold: true }, { text: " bạn" }]]);
    expect(splitRuns(runs, 12)).toEqual([runs, [{ text: "" }]]);
    const lines = runLines([{ text: "Dòng 1\nDòng 2", italic: true }]);
    expect(lines).toEqual([[{ text: "Dòng 1", italic: true }], [{ text: "Dòng 2", italic: true }]]);
    expect(joinLines(lines)).toEqual([{ text: "Dòng 1\nDòng 2", italic: true }]);
  });

  it("ô chữ đọc lại đúng run vẽ ra, cả thẻ trình duyệt tự chèn khi xóa, gộp", () => {
    const root = document.createElement("div");
    root.innerHTML = renderRunsHtml([{ text: "a<b>", bold: true }, { text: "c", color: "#C5221F", highlight: "#FFF475" }]);
    expect(readRuns(root)).toEqual([{ text: "a<b>", bold: true }, { text: "c", color: "#C5221F", highlight: "#FFF475" }]);
    root.innerHTML = '<b>đậm</b><span style="font-style: italic; color: rgb(197, 34, 31)">nghiêng</span>thường<br>';
    expect(readRuns(root)).toEqual([{ text: "đậm", bold: true }, { text: "nghiêng", italic: true, color: "#C5221F" }, { text: "thường" }]);
  });
});

describe("đổi kiểu block", () => {
  const paragraph: DocumentBlock = { id: "p", origin: "TEACHER", type: "PARAGRAPH", content: { runs: [{ text: "Dòng 1\nDòng 2", italic: true }] } };

  it("đoạn thành tiêu đề, danh sách và ngược lại, giữ id và định dạng", () => {
    expect(convertBlock(paragraph, "H2")).toEqual({ id: "p", origin: "TEACHER", type: "HEADING", content: { style: "H2", text: "Dòng 1 Dòng 2" } });
    const list = convertBlock(paragraph, "OL");
    expect(list).toMatchObject({ type: "LIST", content: { ordered: true, items: [{ runs: [{ text: "Dòng 1", italic: true }] }, { runs: [{ text: "Dòng 2", italic: true }] }] } });
    expect(convertBlock(list, "P")).toEqual(paragraph);
  });
});

describe("phần và rubric", () => {
  const heading = (id: string, style: "H1" | "H2", text: string): DocumentBlock => ({ id, origin: "TEACHER", type: "HEADING", content: { style, text } });
  const tree: DocumentModel = {
    blocks: [
      heading("a", "H1", "Phân tích"),
      heading("a1", "H2", "Use case"),
      { id: "p1", origin: "TEACHER", type: "PARAGRAPH", content: { runs: [{ text: "Vẽ use case" }] } },
      heading("a2", "H2", "Lớp"),
      heading("b", "H1", "Thiết kế"),
      { id: "p2", origin: "STUDENT", type: "PARAGRAPH", content: { runs: [{ text: "Bài làm" }] } },
    ],
  };

  it("phần là tiêu đề lá của cây, giống backend", () => {
    const parts = computeParts(tree);
    expect(parts.map((p) => p.partId)).toEqual(["a1", "a2", "b"]);
    expect(parts[0]).toMatchObject({ title: "Phân tích › Use case", ancestorHeadingIds: ["a"] });
    expect(computeParts({ blocks: [] })).toEqual([{ partId: "DOCUMENT", headingBlockId: null, ancestorHeadingIds: [], title: "Toàn bài" }]);
  });

  it("block thuộc mục lá gần nhất phía trên", () => {
    const sections = numberSections(tree, computeParts(tree));
    expect(sections.get("p1")).toBe("a1");
    expect(sections.get("p2")).toBe("b");
    expect(sections.has("a")).toBe(false);
  });

  it("tổng điểm và rubric đủ để duyệt", () => {
    const criteria: RubricCriterion[] = [{ criterionId: "c", title: "Đúng ký hiệu", description: "", kind: "TEXT",
      items: [{ itemId: "i", text: "Actor", points: 1.5 }, { itemId: "j", text: "", points: null }] }];
    expect(sumRubricTotal(criteria)).toBe(1.5);
    expect(isRubricComplete(criteria)).toBe(false);
    expect(isRubricComplete([{ ...criteria[0]!, items: [criteria[0]!.items[0]!] }])).toBe(true);
  });

  it("thẻ rubric bên lề: tên mục, tổng điểm, các mục chấm; có trình sửa thì luôn hiện, không cần bấm", () => {
    const criteria: RubricCriterion[] = [{ criterionId: "c", title: "Có actor", description: "", kind: "TEXT", items: [{ itemId: "i", text: "Có actor", points: 2 }] }];
    const { rerender } = render(<RubricNote title="Phân tích › Use case" criteria={criteria} />);
    expect(screen.getByText("Use case")).toBeInTheDocument();
    expect(screen.getByText("2 điểm")).toBeInTheDocument();
    expect(screen.getByText("Có actor")).toHaveClass("truncate");
    rerender(<RubricNote title="Phân tích › Use case" criteria={criteria} editor={<p>Trình sửa</p>} />);
    expect(screen.getByText("Trình sửa")).toBeInTheDocument();
  });

  it("rubric atomic: tiêu chí nhiều mục tách mỗi mục một dòng; lưu mỗi dòng thành một tiêu chí", () => {
    const legacy: RubricCriterion[] = [{ criterionId: "c", title: "Ký hiệu", description: "", kind: "DIAGRAM",
      items: [{ itemId: "i", text: "Có actor", points: 1 }, { itemId: "j", text: "Có use case", points: 2 }] }];
    const items = splitAtomicItems(legacy);
    expect(items.map((item) => item.text)).toEqual(["Ký hiệu: Có actor", "Ký hiệu: Có use case"]);
    const saved = buildCriteria(items);
    expect(saved).toHaveLength(2);
    expect(saved[0]!).toMatchObject({ title: "Ký hiệu: Có actor", kind: "TEXT", items: [{ itemId: "i", text: "Ký hiệu: Có actor", points: 1 }] });
    expect(sumRubricTotal(saved)).toBe(3);
    expect(isRubricComplete(saved)).toBe(true);
    expect(buildCriteria([{ criterionId: null, itemId: null, text: "x".repeat(300), points: 1 }])[0]!.title).toHaveLength(200);
  });
});

describe("CommentRail", () => {
  it("extends answer blank space to its rubric height and releases it when the rail disappears", () => {
    let cardHeight = 240;
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute("data-comment") ? cardHeight : 0;
    });
    const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, this.hasAttribute("data-leaf-body") ? 50 : this.hasAttribute("data-block-id") ? 10 : 0, 100, 20);
    });
    function Rail() {
      const paper = useRef<HTMLDivElement>(null);
      return <>
        <div ref={paper}><section data-section="h1" data-leaf>
          <div data-block-id="h1">Câu 1</div><div data-leaf-body data-testid="answer-body">Bài làm ngắn</div>
        </section></div>
        <CommentRail paper={paper} matchSectionHeight comments={[{ key: "h1", anchorBlockId: "h1", content: <p>Tiêu chí</p> }]} />
      </>;
    }
    try {
      const { unmount } = render(<Rail />);
      const body = screen.getByTestId("answer-body");
      expect(body.style.minHeight).toBe("200px");
      cardHeight = 100;
      fireEvent(window, new Event("resize"));
      expect(body.style.minHeight).toBe("60px");
      unmount();
      expect(body.style.minHeight).toBe("");
    } finally {
      height.mockRestore();
      bounds.mockRestore();
    }
  });

  it("thẻ nằm trong dải của phần và dính khi cuộn qua đầu phần", () => {
    function Rail() {
      const paper = useRef<HTMLDivElement>(null);
      return (
        <>
          <div ref={paper}><div data-block-id="h1">Mục 1</div><div data-block-id="h2">Mục 2</div></div>
          <CommentRail paper={paper} comments={[{ key: "h1", anchorBlockId: "h1", content: <p>Rubric 1</p> }, { key: "h2", anchorBlockId: "h2", content: <p>Rubric 2</p> }]} />
        </>
      );
    }
    render(<Rail />);
    const card = screen.getByText("Rubric 1").closest("[data-comment]");
    expect(card).toHaveClass("sticky");
    expect(card).toHaveStyle({ top: "calc(var(--doc-toolbar-top, 4rem) + var(--doc-toolbar-height, 2.25rem) + 0.5rem)" });
    expect(card?.parentElement).toHaveAttribute("data-comment-band", "h1");
  });
});

describe("DocumentViewer và RubricViewer", () => {
  it("vẽ heading, đoạn đậm và bảng rubric có tổng", () => {
    render(<>
      <DocumentViewer document={doc} />
      <RubricViewer criteria={[{ criterionId: "c", title: "Nội dung", description: "", kind: "TEXT", items: [{ itemId: "i", text: "Đủ ý", points: 2.5 }] }]} total={2.5} />
    </>);
    expect(screen.getByText("Phân tích")).toBeInTheDocument();
    expect(screen.getByText("Đề bài")).toHaveClass("font-bold");
    expect(screen.getByText("Tổng")).toBeInTheDocument();
    expect(screen.getAllByText("2,5")).toHaveLength(2);
  });
});

describe("decodeSvgDataUri", () => {
  it("giải base64 có dấu tiếng Việt và từ chối loại khác", () => {
    const svg = "<svg><text>Sơ đồ</text></svg>";
    const base64 = btoa(String.fromCharCode(...new TextEncoder().encode(svg)));
    expect(decodeSvgDataUri(`data:image/svg+xml;base64,${base64}`)).toBe(svg);
    expect(decodeSvgDataUri(`data:image/svg+xml,${encodeURIComponent(svg)}`)).toBe(svg);
    expect(decodeSvgDataUri("data:image/png;base64,AAAA")).toBeNull();
  });
});

describe("chế độ xem và số câu hỏi (yêu cầu 2026-11-10)", () => {
  it("bài chưa có câu hỏi vẫn chuyển được sang Từng phần", () => {
    render(<DocumentEditor document={{ blocks: [] }} onChange={vi.fn()} mode="author" diagramEnabled={false} />);
    fireEvent.click(screen.getByRole("radio", { name: "Từng phần" }));
    expect(screen.getByRole("radio", { name: "Từng phần" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("step-nav")).toBeInTheDocument();
  });

  it("phần số La Mã viết kiểu chữ có chân, phần sau giữ nguyên", () => {
    const { container } = render(<p><SectionNumber value="IV.2.a." /></p>);
    expect(container).toHaveTextContent("IV.2.a.");
    expect(container.querySelector(".font-roman")).toHaveTextContent(/^IV$/);
  });
});

describe("menu sơ đồ (yêu cầu 2026-11-27)", () => {
  it("đầu menu là Tạo mới, dưới là các mẫu; chọn mẫu chèn khung có sẵn hình, bấm vào vẫn mở Draw.io", async () => {
    const onChange = vi.fn();
    const { rerender } = render(<DocumentEditor document={{ blocks: [] }} onChange={onChange} mode="author" diagramEnabled />);
    fireEvent.click(screen.getByLabelText("Chèn sơ đồ Draw.io"));
    const items = screen.getAllByRole("menuitem").map((item) => item.textContent);
    expect(items[0]).toBe("Tạo mới");
    expect(items).toHaveLength(15);
    fireEvent.click(screen.getByTestId("add-DIAGRAM-CLASS"));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const inserted = onChange.mock.calls[0]![0] as DocumentModel;
    const block = inserted.blocks[0]!;
    expect(block).toMatchObject({ type: "DIAGRAM", content: { diagramType: "CLASS" } });
    expect(block.type === "DIAGRAM" && block.content.xml).toContain("ClassA");
    expect(block.type === "DIAGRAM" && block.content.svgPreview).toContain("<svg");
    rerender(<DocumentEditor document={inserted} onChange={onChange} mode="author" diagramEnabled />);
    expect(screen.queryByTestId("drawio-panel")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sửa sơ đồ" }));
    expect(screen.getByTestId("drawio-panel")).toBeInTheDocument();
  });
});

describe("sơ đồ chỉ đọc trên trang chấm (2026-12-01)", () => {
  it("nền luôn trắng và bấm vào mở popup phóng to", () => {
    const doc: DocumentModel = { blocks: [{ id: "d", origin: "STUDENT", type: "DIAGRAM",
      content: { diagramType: "CLASS", xml: "<mxfile/>", svgPreview: "<svg xmlns=\"http://www.w3.org/2000/svg\"><rect/></svg>" } }] };
    render(<DocumentViewer document={doc} />);
    const figure = screen.getByRole("button", { name: "Phóng to sơ đồ" });
    expect(figure.className).toContain("bg-white");
    fireEvent.click(figure);
    const image = screen.getByTestId("diagram-zoom-image");
    expect(image.style.width).toBe("100%");
    fireEvent.click(screen.getByRole("button", { name: "Phóng to" }));
    expect(image.style.width).toBe("150%");
    fireEvent.click(screen.getByRole("button", { name: "Thu nhỏ" }));
    fireEvent.click(screen.getByRole("button", { name: "Thu nhỏ" }));
    expect(image.style.width).toBe("75%");
    // Giữ Space rồi kéo để di chuyển sơ đồ trong popup toàn màn hình.
    const viewport = screen.getByTestId("diagram-zoom-viewport");
    fireEvent.keyDown(window, { code: "Space" });
    expect(viewport.className).toContain("cursor-grab");
    fireEvent.pointerDown(viewport, { clientX: 200, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(viewport, { clientX: 150, clientY: 170, pointerId: 1 });
    expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([50, 30]);
    fireEvent.keyUp(window, { code: "Space" });
    expect(viewport.className).not.toContain("cursor-grab");
    // Review PR #176: chuyển cửa sổ khi đang giữ Space thì không bị kẹt ở chế độ kéo.
    fireEvent.keyDown(window, { code: "Space" });
    fireEvent.blur(window);
    expect(viewport.className).not.toContain("cursor-grab");
  });
});

describe("mẫu sơ đồ thêm theo quy chuẩn chấm (2026-12-01)", () => {
  it("mỗi mẫu dựng được XML Draw.io và SVG xem trước", () => {
    for (const type of DIAGRAM_TEMPLATE_TYPES) {
      expect(buildTemplateXml(type), type).toMatch(/^<mxfile>.*<\/mxfile>$/);
      expect(buildTemplateSvg(type), type).toContain("<svg");
    }
    expect(buildTemplateXml("DFD")).toContain("shape=partialRectangle");
    expect(buildTemplateXml("DEPLOYMENT")).toContain("shape=cube");
    expect(buildTemplateXml("PACKAGE")).toContain("shape=folder");
    expect(buildTemplateXml("SWIMLANE")).toContain("swimlane;horizontal=0");
    // Review PR #176: bước nằm trong làn, toạ độ theo làn, để kéo làn trong Draw.io thì bước đi theo.
    expect(buildTemplateXml("SWIMLANE")).toMatch(/id="s1"[^>]*parent="lane1"><mxGeometry x="60" y="25"/);
    expect(buildTemplateXml("SWIMLANE")).toMatch(/id="s2"[^>]*parent="lane2"><mxGeometry x="260" y="25"/);
  });

  it("giữ điểm nối của cạnh trong Draw.io để hai thông điệp sequence không chồng nhau", () => {
    // Smoke staging 2026-12-12: thiếu điểm nối thì Draw.io nối cả hai thông điệp vào giữa lifeline.
    const xml = buildTemplateXml("SEQUENCE");
    expect(xml).toMatch(/id="m1"[^>]*exitX=0\.5;exitY=0\.381;[^>]*entryX=0\.5;entryY=0\.381;/);
    expect(xml).toMatch(/id="m2"[^>]*exitX=0\.5;exitY=0\.6667;[^>]*entryX=0\.5;entryY=0\.6667;/);
    for (const type of DIAGRAM_TEMPLATE_TYPES) {
      for (const style of buildTemplateXml(type).matchAll(/edge="1"[^>]*/g)) {
        for (const [, value] of style[0].matchAll(/(?:exit|entry)[XY]=([\d.]+)/g)) expect(Number(value), type).toBeLessThanOrEqual(1);
      }
    }
  });

  it("mẫu không có loại riêng lưu OTHER, loại thật đọc từ đề và rubric", async () => {
    const onChange = vi.fn();
    render(<DocumentEditor document={{ blocks: [] }} onChange={onChange} mode="author" diagramEnabled />);
    fireEvent.click(screen.getByLabelText("Chèn sơ đồ Draw.io"));
    fireEvent.click(screen.getByTestId("add-DIAGRAM-CONTEXT"));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const block = (onChange.mock.calls[0]![0] as DocumentModel).blocks[0]!;
    expect(block).toMatchObject({ type: "DIAGRAM", content: { diagramType: "OTHER" } });
    expect(block.type === "DIAGRAM" && block.content.xml).toContain("System");
  });
});

describe("sơ đồ mẫu của đề trong bài làm (yêu cầu 2026-11-27)", () => {
  const template = (edited: boolean): DocumentModel => ({ blocks: [{ id: "d", origin: "TEACHER", type: "DIAGRAM",
    content: { diagramType: "CLASS", xml: "<mxfile/>", svgPreview: "<svg xmlns=\"http://www.w3.org/2000/svg\"><rect/></svg>", ...(edited ? { studentEdited: true } : {}) } }] });

  it("người học chưa vẽ thì hiện Bấm để vẽ thay vì hình mẫu; đã vẽ thì hiện hình", () => {
    const { rerender } = render(<DocumentEditor document={template(false)} onChange={vi.fn()} mode="student" diagramEnabled />);
    expect(screen.getByRole("button", { name: "Vẽ sơ đồ" })).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
    rerender(<DocumentEditor document={template(true)} onChange={vi.fn()} mode="student" diagramEnabled />);
    expect(screen.getByRole("button", { name: "Sửa sơ đồ" })).toBeInTheDocument();
  });

  it("người soạn vẫn thấy hình mẫu", () => {
    render(<DocumentEditor document={template(false)} onChange={vi.fn()} mode="author" diagramEnabled />);
    expect(screen.getByRole("button", { name: "Sửa sơ đồ" })).toBeInTheDocument();
  });
});

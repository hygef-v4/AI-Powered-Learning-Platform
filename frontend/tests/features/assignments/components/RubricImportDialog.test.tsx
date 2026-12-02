import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RubricImportDialog, type RubricImportTarget } from "@/features/assignments/components/RubricImportDialog";
import type { RubricCriterion } from "@/shared/document";

const criterion = (text: string, points: number | null): RubricCriterion =>
  ({ criterionId: text, title: text, description: "", kind: "TEXT", items: [{ itemId: text, text, points }] });

const targets: RubricImportTarget[] = [
  { partId: "ASSIGNMENT", title: "Toàn bài", criteria: [], locked: false },
  { partId: "q1", title: "I. Class Diagram", criteria: [criterion("Old item", 3)], locked: false },
  { partId: "q2", title: "II. Sequence Diagram", criteria: [], locked: true },
  { partId: "q3", title: "III. Activity Diagram", criteria: [criterion("Keep me", 3)], locked: false },
];

function docx(name = "Rubric.docx") {
  return new File(["PK"], name, { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}

describe("RubricImportDialog", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("saves first, previews matched parts, skips locked ones and applies the file's items", async () => {
    const requests: string[] = [];
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
      requests.push(String(input));
      return Promise.resolve(new Response(JSON.stringify({
        parts: [
          { partId: "q1", title: "I. Class Diagram", criteria: [criterion("Inheritance", 2), criterion("Multiplicity", 1)] },
          { partId: "q2", title: "II. Sequence Diagram", criteria: [criterion("Lifelines", 4)] },
        ],
        warnings: [{ code: "UNMATCHED_SECTION", section: "Câu lạ", row: null, value: null },
          { code: "MISSING_POINTS", section: "I. Class Diagram", row: 3, value: "" }],
      }), { status: 200, headers: { "Content-Type": "application/json" } }));
    }));
    const prepare = vi.fn(async () => 1);
    const onApply = vi.fn();
    render(<RubricImportDialog assignmentId="a1" targets={targets} prepare={prepare} onApply={onApply} onClose={vi.fn()} />);

    fireEvent.change(screen.getByTestId("rubric-import-input"), { target: { files: [docx()] } });

    const row = await screen.findByTestId("rubric-import-row-q1");
    expect(prepare).toHaveBeenCalled();
    expect(requests[0]).toContain("/assignments/a1/rubric:import-docx");
    expect(row).toHaveTextContent("I. Class Diagram");
    expect(row).toHaveTextContent("1 mục · 3 điểm → 2 mục · 3 điểm");
    expect(screen.getByTestId("rubric-import-row-q2")).toHaveTextContent("Đã khóa, bỏ qua");
    expect(screen.getByTestId("rubric-import-file-card")).toHaveTextContent("Rubric.docx");
    const stats = screen.getByTestId("rubric-import-preview").querySelector("dl")!;
    expect([...stats.querySelectorAll("dd")].map((dd) => dd.textContent)).toEqual(["1", "2", "3"]);
    expect(screen.queryByTestId("rubric-import-row-q3")).toBeNull();
    expect(screen.getByText(/Bỏ qua "Câu lạ"/)).toBeInTheDocument();
    expect(screen.getByText("I. Class Diagram, dòng 3: chưa có điểm.")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("rubric-import-apply"));
    await waitFor(() => expect(onApply).toHaveBeenCalled());
    const applied = onApply.mock.calls[0]![0] as { partId: string; criteria: RubricCriterion[] }[];
    expect(applied.map((part) => part.partId)).toEqual(["q1"]);
    expect(applied[0]!.criteria.map((c) => c.items[0]!.text)).toEqual(["Inheritance", "Multiplicity"]);
  });

  it("starts with a drop zone like the DOCX import and reads a dropped file", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ parts: [], warnings: [] }),
      { status: 200, headers: { "Content-Type": "application/json" } }))));
    render(<RubricImportDialog assignmentId="a1" targets={targets} prepare={vi.fn(async () => 1)} onApply={vi.fn()} onClose={vi.fn()} />);
    const drop = screen.getByTestId("rubric-import-drop");
    expect(drop).toHaveTextContent("Kéo tệp DOCX vào đây");
    expect(screen.getByTestId("rubric-import-apply")).toBeDisabled();
    fireEvent.drop(drop, { dataTransfer: { types: ["Files"], files: [docx()] } });
    expect(await screen.findByText("Không có phần nào trong tệp khớp với đề.")).toBeInTheDocument();
    expect(screen.getByTestId("rubric-import-apply")).toBeDisabled();
  });

  it("refuses files that are not .docx before calling the server", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<RubricImportDialog assignmentId="a1" targets={targets} prepare={vi.fn()} onApply={vi.fn()} onClose={vi.fn()} />);
    fireEvent.change(screen.getByTestId("rubric-import-input"), { target: { files: [docx("rubric.pdf")] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Chỉ nhận tệp Word (.docx).");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("explains how to replace a DOCX the server cannot read", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      Response.json({ code: "DOCX_INVALID", detail: "Không đọc được tệp DOCX" }, { status: 400 }),
    ));
    render(<RubricImportDialog assignmentId="a1" targets={targets} prepare={vi.fn(async () => true)} onApply={vi.fn()} onClose={vi.fn()} />);
    const file = new File(["plain text"], "broken.docx");
    fireEvent.change(screen.getByTestId("rubric-import-input"), { target: { files: [file] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Hãy chọn tệp Word (.docx) hợp lệ.");
    expect(screen.getByTestId("rubric-import-apply")).toBeDisabled();
  });
});

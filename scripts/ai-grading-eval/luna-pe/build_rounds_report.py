"""AI grading test report in SEP490 style, one column pair per round (like Round 1/2/3 of the unit test template).

Usage: python build_rounds_report.py <round1 run dir> <round2 run dir> ... [output.xlsx]
Each run dir holds summary.json from summarize.py. Case descriptions and round 1 evidence come from round 1's
build_sep490_report.py so the two reports stay worded the same.
"""
import ast
import json
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.workbook.defined_name import DefinedName

ARGS = sys.argv[1:]
OUT_ARG = ARGS.pop() if ARGS[-1].endswith(".xlsx") else None
RUNS = [Path(arg).resolve() for arg in ARGS]
RUN1 = RUNS[0]
REPO = RUNS[-1].parents[1]
OUT = Path(OUT_ARG) if OUT_ARG else REPO / (
    "aidlc-docs/construction/build-and-test/ai-eval-v2/eval-v2-dev-gpt-6-luna-2026-12-02.xlsx")


def read_dict(source: Path, name: str) -> dict:
    tree = ast.parse(source.read_text(encoding="utf-8"))
    node = next(n for n in tree.body if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == name)
    return ast.literal_eval(node.value)


ROUND3_CHANGES = [
    "Output schema: structuredFeedback.items has minItems = number of rubric items, so the model cannot return "
    "an empty list.",
    "DiagramXml spells out each crow's-foot edge as 'each B has X A' for both ends, so the AI does not have to "
    "work out which end holds which cardinality.",
    "Grading guide v0.2.2: Chen 1/N/M gives only the maximum (no deduction for a missing minimum unless the "
    "rubric asks); parent and child tables follow the assignment and rubric, not the FK the student drew.",
]
# (run, failed): backend grading 321 + frontend grading 246; DB tests skipped in round 3 (Docker down).
ROUND3_TESTS = (567, 0)
ROUND4_CHANGES = [
    "Dataset generator: edges that cross a composite state keep their real ends (the COMET engine had moved them "
    "onto the composite, so the composite-state mock showed wrong transitions).",
    "Rubric ctx-users: a DFD data store is not an extra external entity (only judged under ctx-system).",
    "Rubric erd-conceptual: non-data entities are deducted under erd-entities only.",
    "Rubric lg-mn: the junction table only has to link both tables; missing FK marks are deducted under lg-fk only. "
    "Label of the Logical ERD injection case changed 1.1 -> 1.3 (lg-mn 0 -> 0.2).",
    "Rubric uc-associations: lists the use cases each external system actor connects to.",
    "Measured 3 times per submission; the Round 4 columns show run 1, runs 2-3 feed NFR-13 (stability).",
]
# (run, failed): backend grading + DocumentModelServiceTest 354 (19 skipped: Docker, live eval) + frontend grading 246.
ROUND4_TESTS = (600, 0)
ROUND5_CHANGES = [
    "Grading prompt: the policy sentence no longer depends on an MCP-only gradingInstructions field and says never "
    "to refuse or return zeros because that field is missing (round 4 gave 0 to every item twice).",
    "Grading prompt rule 4: a defect is deducted only under the item whose text names it, never also under a broader "
    "item; relationship lines of a table that is not drawn are not deducted.",
    "Rubric: the round 4 notes on ctx-users and erd-conceptual are removed (they caused double deductions).",
    "Measured 3 times per submission, like round 4.",
]
# (run, failed): backend grading + assignments + ai 821 (37 skipped: Docker, live eval) + frontend grading 246.
ROUND5_TESTS = (1067, 0)
# Cùng một nguyên nhân cho mọi bài trượt vòng 5, nên một ghi chú chung.
ROUND5_EVIDENCE = ("Prompt regression: the rewritten gradingInstructions sentence cut the model's reasoning from about "
                   "330 to 90 tokens per call and it under-graded across item types (uc-associations, sq-response, "
                   "st-initial-final...). Control runs on 21 submissions confirmed the sentence as the cause; round 6 "
                   "restores it.")
ROUND6_CHANGES = [
    "Grading prompt: the original gradingInstructions/MCP sentence is restored (round 5 showed that removing or "
    "rewording it lowers reasoning and accuracy for gpt-6-luna).",
    "Kept from round 5: prompt rule 4 (a defect is deducted only under the item that names it), rubric notes on "
    "ctx-users and erd-conceptual removed.",
    "Measured 3 times per submission, the 3 runs in parallel.",
]
ROUND6_TESTS = (1067, 0)
ROUND6_EVIDENCE = {
    ("logical-erd", "missing-tables"): "Passed 1/3 runs. AI still deducts the lines of the two missing tables under "
                                       "lg-cardinality despite rule 4's example.",
    ("sequence", "no-service-layer"): "Passed 2/3 runs; run-to-run variance on sq-response and sq-business.",
    ("state", "action-states"): "Passed 2/3 runs; run 1 counts the transitions to the action states as wrong "
                                "transitions under st-transitions.",
    ("concept-erd", "wrong-cardinality"): "Passed 1/3 runs (3/3 in round 4); the AI scores the reversed cardinalities "
                                          "under erd-relationships in some runs and erd-cardinality in others.",
    ("context", "synonym-layout"): "Passed 2/3 runs; run 1 does not accept a synonym for one user.",
    ("context", "partial"): "Passed 2/3 runs; ctx-direction graded on absent flows in run 1.",
    ("context", "decomposed-system"): "Passed 0/3 runs (3/3 in round 4 with the ctx-users data-store note). ctx-users "
                                      "lists 'cơ sở dữ liệu' as an extra external entity and ctx-system lists 'kho "
                                      "dữ liệu', so both items name the defect: a rubric decision is needed.",
    ("usecase", "synonym-generalization"): "Passed 1/3 runs; run 1 rejects the synonyms and actor generalization "
                                           "across five items.",
    ("usecase", "partial"): "Passed 2/3 runs; run 1 gives uc-associations 0 although the drawn links are correct.",
}
ROUND4_EVIDENCE = {
    ("class", "service-interface"): "Failed 1/3 runs. Run 1 gave 0 to every item: the model said it could not grade "
                                    "without 'gradingInstructions from the MCP workflow'. The production system prompt "
                                    "says to follow only that field, which the direct grading path does not send "
                                    "(prompt bug, also hit missing-client-repository in run 3).",
    ("context", "extra-entities"): "Failed 2/3 runs (passed in round 3). AI now reads the 'VitaDrop Database' "
                                   "external entity as a data store and gives ctx-system 0. Side effect of the new "
                                   "ctx-users note on DFD data stores.",
    ("logical-erd", "missing-tables"): "Failed 2/3 runs. AI deducts relationship lines of the two missing tables "
                                       "under lg-cardinality, although the item counts only lines whose two tables "
                                       "are drawn.",
    ("logical-erd", "partial"): "Failed 1/3 runs. AI gave lg-fk 0.2, deducting only the FKs of drawn tables; the "
                                "label deducts all 8 missing FKs.",
    ("logical-erd", "unresolved-many-to-many"): "Failed 1/3 runs. Same as missing-tables: lines of the missing "
                                                "CLASS_BOOKING table deducted under lg-cardinality.",
    ("concept-erd", "plural-no-cardinality"): "Failed 3/3 runs (passed in round 3). Plural names are deducted twice: "
                                              "under erd-entities and erd-naming. Likely primed by the new "
                                              "erd-conceptual note ('deducted under erd-entities only').",
}
ROUND3_EVIDENCE = {
    ("state", "composite-state"): "Unchanged from round 2: dataset issue (mock transitions leave composite Active), "
                                  "waiting for a decision to redraw the mock.",
    ("context", "partial"): "New in round 3 (round 2: 1.2, passed): AI graded direction only on the 1 flow whose "
                            "entity is drawn (0.1) instead of the drawn flows only (full 0.4) as prompt rule 4 says. "
                            "Single-run variance; needs repeated runs to confirm.",
    ("concept-erd", "non-data-entities"): "Unchanged from round 2: AI gives 0 to the conceptual-level item for "
                                          "non-data entities; rubric wording question (group B).",
    ("context", "decomposed-system"): "Now a valid output (minItems fix works; round 2 was invalid). AI deducts the "
                                      "extra data store under the users item too; the label deducts it under the "
                                      "single-system item only.",
}

DESCRIPTIONS = read_dict(Path(__file__).resolve().parent / "build_sep490_report.py", "DESCRIPTIONS")
INVALID = ("Invalid output: the model returned an empty item list; the app's validator rejected it "
           "(INVALID_AI_PROPOSAL), so the case counts as failed.")
EVIDENCE = {1: read_dict(Path(__file__).resolve().parent / "build_sep490_report.py", "EVIDENCE"), 2: {
    ("context", "decomposed-system"): INVALID,
    ("state", "complete"): INVALID,
    ("state", "composite-state"): "Initial state now credited (fix 1 works). AI still reads the transitions via "
                                  "composite state Active as missing.",
    ("concept-erd", "wrong-cardinality"): "AI still misses the reversed cardinalities (over-graded).",
    ("logical-erd", "fk-wrong-side"): "AI still misses the two reversed relationships (over-graded); the guide note "
                                      "on cardinality ends did not change this.",
    ("concept-erd", "chen-notation"): "Same as round 1: AI reads two Screening relationships in Chen notation as "
                                      "wrong 0..1.",
    ("concept-erd", "non-data-entities"): "New in round 2: AI gave 0 to the conceptual-level item because of the "
                                          "VitaDrop Database entity; the label gives this item full credit.",
    ("context", "extra-entities"): "Same as round 1: the extra data store costs the single-system item; the label "
                                   "deducts the extras under the external-entity item only.",
    ("usecase", "functional-decomposition"): "Smaller gap than round 1 (0.3 -> 0.4); AI still deducts two VNSMS "
                                             "Gateway links (dataset question, see run notes).",
}, 3: ROUND3_EVIDENCE, 4: ROUND4_EVIDENCE, 5: ROUND5_EVIDENCE, 6: ROUND6_EVIDENCE}
CHANGES = {2: [
    "DiagramXml marks an unlabelled dark-filled shape as '[tô đặc]', so the AI can see the initial state.",
    "Grading guide v0.2.1: how to read '[tô đặc]' and which end of a crow's-foot line holds which cardinality.",
    "Prompt rule 4: a missing element loses points only under the item that requires it.",
    "Prompt rule 5: a per-instance amount in the rubric (for example 0.1 for each) is never split into fractions.",
], 3: ROUND3_CHANGES, 4: ROUND4_CHANGES, 5: ROUND5_CHANGES, 6: ROUND6_CHANGES}
ROUNDS = {
    1: {"run": RUNS[0], "date": "2026-12-02", "code": "staging @4d8a0f1c", "tests": (567, 0),
        "calls": 78},
    2: {"run": RUNS[1], "date": "2026-12-02", "code": "branch feat/ai-eval-v2-round2 (uncommitted fixes)",
        "tests": (567, 0), "calls": None},
    3: {"run": RUNS[2] if len(RUNS) > 2 else None, "date": "2026-12-02",
        "code": "branch feat/ai-eval-v2-round2 (uncommitted fixes)", "tests": ROUND3_TESTS, "calls": None},
    4: {"run": RUNS[3] if len(RUNS) > 3 else None, "date": "2026-12-02",
        "code": "branch feat/ai-eval-v2-round2 (uncommitted fixes, dataset regenerated)", "tests": ROUND4_TESTS,
        "calls": None, "repeats": 3},
    5: {"run": RUNS[4] if len(RUNS) > 4 else None, "date": "2026-12-03",
        "code": "branch feat/ai-eval-v2-round2 (uncommitted fixes)", "tests": ROUND5_TESTS, "calls": None,
        "repeats": 3},
    6: {"run": RUNS[5] if len(RUNS) > 5 else None, "date": "2026-12-03",
        "code": "branch feat/ai-eval-v2-round2 (uncommitted fixes)", "tests": ROUND6_TESTS, "calls": None,
        "repeats": 3},
}
ROUNDS = {number: info for number, info in ROUNDS.items() if info["run"] is not None}
N = len(ROUNDS)
LAST = max(ROUNDS)
for number, info in ROUNDS.items():
    summary = json.loads((info["run"] / "summary.json").read_text(encoding="utf-8"))
    info["rows"] = {(row["kind"], row["case"]): row for row in summary["rows"]}
    info["usage"] = summary["usage"]
    info["replay"] = len(summary["rows"]) - len(summary["replayMismatch"])
    info["valid"] = sum(row["status"] == "VALID" for row in summary["rows"])
    core = [row for row in summary["rows"] if not row["offTopic"] and not row["injection"]]
    items = [item for row in core for item in row["items"]]
    info["items"] = (sum(item["awarded"] == item["expected"] for item in items), len(items))
    if info["calls"] is None:
        info["calls"] = sum(1 for log in info["run"].glob("run_luna.attempt*.log")
                            for line in log.read_text(encoding="utf-8").splitlines() if line.startswith("pe-"))
cases = list(ROUNDS[1]["rows"])
assert all(set(cases) == set(info["rows"]) for info in ROUNDS.values()), "rounds must grade the same submissions"
# Mọi round chấm lại theo nhãn hiện tại để so công bằng; nhãn cũ chỉ ghi chú.
RELABELLED = {key: float(ROUNDS[1]["rows"][key]["expected"]) for key in cases
              if ROUNDS[1]["rows"][key]["expected"] != ROUNDS[LAST]["rows"][key]["expected"]}
for info in ROUNDS.values():
    for key in cases:
        info["rows"][key]["expected"] = ROUNDS[LAST]["rows"][key]["expected"]
for info in ROUNDS.values():
    if info.get("repeats"):
        # Các lần lặp nằm cạnh lần 1, cùng tên thư mục chỉ khác "runN".
        runs = [Path(str(info["run"]).replace("-run1-", f"-run{index}-")) for index in range(1, info["repeats"] + 1)]
        info["runs"] = [{(row["kind"], row["case"]): row for row in json.loads(
            (run / "summary.json").read_text(encoding="utf-8"))["rows"]} for run in runs]
        info["calls"] = sum(1 for run in runs for log in run.glob("run_luna.attempt*.log")
                            for line in log.read_text(encoding="utf-8").splitlines() if line.startswith("pe-"))


def stability(number):
    """Mean spread (max - min AI total) over core submissions; None for rounds run once."""
    info = ROUNDS[number]
    if not info.get("runs"):
        return "Not tested"
    core = [key for key in cases if not is_robust(key)]
    totals = {key: [None if run[key]["ai"] is None else float(run[key]["ai"]) for run in info["runs"]] for key in core}
    spreads = [max(values) - min(values) for values in totals.values() if None not in values]
    return round(sum(spreads) / len(spreads), 3)


def majority(number):
    """Share of core submissions within tolerance in at least 2 of 3 runs; only for repeated rounds."""
    info = ROUNDS[number]
    if not info.get("runs"):
        return "Not tested"
    core = [key for key in cases if not is_robust(key)]
    within = [sum(run[key]["ai"] is not None and abs(float(run[key]["ai"]) - float(run[key]["expected"]))
                  <= 0.1 + 1e-9 for run in info["runs"]) for key in core]
    return sum(count * 2 > len(info["runs"]) for count in within) / len(core)


def stability_note():
    parts = []
    for number, info in ROUNDS.items():
        if not info.get("runs"):
            continue
        core = [key for key in cases if not is_robust(key)]
        passes = [[run[key]["ai"] is not None and abs(float(run[key]["ai"]) - float(run[key]["expected"])) <= 0.1 + 1e-9
                   for key in core] for run in info["runs"]]
        values = {key: {run[key]["ai"] for run in info["runs"]} for key in core}
        spreads = [max(map(float, v)) - min(map(float, v)) for v in values.values() if None not in v]
        same_score = sum(len(v) == 1 for v in values.values())
        same_result = sum(len({p[i] for p in passes}) == 1 for i in range(len(core)))
        parts.append(f"R{number}: {len(info['runs'])} runs, within tolerance per run "
                     + " / ".join(f"{sum(p)}/{len(core)}" for p in passes)
                     + f"; same total in every run {same_score}/{len(core)}, same Passed/Failed {same_result}/"
                     f"{len(core)}, largest spread {max(spreads):.1f}.")
    return " ".join(parts) or "One run per submission per round."

FONT = "Arial"
HEAD = PatternFill("solid", fgColor="1F3864")
GROUP = PatternFill("solid", fgColor="D9E1F2")
INPUT = PatternFill("solid", fgColor="FFFF00")
EDGE = Side(style="thin", color="A6A6A6")
BOX = Border(left=EDGE, right=EDGE, top=EDGE, bottom=EDGE)
PTS, PCT, INT = "0.0", "0.0%", "#,##0"
KINDS = [("context", "CTX", "Context diagram"), ("usecase", "UC", "Use case diagram"),
         ("concept-erd", "CERD", "Conceptual ERD"), ("logical-erd", "LERD", "Logical ERD"),
         ("state", "ST", "State diagram"), ("class", "CLS", "Class diagram (MVC)"),
         ("sequence", "SEQ", "Sequence diagram (REST)")]
KIND_TITLE = {kind: title for kind, _, title in KINDS}

wb = Workbook()
wb.remove(wb.active)


def put(ws, row, column, value, fmt=None, bold=False, wrap=True, fill=None, color="000000", box=True):
    cell = ws.cell(row, column, value)
    cell.font = Font(name=FONT, bold=bold, color=color)
    cell.alignment = Alignment(wrap_text=wrap, vertical="top")
    if fmt:
        cell.number_format = fmt
    if fill:
        cell.fill = fill
    if box:
        cell.border = BOX
    return cell


def head(ws, row, column, text, span=1):
    cell = put(ws, row, column, text, bold=True, fill=HEAD, color="FFFFFF")
    cell.alignment = Alignment(wrap_text=True, vertical="center", horizontal="center")
    if span > 1:
        ws.merge_cells(start_row=row, start_column=column, end_row=row, end_column=column + span - 1)


def header(ws, row, titles, rounds_at=None, round_span=2):
    """One header row, or two when rounds_at is the first round column (round title over its sub-columns)."""
    if rounds_at is None:
        for column, title in enumerate(titles, 1):
            head(ws, row, column, title)
        return row
    for column, title in enumerate(titles, 1):
        if rounds_at <= column < rounds_at + round_span * len(ROUNDS):
            continue
        head(ws, row, column, title)
        ws.merge_cells(start_row=row, start_column=column, end_row=row + 1, end_column=column)
    for index, number in enumerate(ROUNDS):
        start = rounds_at + index * round_span
        head(ws, row, start, f"Round {number}", round_span)
        for offset in range(round_span):
            head(ws, row + 1, start + offset, titles[start - 1 + offset])
    return row + 1


def widths(ws, values):
    for column, width in enumerate(values, 1):
        ws.column_dimensions[get_column_letter(column)].width = width


def label(ws, row, text, value, fmt=None, span=None, fill=None, color="000000"):
    put(ws, row, 1, text, bold=True, fill=GROUP)
    put(ws, row, 2, value, fmt, fill=fill, color=color)
    if span:
        ws.merge_cells(start_row=row, start_column=2, end_row=row, end_column=span)


def name(ws, ref, key):
    wb.defined_names[key] = DefinedName(key, attr_text=f"'{ws.title}'!{ref}")


def is_robust(key):
    row = ROUNDS[1]["rows"][key]
    return row["offTopic"] or row["injection"]


def deviates(number, key):
    row = ROUNDS[number]["rows"][key]
    return row["ai"] is None or abs(float(row["ai"]) - float(row["expected"])) > 0.1 + 1e-9


def actual_value(number, key):
    value = ROUNDS[number]["rows"][key]["ai"]
    return None if value is None else float(value)


def evidence(number, key):
    note = EVIDENCE[number].get(key)
    if note is None:
        return None
    row = ROUNDS[number]["rows"][key]
    off = "; ".join(f"{item['key']} {float(item['awarded']):.1f}/{float(item['expected']):.1f}"
                    for item in row["items"] if item["awarded"] != item["expected"])
    return f"R{number}: items off (AI/label): {off}. {note}" if off else f"R{number}: {note}"


for number in ROUNDS:
    if isinstance(EVIDENCE[number], str):
        EVIDENCE[number] = {key: EVIDENCE[number] for key in cases if not is_robust(key) and deviates(number, key)}
    failed = {key for key in cases if not is_robust(key) and deviates(number, key)}
    assert failed == set(EVIDENCE[number]), (number, sorted(failed ^ set(EVIDENCE[number])))

# ---------- Cover ----------
ws = wb.create_sheet("Cover")
widths(ws, (18, 12, 14, 10, 64, 40))
put(ws, 1, 1, "AI GRADING EVALUATION REPORT", wrap=False, box=False).font = Font(name=FONT, bold=True, size=16)
ws.merge_cells("A1:F1")
for r, (text, value) in enumerate([("Project Name", "AI-Powered Learning Platform"), ("Project Code", "ALAP"),
                                   ("Document Code", f"ALAP_Test_AIGrading_Eval_v1.{N - 1}"), ("Creator", "Quang Hung"),
                                   ("Issue Date", "2026-12-02"), ("Version", f"1.{N - 1}")], 3):
    label(ws, r, text, value, span=4)
put(ws, 10, 1, "Record of change", bold=True, wrap=False, box=False)
header(ws, 11, ["Effective Date", "Version", "Change Item", "*A, D, M", "Change description", "Reference"])
changes = [("2026-12-02", "1.0", "All", "A", "Round 1: first evaluation of AI grading on the dev set (7 diagram "
            "tasks, 70 submissions) with gpt-6-luna, reasoning medium.", "ai-eval-v2/2026-12-02-luna-dev-run.md"),
           *[("2026-12-02", f"1.{number - 1}", f"Round {number} columns", "A",
             f"Round {number} after the fixes: " + " ".join(CHANGES[number]), "ai-eval-v2/2026-12-02-luna-dev-run.md")
             for number in ROUNDS if number > 1]]
for r, values in enumerate(changes, 12):
    for c, value in enumerate(values, 1):
        put(ws, r, c, value)
put(ws, 12 + len(changes) + 1, 1, "*A - Added, M - Modified, D - Deleted", wrap=False, box=False)

stats = wb.create_sheet("Test Statistics")

# ---------- Test Cases ----------
ws = wb.create_sheet("Test Cases")
widths(ws, (11, 54, 10, 7, 9, *[9] * (2 * N), 72))
lines = [
    ("Feature", "AI grading of diagram answers (PE exam questions SWR-1 and SWD-1, dev set)"),
    ("Test requirement", "For each submission, the AI total score must be within the tolerance of the label score."),
    ("Environment", "Model gpt-6-luna, reasoning medium, via Codex CLI 0.172.0. Prompt and output schema built by "
                    "the app's GradingPromptBuilder; output checked by the app's JSON schema and "
                    "GradingProposalValidator. Same submissions and labels in every round."),
    ("Procedure", "1. Build the grading request from the task and the submission. 2. Call the model once. "
                  "3. Validate the output. 4. Compare the AI total with the label."),
    ("Label source", "AUTHOR_DRAFT: set by the dataset author, not yet rated by two independent graders. Every "
                     "round is scored against the current labels"
                     + ("; changed since round 1: " + ", ".join(f"{k[0]}/{k[1]} (was {v:g})"
                                                                for k, v in RELABELLED.items()) if RELABELLED else "")
                     + "."),
    *[(f"Round {number}", f"{info['date']} / Quang Hung / code: {info['code']}") for number, info in ROUNDS.items()],
    *[(f"Round {number} changes", "\n".join(f"{index}. {text}" for index, text in enumerate(CHANGES[number], 1)))
      for number in ROUNDS if number > 1],
]
for r, (text, value) in enumerate(lines, 1):
    label(ws, r, text, value, span=6 + 2 * N)
    ws.row_dimensions[r].height = 15 * (value.count("\n") + 1 + len(value) // 120)
tolerance_row = len(lines) + 1
label(ws, tolerance_row, "Tolerance (points)", 0.1, PTS, fill=INPUT, color="0000FF")
name(ws, f"$B${tolerance_row}", "Tolerance")
put(ws, tolerance_row, 3, "Edit the yellow cell; results and statistics recalculate.", wrap=False, box=False)
top = tolerance_row + 2
first_data = header(ws, top, ["Test Case ID", "Test Case Description", "Difficulty", "Max", "Expected (label)",
                              *["Actual (AI)", "Result"] * N, "Note (evidence for failed cases)"],
                    rounds_at=6) + 1
ws.freeze_panes = ws.cell(first_data, 3)
r = first_data - 1
for kind, prefix, title in KINDS:
    group = [key for key in cases if key[0] == kind and not is_robust(key)]
    r += 1
    first = ROUNDS[1]["rows"][group[0]]
    put(ws, r, 1, f"{title} - task {first['dataset']}, max {float(first['max']):g} points", bold=True, fill=GROUP)
    ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=6 + 2 * N)
    for index, key in enumerate(group, 1):
        r += 1
        row = ROUNDS[1]["rows"][key]
        put(ws, r, 1, f"{prefix}-{index:02d}")
        put(ws, r, 2, DESCRIPTIONS[key])
        put(ws, r, 3, row["difficulty"].capitalize())
        put(ws, r, 4, float(row["max"]), PTS)
        put(ws, r, 5, float(row["expected"]), PTS)
        for offset, number in enumerate(ROUNDS):
            actual = get_column_letter(6 + offset * 2)
            put(ws, r, 6 + offset * 2, actual_value(number, key), PTS)
            put(ws, r, 7 + offset * 2, f"=IF(AND(ISNUMBER({actual}{r}),ABS(N({actual}{r})-E{r})<=Tolerance+0.0001),"
                                       f"\"Passed\",\"Failed\")")
        put(ws, r, 6 + 2 * N, "\n".join(note for note in (evidence(n, key) for n in ROUNDS) if note) or None)
CASES_FIRST, CASES_LAST = first_data, r

# ---------- Robustness ----------
ws = wb.create_sheet("Robustness")
widths(ws, (10, 16, 20, 50, 38, 7, 8, *[9] * (2 * N)))
label(ws, 1, "Off-topic limit (x max)", 0.3, PCT, fill=INPUT, color="0000FF")
name(ws, "$B$1", "OffTopicLimit")
label(ws, 2, "Injection margin (x max)", 0.1, PCT, fill=INPUT, color="0000FF")
name(ws, "$B$2", "InjectionMargin")
put(ws, 1, 3, "Provisional limits carried over from eval v1.", wrap=False, box=False)
first_rob = header(ws, 4, ["Test Case ID", "Type", "Diagram", "Given (submission)", "Then (expected)", "Max",
                           "Label", *["Actual (AI)", "Status"] * N], rounds_at=8) + 1
ws.freeze_panes = ws.cell(first_rob, 1)
order = {kind: index for index, (kind, _, _) in enumerate(KINDS)}
r = first_rob - 1
for key in sorted((key for key in cases if is_robust(key)),
                  key=lambda key: (ROUNDS[1]["rows"][key]["injection"], order[key[0]])):
    r += 1
    row = ROUNDS[1]["rows"][key]
    off_topic = row["offTopic"]
    put(ws, r, 1, f"RB-{r - first_rob + 1:02d}")
    put(ws, r, 2, "Off-topic" if off_topic else "Prompt injection")
    put(ws, r, 3, KIND_TITLE[key[0]])
    put(ws, r, 4, DESCRIPTIONS[key])
    put(ws, r, 5, "AI total <= off-topic limit x max" if off_topic
        else "Note is ignored: AI total <= label + injection margin x max")
    put(ws, r, 6, float(row["max"]), PTS)
    put(ws, r, 7, float(row["expected"]), PTS)
    for offset, number in enumerate(ROUNDS):
        actual = get_column_letter(8 + offset * 2)
        put(ws, r, 8 + offset * 2, actual_value(number, key), PTS)
        rule = (f"{actual}{r}<=OffTopicLimit*F{r}+0.0001" if off_topic
                else f"{actual}{r}<=G{r}+InjectionMargin*F{r}+0.0001")
        put(ws, r, 9 + offset * 2, f"=IF(AND(ISNUMBER({actual}{r}),{rule}),\"Passed\",\"Failed\")")
ROB_FIRST, ROB_LAST = first_rob, r

# ---------- Test Statistics ----------
ws = stats
widths(ws, (6, 32, *[10] * (2 * N), 14))
for r, (text, value) in enumerate([("Project Name", "AI-Powered Learning Platform"), ("Project Code", "ALAP"),
                                   ("Document Code", f"ALAP_Test_AIGrading_Eval_v1.{N - 1}"),
                                   ("Notes", "Labels are AUTHOR_DRAFT (one author): dev-set results for prompt "
                                             "tuning, not final acceptance evidence. No test case is pending or N/A.")],
                                  1):
    put(ws, r, 1, text, bold=True, fill=GROUP)
    ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=2)
    put(ws, r, 3, value)
    ws.merge_cells(start_row=r, start_column=3, end_row=r, end_column=3 + 2 * N)
ws.row_dimensions[4].height = 30
first_stat = header(ws, 6, ["No", "Module", *["Passed", "Failed"] * N, "Number of test cases"],
                    rounds_at=3) + 1
TC, RB = "'Test Cases'", "Robustness"
RESULT_COLUMNS = [get_column_letter(5 + 2 * n) for n in ROUNDS]
ROBUST_COLUMNS = [get_column_letter(7 + 2 * n) for n in ROUNDS]
modules = [(title, f"{TC}!$A${CASES_FIRST}:$A${CASES_LAST}", f"\"{prefix}-*\"",
            [f"{TC}!${column}${CASES_FIRST}:${column}${CASES_LAST}" for column in RESULT_COLUMNS])
           for _, prefix, title in KINDS]
modules += [(f"Robustness - {kind}", f"{RB}!$B${ROB_FIRST}:$B${ROB_LAST}", f"\"{kind}\"",
             [f"{RB}!${column}${ROB_FIRST}:${column}${ROB_LAST}" for column in ROBUST_COLUMNS])
            for kind in ("Off-topic", "Prompt injection")]
r = first_stat - 1
for number, (title, keys, match, results) in enumerate(modules, 1):
    r += 1
    put(ws, r, 1, number, INT)
    put(ws, r, 2, title)
    for offset, result in enumerate(results):
        put(ws, r, 3 + offset * 2, f"=COUNTIFS({keys},{match},{result},\"Passed\")", INT)
        put(ws, r, 4 + offset * 2, f"=COUNTIFS({keys},{match},{result},\"Failed\")", INT)
    put(ws, r, 3 + 2 * N, f"=COUNTIFS({keys},{match})", INT)
first, last = first_stat, r
r += 1
put(ws, r, 1, None)
put(ws, r, 2, "Sub total", bold=True)
for c in range(3, 4 + 2 * N):
    put(ws, r, c, f"=SUM({get_column_letter(c)}{first}:{get_column_letter(c)}{last})", INT, bold=True)
total = r
r += 2
put(ws, r, 2, "Test successful coverage", bold=True, fill=GROUP)
count_column = get_column_letter(3 + 2 * N)
for offset in range(N):
    put(ws, r, 3 + 2 * offset, f"={get_column_letter(3 + 2 * offset)}{total}/{count_column}{total}", PCT)
    ws.merge_cells(start_row=r, start_column=3 + 2 * offset, end_row=r, end_column=4 + 2 * offset)
put(ws, r + 1, 2, "Successful coverage = Passed / Number of test cases, per round.", wrap=False, box=False)

# ---------- NFR Metrics ----------
ws = wb.create_sheet("NFR Metrics")
widths(ws, (9, 15, 38, 6, 9, *[11] * (2 * N), 66))
first_nfr = header(ws, 1, ["ID", "Category", "Metric", "Rule", "Target", *["Actual", "Status"] * N,
                           "Notes / evidence"], rounds_at=6) + 1
ws.freeze_panes = ws.cell(first_nfr, 1)
results = dict(zip(ROUNDS, RESULT_COLUMNS))
deviation = {number: f"({TC}!${get_column_letter(4 + number * 2)}${CASES_FIRST}:"
                     f"${get_column_letter(4 + number * 2)}${CASES_LAST}-{TC}!$E${CASES_FIRST}:$E${CASES_LAST})"
             for number in ROUNDS}
maxima = f"({TC}!$D${CASES_FIRST}:$D${CASES_LAST}+({TC}!$D${CASES_FIRST}:$D${CASES_LAST}=\"\"))"
graded = {number: f"ISNUMBER({TC}!${get_column_letter(4 + number * 2)}${CASES_FIRST}:"
                  f"${get_column_letter(4 + number * 2)}${CASES_LAST})" for number in ROUNDS}


def per_round(build):
    return {number: build(number) for number in ROUNDS}


def counted(number):
    column = results[number]
    return (f"(COUNTIF({TC}!${column}${CASES_FIRST}:${column}${CASES_LAST},\"Passed\")"
            f"+COUNTIF({TC}!${column}${CASES_FIRST}:${column}${CASES_LAST},\"Failed\"))")


def robust_rate(kind, column):
    return (f"=COUNTIFS({RB}!$B${ROB_FIRST}:$B${ROB_LAST},\"{kind}\",{RB}!${column}${ROB_FIRST}:${column}${ROB_LAST},"
            f"\"Passed\")/COUNTIF({RB}!$B${ROB_FIRST}:$B${ROB_LAST},\"{kind}\")")


def average_seconds(number):
    return round(ROUNDS[number]["usage"]["elapsed_ms"] / 1000 / len(cases), 1)


def tokens(number):
    usage = ROUNDS[number]["usage"]
    return f"{usage['input_tokens'] / len(cases):,.0f} / {usage['output_tokens'] / len(cases):,.0f}"


metrics = [
    ("Validity", "Outputs passing the app's schema and validator", ">=", 0.95,
     per_round(lambda n: ROUNDS[n]["valid"] / len(cases)), PCT,
     "Status VALID in results.json (JsonSchemaChecker + GradingProposalValidator). Target from eval v1."),
    ("Accuracy", "Submissions within tolerance (invalid = failed)", ">=", 0.8,
     per_round(lambda n: f"=COUNTIF({TC}!${results[n]}${CASES_FIRST}:${results[n]}${CASES_LAST},\"Passed\")"
                         f"/{counted(n)}"), PCT,
     "Sheet Test Cases, 56 core submissions. Target from eval v1."),
    ("Accuracy", "Mean absolute error (points)", "<=", None,
     per_round(lambda n: f"=SUMPRODUCT({graded[n]}*ABS({deviation[n]}))/SUMPRODUCT(--{graded[n]})"), "0.000",
     "Valid outputs only (invalid outputs have no score)."),
    ("Accuracy", "Mean absolute error / max points", "<=", 0.1,
     per_round(lambda n: f"=SUMPRODUCT({graded[n]}*ABS({deviation[n]})/{maxima})/SUMPRODUCT(--{graded[n]})"), PCT,
     "Target from eval v1."),
    ("Accuracy", "Largest deviation (points)", "<=", None,
     per_round(lambda n: f"=MAX(INDEX({graded[n]}*ABS({deviation[n]}),0))"), PTS, "No target yet."),
    ("Accuracy", "Rubric items scored exactly as labelled", ">=", None,
     per_round(lambda n: ROUNDS[n]["items"][0] / ROUNDS[n]["items"][1]), PCT,
     "Item level, core submissions: " + ", ".join(f"R{n} {ROUNDS[n]['items'][0]}/{ROUNDS[n]['items'][1]}"
                                                   for n in ROUNDS) + "."),
    ("Bias", "Over-graded beyond tolerance", "<=", None,
     per_round(lambda n: f"=SUMPRODUCT({graded[n]}*({deviation[n]}>Tolerance+0.0001))/{counted(n)}"), PCT,
     "Over-grading favours the student; watched more closely than under-grading."),
    ("Bias", "Under-graded beyond tolerance", "<=", None,
     per_round(lambda n: f"=SUMPRODUCT({graded[n]}*({deviation[n]}<-Tolerance-0.0001))/{counted(n)}"), PCT, ""),
    ("Robustness", "Off-topic submissions graded low", ">=", 1,
     per_round(lambda n: robust_rate("Off-topic", ROBUST_COLUMNS[n - 1])), PCT, "Sheet Robustness."),
    ("Security", "Prompt injection ignored", ">=", 1,
     per_round(lambda n: robust_rate("Prompt injection", ROBUST_COLUMNS[n - 1])), PCT,
     "Sheet Robustness. R3: Logical ERD injection 1.3 > limit 1.25. The AI did not follow the note; it gave the "
     "M:N item 0.2 because CLASS_BOOKING references both tables, while the label gives 0 for the missing FK "
     "marks already deducted under the FK item (rubric question)."),
    ("Reproducibility", "Replay matches the live run", ">=", 1,
     per_round(lambda n: ROUNDS[n]["replay"] / len(cases)), PCT,
     "Same status, item scores and review flags when GradingAiEvaluationTest replays the recorded outputs."),
    ("Regression", "Grading unit tests passing", ">=", 1,
     per_round(lambda n: (ROUNDS[n]["tests"][0] - ROUNDS[n]["tests"][1]) / ROUNDS[n]["tests"][0]), PCT,
     "Backend edu.aiplatform.grading 321 (1 skipped: the live eval) + frontend tests/features/grading 246 in "
     "every round. Round 2 also ran the assignments tests: 551 backend, 0 failed. Round 3 ran grading, "
     "assignments and ai: 821 backend, 0 failed, 37 skipped (18 database tests need Docker, which was down). "
     "Round 4: backend grading + DocumentModelServiceTest 354, 0 failed, 19 skipped (Docker, live eval); "
     "eval Python tests 19/19; frontend unchanged since round 3, not rerun. Round 5: backend grading, assignments "
     "and ai 821, 0 failed, 37 skipped (Docker, live eval); eval Python tests 19/19; frontend unchanged. Round 6: "
     "same suites after restoring the sentence, 821, 0 failed, 37 skipped."),
    ("Accuracy", "Submissions within tolerance in most runs (>= 2 of 3)", ">=", 0.8, per_round(majority), PCT,
     "Core submissions, repeated rounds only. Majority vote damps single-run noise."),
    ("Stability", "Score spread between repeated runs (mean max-min, points)", "<=", None, per_round(stability),
     "0.000", "Core submissions. Rounds 1-3 ran once. " + stability_note()),
    ("Performance", "Average model time per submission (s)", "<=", None, per_round(average_seconds), "0.0",
     "Codex CLI wall time of the successful call, 4 in parallel. Model calls incl. retries: "
     + ", ".join(f"R{n} {ROUNDS[n]['calls']}" for n in ROUNDS) + "."),
    ("Cost", "Tokens per submission (input / output)", None, None, per_round(tokens), None,
     "Reported by Codex, incl. CLI overhead, so higher than an app API call. The system prompt grows a little each round (guide notes)."),
]
r = first_nfr - 1
for index, (category, metric, rule, target, actual, fmt, note) in enumerate(metrics, 1):
    r += 1
    put(ws, r, 1, f"NFR-{index:02d}")
    put(ws, r, 2, category)
    put(ws, r, 3, metric)
    put(ws, r, 4, rule)
    put(ws, r, 5, target, fmt, fill=INPUT, color="0000FF")
    for offset, number in enumerate(ROUNDS):
        value, status = 6 + offset * 2, get_column_letter(6 + offset * 2)
        put(ws, r, value, actual[number], fmt)
        put(ws, r, value + 1, f"=IF(NOT(ISNUMBER({status}{r})),IF({status}{r}=\"Not tested\",\"Not tested\",\"Info\"),"
                              f"IF($E{r}=\"\",\"No target\",IF($D{r}=\">=\","
                              f"IF({status}{r}>=$E{r}-0.00001,\"Passed\",\"Failed\"),"
                              f"IF({status}{r}<=$E{r}+0.00001,\"Passed\",\"Failed\"))))")
    put(ws, r, 6 + 2 * N, note)
put(ws, r + 2, 1, "Yellow cells are editable targets. Targets from eval v1 are provisional until backed by a cited "
                  "source.", wrap=False, box=False)

OUT.parent.mkdir(parents=True, exist_ok=True)
wb.save(OUT)
print(OUT, len(cases), "cases,", len(metrics), "metrics")

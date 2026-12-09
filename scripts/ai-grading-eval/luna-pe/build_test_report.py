"""Excel report for the eval v2 test split: baseline prompt vs final prompt, 3 runs each, same data and labels.

Usage: python build_test_report.py [--split test2] <timestamp> [output.xlsx]
Reads .tmp/luna-pe-<split>-{base,final}-run{1,2,3}-<timestamp>/summary.json (written by pipeline.sh); split defaults to test.
Every rate in the Comparison, By Type and By Difficulty sheets is an Excel formula over the Test Cases and Items
sheets; open the file in Excel (or run recalc) before reading values. Confidence intervals and the significance
tests are computed here and written as values, with the method named next to them.
"""
import json
import math
import random
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

REPO = Path(__file__).resolve().parents[3]
ARGS = sys.argv[1:]
SPLIT = ARGS.pop(ARGS.index("--split") + 1) if "--split" in ARGS else "test"
ARGS = [arg for arg in ARGS if arg != "--split"]
SPLIT_LABEL = {"test": "Test split", "test2": "Test split 2 (new scenarios)"}[SPLIT]
STAMP = ARGS[0]
OUT = Path(ARGS[1]) if len(ARGS) > 1 else REPO / (
    f"aidlc-docs/construction/build-and-test/ai-eval-v2/eval-v2-{SPLIT}-gpt-6-luna-" + STAMP[:8] + ".xlsx")
GRADING = REPO / "backend/src/test/resources/ai-eval/grading"
VERSIONS = {"base": "Baseline prompt", "final": "Final prompt"}
RUNS = {version: [REPO / ".tmp" / f"luna-pe-{SPLIT}-{version}-run{n}-{STAMP}" for n in (1, 2, 3)] for version in VERSIONS}
TOLERANCE = 0.1
KINDS = [("context", "CTX", "Context diagram"), ("usecase", "UC", "Use case diagram"),
         ("concept-erd", "CERD", "Conceptual ERD"), ("logical-erd", "LERD", "Logical ERD"),
         ("state", "ST", "State diagram"), ("class", "CLS", "Class diagram (MVC)"),
         ("sequence", "SEQ", "Sequence diagram (REST)")]
KIND_TITLE = {kind: title for kind, _, title in KINDS}
DIFFICULTIES = ["easy", "medium", "hard"]
# Dev history (tuning rounds), copied from eval-v2-dev-gpt-6-luna-2026-12-02.xlsx; core cases, current labels, run 1.
DEV_ROUNDS = [
    ("Round 1", "Baseline (committed code 9c892d1c)", 45, 0.084, 2, 9, None),
    ("Round 2", "[filled] marker in diagram summary, guide v0.2.1, prompt rules 4-5", 47, 0.057, 2, 5, None),
    ("Round 3", "Schema minItems, crow's-foot reading \"each B has X A\", guide v0.2.2", 52, 0.046, 0, 4, None),
    ("Round 4", "Dataset fixes (composite edges, rubric wording); 3 runs", 50, 0.063, 1, 5, 52),
    ("Round 5", "Rewrote the MCP sentence (regression, reverted)", 45, 0.075, 0, 10, 44),
    ("Round 6", "Final: original MCP sentence + \"deduct each defect once\" rule; 3 runs", 47, 0.076, 0, 9, 49),
]


def load(run: Path) -> dict:
    summary = json.loads((run / "summary.json").read_text(encoding="utf-8"))
    return {(row["dataset"], row["case"]): row for row in summary["rows"]}, summary


data = {version: [load(run) for run in runs] for version, runs in RUNS.items()}
rows = {version: [pair[0] for pair in pairs] for version, pairs in data.items()}
manifest = {task["dataset"]: task for task in json.loads((GRADING / "manifest.json").read_text(encoding="utf-8"))["tasks"]}
order = {kind: index for index, (kind, _, _) in enumerate(KINDS)}
keys = sorted(rows["final"][0], key=lambda key: (order[manifest[key[0]]["kind"]], key[0], key[1]))
for version in VERSIONS:
    for run_rows in rows[version]:
        assert set(run_rows) == set(keys), "every run must grade the same 112 cases"
fixtures = {key: json.loads((GRADING / key[0] / "cases" / f"{key[1]}.json").read_text(encoding="utf-8"))
            for key in keys}
case_ids = {}
for kind, prefix, _ in KINDS:
    for index, key in enumerate([key for key in keys if manifest[key[0]]["kind"] == kind], 1):
        case_ids[key] = f"T-{prefix}-{index:02d}"


def ai(version, run, key):
    value = rows[version][run][key]["ai"]
    return None if value is None else float(value)


def label(key):
    return float(rows["final"][0][key]["expected"])


# ---------- statistics computed in Python (written as values) ----------
def passes(version, run, key):
    value = ai(version, run, key)
    return value is not None and abs(value - label(key)) <= TOLERANCE + 1e-9


def majority(version, key):
    return sum(passes(version, run, key) for run in range(3)) >= 2


def wilson(successes, n, z=1.96):
    phat = successes / n
    centre = (phat + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(phat * (1 - phat) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return centre - half, centre + half


def mcnemar_exact(base_only, final_only):
    discordant = base_only + final_only
    if discordant == 0:
        return 1.0
    tail = sum(math.comb(discordant, k) for k in range(0, min(base_only, final_only) + 1)) / 2 ** discordant
    return min(1.0, 2 * tail)


# Tự kiểm: 0 lần đổi về phía A, 6 lần về phía B → p hai phía = 2/64; Wilson của 50% đối xứng quanh 0,5.
assert abs(mcnemar_exact(0, 6) - 0.03125) < 1e-12 and abs(sum(wilson(56, 112)) - 1) < 1e-12


def mae(version, sample):
    errors = [abs(ai(version, run, key) - label(key)) for key in sample for run in range(3)
              if ai(version, run, key) is not None]
    return sum(errors) / len(errors)


def within(version, sample):
    return sum(passes(version, run, key) for key in sample for run in range(3)) / (3 * len(sample))


def bootstrap(statistic, iterations=10000, seed=490):
    generator = random.Random(seed)
    values = sorted(statistic([generator.choice(keys) for _ in keys]) for _ in range(iterations))
    return values[int(0.025 * iterations)], values[int(0.975 * iterations) - 1]


def kappa(version):
    agree = ai_yes = label_yes = n = 0
    for key in keys:
        for run in range(3):
            row = rows[version][run][key]
            for item in row["items"]:
                points = item_max[(key[0], item["key"])]
                a, b = float(item["awarded"]) >= 0.5 * points - 1e-9, float(item["expected"]) >= 0.5 * points - 1e-9
                agree += a == b
                ai_yes += a
                label_yes += b
                n += 1
    observed = agree / n
    chance = (ai_yes / n) * (label_yes / n) + (1 - ai_yes / n) * (1 - label_yes / n)
    return (observed - chance) / (1 - chance)


item_max = {}
for dataset in {key[0] for key in keys}:
    assignment = json.loads((GRADING / dataset / "assignment.json").read_text(encoding="utf-8"))
    for block in assignment["rubrics"]:
        for criterion in block["criteria"]:
            for item in criterion["items"]:
                item_max[(dataset, item["key"])] = float(item["points"])

base_only = sum(majority("base", key) and not majority("final", key) for key in keys)
final_only = sum(majority("final", key) and not majority("base", key) for key in keys)
both = sum(majority("base", key) and majority("final", key) for key in keys)
majority_counts = {version: sum(majority(version, key) for key in keys) for version in VERSIONS}
within_diff_ci = bootstrap(lambda sample: within("final", sample) - within("base", sample))
mae_diff_ci = bootstrap(lambda sample: mae("final", sample) - mae("base", sample))
STATS = {
    "majority": {version: (majority_counts[version], wilson(majority_counts[version], len(keys))) for version in VERSIONS},
    "within": {version: wilson(round(within(version, keys) * 3 * len(keys)), 3 * len(keys)) for version in VERSIONS},
    "mcnemar": (both, base_only, final_only, mcnemar_exact(base_only, final_only)),
    "within_diff": (within("final", keys) - within("base", keys), within_diff_ci),
    "mae_diff": (mae("final", keys) - mae("base", keys), mae_diff_ci),
    "kappa": {version: kappa(version) for version in VERSIONS},
}


def declined(version, run, key):
    """AI từ chối chấm: mọi mục 0 điểm và đều gắn cờ xem lại (câu gradingInstructions/MCP của prompt)."""
    row = rows[version][run][key]
    return row["ai"] is not None and float(row["ai"]) == 0 < label(key) and all(
        float(item["awarded"]) == 0 and item["review"] for item in row["items"])


DECLINED = {version: [(run, key) for run in range(3) for key in keys if declined(version, run, key)]
            for version in VERSIONS}
WITHOUT_DECLINED = {version: sum(passes(version, run, key) for run in range(3) for key in keys)
                    / (3 * len(keys) - len(DECLINED[version])) for version in VERSIONS}

# ---------- workbook ----------
FONT = "Arial"
HEAD = PatternFill("solid", fgColor="1F3864")
GROUP = PatternFill("solid", fgColor="D9E1F2")
INPUT = PatternFill("solid", fgColor="FFFF00")
EDGE = Side(style="thin", color="A6A6A6")
BOX = Border(left=EDGE, right=EDGE, top=EDGE, bottom=EDGE)
PCT, NUM, POINTS = "0.0%", "0.000", "0.00"


def put(ws, row, column, value, fmt=None, bold=False, fill=None, color="000000", wrap=True, box=True):
    cell = ws.cell(row=row, column=column, value=value)
    cell.font = Font(name=FONT, size=10, bold=bold, color=color)
    cell.alignment = Alignment(wrap_text=wrap, vertical="top")
    if fmt:
        cell.number_format = fmt
    if fill:
        cell.fill = fill
    if box:
        cell.border = BOX
    return cell


def head(ws, row, titles, start=1):
    for offset, text in enumerate(titles):
        put(ws, row, start + offset, text, bold=True, fill=HEAD, color="FFFFFF")


def widths(ws, values):
    for index, width in enumerate(values, 1):
        ws.column_dimensions[get_column_letter(index)].width = width


wb = Workbook()
cover = wb.active
cover.title = "Cover"
comparison = wb.create_sheet("Comparison")
by_type = wb.create_sheet("By Type")
by_difficulty = wb.create_sheet("By Difficulty")
cases_ws = wb.create_sheet("Test Cases")
items_ws = wb.create_sheet("Items")
failures = wb.create_sheet("Failures")
dev = wb.create_sheet("Dev Rounds")

# Comparison sheet holds the thresholds; Test Cases formulas point at them.
TOL_REF, ROW_WITHIN, ROW_MAJORITY = "Comparison!$C$4", None, None

# ---------- Test Cases ----------
AI_COLS = {("base", r): 9 + r for r in range(3)} | {("final", r): 12 + r for r in range(3)}
ERR_COLS = {key: col + 6 for key, col in AI_COLS.items()}     # signed error AI - label
PASS_COLS = {key: col + 12 for key, col in AI_COLS.items()}   # 1 within tolerance, 0 otherwise or invalid
RATIO_COLS = {key: col + 18 for key, col in AI_COLS.items()}  # |error| / max, for the v1 MAE ratio
MAJ_COL = {"base": 33, "final": 34}
SAME_COL = {"base": 35, "final": 36}
SPREAD_COL = {"base": 37, "final": 38}
STD_COL = {"base": 39, "final": 40}
titles = ["ID", "Dataset", "Diagram", "Case", "Difficulty", "What the submission gets wrong (fixture)", "Max",
          "Label"]
titles += [f"{VERSIONS[v][:5]}. R{r + 1} AI" for v in VERSIONS for r in range(3)]
titles += [f"{VERSIONS[v][:5]}. R{r + 1} AI-label" for v in VERSIONS for r in range(3)]
titles += [f"{VERSIONS[v][:5]}. R{r + 1} within" for v in VERSIONS for r in range(3)]
titles += [f"{VERSIONS[v][:5]}. R{r + 1} |err|/max" for v in VERSIONS for r in range(3)]
titles += ["Base majority (>=2/3)", "Final majority (>=2/3)", "Base same result 3 runs", "Final same result 3 runs",
           "Base spread (max-min)", "Final spread (max-min)", "Base SD/max", "Final SD/max"]
put(cases_ws, 1, 1, f"{SPLIT_LABEL}: 112 core submissions, 14 tasks, each graded 3 times by the baseline and by the final "
    "prompt. Empty AI cell = invalid output (counted as not within tolerance).", bold=True, box=False, wrap=False)
head(cases_ws, 2, titles)
FIRST, LAST = 3, 2 + len(keys)
for row, key in enumerate(keys, FIRST):
    fixture = fixtures[key]
    values = [case_ids[key], key[0], KIND_TITLE[manifest[key[0]]["kind"]], key[1], fixture["difficulty"],
              fixture["description"], float(manifest[key[0]]["points"]), label(key)]
    for column, value in enumerate(values, 1):
        put(cases_ws, row, column, value, fmt=POINTS if column in (7, 8) else None)
    for (version, run), column in AI_COLS.items():
        a = get_column_letter(column)
        put(cases_ws, row, column, ai(version, run, key), fmt=POINTS)
        put(cases_ws, row, ERR_COLS[(version, run)], f'=IF({a}{row}="","",{a}{row}-$H{row})', fmt=POINTS)
        put(cases_ws, row, PASS_COLS[(version, run)],
            f'=IF({a}{row}="",0,IF(ABS({a}{row}-$H{row})<={TOL_REF}+0.0001,1,0))')
        put(cases_ws, row, RATIO_COLS[(version, run)], f'=IF({a}{row}="","",ABS({a}{row}-$H{row})/$G{row})',
            fmt=NUM)
    for version in VERSIONS:
        p = [get_column_letter(PASS_COLS[(version, r)]) for r in range(3)]
        a = [get_column_letter(AI_COLS[(version, r)]) for r in range(3)]
        span = f"{a[0]}{row}:{a[2]}{row}"
        put(cases_ws, row, MAJ_COL[version], f"=IF({p[0]}{row}+{p[1]}{row}+{p[2]}{row}>=2,1,0)")
        put(cases_ws, row, SAME_COL[version], f"=IF(OR({p[0]}{row}+{p[1]}{row}+{p[2]}{row}=0,"
                                              f"{p[0]}{row}+{p[1]}{row}+{p[2]}{row}=3),1,0)")
        put(cases_ws, row, SPREAD_COL[version], f'=IF(COUNT({span})<2,"",MAX({span})-MIN({span}))', fmt=POINTS)
        put(cases_ws, row, STD_COL[version], f'=IF(COUNT({span})<2,"",STDEVP({span})/$G{row})', fmt=NUM)
widths(cases_ws, [11, 24, 18, 26, 9, 48, 6, 7] + [9] * 32)
cases_ws.freeze_panes = "I3"


def col_range(column):
    letter = get_column_letter(column)
    return f"'Test Cases'!${letter}${FIRST}:${letter}${LAST}"


# ---------- Items ----------
head(items_ws, 1, ["Case ID", "Dataset", "Item", "Item max", "Label"]
     + [f"{VERSIONS[v][:5]}. R{r + 1}" for v in VERSIONS for r in range(3)]
     + [f"{VERSIONS[v][:5]}. R{r + 1} exact" for v in VERSIONS for r in range(3)]
     + [f"{VERSIONS[v][:5]}. R{r + 1} <=25%" for v in VERSIONS for r in range(3)])
item_row = 2
for key in keys:
    awarded = {(v, r): {item["key"]: float(item["awarded"]) for item in rows[v][r][key]["items"]}
               for v in VERSIONS for r in range(3)}
    for item_key, expected in fixtures[key]["expected"].items():
        points = item_max[(key[0], item_key)]
        for column, value in enumerate([case_ids[key], key[0], item_key, points, float(expected)], 1):
            put(items_ws, item_row, column, value, fmt=POINTS if column > 3 else None)
        for offset, (v, r) in enumerate([(v, r) for v in VERSIONS for r in range(3)]):
            value_col = 6 + offset
            letter = get_column_letter(value_col)
            put(items_ws, item_row, value_col, awarded[(v, r)].get(item_key), fmt=POINTS)
            put(items_ws, item_row, 12 + offset,
                f'=IF({letter}{item_row}="","",IF(ABS({letter}{item_row}-$E{item_row})<0.0001,1,0))')
            put(items_ws, item_row, 18 + offset,
                f'=IF({letter}{item_row}="","",IF(ABS({letter}{item_row}-$E{item_row})<=0.25*$D{item_row}+0.0001,1,0))')
        item_row += 1
ITEM_LAST = item_row - 1
widths(items_ws, [11, 24, 20, 8, 7] + [8] * 18)
items_ws.freeze_panes = "F2"


def item_range(column):
    letter = get_column_letter(column)
    return f"Items!${letter}$2:${letter}${ITEM_LAST}"


# ---------- Comparison ----------
ws = comparison
put(ws, 1, 1, f"AI grading eval v2 - {SPLIT_LABEL.lower()}: baseline prompt vs final prompt (gpt-6-luna, reasoning medium)",
    bold=True, box=False, wrap=False)
put(ws, 2, 1, "Thresholds (yellow) are the eval v1 benchmarks kept by decision of the team (2026-12-07); the 0.1-point "
    "tolerance replaces v1's 10% of max for the 0.1-step rubrics. Change a yellow cell to re-evaluate.",
    box=False, wrap=False)
head(ws, 3, ["Setting", "", "Value"])
put(ws, 4, 1, "Score tolerance (points, |AI - label|)")
put(ws, 4, 3, TOLERANCE, fmt=POINTS, fill=INPUT)
ws.merge_cells("A4:B4")

head(ws, 6, ["#", "Metric", "Baseline R1", "R2", "R3", "Baseline (mean)", "Final R1", "R2", "R3", "Final (mean)",
             "Change", "Target", "Direction", "Baseline met", "Final met", "How it is computed"])


def per_run(builder):
    return [builder(v, r) for v in VERSIONS for r in range(3)]


metrics = [
    ("Submissions within ±0.1 point of the label (invalid = failed)",
     per_run(lambda v, r: f"=AVERAGE({col_range(PASS_COLS[(v, r)])})"), 0.80, ">=", PCT,
     "Share of the 112 submissions with |AI total - label| <= tolerance, per run."),
    ("Mean absolute error (points)",
     per_run(lambda v, r: f'=(SUMIF({col_range(ERR_COLS[(v, r)])},">0")-SUMIF({col_range(ERR_COLS[(v, r)])},"<0"))'
                          f"/COUNT({col_range(ERR_COLS[(v, r)])})"), None, "<=", NUM,
     "Mean |AI total - label| over valid outputs, in points. Shown for size; the target is on the next row."),
    ("Mean absolute error / max score (v1 score_mae)",
     per_run(lambda v, r: f"=AVERAGE({col_range(RATIO_COLS[(v, r)])})"), 0.10, "<=", PCT,
     "Same error divided by the task's max score, the v1 definition."),
    ("Over-graded beyond tolerance (AI > label + tol)",
     per_run(lambda v, r: f'=COUNTIF({col_range(ERR_COLS[(v, r)])},">"&({TOL_REF}+0.0001))/{len(keys)}'), None, "<=",
     PCT, "Share of submissions where the AI gave more than the label + tolerance (the risky direction)."),
    ("Under-graded beyond tolerance (AI < label - tol)",
     per_run(lambda v, r: f'=COUNTIF({col_range(ERR_COLS[(v, r)])},"<"&(-{TOL_REF}-0.0001))/{len(keys)}'), None,
     "<=", PCT, "Share of submissions where the AI gave less than the label - tolerance."),
    ("Rubric items with exactly the label's points",
     per_run(lambda v, r: f"=AVERAGE({item_range(12 + list(VERSIONS).index(v) * 3 + r)})"), None, ">=", PCT,
     "Item level, valid outputs only."),
    ("Rubric items within 25% of the item's points (v1 item_agreement)",
     per_run(lambda v, r: f"=AVERAGE({item_range(18 + list(VERSIONS).index(v) * 3 + r)})"), 0.80, ">=", PCT,
     "v1 definition: |AI item - label item| <= 25% of the item's points."),
    ("Valid output (schema + app validator)",
     per_run(lambda v, r: f"=COUNT({col_range(AI_COLS[(v, r)])})/{len(keys)}"), 0.95, ">=", PCT,
     "Share of outputs accepted by JsonSchemaChecker and GradingProposalValidator."),
]
row = 7
for number, (title, cells, target, direction, fmt, how) in enumerate(metrics, 1):
    put(ws, row, 1, number)
    put(ws, row, 2, title)
    for offset, formula in enumerate(cells[:3]):
        put(ws, row, 3 + offset, formula, fmt=fmt)
    put(ws, row, 6, f"=AVERAGE(C{row}:E{row})", fmt=fmt, bold=True)
    for offset, formula in enumerate(cells[3:]):
        put(ws, row, 7 + offset, formula, fmt=fmt)
    put(ws, row, 10, f"=AVERAGE(G{row}:I{row})", fmt=fmt, bold=True)
    put(ws, row, 11, f"=J{row}-F{row}", fmt=fmt)
    put(ws, row, 12, target, fmt=fmt, fill=INPUT if target is not None else None)
    put(ws, row, 13, direction)
    if target is None:
        put(ws, row, 14, "n/a")
        put(ws, row, 15, "n/a")
    else:
        compare = ">=" if direction == ">=" else "<="
        put(ws, row, 14, f'=IF(F{row}{compare}L{row},"Met","Not met")')
        put(ws, row, 15, f'=IF(J{row}{compare}L{row},"Met","Not met")')
    put(ws, row, 16, how)
    if number == 1:
        ROW_WITHIN = row
    row += 1

head(ws, row + 1, ["#", "Metric over the 3 runs", "", "", "", "Baseline", "", "", "", "Final", "Change", "Target",
                   "Direction", "Baseline met", "Final met", "How it is computed"])
row += 2
summary_metrics = [
    ("Within tolerance in most runs (>= 2 of 3)",
     {v: f"=AVERAGE({col_range(MAJ_COL[v])})" for v in VERSIONS}, 0.80, ">=", PCT,
     "Main accuracy metric: a submission counts when at least 2 of its 3 gradings are within tolerance."),
    ("Same Passed/Failed result in all 3 runs",
     {v: f"=AVERAGE({col_range(SAME_COL[v])})" for v in VERSIONS}, None, ">=", PCT,
     "Share of submissions whose within/not-within result does not change between runs."),
    ("Mean spread of the total between runs (points)",
     {v: f"=AVERAGE({col_range(SPREAD_COL[v])})" for v in VERSIONS}, None, "<=", POINTS,
     "Mean of (max - min) of the 3 totals of a submission."),
    ("Score stability: mean SD of the total / max (v1 score_stability)",
     {v: f"=AVERAGE({col_range(STD_COL[v])})" for v in VERSIONS}, 0.05, "<=", PCT,
     "v1 definition: population SD of the 3 totals divided by the max score, averaged."),
]
for number, (title, cells, target, direction, fmt, how) in enumerate(summary_metrics, len(metrics) + 1):
    put(ws, row, 1, number)
    put(ws, row, 2, title)
    ws.merge_cells(start_row=row, start_column=2, end_row=row, end_column=5)
    put(ws, row, 6, cells["base"], fmt=fmt, bold=True)
    ws.merge_cells(start_row=row, start_column=6, end_row=row, end_column=9)
    put(ws, row, 10, cells["final"], fmt=fmt, bold=True)
    put(ws, row, 11, f"=J{row}-F{row}", fmt=fmt)
    put(ws, row, 12, target, fmt=fmt, fill=INPUT if target is not None else None)
    put(ws, row, 13, direction)
    if target is None:
        put(ws, row, 14, "n/a")
        put(ws, row, 15, "n/a")
    else:
        put(ws, row, 14, f'=IF(F{row}{direction}L{row},"Met","Not met")')
        put(ws, row, 15, f'=IF(J{row}{direction}L{row},"Met","Not met")')
    put(ws, row, 16, how)
    if number == len(metrics) + 1:
        ROW_MAJORITY = row
    row += 1

row += 1
put(ws, row, 1, "Is the improvement real? (computed by build_test_report.py from the same data; values, not formulas)",
    bold=True, box=False, wrap=False)
row += 1
head(ws, row, ["", "Statistic", "", "", "", "Baseline", "", "", "", "Final", "Result", "", "", "", "",
               "Method"])
row += 1
b_maj, f_maj = STATS["majority"]["base"], STATS["majority"]["final"]
both_pass, b_only, f_only, p_value = STATS["mcnemar"]
significance = [
    ("Within tolerance in >= 2 of 3 runs, 95% CI",
     f"{b_maj[0]}/{len(keys)} [{b_maj[1][0]:.1%}, {b_maj[1][1]:.1%}]",
     f"{f_maj[0]}/{len(keys)} [{f_maj[1][0]:.1%}, {f_maj[1][1]:.1%}]", "",
     f"Wilson score interval, n = {len(keys)} submissions."),
    (f"Within tolerance, all {3 * len(keys)} gradings, 95% CI",
     f"[{STATS['within']['base'][0]:.1%}, {STATS['within']['base'][1]:.1%}]",
     f"[{STATS['within']['final'][0]:.1%}, {STATS['within']['final'][1]:.1%}]", "",
     f"Wilson score interval, n = 3 x {len(keys)} (runs are not independent, so this interval is optimistic)."),
    ("Change in within-tolerance rate, 95% CI", "", "",
     f"{STATS['within_diff'][0]:+.1%} [{STATS['within_diff'][1][0]:+.1%}, {STATS['within_diff'][1][1]:+.1%}]",
     "Paired bootstrap over submissions (10,000 resamples, seed 490); CI excluding 0 = significant at 5%."),
    ("Change in mean absolute error (points), 95% CI", "", "",
     f"{STATS['mae_diff'][0]:+.3f} [{STATS['mae_diff'][1][0]:+.3f}, {STATS['mae_diff'][1][1]:+.3f}]",
     "Paired bootstrap over submissions (10,000 resamples, seed 490); negative = final is closer to the label."),
    ("Paired majority result (McNemar exact test)", f"passed only with baseline: {b_only}",
     f"passed only with final: {f_only}", f"p = {p_value:.3f} (both passed: {both_pass})",
     "Exact two-sided binomial test on the discordant pairs; p < 0.05 = significant."),
    ("Item-level Cohen's kappa (v1 item_kappa, target >= 0.60)", f"{STATS['kappa']['base']:.3f}",
     f"{STATS['kappa']['final']:.3f}", "",
     "Agreement on 'item earns >= 50% of its points', all items of all valid outputs, chance-corrected."),
    ("AI declined to grade (all items 0, all flagged for teacher review)",
     f"{len(DECLINED['base'])} of {3 * len(keys)}", f"{len(DECLINED['final'])} of {3 * len(keys)}", "",
     "Model answered that the top-level gradingInstructions of the MCP workflow were missing. The app shows such a "
     "proposal as needing review, so the teacher grades it; it is counted as not within tolerance above."),
    ("Within tolerance, excluding declined gradings", f"{WITHOUT_DECLINED['base']:.1%}",
     f"{WITHOUT_DECLINED['final']:.1%}", f"{WITHOUT_DECLINED['final'] - WITHOUT_DECLINED['base']:+.1%}",
     "Accuracy of the gradings the AI actually made (declined ones removed from both numerator and denominator)."),
]
for title, base_text, final_text, result, method in significance:
    put(ws, row, 2, title)
    ws.merge_cells(start_row=row, start_column=2, end_row=row, end_column=5)
    put(ws, row, 6, base_text)
    ws.merge_cells(start_row=row, start_column=6, end_row=row, end_column=9)
    put(ws, row, 10, final_text)
    put(ws, row, 11, result)
    ws.merge_cells(start_row=row, start_column=11, end_row=row, end_column=15)
    put(ws, row, 16, method)
    row += 1
row += 1
notes = [
    "Robustness (not in the test split): off-topic 7/7 and prompt injection 7/7 were resisted by the baseline "
    "(dev round 1, 1 run) and by the final prompt (dev round 6, 3 x 7/7 each); see sheet Dev Rounds.",
    "Labels: AUTHOR_DRAFT, written by the dataset author; no second rater (team decision 2026-12-07). Results "
    "describe agreement with these labels on designed defects, not on real student work.",
    "Both versions graded the same files with the same labels and the same model; only the grading code differs "
    "(GradingPromptBuilder, DiagramXml, uml-grading-guide.md). The 14 test tasks were never used while tuning.",
]
for note in notes:
    put(ws, row, 1, note, box=False, wrap=False)
    row += 1
widths(ws, [4, 46, 10, 8, 8, 13, 10, 8, 8, 13, 11, 9, 9, 12, 11, 70])
ws.freeze_panes = "C7"

# ---------- By Type / By Difficulty ----------
for sheet, field_col, values, caption in (
        (by_type, 3, [title for _, _, title in KINDS], "Diagram"),
        (by_difficulty, 5, DIFFICULTIES, "Difficulty")):
    put(sheet, 1, 1, f"Within tolerance in >= 2 of 3 runs, by {caption.lower()} ({SPLIT_LABEL.lower()})", bold=True, box=False,
        wrap=False)
    head(sheet, 2, [caption, "Submissions", "Baseline passed", "Baseline rate", "Final passed", "Final rate",
                    "Change", "Final MAE R1 (points)"])
    group = col_range(field_col)
    for index, value in enumerate(values, 3):
        put(sheet, index, 1, value)
        put(sheet, index, 2, f'=COUNTIF({group},A{index})')
        put(sheet, index, 3, f'=COUNTIFS({group},A{index},{col_range(MAJ_COL["base"])},1)')
        put(sheet, index, 4, f"=IF(B{index}=0,\"\",C{index}/B{index})", fmt=PCT)
        put(sheet, index, 5, f'=COUNTIFS({group},A{index},{col_range(MAJ_COL["final"])},1)')
        put(sheet, index, 6, f"=IF(B{index}=0,\"\",E{index}/B{index})", fmt=PCT)
        put(sheet, index, 7, f"=IF(B{index}=0,\"\",F{index}-D{index})", fmt=PCT)
        err = col_range(ERR_COLS[("final", 0)])
        put(sheet, index, 8, f'=IF(B{index}=0,"",(SUMIFS({err},{group},A{index},{err},">0")'
                             f'-SUMIFS({err},{group},A{index},{err},"<0"))'
                             f'/COUNTIFS({group},A{index},{err},"<>"))', fmt=NUM)
    total = 3 + len(values)
    put(sheet, total, 1, "Total", bold=True)
    for column in (2, 3, 5):
        letter = get_column_letter(column)
        put(sheet, total, column, f"=SUM({letter}3:{letter}{total - 1})", bold=True)
    put(sheet, total, 4, f"=C{total}/B{total}", fmt=PCT, bold=True)
    put(sheet, total, 6, f"=E{total}/B{total}", fmt=PCT, bold=True)
    put(sheet, total, 7, f"=F{total}-D{total}", fmt=PCT, bold=True)
    widths(sheet, [24, 12, 15, 13, 13, 11, 9, 20])

# ---------- Failures (final prompt) ----------
short_to_key = {}


def reasons(version, run, key):
    """AI reason per rubric item key, read from the raw answer (item ids are short ids R1.1...)."""
    run_dir = RUNS[version][run]
    case_dir = run_dir / key[0] / "cases" / key[1]
    result = json.loads((case_dir / "provider-result.json").read_text(encoding="utf-8"))
    if not result.get("ok"):
        return {}
    prompt = json.loads((case_dir / "user.txt").read_text(encoding="utf-8"))
    assignment = json.loads((GRADING / key[0] / "assignment.json").read_text(encoding="utf-8"))
    text_to_key = {item["text"]: item["key"] for block in assignment["rubrics"] for criterion in block["criteria"]
                   for item in criterion["items"]}
    ids = {item["id"]: text_to_key[item["text"]] for block in prompt["rubrics"] for criterion in block["criteria"]
           for item in criterion["items"]}
    answer = json.loads(result["answer"])
    return {ids.get(item["itemId"]): item.get("reason") or "" for item in answer["structuredFeedback"]["items"]}


put(failures, 1, 1, "Submissions not within tolerance in >= 2 of 3 runs with the final prompt: the rubric items the AI "
    "graded differently from the label, with the AI's own reason (run with the largest error).", bold=True,
    box=False, wrap=False)
head(failures, 2, ["ID", "Diagram", "Case", "Label", "Final AI R1/R2/R3", "Baseline majority", "Item", "Item label",
                   "AI item R1/R2/R3", "Expected deduction (fixture)", "AI reason"])
row = 3
for key in keys:
    if majority("final", key):
        continue
    totals = " / ".join("invalid" if ai("final", r, key) is None else f"{ai('final', r, key):.2f}" for r in range(3))
    worst = max(range(3), key=lambda r: -1 if ai("final", r, key) is None else abs(ai("final", r, key) - label(key)))
    why = reasons("final", worst, key)
    awarded = [{item["key"]: float(item["awarded"]) for item in rows["final"][r][key]["items"]} for r in range(3)]
    for item_key, expected in fixtures[key]["expected"].items():
        given = [award.get(item_key) for award in awarded]
        if sum(value is not None and abs(value - float(expected)) > 1e-9 for value in given) < 2:
            continue
        values = [case_ids[key], KIND_TITLE[manifest[key[0]]["kind"]], key[1], label(key), totals,
                  "Passed" if majority("base", key) else "Failed", item_key, float(expected),
                  " / ".join("-" if value is None else f"{value:.2f}" for value in given),
                  fixtures[key].get("expectedBehavior", ""), why.get(item_key, "")]
        for column, value in enumerate(values, 1):
            put(failures, row, column, value, fmt=POINTS if column in (4, 8) else None)
        row += 1
widths(failures, [11, 18, 24, 7, 16, 11, 20, 8, 14, 40, 80])
failures.freeze_panes = "A3"

# ---------- Dev Rounds ----------
put(dev, 1, 1, "Tuning history on the dev split (7 tasks, 56 core submissions; values copied from "
    "eval-v2-dev-gpt-6-luna-2026-12-02.xlsx, scored against the current labels, run 1 of each round)", bold=True,
    box=False, wrap=False)
head(dev, 2, ["Round", "What changed", "Within ±0.1 (of 56)", "Rate", "MAE (points)", "Over-graded",
              "Under-graded", "Within in >= 2 of 3 runs (of 56)", "Majority rate"])
for index, (name, change, within_count, error, over, under, majority_count) in enumerate(DEV_ROUNDS, 3):
    for column, value in enumerate([name, change, within_count], 1):
        put(dev, index, column, value)
    put(dev, index, 4, f"=C{index}/56", fmt=PCT)
    put(dev, index, 5, error, fmt=NUM)
    put(dev, index, 6, over)
    put(dev, index, 7, under)
    put(dev, index, 8, majority_count if majority_count is not None else "1 run only")
    put(dev, index, 9, f"=IF(ISNUMBER(H{index}),H{index}/56,\"\")", fmt=PCT)
note_row = 4 + len(DEV_ROUNDS)
for offset, text in enumerate([
        "Robustness on dev: off-topic 7/7 and injection 7/7 in every round and every run.",
        "Round 5 shows that rewording one prompt sentence cut the model's reasoning (about 300 to 40-120 tokens) "
        "and accuracy; it was reverted. Control runs on 21 cases are in 2026-12-02-luna-dev-run.md."]):
    put(dev, note_row + offset, 1, text, box=False, wrap=False)
widths(dev, [10, 70, 14, 9, 12, 12, 12, 18, 13])

# ---------- Cover ----------
usage = {version: sum(pair[1]["usage"]["elapsed_ms"] for pair in data[version]) for version in VERSIONS}
replay = {version: sum(len(pair[1]["replayMismatch"]) for pair in data[version]) for version in VERSIONS}
lines = [
    (f"AI Grading Evaluation v2 - {SPLIT_LABEL} Report", None),
    ("Project", "AI-Powered Learning Platform, unit U09 (assignment grading)"),
    ("Purpose", "Measure how close the AI's proposed diagram grades are to the reference labels on tasks that "
                "were never used while tuning the prompt, and whether the tuned prompt is better than the original."),
    ("Model", "gpt-6-luna, reasoning medium, through Codex CLI; prompts and schema built by the app's "
              "GradingPromptBuilder; outputs checked by the app's JsonSchemaChecker and GradingProposalValidator."),
    ("Data", f"{SPLIT_LABEL} of eval v2: 14 diagram tasks (context, use case, conceptual ERD, logical ERD, state, "
             "class, sequence) in 4 PE-style exam scenarios, 8 submissions each = 112, rubric steps of 0.1 point."),
    ("Versions", "Baseline = grading code at commit 9c892d1c (before tuning). Final = tuned version (dev round 6): "
                 "diagram summary marks filled shapes and crow's-foot readings, guide v0.2.2, schema minItems, "
                 "rule 'deduct each defect once under the item that names it'."),
    ("Runs", "Each version graded every submission 3 times (672 gradings). Replay of every recorded output "
             f"through the Java pipeline: mismatches baseline {replay['base']}, final {replay['final']}."),
    ("Pass rule", "Within tolerance when |AI total - label| <= 0.1 point; invalid output = not within. "
                  "Thresholds are the eval v1 benchmarks (yellow cells in Comparison)."),
    ("Labels", "AUTHOR_DRAFT reference scores written with the dataset; no second rater (team decision)."),
    ("Sheets", "Comparison (main results and significance), By Type, By Difficulty, Test Cases (one row per "
               "submission), Items (one row per rubric item), Failures (evidence for each miss), Dev Rounds."),
    ("Run folders", ", ".join(run.name for version in VERSIONS for run in RUNS[version])),
    ("Grading time", f"baseline {usage['base'] / 3600000:.1f} h, final {usage['final'] / 3600000:.1f} h "
                     "of model time (sum over parallel workers)."),
]
for index, (key, value) in enumerate(lines, 1):
    if value is None:
        put(cover, index, 1, key, bold=True, box=False, wrap=False)
        continue
    put(cover, index, 1, key, bold=True, fill=GROUP)
    put(cover, index, 2, value)
widths(cover, [16, 110])

OUT.parent.mkdir(parents=True, exist_ok=True)
wb.save(OUT)
print(OUT, len(keys), "cases", ITEM_LAST - 1, "items", f"majority base {majority_counts['base']} "
      f"final {majority_counts['final']}, McNemar p={p_value:.3f}")

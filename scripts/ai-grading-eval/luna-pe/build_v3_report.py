"""Excel report for measurement protocol v3: baseline vs final prompt, K runs each, on test2 + test3.

Usage: python build_v3_report.py <stamp> [output.xlsx]
Reads .tmp/luna-pe-v3-{split}-{version}-run{n}-<stamp>/summary.json and the pre-registered analysis
aidlc-docs/.../analysis-v3-<stamp>.json written by analyze_v3.py. Significance tests and CIs are copied from that
analysis as values (single source of truth); every rate in Test Cases, By Type and the cross-check rows is an
Excel formula, so open the file in Excel (or recalc) before reading values.
"""
import json
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

REPO = Path(__file__).resolve().parents[3]
DOCS = REPO / "aidlc-docs/construction/build-and-test/ai-eval-v2"
GRADING = REPO / "backend/src/test/resources/ai-eval/grading"
STAMP = sys.argv[1]
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else DOCS / f"eval-v3-gpt-6-luna-{STAMP[:8]}.xlsx"
ANALYSIS = json.loads((DOCS / f"analysis-v3-{STAMP}.json").read_text(encoding="utf-8"))
K, SPLITS = ANALYSIS["k"], ANALYSIS["splits"]
VERSIONS = {"base": "Baseline", "final": "Final"}
KINDS = [("context", "CTX", "Context diagram"), ("usecase", "UC", "Use case diagram"),
         ("concept-erd", "CERD", "Conceptual ERD"), ("logical-erd", "LERD", "Logical ERD"),
         ("state", "ST", "State diagram"), ("class", "CLS", "Class diagram (MVC)"),
         ("sequence", "SEQ", "Sequence diagram (REST)")]
KIND_TITLE = {kind: title for kind, _, title in KINDS}


def run_dir(split, version, n):
    return REPO / ".tmp" / f"luna-pe-v3-{split}-{version}-run{n}-{STAMP}"


manifest = {t["dataset"]: t for t in json.loads((GRADING / "manifest.json").read_text(encoding="utf-8"))["tasks"]}
rows = {v: [{} for _ in range(K)] for v in VERSIONS}
usage_ms = {v: 0 for v in VERSIONS}
for split in SPLITS:
    for v in VERSIONS:
        for n in range(1, K + 1):
            summary = json.loads((run_dir(split, v, n) / "summary.json").read_text(encoding="utf-8"))
            usage_ms[v] += summary["usage"]["elapsed_ms"]
            for row in summary["rows"]:
                if not row["offTopic"] and not row["injection"]:
                    rows[v][n - 1][(row["dataset"], row["case"])] = row
order = {kind: i for i, (kind, _, _) in enumerate(KINDS)}
keys = sorted(rows["final"][0], key=lambda k: (SPLITS.index(manifest[k[0]]["split"]), order[manifest[k[0]]["kind"]],
                                               k[0], k[1]))
assert len(keys) == ANALYSIS["cases"] and all(sorted(r) == sorted(keys) for v in VERSIONS for r in rows[v])
fixtures = {k: json.loads((GRADING / k[0] / "cases" / f"{k[1]}.json").read_text(encoding="utf-8")) for k in keys}
ids = {}
for split in SPLITS:
    for kind, prefix, _ in KINDS:
        group = [k for k in keys if manifest[k[0]]["split"] == split and manifest[k[0]]["kind"] == kind]
        for i, k in enumerate(group, 1):
            ids[k] = f"{split[-1]}-{prefix}-{i:02d}"


def ai(v, run, k):
    value = rows[v][run][k]["ai"]
    return None if value in (None, "") else float(value)


def label(k):
    return float(rows["final"][0][k]["expected"])


def declined(v, run, k):
    row = rows[v][run][k]
    return ai(v, run, k) == 0 < label(k) and all(float(i["awarded"]) == 0 and i["review"] for i in row["items"])


# ---------- styles ----------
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
    for i, w in enumerate(values, 1):
        ws.column_dimensions[get_column_letter(i)].width = w


wb = Workbook()
cover = wb.active
cover.title = "Cover"
summary_ws = wb.create_sheet("Summary")
by_type = wb.create_sheet("By Type")
cases_ws = wb.create_sheet("Test Cases")
items_ws = wb.create_sheet("Items")
fail_ws = wb.create_sheet("Failures")
decl_ws = wb.create_sheet("Declined")
hist_ws = wb.create_sheet("History")

TOL = "Summary!$C$4"
FLAG = "Summary!$C$5"

# ---------- Test Cases ----------
AI_COL = {(v, r): 10 + vi * K + r for vi, v in enumerate(VERSIONS) for r in range(K)}
nxt = 10 + 2 * K
COLS = {}
for name in ("valid", "median", "medPass", "runsWithin", "spread", "prodMed", "prodFlag", "prodOk", "prodOver"):
    for v in VERSIONS:
        COLS[(name, v)] = nxt
        nxt += 1
titles = ["ID", "Split", "Dataset", "Diagram", "Case", "Difficulty", "What the submission gets wrong (fixture)", "Max",
          "Label"]
titles += [f"{VERSIONS[v]} R{r + 1}" for v in VERSIONS for r in range(K)]
names = {"valid": "valid outputs", "median": "median", "medPass": "median within (primary)",
         "runsWithin": f"runs within (of {K})", "spread": "spread max-min", "prodMed": "prod. median R1-R3",
         "prodFlag": "prod. flagged", "prodOk": "prod. kept & within", "prodOver": "prod. kept & over-graded"}
titles += [f"{VERSIONS[v]} {names[n]}" for n in names for v in VERSIONS]
put(cases_ws, 1, 1, f"{len(keys)} core submissions ({', '.join(SPLITS)}), each graded {K} times by each prompt. Empty "
    "AI cell = invalid output. Median needs more than half of the runs valid, otherwise the submission fails.",
    bold=True, box=False, wrap=False)
head(cases_ws, 2, titles)
FIRST, LAST = 3, 2 + len(keys)
for row, k in enumerate(keys, FIRST):
    fx = fixtures[k]
    base_vals = [ids[k], manifest[k[0]]["split"], k[0], KIND_TITLE[manifest[k[0]]["kind"]], k[1], fx["difficulty"],
                 fx["description"], float(manifest[k[0]]["points"]), label(k)]
    for c, value in enumerate(base_vals, 1):
        put(cases_ws, row, c, value, fmt=POINTS if c in (8, 9) else None)
    for (v, r), c in AI_COL.items():
        put(cases_ws, row, c, ai(v, r, k), fmt=POINTS, fill=GROUP if declined(v, r, k) else None)
    for v in VERSIONS:
        first, last = get_column_letter(AI_COL[(v, 0)]), get_column_letter(AI_COL[(v, K - 1)])
        span = f"{first}{row}:{last}{row}"
        prod = f"{first}{row}:{get_column_letter(AI_COL[(v, 2)])}{row}"
        col = {n: get_column_letter(COLS[(n, v)]) for n in names}
        put(cases_ws, row, COLS[("valid", v)], f"=COUNT({span})")
        put(cases_ws, row, COLS[("median", v)], f'=IF({col["valid"]}{row}*2>{K},MEDIAN({span}),"")', fmt=POINTS)
        put(cases_ws, row, COLS[("medPass", v)],
            f'=IF({col["median"]}{row}="",0,IF(ABS({col["median"]}{row}-$I{row})<={TOL}+0.0001,1,0))')
        put(cases_ws, row, COLS[("runsWithin", v)],
            f'=COUNTIFS({span},">="&($I{row}-{TOL}-0.0001),{span},"<="&($I{row}+{TOL}+0.0001))')
        put(cases_ws, row, COLS[("spread", v)], f'=IF(COUNT({span})<2,"",MAX({span})-MIN({span}))', fmt=POINTS)
        put(cases_ws, row, COLS[("prodMed", v)], f'=IF(COUNT({prod})<3,"",MEDIAN({prod}))', fmt=POINTS)
        put(cases_ws, row, COLS[("prodFlag", v)],
            f'=IF(COUNT({prod})<3,1,IF(MAX({prod})-MIN({prod})>{FLAG}+0.0001,1,0))')
        put(cases_ws, row, COLS[("prodOk", v)],
            f'=IF({col["prodFlag"]}{row}=1,0,IF(ABS({col["prodMed"]}{row}-$I{row})<={TOL}+0.0001,1,0))')
        put(cases_ws, row, COLS[("prodOver", v)],
            f'=IF({col["prodFlag"]}{row}=1,0,IF({col["prodMed"]}{row}>$I{row}+{TOL}+0.0001,1,0))')
widths(cases_ws, [10, 7, 24, 18, 26, 9, 44, 6, 7] + [8] * (nxt - 10))
cases_ws.freeze_panes = "J3"


def rng(column, ws="'Test Cases'", first=FIRST, last=LAST):
    letter = get_column_letter(column)
    return f"{ws}!${letter}${first}:${letter}${last}"


# ---------- Summary ----------
ws = summary_ws
P, C = ANALYSIS["primary"], ANALYSIS["comparison"]
put(ws, 1, 1, f"Measurement protocol v3: baseline vs final prompt, {len(keys)} submissions x {K} runs "
    "(gpt-6-luna, reasoning medium)", bold=True, box=False, wrap=False)
put(ws, 2, 1, "Yellow cells are settings; formula rows recompute from Test Cases. Rows marked 'analysis' are values "
    "copied from analyze_v3.py, fixed before the run.", box=False, wrap=False)
head(ws, 3, ["Setting", "", "Value"])
put(ws, 4, 1, "Score tolerance (points)")
put(ws, 4, 3, 0.1, fmt=POINTS, fill=INPUT)
put(ws, 5, 1, "Production flag: spread of runs 1-3 above (points)")
put(ws, 5, 3, 0.1, fmt=POINTS, fill=INPUT)
ws.merge_cells("A4:B4")
ws.merge_cells("A5:B5")

head(ws, 7, ["#", "Primary metric (pre-registered)", "Baseline", "Final", "Change", "Source"])
mp = {v: COLS[("medPass", v)] for v in VERSIONS}
lines = [
    ("Median of the runs within tolerance (formula)", f"=AVERAGE({rng(mp['base'])})", f"=AVERAGE({rng(mp['final'])})",
     "=D8-C8", PCT, "Test Cases, column 'median within'"),
    ("Same, passed / total (analysis)", f"{P['base']['passed']}/{len(keys)}", f"{P['final']['passed']}/{len(keys)}",
     f"{P['final']['passed'] - P['base']['passed']:+d}", None, "analyze_v3.py"),
    ("95% CI (Wilson, analysis)", f"{P['base']['ci'][0]:.1%} – {P['base']['ci'][1]:.1%}",
     f"{P['final']['ci'][0]:.1%} – {P['final']['ci'][1]:.1%}", "", None, "Wilson score interval, n = submissions"),
    ("McNemar exact test (analysis)", f"passed only with baseline: {C['mcnemar']['baseOnly']}",
     f"passed only with final: {C['mcnemar']['finalOnly']}", f"p = {C['mcnemar']['p']:.3f}", None,
     "two-sided; p < 0.05 = significant"),
    ("Change in median pass rate, 95% CI (analysis)", "", "",
     f"{C['medianDiff']:+.1%} [{C['medianDiffCI'][0]:+.1%}, {C['medianDiffCI'][1]:+.1%}]", None,
     "paired bootstrap, 10,000 resamples, seed 490"),
    ("Change in per-run pass rate, 95% CI (analysis)", "", "",
     f"{C['perRunDiff']:+.1%} [{C['perRunDiffCI'][0]:+.1%}, {C['perRunDiffCI'][1]:+.1%}]", None,
     "paired bootstrap; secondary metric"),
    ("Change in mean absolute error (points), 95% CI (analysis)", "", "",
     f"{C['maeDiff']:+.3f} [{C['maeDiffCI'][0]:+.3f}, {C['maeDiffCI'][1]:+.3f}]", None,
     "paired bootstrap; negative = final closer to the label"),
]
for i, (title, b, f, change, fmt, source) in enumerate(lines, 8):
    put(ws, i, 1, i - 7)
    put(ws, i, 2, title)
    put(ws, i, 3, b, fmt=fmt, bold=i == 8)
    put(ws, i, 4, f, fmt=fmt, bold=i == 8)
    put(ws, i, 5, change, fmt=fmt)
    put(ws, i, 6, source)
row = 9 + len(lines)

head(ws, row, ["#", "Secondary metrics (formula over Test Cases)", "Baseline", "Final", "Change", "How"])
row += 1
per_run = {v: f"SUM({rng(COLS[('runsWithin', v)])})/({K}*{len(keys)})" for v in VERSIONS}
secondary = [
    ("Within tolerance, every single run", {v: "=" + per_run[v] for v in VERSIONS}, PCT,
     f"all {K} x {len(keys)} gradings; invalid = not within"),
    (f"Within tolerance in >= {K // 2 + 1} of {K} runs",
     {v: f'=COUNTIF({rng(COLS[("runsWithin", v)])},">={K // 2 + 1}")/{len(keys)}' for v in VERSIONS}, PCT,
     "majority of runs"),
    ("Valid output", {v: f"=SUM({rng(COLS[('valid', v)])})/({K}*{len(keys)})" for v in VERSIONS}, PCT,
     "schema + app validator accepted"),
    ("Mean spread between runs (points)", {v: f"=AVERAGE({rng(COLS[('spread', v)])})" for v in VERSIONS}, POINTS,
     "max - min of the runs of a submission"),
    ("Production: flagged for the teacher", {v: f"=AVERAGE({rng(COLS[('prodFlag', v)])})" for v in VERSIONS}, PCT,
     "grade 3 times (runs 1-3); flag when an output is invalid or the spread is above C5"),
    ("Production: not flagged and within tolerance",
     {v: f"=SUM({rng(COLS[('prodOk', v)])})/({len(keys)}-SUM({rng(COLS[('prodFlag', v)])}))" for v in VERSIONS},
     PCT, "share of the submissions the teacher would not see"),
    ("Production: not flagged and over-graded (count)",
     {v: f"=SUM({rng(COLS[('prodOver', v)])})" for v in VERSIONS}, "0", "the risky case: AI above label + tolerance"),
]
for n, (title, cells, fmt, how) in enumerate(secondary, 1):
    put(ws, row, 1, n)
    put(ws, row, 2, title)
    put(ws, row, 3, cells["base"], fmt=fmt)
    put(ws, row, 4, cells["final"], fmt=fmt)
    put(ws, row, 5, f"=D{row}-C{row}", fmt=fmt)
    put(ws, row, 6, how)
    row += 1

row += 1
head(ws, row, ["", "eval v1 benchmark (analysis, all submissions)", "Baseline", "Final", "Target", "Met (B / F)"])
row += 1
V1_TITLE = {"perRunWithin": "Within tolerance per run", "maeOverMax": "Mean abs. error / max",
            "itemAgreement": "Items within 25% of item points", "kappa": "Item-level Cohen's kappa",
            "validOutput": "Valid output", "sdOverMax": "SD between runs / max", "majority": "Within in most runs"}
for name, title in V1_TITLE.items():
    b, f = ANALYSIS["v1"]["base"][name], ANALYSIS["v1"]["final"][name]
    fmt = NUM if name == "kappa" else PCT
    op = "<=" if name in ("maeOverMax", "sdOverMax") else ">="
    put(ws, row, 2, title)
    put(ws, row, 3, b["value"], fmt=fmt)
    put(ws, row, 4, f["value"], fmt=fmt)
    put(ws, row, 5, f"{op} {b['target']:.0%}" if fmt == PCT else f"{op} {b['target']}")
    put(ws, row, 6, f"{'Met' if b['met'] else 'Not met'} / {'Met' if f['met'] else 'Not met'}")
    row += 1

row += 1
groups = ANALYSIS["groups"]
head(ws, row, ["", "By split (analysis)"] + [f"{g} {VERSIONS[v]}" for g in groups for v in VERSIONS])
row += 1
GROUP_TITLE = {"medianWithin": "Median within (primary)", "perRunWithin": "Within per run",
               "majority": "Within in most runs", "maePoints": "Mean abs. error (points)",
               "overRate": "Over-graded > tol (gradings)", "underRate": "Under-graded > tol (gradings)",
               "itemExact": "Items exactly right", "kappa": "Item kappa", "validOutput": "Valid output",
               "sdOverMax": "SD / max", "declined": "Declined to grade (count)"}
for name, title in GROUP_TITLE.items():
    put(ws, row, 2, title)
    for c, (g, v) in enumerate([(g, v) for g in groups for v in VERSIONS], 3):
        value = groups[g][v][name]
        put(ws, row, c, value, fmt="0" if name == "declined" else NUM if name in ("maePoints", "kappa") else PCT)
    row += 1

row += 1
for note in [
    "Declined = the AI returned 0 on every item and flagged all of them; with the final prompt the reason was almost "
    "always the missing gradingInstructions field of the MCP workflow, which the eval does not send. See sheet Declined.",
    "Labels are AUTHOR_DRAFT and locked by SHA-256 before the run (test3 aad5cf2b…, test2 e5a762c9…), unchanged after "
    "it. The label author re-reviewed and kept them (2026-12-09); no independent second-rater item scores, so inter-rater agreement is not measured.",
    "Production rows simulate the intended use; they are an analysis of the same runs, not a separate experiment.",
]:
    put(ws, row, 1, note, box=False, wrap=False)
    row += 1
widths(ws, [4, 52, 16, 16, 16, 16, 12, 12])
ws.freeze_panes = "A7"

# ---------- By Type ----------
put(by_type, 1, 1, "Median within tolerance by diagram type and split (formulas over Test Cases)", bold=True,
    box=False, wrap=False)
head(by_type, 2, ["Diagram", "Split", "Submissions", "Baseline passed", "Baseline rate", "Final passed", "Final rate",
                  "Change", "Final over-graded runs", "Final under-graded runs"])
kind_col, split_col = rng(4), rng(2)
r = 3
for _, _, title in KINDS:
    for split in SPLITS + ["all"]:
        crit = f'{kind_col},A{r}' + (f',{split_col},B{r}' if split != "all" else "")
        put(by_type, r, 1, title, bold=split == "all")
        put(by_type, r, 2, split, bold=split == "all")
        put(by_type, r, 3, f"=COUNTIFS({crit})")
        put(by_type, r, 4, f"=COUNTIFS({crit},{rng(mp['base'])},1)")
        put(by_type, r, 5, f'=IF(C{r}=0,"",D{r}/C{r})', fmt=PCT)
        put(by_type, r, 6, f"=COUNTIFS({crit},{rng(mp['final'])},1)")
        put(by_type, r, 7, f'=IF(C{r}=0,"",F{r}/C{r})', fmt=PCT)
        put(by_type, r, 8, f'=IF(C{r}=0,"",G{r}-E{r})', fmt=PCT)
        over = under = 0
        for k in keys:
            if KIND_TITLE[manifest[k[0]]["kind"]] == title and split in ("all", manifest[k[0]]["split"]):
                for run in range(K):
                    value = ai("final", run, k)
                    over += value is not None and value > label(k) + 0.1 + 1e-9
                    under += value is not None and value < label(k) - 0.1 - 1e-9
        put(by_type, r, 9, over)
        put(by_type, r, 10, under)
        r += 1
put(by_type, r, 1, "Total", bold=True)
put(by_type, r, 3, f"=SUMIF(B3:B{r - 1},\"all\",C3:C{r - 1})", bold=True)
put(by_type, r, 4, f"=SUMIF(B3:B{r - 1},\"all\",D3:D{r - 1})", bold=True)
put(by_type, r, 5, f"=D{r}/C{r}", fmt=PCT, bold=True)
put(by_type, r, 6, f"=SUMIF(B3:B{r - 1},\"all\",F3:F{r - 1})", bold=True)
put(by_type, r, 7, f"=F{r}/C{r}", fmt=PCT, bold=True)
put(by_type, r, 8, f"=G{r}-E{r}", fmt=PCT, bold=True)
widths(by_type, [24, 8, 12, 14, 12, 12, 11, 9, 14, 14])

# ---------- Items ----------
item_max = {}
for dataset in {k[0] for k in keys}:
    assignment = json.loads((GRADING / dataset / "assignment.json").read_text(encoding="utf-8"))
    for block in assignment["rubrics"]:
        for criterion in block["criteria"]:
            for item in criterion["items"]:
                item_max[(dataset, item["key"])] = float(item["points"])
run_cols = [(v, run) for v in VERSIONS for run in range(K)]
head(items_ws, 1, ["Case ID", "Dataset", "Case", "Item", "Item max", "Label"]
     + [f"{VERSIONS[v]} R{run + 1}" for v, run in run_cols]
     + [f"{VERSIONS[v]} exact (of valid)" for v in VERSIONS] + [f"{VERSIONS[v]} within 25%" for v in VERSIONS])
ir = 2
for k in keys:
    awarded = {(v, run): {i["key"]: float(i["awarded"]) for i in rows[v][run][k]["items"]} for v, run in run_cols}
    for item_key, expected in fixtures[k]["expected"].items():
        for c, value in enumerate([ids[k], k[0], k[1], item_key, item_max[(k[0], item_key)], float(expected)], 1):
            put(items_ws, ir, c, value, fmt=POINTS if c > 4 else None)
        for c, (v, run) in enumerate(run_cols, 7):
            put(items_ws, ir, c, awarded[(v, run)].get(item_key), fmt=POINTS)
        for vi, v in enumerate(VERSIONS):
            span = f"{get_column_letter(7 + vi * K)}{ir}:{get_column_letter(6 + (vi + 1) * K)}{ir}"
            put(items_ws, ir, 7 + 2 * K + vi,
                f'=IF(COUNT({span})=0,"",COUNTIFS({span},">="&($F{ir}-0.0001),{span},"<="&($F{ir}+0.0001))'
                f'/COUNT({span}))', fmt=PCT)
            put(items_ws, ir, 9 + 2 * K + vi,
                f'=IF(COUNT({span})=0,"",COUNTIFS({span},">="&($F{ir}-0.25*$E{ir}-0.0001),{span},'
                f'"<="&($F{ir}+0.25*$E{ir}+0.0001))/COUNT({span}))', fmt=PCT)
        ir += 1
widths(items_ws, [10, 24, 24, 20, 8, 7] + [7] * (2 * K) + [11] * 4)
items_ws.freeze_panes = "G2"


# ---------- Failures ----------
def reasons(split, v, run, k):
    case_dir = run_dir(split, v, run + 1) / k[0] / "cases" / k[1]
    result = json.loads((case_dir / "provider-result.json").read_text(encoding="utf-8"))
    if not result.get("ok"):
        return {}
    prompt = json.loads((case_dir / "user.txt").read_text(encoding="utf-8"))
    assignment = json.loads((GRADING / k[0] / "assignment.json").read_text(encoding="utf-8"))
    text_to_key = {i["text"]: i["key"] for b in assignment["rubrics"] for c in b["criteria"] for i in c["items"]}
    short = {i["id"]: text_to_key[i["text"]] for b in prompt["rubrics"] for c in b["criteria"] for i in c["items"]}
    try:
        answer = json.loads(result["answer"])
    except json.JSONDecodeError:
        return {}
    return {short.get(i.get("itemId")): i.get("reason") or "" for i in answer["structuredFeedback"]["items"]}


failed = {v: {f["case"] for f in ANALYSIS["failures"][v]} for v in VERSIONS}
put(fail_ws, 1, 1, "Submissions whose median misses the label by more than 0.1 point with either prompt: the rubric items "
    "where the final prompt's median differs from the label, with the AI's reason from the run with the largest error.",
    bold=True, box=False, wrap=False)
head(fail_ws, 2, ["ID", "Split", "Diagram", "Case", "Label", "Baseline runs", "Baseline", "Final runs", "Final",
                  "Item", "Item label", "Final item runs", "Expected deduction (fixture)", "AI reason (final)"])
fr = 3
for k in keys:
    name = f"{k[0]}/{k[1]}"
    if name not in failed["base"] | failed["final"]:
        continue
    split = manifest[k[0]]["split"]
    runs_text = {v: " / ".join("—" if ai(v, run, k) is None else f"{ai(v, run, k):.1f}" for run in range(K))
                 for v in VERSIONS}
    worst = max(range(K), key=lambda run: -1 if ai("final", run, k) is None else abs(ai("final", run, k) - label(k)))
    why = reasons(split, "final", worst, k)
    items_awarded = [{i["key"]: float(i["awarded"]) for i in rows["final"][run][k]["items"]} for run in range(K)]
    misses = []
    for item_key, expected in fixtures[k]["expected"].items():
        given = sorted(a[item_key] for a in items_awarded if item_key in a)
        if given and abs(given[len(given) // 2] - float(expected)) > 1e-9:
            misses.append((item_key, float(expected), " / ".join(f"{a.get(item_key, float('nan')):.1f}"
                                                                for a in items_awarded)))
    for item_key, expected, given in misses or [("(no single item; total only)", None, "")]:
        values = [ids[k], split, KIND_TITLE[manifest[k[0]]["kind"]], k[1], label(k), runs_text["base"],
                  "Failed" if name in failed["base"] else "Passed", runs_text["final"],
                  "Failed" if name in failed["final"] else "Passed", item_key, expected, given,
                  fixtures[k].get("expectedBehavior", ""), why.get(item_key, "")]
        for c, value in enumerate(values, 1):
            put(fail_ws, fr, c, value, fmt=POINTS if c in (5, 11) else None)
        fr += 1
widths(fail_ws, [10, 7, 18, 24, 7, 22, 9, 22, 9, 18, 8, 18, 40, 80])
fail_ws.freeze_panes = "A3"

# ---------- Declined ----------
put(decl_ws, 1, 1, "Gradings where the AI declined (0 on every item, all flagged for teacher review), with its feedback.",
    bold=True, box=False, wrap=False)
head(decl_ws, 2, ["Prompt", "Run", "ID", "Split", "Diagram", "Case", "Label", "AI feedback"])
dr = 3
for v in VERSIONS:
    for run in range(K):
        for k in keys:
            if not declined(v, run, k):
                continue
            split = manifest[k[0]]["split"]
            result = json.loads((run_dir(split, v, run + 1) / k[0] / "cases" / k[1] / "provider-result.json")
                                .read_text(encoding="utf-8"))
            try:
                answer = json.loads(result["answer"])
                text = answer.get("feedback") or "; ".join(answer["structuredFeedback"]["summary"]["improvements"])
            except (json.JSONDecodeError, KeyError, TypeError):
                text = ""
            for c, value in enumerate([VERSIONS[v], run + 1, ids[k], split, KIND_TITLE[manifest[k[0]]["kind"]], k[1],
                                       label(k), text], 1):
                put(decl_ws, dr, c, value, fmt=POINTS if c == 7 else None)
            dr += 1
widths(decl_ws, [10, 6, 10, 7, 18, 26, 7, 100])

# ---------- History ----------
put(hist_ws, 1, 1, "How the headline number changed as the measurement got stricter (values from the eval v2 reports)",
    bold=True, box=False, wrap=False)
head(hist_ws, 2, ["Measurement", "Data", "Runs", "Rule", "Baseline", "Final", "Test", "Source"])
history = [
    ("Test 1 (old rubric)", "112 submissions, 4 contexts", 3, ">= 2 of 3 runs within 0.1", "81.2%", "81.2%", "—",
     "ai-grading-eval-v2-final-report.md, section 13"),
    ("Test 2, step 4 (clarified rubric)", "112 submissions, 4 new contexts", 3, ">= 2 of 3 runs within 0.1",
     "91.1%", "96.4%", "McNemar p = 0.070", "2026-12-08-test2-freeze.md"),
    ("Protocol v3, test2 only", "same 112 submissions", K, "median of 5 within 0.1",
     groups["test2"]["base"]["medianWithin"], groups["test2"]["final"]["medianWithin"], "—", "this workbook"),
    ("Protocol v3, test2 + test3 (headline)", f"{len(keys)} submissions, 8 contexts", K, "median of 5 within 0.1",
     P["base"]["rate"], P["final"]["rate"], f"McNemar p = {C['mcnemar']['p']:.3f}", "this workbook"),
]
for i, values in enumerate(history, 3):
    for c, value in enumerate(values, 1):
        put(hist_ws, i, c, value, fmt=PCT if isinstance(value, float) else None, bold=i == 6)
put(hist_ws, 8, 1, "Reading: the 5-point gap of step 4 did not repeat with 5 runs; a single run moved by up to 12 of 224 "
    "submissions, so the headline uses the median of 5 runs.", box=False, wrap=False)
widths(hist_ws, [36, 30, 6, 26, 10, 10, 18, 44])

# ---------- Cover ----------
cover_lines = [
    ("AI Grading Evaluation v2 - Measurement protocol v3", None),
    ("Project", "AI-Powered Learning Platform, unit U09 (assignment grading)"),
    ("Question", "How close are the AI's proposed diagram grades to the reference labels, measured with a protocol fixed "
                 "before the run, and is the tuned prompt better than the original?"),
    ("Model", "gpt-6-luna, reasoning medium, through Codex CLI; prompts built by the app's GradingPromptBuilder; "
              "outputs checked by JsonSchemaChecker and GradingProposalValidator."),
    ("Data", f"{len(keys)} core submissions: test2 (PawCare, TutorLink, FreshCart, StayEasy) and test3 (EventHub, "
             "HomeFix, JobLink, BusGo); 7 diagram types; none used while tuning. Labels locked by SHA-256 before the "
             "run and checked after it."),
    ("Versions", "Baseline = grading code at commit 9c892d1c. Final = tuned version (dev round 6)."),
    ("Runs", f"Each version graded every submission {K} times, interleaved ({2 * K * len(keys)} gradings); "
             f"pending after retries: {len(ANALYSIS['pending'])}; replay mismatches: {len(ANALYSIS['replayMismatch'])}."),
    ("Primary metric", "Median of the runs within 0.1 point of the label (invalid output = no score; median needs more "
                       "than half of the runs valid)."),
    ("Result", f"Baseline {P['base']['passed']}/{len(keys)} ({P['base']['rate']:.1%}), final {P['final']['passed']}/"
               f"{len(keys)} ({P['final']['rate']:.1%}, 95% CI {P['final']['ci'][0]:.1%}–{P['final']['ci'][1]:.1%}); "
               f"McNemar p = {C['mcnemar']['p']:.3f}. Both meet 7/7 eval v1 benchmarks."),
    ("Sheets", "Summary (results, significance, v1 benchmarks, by split), By Type, Test Cases (one row per "
               "submission, formulas), Items (one row per rubric item), Failures, Declined, History."),
    ("Documents", "2026-12-08-eval-protocol-v3.md (protocol), 2026-12-08-eval-v3-results.md (report), "
                  f"analysis-v3-{STAMP}.md (analysis output)."),
    ("Run folders", f".tmp/luna-pe-v3-{{test2,test3}}-{{base,final}}-run{{1..{K}}}-{STAMP}"),
    ("Grading time", f"baseline {usage_ms['base'] / 3600000:.1f} h, final {usage_ms['final'] / 3600000:.1f} h of "
                     "model time (sum over parallel workers)."),
]
for i, (key, value) in enumerate(cover_lines, 1):
    if value is None:
        put(cover, i, 1, key, bold=True, box=False, wrap=False)
        continue
    put(cover, i, 1, key, bold=True, fill=GROUP)
    put(cover, i, 2, value)
widths(cover, [16, 110])

OUT.parent.mkdir(parents=True, exist_ok=True)
wb.save(OUT)
print(OUT, len(keys), "cases", ir - 2, "items", fr - 3, "failure rows", dr - 3, "declined")

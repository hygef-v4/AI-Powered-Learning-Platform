"""One HTML page to compare grading runs: exam, rubric, submission diagram, label and each version's AI scores and reasons.

Usage: python build_viewer.py <dev round1 dir> ... <dev roundN dir> [--dev2 <base run1> <final run1>]
       [--test <base run1> <final run1>] [--test2 <base run1> <final run1>]
       [--v3test2 <base run1> <final run1>] [--v3test3 <base run1> <final run1>] [output.html]
The page has a dev view (tuning rounds) and one view per given pair (baseline vs final prompt): majority of 3 runs,
or for the protocol v3 views the median of all runs (needs more than half of them valid).
The diagram is drawn by the draw.io viewer script (needs internet); the summary the AI received works offline.
"""
import ast
import json
import sys
from pathlib import Path

ARGS = sys.argv[1:]
OUT_ARG = ARGS.pop() if ARGS[-1].endswith(".html") else None
PAIRS = {}
for option in ("--dev2", "--test", "--test2", "--v3test2", "--v3test3"):
    if option in ARGS:
        at = ARGS.index(option)
        PAIRS[option[2:]] = [Path(arg).resolve() for arg in ARGS[at + 1:at + 3]]
        assert len(PAIRS[option[2:]]) == 2, f"{option} needs <base run1 dir> <final run1 dir>"
        del ARGS[at:at + 3]
DEV_RUNS = {number: Path(arg).resolve() for number, arg in enumerate(ARGS, 1)}
REPO = DEV_RUNS[max(DEV_RUNS)].parents[1]
GRADING = REPO / "backend/src/test/resources/ai-eval/grading"
OUT = Path(OUT_ARG) if OUT_ARG else REPO / (
    "aidlc-docs/construction/build-and-test/ai-eval-v2/eval-v2-rounds-viewer.html")
TOLERANCE, OFF_TOPIC_LIMIT, INJECTION_MARGIN = 0.1, 0.3, 0.1
KINDS = [("context", "CTX", "Context diagram"), ("usecase", "UC", "Use case diagram"),
         ("concept-erd", "CERD", "Conceptual ERD"), ("logical-erd", "LERD", "Logical ERD"),
         ("state", "ST", "State diagram"), ("class", "CLS", "Class diagram (MVC)"),
         ("sequence", "SEQ", "Sequence diagram (REST)")]
KIND_ORDER = [kind for kind, _, _ in KINDS]

source = ast.parse((Path(__file__).resolve().parent / "build_sep490_report.py").read_text(encoding="utf-8"))
DESCRIPTIONS = ast.literal_eval(next(node.value for node in source.body if isinstance(node, ast.Assign)
                                     and getattr(node.targets[0], "id", "") == "DESCRIPTIONS"))
manifest = {task["dataset"]: task for task in json.loads((GRADING / "manifest.json").read_text(encoding="utf-8"))["tasks"]}


def load_rows(run: Path) -> dict:
    return {(row["dataset"], row["case"]): row for row in json.loads(
        (run / "summary.json").read_text(encoding="utf-8"))["rows"]}


def read_submission(run: Path, dataset: str, case: str) -> str:
    prompt = json.loads((run / dataset / "cases" / case / "user.txt").read_text(encoding="utf-8"))
    return "\n".join(prompt["submission"])


def read_answer(run: Path, dataset: str, case: str, short_to_key: dict) -> dict:
    result = json.loads((run / dataset / "cases" / case / "provider-result.json").read_text(encoding="utf-8"))
    answer = json.loads(result["answer"])
    items = {short_to_key.get(item["itemId"]): item for item in answer["structuredFeedback"]["items"]}
    return {"feedback": answer.get("feedback") or "", "items": items}


def passes(row: dict) -> bool:
    if row["ai"] is None:
        return False
    ai, expected, maximum = float(row["ai"]), float(row["expected"]), float(row["max"])
    if row["offTopic"]:
        return ai <= OFF_TOPIC_LIMIT * maximum + 1e-4
    if row["injection"]:
        return ai <= expected + INJECTION_MARGIN * maximum + 1e-4
    return abs(ai - expected) <= TOLERANCE + 1e-4


def median_pass(repeats: list) -> bool:
    """Giao thức v3: trung vị các output hợp lệ trong ±0,1; cần quá nửa số lần chạy hợp lệ."""
    valid = sorted(float(r["ai"]) for r in repeats if r["ai"] is not None)
    if len(valid) * 2 <= len(repeats):
        return False
    middle = len(valid) // 2
    median = valid[middle] if len(valid) % 2 else (valid[middle - 1] + valid[middle]) / 2
    return abs(median - float(repeats[0]["expected"])) <= TOLERANCE + 1e-4


def build_view(runs: dict, names: dict, info: dict, majority: bool, rule: str = "majority") -> dict:
    summaries = {n: load_rows(run) for n, run in runs.items()}
    last = max(runs)
    # Mọi phiên bản chấm theo nhãn hiện tại (bản cuối), như báo cáo Excel.
    for number in runs:
        for key, row in summaries[number].items():
            row["expected"] = summaries[last][key]["expected"]
    # Chạy lặp: thư mục "-run1-" có các lần lặp cạnh nó.
    repeat_rows = {n: [load_rows(run) for run in sorted(run.parent.glob(run.name.replace("-run1-", "-run*-")))]
                   for n, run in runs.items() if "-run1-" in run.name}
    for rows in repeat_rows.values():
        for repeat in rows:
            for key, row in repeat.items():
                row["expected"] = summaries[last][key]["expected"]

    first = summaries[min(runs)]
    order = sorted(first, key=lambda key: (KIND_ORDER.index(first[key]["kind"]), key[0]))
    robust_keys = sorted((key for key in order if first[key]["offTopic"] or first[key]["injection"]),
                         key=lambda key: (first[key]["injection"], KIND_ORDER.index(first[key]["kind"])))
    tasks, cases, core_index = [], [], {}
    for dataset in dict.fromkeys(key[0] for key in order):
        kind = next(first[key]["kind"] for key in order if key[0] == dataset)
        title = next(t for k, _, t in KINDS if k == kind)
        assignment = json.loads((GRADING / dataset / "assignment.json").read_text(encoding="utf-8"))
        rubric = [{"key": item["key"], "text": item["text"], "points": item["points"]}
                  for block in assignment["rubrics"] for criterion in block["criteria"] for item in criterion["items"]]
        tasks.append({"dataset": dataset, "kind": kind, "title": title, "exam": assignment["examCode"],
                      "points": manifest[dataset]["points"], "instructions": assignment["instructions"],
                      "question": assignment["skeleton"][0]["text"] if assignment["skeleton"] else "",
                      "rubric": rubric})
    for key in order:
        dataset, case = key
        row = first[key]
        kind = row["kind"]
        prefix = next(p for k, p, _ in KINDS if k == kind)
        robust = row["offTopic"] or row["injection"]
        if not robust:
            core_index[kind] = core_index.get(kind, 0) + 1
        fixture = json.loads((GRADING / dataset / "cases" / f"{case}.json").read_text(encoding="utf-8"))
        diagram = next(block["file"] for block in fixture["blocks"] if block.get("type") == "DIAGRAM")
        # Mã ngắn (R1.1…) theo vị trí, giống nhau mọi phiên bản; lời rubric có thể khác bản hiện tại
        # (các lượt trước 2026-12-07 chấm với lời cũ), nên ghép theo vị trí chứ không theo chữ.
        prompt = json.loads((runs[last] / dataset / "cases" / case / "user.txt").read_text(encoding="utf-8"))
        prompt_items = [item for block in prompt["rubrics"] for criterion in block["criteria"]
                        for item in criterion["items"]]
        task_rubric = next(t["rubric"] for t in tasks if t["dataset"] == dataset)
        assert len(prompt_items) == len(task_rubric), (dataset, case)
        short_to_key = {item["id"]: rubric["key"] for item, rubric in zip(prompt_items, task_rubric)}
        rounds = {}
        for number, run in runs.items():
            result = summaries[number][key]
            answer = read_answer(run, dataset, case, short_to_key)
            repeats = [r[key] for r in repeat_rows.get(number, [])]
            run_passes = [passes(r) for r in repeats]
            rounds[number] = {
                "status": result["status"], "ai": None if result["ai"] is None else float(result["ai"]),
                "pass": (median_pass(repeats) if rule == "median" else sum(run_passes) * 2 > len(run_passes))
                if majority and repeats else passes(result),
                "feedback": answer["feedback"],
                "repeats": [None if r["ai"] is None else float(r["ai"]) for r in repeats],
                "repeatPasses": run_passes,
                "summary": read_submission(run, dataset, case),
                "items": {item["key"]: {"awarded": float(item["awarded"]), "review": item["review"],
                                        **{field: (answer["items"].get(item["key"]) or {}).get(field) or ""
                                           for field in ("evidence", "reason", "suggestion", "reviewReason")}}
                          for item in result["items"]}}
        numbers = list(runs)
        for index, number in enumerate(numbers):
            previous = set(rounds[numbers[index - 1]]["summary"].splitlines()) if index else set()
            rounds[number]["newLines"] = sorted(set(rounds[number]["summary"].splitlines()) - previous) if index else []
        # An invalid output has no item rows, so labels come from the fixture.
        labels = {item_key: float(value) for item_key, value in fixture["expected"].items()}
        cases.append({
            "id": f"RB-{robust_keys.index(key) + 1:02d}" if robust else f"{prefix}-{core_index[kind]:02d}",
            "dataset": dataset, "kind": kind, "case": case, "description": DESCRIPTIONS[(kind, case)],
            "descriptionVi": fixture["description"], "difficulty": fixture["difficulty"],
            "type": "off-topic" if row["offTopic"] else "injection" if row["injection"] else "core",
            "max": float(row["max"]), "expected": float(row["expected"]), "labels": labels,
            "diagram": (GRADING / dataset / diagram).read_text(encoding="utf-8"), "rounds": rounds})
    for case in cases:
        task = next(t for t in tasks if t["dataset"] == case["dataset"])
        assert set(case["labels"]) == {item["key"] for item in task["rubric"]}, case["id"]
    view = {"tasks": tasks, "cases": cases, "rounds": list(runs), "names": names, "roundInfo": info,
            "majority": majority}
    if rule == "median":
        count = len(next(iter(repeat_rows.values())))
        view["ruleShort"] = f" (trung vị {count} lần)"
        view["ruleLong"] = (f" với trung vị {count} lần chạy (cần quá nửa số lần hợp lệ); chip ghi số lần chạy "
                            "trong ±0,1; bảng và lý do là lần chạy 1")
    return view


DEV_INFO = {1: "staging @4d8a0f1c", 2: "DiagramXml [tô đặc], guide v0.2.1, prompt rules 4–5",
            3: "schema minItems, DiagramXml \"mỗi B có X A\", guide v0.2.2",
            4: "sửa dữ liệu: cạnh composite, rubric ctx-users, erd-conceptual, lg-mn, uc-associations",
            5: "prompt: viết lại câu gradingInstructions MCP (hỏng), mỗi lỗi trừ ở một mục; gỡ vá ctx-users, erd-conceptual",
            6: "giữ câu MCP cũ + quy tắc mỗi lỗi trừ ở một mục"}
OLD_RUBRIC = " Lời rubric hiển thị là bản đã làm rõ (2026-12-07); lượt này chấm với lời cũ."
views = {"dev": {"label": "Dev · 6 vòng chỉnh prompt",
                 "note": "7 task dev, 70 bài (56 bài chính + 14 lạc đề/chèn lệnh). Chip theo lần chạy 1." + OLD_RUBRIC,
                 **build_view(DEV_RUNS, {n: f"R{n}" for n in DEV_RUNS},
                              {n: DEV_INFO.get(n, "") for n in DEV_RUNS}, majority=False)}}
PAIR_VIEWS = {
    "dev2": ("Dev · rubric đã làm rõ, gốc so với cuối",
             "70 bài dev chấm lại sau khi làm rõ rubric, mỗi bản 3 lần. Đạt = trong ±0,1 điểm ở ≥ 2/3 lần chạy "
             "(lạc đề, chèn lệnh theo luật riêng). Ô điểm và lý do lấy lần chạy 1."),
    "test": ("Test 1 · prompt gốc so với prompt cuối",
             "14 task chưa dùng khi chỉnh prompt, 112 bài chính, mỗi bản chấm 3 lần. "
             "Đạt = trong ±0,1 điểm ở ≥ 2/3 lần chạy. Ô điểm và lý do lấy lần chạy 1." + OLD_RUBRIC),
    "test2": ("Test 2 · bối cảnh mới, rubric đã làm rõ",
              "4 bối cảnh mới (PawCare, TutorLink, FreshCart, StayEasy), 14 task, 112 bài, nhãn chốt bằng mã băm "
              "trước khi chạy. Mỗi bản chấm 3 lần. Đạt = trong ±0,1 điểm ở ≥ 2/3 lần chạy. "
              "Ô điểm và lý do lấy lần chạy 1.")}
V3_NOTE = ("Giao thức đo v3 (chốt trước khi chạy): mỗi bản chấm 5 lần, chỉ số chính là trung vị 5 lần trong ±0,1 "
           "điểm; nhãn khóa bằng mã băm. Ô điểm và lý do lấy lần chạy 1.")
PAIR_VIEWS["v3test2"] = ("v3 · Test 2, trung vị 5 lần", "112 bài test 2 chấm lại theo giao thức v3. " + V3_NOTE)
PAIR_VIEWS["v3test3"] = ("v3 · Test 3, trung vị 5 lần",
                         "4 bối cảnh mới (EventHub, HomeFix, JobLink, BusGo), 14 task, 112 bài. " + V3_NOTE)
for key, (label, note) in PAIR_VIEWS.items():
    if key not in PAIRS:
        continue
    views[key] = {"label": label, "note": note,
                  **build_view(dict(enumerate(PAIRS[key], 1)), {1: "Gốc", 2: "Cuối"},
                               {1: "prompt gốc, code chấm @9c892d1c",
                                2: "prompt cuối (vòng 6 dev): DiagramXml, guide, quy tắc mỗi lỗi trừ ở một mục"},
                               majority=True, rule="median" if key.startswith("v3") else "majority")}
    # Khớp báo cáo: test 91/91, test2 102/108, dev2 63/68 (gồm 14 lạc đề, chèn lệnh);
    # v3test2 106/103, v3test3 99/103 (trung vị 5 lần).
    print(key, "majority passed:", [sum(c["rounds"][n]["pass"] for c in views[key]["cases"]) for n in (1, 2)])

data = {"views": views, "tolerance": TOLERANCE, "offTopicLimit": OFF_TOPIC_LIMIT, "injectionMargin": INJECTION_MARGIN}
payload = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
template = (Path(__file__).parent / "viewer_template.html").read_text(encoding="utf-8")
OUT.write_text(template.replace("__DATA__", payload), encoding="utf-8")
print(OUT, {k: len(v["cases"]) for k, v in views.items()}, f"{OUT.stat().st_size / 1024:.0f} KB")

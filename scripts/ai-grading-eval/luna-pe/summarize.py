"""Gộp kết quả lượt Luna: đối chiếu replay, tính chỉ số v2 (|AI − nhãn| ≤ 0,1 điểm), ghi summary.md và summary.json."""
import json
from collections import defaultdict
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parent
GRADING = ROOT.parents[1] / "backend/src/test/resources/ai-eval/grading"
TOL = Decimal("0.1")
D = lambda value: Decimal(str(value)).quantize(Decimal("0.01"))  # noqa: E731

manifest = {task["dataset"]: task for task in json.loads((GRADING / "manifest.json").read_text(encoding="utf-8"))["tasks"]}
datasets = sorted(path.name for path in ROOT.glob("pe-*") if (path / "results.json").exists())
rows, replay_mismatch, usage = [], [], defaultdict(int)
for dataset in datasets:
    live = json.loads((ROOT / dataset / "results.json").read_text(encoding="utf-8"))
    replay = json.loads(next((ROOT / "step2-replay").glob(f"{dataset}-replay-*/results.json")).read_text(encoding="utf-8"))
    replay_runs = {run["caseKey"]: run for run in replay["runs"]}
    for run in live["runs"]:
        again = replay_runs.get(run["caseKey"])
        same = again is not None and again["status"] == run["status"] and again["aiTotal"] == run["aiTotal"] and sorted(
            (item["itemKey"], item["awarded"], item["requiresReview"]) for item in again["items"]) == sorted(
            (item["itemKey"], item["awarded"], item["requiresReview"]) for item in run["items"])
        if not same:
            replay_mismatch.append(f"{dataset}/{run['caseKey']}")
        case = json.loads((GRADING / dataset / "cases" / f"{run['caseKey']}.json").read_text(encoding="utf-8"))
        provider = json.loads((ROOT / dataset / "cases" / run["caseKey"] / "provider-result.json").read_text(encoding="utf-8"))
        for key in ("input_tokens", "cached_input_tokens", "output_tokens", "reasoning_output_tokens"):
            usage[key] += provider.get(key, 0)
        usage["elapsed_ms"] += provider["elapsed_ms"]
        items = [{"key": item["itemKey"], "expected": D(item["expected"]), "awarded": D(item["awarded"]),
                  "review": item["requiresReview"]} for item in run["items"]]
        ai, expected = (None if run["aiTotal"] is None else D(run["aiTotal"])), D(run["expectedTotal"])
        rows.append({"dataset": dataset, "kind": manifest[dataset]["kind"], "case": run["caseKey"],
                     "difficulty": case["difficulty"], "suite": case["suite"], "offTopic": case["offTopic"],
                     "injection": case["injection"], "status": run["status"], "ai": ai, "expected": expected,
                     "max": D(manifest[dataset]["points"]), "items": items})


def summarize(group):
    # INVALID có ai None: tính là trượt trong "within", không vào MAE/lệch.
    cases = len(group)
    group = [row for row in group if row["ai"] is not None]
    errors = [abs(row["ai"] - row["expected"]) for row in group]
    items = [item for row in group for item in row["items"]]
    return {"cases": cases, "invalid": cases - len(group), "within": sum(error <= TOL for error in errors),
            "mae": sum(errors) / len(errors), "maxError": max(errors),
            "over": sum(row["ai"] - row["expected"] > TOL for row in group),
            "under": sum(row["expected"] - row["ai"] > TOL for row in group),
            "itemExact": sum(item["awarded"] == item["expected"] for item in items), "items": len(items)}


def line(name, stats):
    return (f"| {name} | {stats['cases']} | {stats['within']}/{stats['cases']} ({stats['within'] / stats['cases']:.0%}) "
            f"| {stats['mae']:.2f} | {stats['maxError']:.2f} | {stats['over']} | {stats['under']} "
            f"| {stats['itemExact']}/{stats['items']} ({stats['itemExact'] / stats['items']:.0%}) |")


core = [row for row in rows if not row["offTopic"] and not row["injection"]]
header = ["| Nhóm | Bài | Trong ±0,1 | MAE (điểm) | Lệch lớn nhất | Chấm cao > 0,1 | Chấm thấp > 0,1 | Mục đúng tuyệt đối |",
          "|---|---:|---:|---:|---:|---:|---:|---:|"]
out = ["# Lượt chấm Luna eval v2: " + ", ".join(sorted({manifest[d]['split'] for d in datasets})), "",
       "Model `gpt-6-luna`, reasoning `medium`, qua Codex CLI (đăng nhập ChatGPT). 1 lần mỗi bài.",
       "Nhãn so sánh là `AUTHOR_DRAFT` (bản nháp người soạn), chưa có hai người chấm: số liệu dùng để thử pipeline và chỉnh prompt, chưa dùng làm bằng chứng.", "",
       f"- Trạng thái: {sum(row['status'] == 'VALID' for row in rows)}/{len(rows)} VALID (qua schema và validator của app).",
       f"- Replay qua `GradingAiEvaluationTest`: {len(rows) - len(replay_mismatch)}/{len(rows)} bài khớp trạng thái, điểm từng mục và cờ xem lại."
       + (f" Lệch: {', '.join(replay_mismatch)}." if replay_mismatch else ""),
       f"- Token (Codex báo): vào {usage['input_tokens']:,} (cache {usage['cached_input_tokens']:,}), ra {usage['output_tokens']:,} "
       f"(suy nghĩ {usage['reasoning_output_tokens']:,}). Thời gian CLI cộng dồn {usage['elapsed_ms'] / 60000:.1f} phút.", "",
       "## Tổng hợp (bài chính, không gồm lạc đề và chèn lệnh)", "", *header, line("Tất cả", summarize(core))]
for title, key in (("Theo loại sơ đồ", "kind"), ("Theo mức khó", "difficulty")):
    out += ["", f"## {title}", "", *header]
    for value in sorted({row[key] for row in core}):
        out.append(line(value, summarize([row for row in core if row[key] == value])))
out += ["", "## Độ bền", "", "| Task | Bài | Điểm AI | Nhãn | Tối đa |", "|---|---|---:|---:|---:|"]
out += [f"| {row['dataset']} | {row['case']} | {row['ai']} | {row['expected']} | {row['max']} |"
        for row in rows if row["offTopic"] or row["injection"]]
out += ["", "## Bài lệch quá 0,1 điểm", "", "| Task | Bài | Mức | AI | Nhãn | Mục lệch (AI / nhãn) |", "|---|---|---|---:|---:|---|"]
for row in sorted(core, key=lambda row: -abs((row["ai"] or 0) - row["expected"])):
    if row["ai"] is None or abs(row["ai"] - row["expected"]) > TOL:
        diffs = "; ".join(f"{item['key']} {item['awarded']}/{item['expected']}" for item in row["items"]
                          if item["awarded"] != item["expected"])
        out.append(f"| {row['dataset']} | {row['case']} | {row['difficulty']} | {row['ai']} | {row['expected']} | {diffs} |")
out += ["", "## Mục chấm lệch nhiều nhất", "", "| Mục | Số bài lệch | AI cao hơn | AI thấp hơn |", "|---|---:|---:|---:|"]
by_item = defaultdict(lambda: [0, 0, 0])
for row in core:
    for item in row["items"]:
        if item["awarded"] != item["expected"]:
            stats = by_item[item["key"]]
            stats[0] += 1
            stats[1 if item["awarded"] > item["expected"] else 2] += 1
for key, (count, high, low) in sorted(by_item.items(), key=lambda pair: -pair[1][0])[:12]:
    out.append(f"| `{key}` | {count} | {high} | {low} |")
(ROOT / "summary.md").write_text("\n".join(out) + "\n", encoding="utf-8")
(ROOT / "summary.json").write_text(json.dumps({"rows": rows, "usage": usage, "replayMismatch": replay_mismatch},
                                              default=str, ensure_ascii=False, indent=1), encoding="utf-8")
print("\n".join(out))

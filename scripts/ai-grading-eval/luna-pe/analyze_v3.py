"""Phân tích lượt đo theo giao thức v3 (aidlc-docs/.../ai-eval-v2/2026-12-08-eval-protocol-v3.md).

Viết và băm trước khi chạy model; không sửa cách tính sau khi thấy kết quả.
Dùng: python analyze_v3.py <stamp> [--k 5] [--splits test2,test3] [--template <mẫu thư mục>] [--out <file.md>]
Mẫu mặc định: .tmp/luna-pe-v3-{split}-{version}-run{n}-{stamp}. Ghi <out>.md và <out>.json.
"""
import argparse
import json
import math
import random
import statistics
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
GRADING = REPO / "backend/src/test/resources/ai-eval/grading"
VERSIONS = ("base", "final")
TOL, EPS = 0.1, 1e-4
# Ngưỡng eval v1, giữ nguyên (2026-12-07).
V1 = {"perRunWithin": (0.80, ">="), "maeOverMax": (0.10, "<="), "itemAgreement": (0.80, ">="),
      "kappa": (0.60, ">="), "validOutput": (0.95, ">="), "sdOverMax": (0.05, "<="), "majority": (0.80, ">=")}

parser = argparse.ArgumentParser()
parser.add_argument("stamp")
parser.add_argument("--k", type=int, default=5)
parser.add_argument("--splits", default="test2,test3")
parser.add_argument("--template", default=".tmp/luna-pe-v3-{split}-{version}-run{n}-{stamp}")
parser.add_argument("--out", default=None)
ARGS = parser.parse_args()
SPLITS = ARGS.splits.split(",")
K = ARGS.k

manifest = {t["dataset"]: t for t in json.loads((GRADING / "manifest.json").read_text(encoding="utf-8"))["tasks"]}
item_max = {}
for dataset in manifest:
    assignment = json.loads((GRADING / dataset / "assignment.json").read_text(encoding="utf-8"))
    for block in assignment["rubrics"]:
        for criterion in block["criteria"]:
            for item in criterion["items"]:
                item_max[(dataset, item["key"])] = float(item["points"])


def run_dir(split, version, n):
    return REPO / ARGS.template.format(split=split, version=version, n=n, stamp=ARGS.stamp)


# rows[version][run index] = {(dataset, case): row}; chỉ bài chính (không lạc đề, chèn lệnh).
rows = {version: [{} for _ in range(K)] for version in VERSIONS}
replay_mismatch, pending = [], []
for split in SPLITS:
    for version in VERSIONS:
        for n in range(1, K + 1):
            folder = run_dir(split, version, n)
            summary = json.loads((folder / "summary.json").read_text(encoding="utf-8"))
            replay_mismatch += [f"{folder.name}:{case}" for case in summary["replayMismatch"]]
            left = (folder / "pending.txt").read_text(encoding="utf-8").strip()
            if left != "0":
                pending.append(f"{folder.name}:{left}")
            for row in summary["rows"]:
                if not row["offTopic"] and not row["injection"]:
                    rows[version][n - 1][(row["dataset"], row["case"])] = row
keys = sorted(rows["final"][0])
for version in VERSIONS:
    for run in rows[version]:
        assert sorted(run) == keys, "mọi lần chạy phải có đúng cùng một tập bài"
labels = {key: float(rows["final"][0][key]["expected"]) for key in keys}
maxima = {key: float(rows["final"][0][key]["max"]) for key in keys}


def ai(version, run, key):
    value = rows[version][run][key]["ai"]
    return None if value is None else float(value)


def ok(value, key):
    return value is not None and abs(value - labels[key]) <= TOL + EPS


def median_score(version, key, runs):
    """Trung vị các output hợp lệ; cần quá nửa số lần hợp lệ, không thì coi như trượt (None)."""
    valid = [ai(version, run, key) for run in runs if ai(version, run, key) is not None]
    return statistics.median(valid) if len(valid) * 2 > len(runs) else None


def wilson(successes, n, z=1.96):
    p = successes / n
    centre = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return centre - half, centre + half


def mcnemar_exact(b, c):
    n = b + c
    if n == 0:
        return 1.0
    tail = sum(math.comb(n, i) for i in range(min(b, c) + 1)) / 2 ** n
    return min(1.0, 2 * tail)


assert abs(mcnemar_exact(0, 6) - 0.03125) < 1e-12 and abs(sum(wilson(56, 112)) - 1) < 1e-12
assert statistics.median([1.0, 2.0, 9.0]) == 2.0


def metrics(version, sample):
    runs = range(K)
    gradings = [(run, key) for run in runs for key in sample]
    valid = [(run, key) for run, key in gradings if ai(version, run, key) is not None]
    errors = [ai(version, run, key) - labels[key] for run, key in valid]
    items = [(key, item) for run, key in valid for item in rows[version][run][key]["items"]]
    agree = ai_yes = label_yes = 0
    for key, item in items:
        half = 0.5 * item_max[(key[0], item["key"])] - 1e-9
        a, b = float(item["awarded"]) >= half, float(item["expected"]) >= half
        agree, ai_yes, label_yes = agree + (a == b), ai_yes + a, label_yes + b
    observed = agree / len(items)
    chance = (ai_yes / len(items)) * (label_yes / len(items)) + (1 - ai_yes / len(items)) * (1 - label_yes / len(items))
    sds = [statistics.pstdev(v) / maxima[key] for key in sample
           if len(v := [ai(version, run, key) for run in runs if ai(version, run, key) is not None]) >= 2]
    medians = {key: median_score(version, key, runs) for key in sample}
    declined = sum(1 for run, key in valid if ai(version, run, key) == 0 < labels[key] and all(
        float(item["awarded"]) == 0 and item["review"] for item in rows[version][run][key]["items"]))
    return {
        "cases": len(sample),
        "medianWithin": sum(ok(medians[key], key) for key in sample) / len(sample),
        "medianOver": sum(m is not None and m > labels[key] + TOL + EPS for key, m in medians.items()) / len(sample),
        "medianUnder": sum(m is not None and m < labels[key] - TOL - EPS for key, m in medians.items()) / len(sample),
        "perRunWithin": sum(ok(ai(version, run, key), key) for run, key in gradings) / len(gradings),
        "perRun": [sum(ok(ai(version, run, key), key) for key in sample) / len(sample) for run in runs],
        "majority": sum(sum(ok(ai(version, run, key), key) for run in runs) * 2 > K for key in sample) / len(sample),
        "maePoints": sum(abs(e) for e in errors) / len(errors),
        "maeOverMax": sum(abs(ai(version, run, key) - labels[key]) / maxima[key] for run, key in valid) / len(valid),
        "overRate": sum(e > TOL + EPS for e in errors) / len(gradings),
        "underRate": sum(e < -TOL - EPS for e in errors) / len(gradings),
        "itemExact": sum(abs(float(i["awarded"]) - float(i["expected"])) < 1e-9 for _, i in items) / len(items),
        "itemAgreement": sum(abs(float(i["awarded"]) - float(i["expected"])) <= 0.25 * item_max[(key[0], i["key"])]
                             + 1e-9 for key, i in items) / len(items),
        "kappa": (observed - chance) / (1 - chance),
        "validOutput": len(valid) / len(gradings),
        "sdOverMax": sum(sds) / len(sds),
        "declined": declined,
        "sameResultAllRuns": sum(len({ok(ai(version, run, key), key) for run in runs}) == 1 for key in sample)
        / len(sample),
    }


def production(version, sample, threshold):
    """Mô phỏng dùng thật: chấm 3 lần (lần chạy 1–3), lấy trung vị, gắn cờ khi lệch nhau > ngưỡng hoặc có output lỗi."""
    flagged = kept = kept_ok = kept_over = 0
    for key in sample:
        scores = [ai(version, run, key) for run in range(3)]
        if None in scores or max(scores) - min(scores) > threshold + EPS:
            flagged += 1
            continue
        kept += 1
        m = statistics.median(scores)
        kept_ok += ok(m, key)
        kept_over += m > labels[key] + TOL + EPS
    return {"threshold": threshold, "flagged": flagged, "flaggedRate": flagged / len(sample), "kept": kept,
            "keptWithin": kept_ok / kept if kept else None, "keptOver": kept_over}


def bootstrap(statistic, iterations=10000, seed=490):
    generator = random.Random(seed)
    values = sorted(statistic([generator.choice(keys) for _ in keys]) for _ in range(iterations))
    return values[int(0.025 * iterations)], values[int(0.975 * iterations) - 1]


def median_pass(version, key):
    return ok(median_score(version, key, range(K)), key)


groups = {"all": keys, **{split: [k for k in keys if manifest[k[0]]["split"] == split] for split in SPLITS}}
kinds = sorted({manifest[k[0]]["kind"] for k in keys})
result = {"stamp": ARGS.stamp, "k": K, "splits": SPLITS, "cases": len(keys), "pending": pending,
          "replayMismatch": replay_mismatch, "groups": {}, "kinds": {}, "production": {}, "v1": {}}
for name, sample in groups.items():
    result["groups"][name] = {version: metrics(version, sample) for version in VERSIONS}
for kind in kinds:
    sample = [k for k in keys if manifest[k[0]]["kind"] == kind]
    result["kinds"][kind] = {version: sum(median_pass(version, k) for k in sample) for version in VERSIONS} | {
        "cases": len(sample)}
for version in VERSIONS:
    result["production"][version] = [production(version, keys, t) for t in (0.1, 0.2)]
    stats = result["groups"]["all"][version]
    result["v1"][version] = {name: {"value": stats[name], "target": target, "met": stats[name] >= target - 1e-12
                                    if op == ">=" else stats[name] <= target + 1e-12}
                             for name, (target, op) in V1.items()}

passed = {version: sum(median_pass(version, key) for key in keys) for version in VERSIONS}
base_only = sum(median_pass("base", k) and not median_pass("final", k) for k in keys)
final_only = sum(median_pass("final", k) and not median_pass("base", k) for k in keys)
per_run = {version: (lambda sample, v=version: sum(ok(ai(v, run, key), key) for run in range(K) for key in sample)
                     / (K * len(sample))) for version in VERSIONS}
mae = {version: (lambda sample, v=version: statistics.fmean(
    abs(ai(v, run, key) - labels[key]) for run in range(K) for key in sample if ai(v, run, key) is not None))
       for version in VERSIONS}
result["primary"] = {
    version: {"passed": passed[version], "rate": passed[version] / len(keys), "ci": wilson(passed[version], len(keys))}
    for version in VERSIONS}
result["comparison"] = {
    "mcnemar": {"baseOnly": base_only, "finalOnly": final_only, "p": mcnemar_exact(base_only, final_only)},
    "medianDiff": (passed["final"] - passed["base"]) / len(keys),
    "medianDiffCI": bootstrap(lambda s: (sum(median_pass("final", k) for k in s)
                                         - sum(median_pass("base", k) for k in s)) / len(s)),
    "perRunDiff": per_run["final"](keys) - per_run["base"](keys),
    "perRunDiffCI": bootstrap(lambda s: per_run["final"](s) - per_run["base"](s)),
    "maeDiff": mae["final"](keys) - mae["base"](keys),
    "maeDiffCI": bootstrap(lambda s: mae["final"](s) - mae["base"](s)),
}
result["failures"] = {version: [{"case": f"{k[0]}/{k[1]}", "label": labels[k],
                                 "scores": [ai(version, run, k) for run in range(K)]}
                                for k in keys if not median_pass(version, k)] for version in VERSIONS}

out = Path(ARGS.out) if ARGS.out else REPO / f".tmp/analyze-v3-{ARGS.stamp}.md"
out.with_suffix(".json").write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")


def pct(value):
    return f"{value:.1%}"


lines = [f"# Phân tích giao thức v3, lượt {ARGS.stamp}", "",
         f"- {len(keys)} bài chính ({', '.join(f'{s}: {len(groups[s])}' for s in SPLITS)}), mỗi bản {K} lần chạy.",
         f"- Bài còn chờ: {pending or 'không'}. Replay lệch: {replay_mismatch or 'không'}.", "",
         "## Chỉ số chính: trung vị các lần chấm trong ±0,1 điểm", "",
         "| Bản | Đạt | Tỷ lệ | CI 95% (Wilson) |", "|---|---:|---:|---|"]
for version in VERSIONS:
    p = result["primary"][version]
    lines.append(f"| {version} | {p['passed']}/{len(keys)} | {pct(p['rate'])} | {pct(p['ci'][0])}–{pct(p['ci'][1])} |")
c = result["comparison"]
lines += ["", f"- McNemar: cuối sửa {c['mcnemar']['finalOnly']}, hỏng {c['mcnemar']['baseOnly']}, "
              f"p = {c['mcnemar']['p']:.4f}.",
          f"- Chênh tỷ lệ trung vị: {c['medianDiff']:+.1%} (CI {c['medianDiffCI'][0]:+.1%} đến {c['medianDiffCI'][1]:+.1%}).",
          f"- Chênh đạt từng lần: {c['perRunDiff']:+.1%} (CI {c['perRunDiffCI'][0]:+.1%} đến {c['perRunDiffCI'][1]:+.1%}).",
          f"- Chênh MAE: {c['maeDiff']:+.3f} điểm (CI {c['maeDiffCI'][0]:+.3f} đến {c['maeDiffCI'][1]:+.3f}).", "",
          "## Chỉ số phụ", "", "| Chỉ số | " + " | ".join(f"{g} {v}" for g in groups for v in VERSIONS) + " |",
          "|---|" + "---:|" * (len(groups) * 2)]
for name in ("medianWithin", "perRunWithin", "majority", "maePoints", "maeOverMax", "overRate", "underRate",
             "itemExact", "itemAgreement", "kappa", "validOutput", "sdOverMax", "sameResultAllRuns", "declined"):
    cells = []
    for g in groups:
        for v in VERSIONS:
            value = result["groups"][g][v][name]
            cells.append(str(value) if name == "declined" else f"{value:.3f}" if name in (
                "maePoints", "kappa") else pct(value))
    lines.append(f"| {name} | " + " | ".join(cells) + " |")
lines += ["", "## Ngưỡng v1 (tập gộp)", "", "| Chỉ số | Ngưỡng | Gốc | Cuối |", "|---|---|---|---|"]
for name, (target, op) in V1.items():
    b, f = result["v1"]["base"][name], result["v1"]["final"][name]
    fmt = (lambda x: f"{x:.3f}") if name == "kappa" else pct
    lines.append(f"| {name} | {op} {fmt(target)} | {fmt(b['value'])} {'Đạt' if b['met'] else 'Không'} "
                 f"| {fmt(f['value'])} {'Đạt' if f['met'] else 'Không'} |")
lines += ["", "## Theo loại (trung vị đạt)", "", "| Loại | Bài | Gốc | Cuối |", "|---|---:|---:|---:|"]
lines += [f"| {kind} | {v['cases']} | {v['base']} | {v['final']} |" for kind, v in result["kinds"].items()]
lines += ["", "## Mô phỏng dùng thật (chấm 3 lần, lấy trung vị, gắn cờ)", "",
          "| Bản | Ngưỡng gắn cờ | Gắn cờ | Không gắn cờ: đúng | Không gắn cờ: chấm cao |", "|---|---:|---:|---:|---:|"]
for version in VERSIONS:
    for p in result["production"][version]:
        lines.append(f"| {version} | {p['threshold']} | {p['flagged']} ({pct(p['flaggedRate'])}) | "
                     f"{pct(p['keptWithin'])} of {p['kept']} | {p['keptOver']} |")
lines += ["", "## Bài trượt chỉ số chính (bản cuối)", ""]
lines += [f"- `{f['case']}`: nhãn {f['label']}, AI {f['scores']}" for f in result["failures"]["final"]]
out.write_text("\n".join(lines) + "\n", encoding="utf-8")
print("\n".join(lines))

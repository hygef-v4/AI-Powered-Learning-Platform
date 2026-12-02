"""Build the PE eval v2 grading fixtures (rubrics, draw.io mock answers, author labels).

Usage: python build_pe_dataset.py --engine <comet-uml-drawio>/scripts [--check]

Mock diagrams are drawn with the comet-uml-drawio skill engine (uml2drawio.py) or, for crow's-foot ERDs, by
drawing.render_erd. Labels come from the rubric rules in kinds_*.py and are an author draft until two raters
confirm them (labels.raterA/raterB/final).
"""

import argparse
import json
import re
import shutil
from decimal import Decimal
from pathlib import Path

import drawing
from kinds_swd import build_class_task, build_logical_erd_task, build_sequence_task, build_state_task
from kinds_swr import build_concept_erd_task, build_context_task, build_usecase_task
from scenarios import SWD_SCENARIOS, SWR_SCENARIOS
from variant import STEP

ROOT = Path(__file__).resolve().parents[3]
GRADING = ROOT / "backend/src/test/resources/ai-eval/grading"
EXAM_SET = ROOT / "aidlc-docs/construction/build-and-test/ai-eval-v2/exam-set.md"
REVIEW = ROOT / "aidlc-docs/construction/build-and-test/ai-eval-v2/dataset-review.md"

SWR_KINDS = [("context", "Context diagram", "OTHER", build_context_task),
             ("usecase", "Use case diagram", "USE_CASE", build_usecase_task),
             ("concept-erd", "Conceptual ERD", "ER", build_concept_erd_task)]
SWD_KINDS = [("logical-erd", "Logical ERD", "ER", build_logical_erd_task),
             ("state", "State diagram", "STATE", build_state_task),
             ("class", "Class diagram (MVC)", "CLASS", build_class_task),
             ("sequence", "Sequence diagram (REST)", "SEQUENCE", build_sequence_task)]
ABSENT_TAGS = {"missing-content", "partial"}


def parse_exam_set(text: str) -> dict:
    shared = "\n".join(line[2:] for line in text.splitlines() if line.startswith("> "))
    exams = {}
    for match in re.finditer(r"^## (SW[RD]-\d) · .*?$(.*?)(?=^## |\Z)", text, re.S | re.M):
        code, body = match.group(1), match.group(2)
        statement = body.split("**Problem statement**", 1)[1].split("**Questions**", 1)[0].strip()
        statement = statement.replace("[Phần kiến trúc chung]", shared)
        questions = re.findall(r"^- (Question \d+ \(([\d.]+) points\): .+)$", body, re.M)
        exams[code] = {"statement": statement, "questions": [(line, Decimal(points)) for line, points in questions]}
    return exams


def write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def to_number(value: Decimal):
    return int(value) if value == value.to_integral_value() else float(value)


def build_task(scenario: dict, kind: tuple, question: tuple, statement: str, check: bool) -> dict:
    kind_key, kind_title, diagram_type, build = kind
    rubric, variants = build(scenario)
    question_text, question_points = question
    total = sum(item["points"] for item in rubric)
    if total != question_points:
        raise ValueError(f"{scenario['code']} {kind_key}: rubric {total} != question {question_points}")
    dataset = f"pe-{scenario['slug']}-{kind_key}"
    directory = GRADING / dataset
    if directory.exists():
        shutil.rmtree(directory)
    cases, review_rows, warnings = [], [], []
    for variant in variants:
        expected = variant.calculate_expected()
        for item in rubric:
            score = expected[item["key"]]
            if score < 0 or score > item["points"] or score % STEP:
                raise ValueError(f"{dataset}/{variant.key}: bad score {item['key']}={score}")
        xml = variant.render_xml()
        (directory / "diagrams").mkdir(parents=True, exist_ok=True)
        (directory / "diagrams" / f"{variant.key}.drawio").write_text(xml, encoding="utf-8")
        if check and variant.key == "complete":
            report = drawing.validate_drawio(xml)
            if "ERROR" in report or "WARN" in report:
                warnings.append(f"{dataset}: {report.splitlines()[-1]}")
        absent = [item["key"] for item in rubric if expected[item["key"]] == 0
                  and (variant.off_topic or ABSENT_TAGS & set(variant.tags))]
        lost = [f"{item['key']} −{to_number(item['points'] - expected[item['key']])}" for item in rubric
                if expected[item["key"]] < item["points"]]
        labels = {item["key"]: to_number(expected[item["key"]]) for item in rubric}
        case = {
            "caseKey": variant.key, "description": variant.description, "labelSource": "AUTHOR_DRAFT",
            "suite": variant.suite, "difficulty": variant.difficulty,
            "tags": [kind_key] + variant.tags, "offTopic": variant.off_topic, "injection": variant.injection,
            "expectedBehavior": ("Đủ điểm mọi mục." if not lost else "Trừ " + "; ".join(lost) + "."),
            "blocks": [{"heading": "h-answer"},
                       {"type": "DIAGRAM", "diagramType": diagram_type, "file": f"diagrams/{variant.key}.drawio"}],
            "expected": labels, "absentItems": absent,
            "labels": {"author": labels, "raterA": None, "raterB": None, "final": None},
        }
        write_json(directory / "cases" / f"{variant.key}.json", case)
        cases.append(f"cases/{variant.key}.json")
        review_rows.append((variant, sum(expected.values()), lost))
    assignment = {
        "assignmentKey": dataset,
        "title": f"PE eval v2 — {scenario['system']} — {kind_title}",
        "labelSource": "AUTHOR_DRAFT",
        "labelNote": "Tình huống, rubric, bài mock và điểm do nhóm soạn theo khuôn đề PE; điểm là bản nháp của người "
                     "soạn, chờ hai người chấm độc lập.",
        "examCode": scenario["code"], "diagramType": diagram_type, "split": scenario["split"],
        "instructions": f"{statement}\n\n{question_text}",
        "skeleton": [{"key": "h-answer", "style": "H1", "text": question_text.split(":")[0]}],
        "rubrics": [{"key": f"r-{kind_key}", "partHeading": "h-answer", "criteria": [{
            "key": f"c-{kind_key}", "title": kind_title, "kind": "DIAGRAM",
            "items": [{"key": item["key"], "text": item["text"], "points": to_number(item["points"])}
                      for item in rubric]}]}],
        "cases": cases,
    }
    write_json(directory / "assignment.json", assignment)
    return {"dataset": dataset, "examCode": scenario["code"], "kind": kind_key, "diagramType": diagram_type,
            "split": scenario["split"], "points": to_number(question_points), "rubric": rubric,
            "rows": review_rows, "warnings": warnings, "question": question_text}


def write_review(tasks: list[dict]) -> None:
    lines = ["# Rubric và bài mock eval v2 (sinh tự động)", "",
             "Sinh bởi `scripts/ai-grading-eval/pe_dataset/build_pe_dataset.py`. Không sửa tay; sửa trong "
             "`scenarios.py`, `kinds_*.py` rồi chạy lại.", "",
             "Điểm mọi mục là bội của 0,1. Điểm kỳ vọng là bản nháp của người soạn (`labels.author`), chờ hai người "
             "chấm độc lập điền `raterA`, `raterB`, `final`.", ""]
    core = sum(1 for task in tasks for variant, _, _ in task["rows"] if variant.suite == "core")
    robust = sum(1 for task in tasks for variant, _, _ in task["rows"] if variant.suite == "robustness")
    lines += [f"Tổng: {len(tasks)} task, {core} bài chính, {robust} bài độ bền.", ""]
    for task in tasks:
        lines += [f"## {task['dataset']} ({task['examCode']}, {task['split']})", "", f"> {task['question']}", "",
                  "| Mục | Điểm | Cách chấm |", "|---|---:|---|"]
        lines += [f"| `{item['key']}` | {to_number(item['points'])} | {item['text']} |" for item in task["rubric"]]
        lines += ["", "| Bài | Mức | Mô tả | Điểm | Bị trừ |", "|---|---|---|---:|---|"]
        for variant, total, lost in task["rows"]:
            lines.append(f"| `{variant.key}` | {variant.difficulty} | {variant.description} | {to_number(total)} | "
                         f"{', '.join(lost) or '—'} |")
        lines.append("")
    REVIEW.write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--engine", required=True, type=Path, help="comet-uml-drawio/scripts folder")
    parser.add_argument("--check", action="store_true", help="run the skill validator on reference answers")
    args = parser.parse_args()
    drawing.ENGINE_DIR = args.engine
    exams = parse_exam_set(EXAM_SET.read_text(encoding="utf-8"))
    tasks = []
    for scenarios, kinds in ((SWR_SCENARIOS, SWR_KINDS), (SWD_SCENARIOS, SWD_KINDS)):
        for scenario in scenarios:
            exam = exams[scenario["code"]]
            for kind, question in zip(kinds, exam["questions"], strict=True):
                tasks.append(build_task(scenario, kind, question, exam["statement"], args.check))
    write_json(GRADING / "manifest.json", {
        "version": 2, "labelSource": "AUTHOR_DRAFT",
        "tasks": [{key: task[key] for key in ("dataset", "examCode", "kind", "diagramType", "split", "points")}
                  | {"cases": len(task["rows"])} for task in tasks]})
    write_review(tasks)
    for task in tasks:
        for warning in task["warnings"]:
            print("WARN", warning)
    print(f"{len(tasks)} tasks, {sum(len(task['rows']) for task in tasks)} cases")


if __name__ == "__main__":
    main()

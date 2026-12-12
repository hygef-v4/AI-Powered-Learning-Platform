"""Mã băm SHA-256 để chốt nhãn và file đề trước khi chạy AI, rồi kiểm lại sau khi chạy.

Dùng: python freeze_hashes.py <split> [<split> ...]
- labels: băm JSON (sort_keys) của {đường dẫn case: expected} các bài thuộc các split đã cho.
- files: băm lần lượt đường dẫn + nội dung mọi file (assignment.json, cases/*.json, diagrams/*.drawio) của các split.
Cách tính giữ đúng như lúc chốt test 2 (2026-12-08), để các mã băm cũ kiểm lại được.
"""
import glob
import hashlib
import json
import sys
from pathlib import Path

GRADING = Path(__file__).resolve().parents[3] / "backend/src/test/resources/ai-eval/grading"


def relative(path: str) -> str:
    return path.replace("\\", "/").split("grading/")[1]


def hashes(splits: set) -> tuple:
    manifest = {task["dataset"]: task for task in
                json.loads((GRADING / "manifest.json").read_text(encoding="utf-8"))["tasks"]}
    labels = {}
    for path in glob.glob(str(GRADING / "pe-*/cases/*.json")):
        if manifest[relative(path).split("/")[0]]["split"] in splits:
            labels[relative(path)] = json.loads(Path(path).read_text(encoding="utf-8"))["expected"]
    files = hashlib.sha256()
    for path in sorted(glob.glob(str(GRADING / "pe-*/**/*"), recursive=True)):
        name = relative(path)
        if manifest[name.split("/")[0]]["split"] in splits and "." in name.rsplit("/", 1)[-1]:
            files.update(name.encode())
            files.update(Path(path).read_bytes())
    label_hash = hashlib.sha256(json.dumps(labels, sort_keys=True).encode()).hexdigest()
    return len(labels), label_hash, files.hexdigest()


if __name__ == "__main__":
    assert sys.argv[1:], __doc__
    count, label_hash, file_hash = hashes(set(sys.argv[1:]))
    print(f"splits={','.join(sys.argv[1:])} cases={count}\nlabels {label_hash}\nfiles  {file_hash}")

# Eval v2: chấm bằng gpt-6-luna qua Codex CLI

Công cụ đo AI chấm câu sơ đồ trên bộ `pe-*` (eval v2). Prompt, schema và kiểm tra đầu ra đều là code của app
(`GradingPromptBuilder`, `JsonSchemaChecker`, `GradingProposalValidator`). Chỉ phần gọi model là Codex CLI
(`gpt-6-luna`, reasoning medium, đăng nhập ChatGPT). Kết quả và log nằm trong `.tmp/` (gitignore).

## Chạy một lượt

Cần JDK 17, Codex CLI đã đăng nhập, `scripts/ai-grading-eval/.venv` và backend đã `mvn test-compile`.
Chạy bằng Git Bash từ thư mục gốc repo:

```bash
MVN=mvn scripts/ai-grading-eval/luna-pe/pipeline.sh .tmp/luna-pe-test-final-run1-<ts> "$PWD/backend/target/classes" test 2
```

Tham số: thư mục chạy (phải nằm ngay dưới `.tmp`), `target/classes` của code chấm, split (`dev` hoặc `test`),
số worker. Các bước: `prepare` → `run_luna.py` (thử lại bài lỗi tối đa 4 lần) → `collect` → `replay` →
`summarize.py` (`summary.json`, `summary.md`).

So với code chấm gốc: giải nén commit cần so vào `.tmp`, ví dụ
`git archive 9c892d1c backend | tar -x -C .tmp/eval-baseline-src`. Sau đó chạy `mvn -o compile` trong
`.tmp/eval-baseline-src/backend` và truyền `target/classes` của bản đó. Dữ liệu và nhãn vẫn lấy từ
`backend/target/test-classes` hiện tại, nên hai bản chỉ khác code chấm.

## Báo cáo

| Script | Đầu ra |
|---|---|
| `build_test_report.py <timestamp>` | Excel tập test: prompt gốc so với prompt cuối, mỗi bản 3 lần. Có khoảng tin cậy, McNemar, bootstrap. |
| `build_rounds_report.py <run vòng 1> … <run vòng n>` | Excel các vòng chỉnh prompt trên tập dev. Mẫu SEP490 dùng mô tả và bằng chứng trong `build_sep490_report.py`. |
| `build_v3_report.py <stamp> [out.xlsx]` | Excel giao thức v3: 20 `summary.json` của stamp và `analysis-v3-<stamp>.json` (chạy `analyze_v3.py` trước). Tóm tắt, theo loại, từng bài 5 lần, từng mục, bài trượt, từ chối chấm, lịch sử các đợt đo. |
| `build_viewer.py <run vòng 1> … <run vòng n> [--dev2 <base run1> <final run1>] [--test …] [--test2 …] [--v3test2 …] [--v3test3 …]` | Trang HTML so từng bài, dùng `viewer_template.html`. Có phần dev (các vòng) và mỗi cặp gốc/cuối một phần (dev rubric mới, test 1, test 2: đạt khi ≥ 2/3 lần; v3 test 2, test 3: đạt khi trung vị 5 lần trong ±0,1). |

Sau khi dựng Excel, mở bằng Excel để tính công thức (hoặc `CalculateFull` qua COM) trước khi đọc số.
Kết quả và cách đọc nằm trong `aidlc-docs/construction/build-and-test/ai-eval-v2/`.

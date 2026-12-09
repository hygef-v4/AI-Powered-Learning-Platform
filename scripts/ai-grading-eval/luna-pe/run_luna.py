"""Gọi gpt-6-luna (reasoning medium) qua Codex CLI cho từng bài đã prepare.

system.txt của app làm chỉ dẫn mô hình (thay chỉ dẫn mặc định của Codex), user.txt gửi nguyên văn qua stdin.
Schema chỉ đổi đúng chỗ strict mode bắt buộc: mọi trường phải có mặt (các trường tùy chọn của app vốn cho null).
Bài đã có provider-result.json ok thì bỏ qua, nên chạy lại được sau khi lỗi.
"""
import copy
import json
import shutil
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parents[1] / "scripts" / "ai-grading-eval"))
from judges import JudgeError, check_cli_auth, classify_error, codex_schema, run_cli  # noqa: E402

MODEL, EFFORT, TIMEOUT, WORKERS = "gpt-6-luna", "medium", 420, int(sys.argv[1]) if len(sys.argv) > 1 else 4
EXECUTABLE = shutil.which("codex.exe") or shutil.which("codex")
DENIED = {"command_execution", "mcp_tool_call", "web_search", "file_change", "collab_tool_call"}


def strict_schema(schema: dict) -> dict:
    class Holder:
        @staticmethod
        def model_json_schema():
            return copy.deepcopy(schema)
    return codex_schema(Holder)


def grade(case: Path) -> dict:
    result, started = {"ok": False}, time.monotonic()
    try:
        with tempfile.TemporaryDirectory(prefix="luna-pe-") as isolated:
            cwd = Path(isolated)
            (cwd / "schema.json").write_text(json.dumps(strict_schema(
                json.loads((case / "schema.json").read_text(encoding="utf-8")))), encoding="utf-8")
            shutil.copyfile(case / "system.txt", cwd / "instructions.md")
            args = [EXECUTABLE, "-a", "never", "exec", "--ignore-user-config", "--ignore-rules",
                    "--sandbox", "read-only", "--ephemeral", "--skip-git-repo-check",
                    "--disable", "shell_tool", "--disable", "multi_agent", "--disable", "multi_agent_v2",
                    "--disable", "plugins", "-c", 'web_search="disabled"', "-c", "mcp_servers={}",
                    "-c", "model_instructions_file=" + json.dumps((cwd / "instructions.md").as_posix()),
                    "--model", MODEL, "-c", f'model_reasoning_effort="{EFFORT}"',
                    "--json", "--output-schema", "schema.json", "--output-last-message", "answer.txt", "-"]
            process = run_cli(args, cwd, TIMEOUT, (case / "user.txt").read_text(encoding="utf-8"))
            events = []
            for line in process.stdout.splitlines():
                try:
                    events.append(json.loads(line))
                except ValueError:
                    continue
            tools = sorted({event["item"]["type"] for event in events
                            if event.get("item", {}).get("type") in DENIED})
            if tools:
                result["tool_attempts"] = tools
                raise JudgeError("CODEX_UNEXPECTED_TOOL", "Tool action attempted: " + ", ".join(tools))
            if process.returncode:
                raw = process.stderr + process.stdout
                if MODEL in raw and ("not supported" in raw or "model_not_found" in raw):
                    raise JudgeError("CODEX_MODEL_UNAVAILABLE", "Luna model rejected")
                raise classify_error(raw)
            turns = [event for event in events if event.get("type") == "turn.completed"]
            if not turns:
                raise JudgeError("CODEX_TURN_INCOMPLETE", "No turn.completed event")
            usage = turns[-1].get("usage", {})
            result = {"ok": True, "answer": (cwd / "answer.txt").read_text(encoding="utf-8"),
                      **{key: usage[key] for key in ("input_tokens", "output_tokens", "cached_input_tokens",
                                                     "reasoning_output_tokens") if isinstance(usage.get(key), int)}}
    except JudgeError as error:
        result.update(code=error.code, detail=str(error))
    except OSError:
        result["code"] = "CODEX_RESULT_IO"
    result.update(model_requested=MODEL, reasoning_effort=EFFORT, elapsed_ms=round((time.monotonic() - started) * 1000))
    (case / "provider-result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(case.parent.parent.name, case.name, "ok" if result["ok"] else result.get("code"),
          f"{result['elapsed_ms'] / 1000:.0f}s", flush=True)
    return result


def pending(case: Path) -> bool:
    previous = case / "provider-result.json"
    return (case / "system.txt").exists() and not (
        previous.exists() and json.loads(previous.read_text(encoding="utf-8")).get("ok"))


if __name__ == "__main__":
    if not EXECUTABLE:
        raise SystemExit("Codex CLI not found")
    print("auth:", check_cli_auth("codex", EXECUTABLE, ROOT))
    cases = sorted(case for case in ROOT.glob("*/cases/*") if pending(case))
    print("pending:", len(cases), flush=True)
    with ThreadPoolExecutor(WORKERS) as pool:
        results = list(pool.map(grade, cases))
    print("done:", sum(r["ok"] for r in results), "ok of", len(results))

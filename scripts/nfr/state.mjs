// Đường dẫn dùng chung cho script NFR. File riêng của từng stack systest (stack.env, fixtures.json, load-ids.json,
// routes.json, chrome-profiles…) nằm ngoài git, mặc định ở .tmp/systemtest; đổi bằng biến NFR_STATE_DIR.
import fs from "node:fs";
import path from "node:path";

export const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");
export const STATE_DIR = path.resolve(
  process.env.NFR_STATE_DIR || path.join(REPO_ROOT, ".tmp", "systemtest"),
);
export const K6_BIN = process.env.K6_BIN || "k6";

export const statePath = (name) => path.join(STATE_DIR, name);

/** Đọc các khóa được yêu cầu từ stack.env; không in giá trị. */
export function readStackEnv(keys) {
  const values = {};
  for (const line of fs.readFileSync(statePath("stack.env"), "utf8").split(/\r?\n/)) {
    const separator = line.indexOf("=");
    if (separator > 0 && keys.includes(line.slice(0, separator)))
      values[line.slice(0, separator)] = line.slice(separator + 1);
  }
  return values;
}

// Driver for TC-PERF-015: creates two READ_ONLY MCP credentials for Teacher One, runs k6, revokes them. Tokens are not saved.
import { K6_BIN } from "../state.mjs";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { api } from "../common.mjs";
const dir = process.argv[2];
fs.mkdirSync(dir, { recursive: true });
const t1 = await api("t1");
const a = await t1.post("/api/v1/me/mcp-credentials", {
  label: "PERF-015 A",
  access: "READ_ONLY",
  days: 7,
});
const b = await t1.post("/api/v1/me/mcp-credentials", {
  label: "PERF-015 B",
  access: "READ_ONLY",
  days: 7,
});
const p = spawnSync(
  K6_BIN,
  [
    "run",
    "--quiet",
    "-e",
    `TOKEN_A=${a.data.token}`,
    "-e",
    `TOKEN_B=${b.data.token}`,
    path.join(import.meta.dirname, "perf015-mcp-rate.js"),
  ],
  { encoding: "utf8" },
);
const out = (p.stdout || "") + (p.stderr || "");
const summary = JSON.parse(out.match(/SUMMARY (.*)/)[1]);
for (const c of [a, b]) await t1.del(`/api/v1/me/mcp-credentials/${c.data.credential.id}`);
const pass =
  summary.A.ok === 60 &&
  summary.A.rateLimited === 10 &&
  summary.B.rateLimited === 0 &&
  summary.B.ok === 12;
const res = {
  case: "TC-PERF-015",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, k6 v2.4.0, Teacher One, 2 READ_ONLY MCP credentials (revoked afterwards)",
  tool: "get_my_capabilities",
  summary,
  result: pass ? "Pass" : "Fail",
};
fs.copyFileSync(
  path.join(import.meta.dirname, "perf015-mcp-rate.js"),
  path.join(dir, "perf015-mcp-rate.js"),
);
fs.writeFileSync(path.join(dir, "result.json"), JSON.stringify(res, null, 2));
console.log(JSON.stringify(res));
process.exit(0);

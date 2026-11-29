// Driver for TC-SEC-004: 20 rounds; before each round the login/OTP rate-limit counters are cleared (systest set-up) so every
// request takes the real path. k6 measures each request (http_req_duration).
// Existing account: a throwaway ACTIVE account; unknown: an e-mail with no account.
// Usage (repo root): node scripts/nfr/k6/run-sec004.mjs "<case folder>"
import { K6_BIN } from "../state.mjs";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
const dir = process.argv[2];
fs.mkdirSync(dir, { recursive: true });
const EXISTING = "sec036-j4e37.systest@fpt.edu.vn",
  UNKNOWN = "nobody-sec004@fpt.edu.vn";
const redis = (cmd) =>
  execFileSync(
    "docker",
    [
      "exec",
      "systest-redis-1",
      "sh",
      "-c",
      `redis-cli --no-auth-warning -a "$REDIS_PASSWORD" ${cmd}`,
    ],
    { encoding: "utf8" },
  ).trim();
const reset = () => {
  for (const k of redis('--scan --pattern "ratelimit:auth:*"').split("\n").filter(Boolean))
    redis(`DEL ${k}`);
};
const rows = [];
for (let i = 0; i < 20; i++) {
  reset();
  const p = spawnSync(
    K6_BIN,
    [
      "run",
      "--quiet",
      "-e",
      `ITER=${i}`,
      "-e",
      `EXISTING=${EXISTING}`,
      "-e",
      `UNKNOWN=${UNKNOWN}`,
      path.join(import.meta.dirname, "sec004-neutral-responses.js"),
    ],
    { encoding: "utf8" },
  );
  const m = ((p.stdout || "") + (p.stderr || "")).match(/ROWS (.*?)" source=console/);
  if (!m) throw new Error((p.stderr || "").slice(-500));
  for (const r of JSON.parse(JSON.parse(`"${m[1]}"`))) rows.push({ round: i + 1, ...r });
}
reset();
const lockState = execFileSync(
  "docker",
  [
    "exec",
    "systest-postgres-1",
    "psql",
    "-U",
    "postgres",
    "-d",
    "platform",
    "-t",
    "-A",
    "-c",
    `select failed_login_count||' locked_until='||coalesce(locked_until::text,'null') from accounts where school_email='${EXISTING}'`,
  ],
  { encoding: "utf8" },
).trim();
const groups = {};
for (const r of rows) {
  const k = `${r.kind}/${r.who}`;
  (groups[k] ??= []).push(r);
}
const stat = (a) => {
  const ms = a.map((x) => x.ms).sort((x, y) => x - y);
  return {
    n: a.length,
    avgMs: +(ms.reduce((s, v) => s + v, 0) / ms.length).toFixed(1),
    p50: +ms[Math.floor(ms.length / 2)].toFixed(1),
    statuses: [...new Set(a.map((x) => x.status))],
    codes: [...new Set(a.map((x) => x.code))],
    details: [...new Set(a.map((x) => x.detail))],
    bodyLengths: [...new Set(a.map((x) => x.body))],
  };
};
const summary = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, stat(v)]));
const diff = (k) => Math.abs(summary[`${k}/existing`].avgMs - summary[`${k}/unknown`].avgMs);
const same = (k) =>
  JSON.stringify([
    summary[`${k}/existing`].statuses,
    summary[`${k}/existing`].codes,
    summary[`${k}/existing`].details,
  ]) ===
  JSON.stringify([
    summary[`${k}/unknown`].statuses,
    summary[`${k}/unknown`].codes,
    summary[`${k}/unknown`].details,
  ]);
const res = {
  case: "TC-SEC-004",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, k6 v2.4.0",
  existing: EXISTING,
  unknown: UNKNOWN,
  summary,
  avgDiffMs: { login: +diff("login").toFixed(1), otp: +diff("otp").toFixed(1) },
  sameAnswer: { login: same("login"), otp: same("otp") },
  existingAccountAfter: lockState,
  result:
    same("login") && same("otp") && diff("login") < 100 && diff("otp") < 100 ? "Pass" : "Fail",
  requests: rows,
};
fs.copyFileSync(
  path.join(import.meta.dirname, "sec004-neutral-responses.js"),
  path.join(dir, "sec004-neutral-responses.js"),
);
fs.writeFileSync(path.join(dir, "result.json"), JSON.stringify(res, null, 2));
console.log(
  JSON.stringify({
    result: res.result,
    avgDiffMs: res.avgDiffMs,
    sameAnswer: res.sameAnswer,
    existingAccountAfter: lockState,
    summary: Object.fromEntries(
      Object.entries(summary).map(([k, v]) => [k, { avg: v.avgMs, st: v.statuses, code: v.codes }]),
    ),
  }),
);

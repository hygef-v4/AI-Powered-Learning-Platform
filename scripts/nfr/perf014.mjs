// TC-PERF-014: one Teacher may have at most 3 queued/running AI tasks.
// Sends 4 AI draft requests back to back, then waits until one finishes and sends a 5th.
// Usage (repo root): node scripts/nfr/perf014.mjs "<output folder>"
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { api, sleep } from "./common.mjs";

const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });
const ASSIGNMENT = "93585b12-17e9-419e-ba10-02d62ed66707"; // t1 "QA probe AI" (DRAFT)
const T1 = "499d4d90-0599-4ae6-a1c0-41b09d950401";
const log = [];
const note = (line) => {
  const l = `${new Date().toISOString()}  ${line}`;
  log.push(l);
  console.log(l);
};
const sql = (q) =>
  execFileSync(
    "docker",
    [
      "exec",
      "systest-postgres-1",
      "sh",
      "-c",
      `psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "${q}"`,
    ],
    { encoding: "utf8" },
  );
const activeTasks = () =>
  sql(
    `select state, provider, task_type, created_at from ai_tasks where actor_id='${T1}' and state in ('QUEUED','RUNNING') order by created_at`,
  );

const s = await api("t1");
const run = Date.now().toString(36);
const send = async (n) => {
  const body = {
    request: `Short practice exercise ${n}: three questions about SQL joins.`,
    source: "PERSONAL",
    provider: "OPENAI",
    requestRef: `perf014-${run}-${n}`,
  };
  const t0 = Date.now();
  const r = await s.call("POST", `/api/v1/assignments/${ASSIGNMENT}/ai-drafts`, body);
  const res = {
    n,
    status: r.status,
    ms: Date.now() - t0,
    code: r.data?.code,
    message: r.data?.message,
    draftId: r.data?.id,
    draftStatus: r.data?.status,
  };
  note(
    `request ${n}: HTTP ${r.status} ${res.code ?? res.draftStatus ?? ""} ${res.message ?? ""} (${res.ms} ms)`,
  );
  return res;
};

note(`active tasks before:\n${activeTasks()}`);
const first = [];
for (let n = 1; n <= 4; n++) first.push(await send(n));
const afterFour = activeTasks();
note(`active tasks after 4 requests:\n${afterFour}`);

// Wait until fewer than 3 tasks are active, then a new request must be accepted.
let waited = 0;
for (;;) {
  const count = Number(
    sql(
      `select count(*) from ai_tasks where actor_id='${T1}' and state in ('QUEUED','RUNNING')`,
    ).match(/\n\s*(\d+)\n/)[1],
  );
  if (count < 3 || waited > 300) {
    note(`active tasks now: ${count} after ${waited} s`);
    break;
  }
  await sleep(5000);
  waited += 5;
}
const fifth = await send(5);
note(`active tasks after 5th request:\n${activeTasks()}`);

const pass =
  first.slice(0, 3).every((r) => r.status < 300) &&
  first[3].status === 429 &&
  first[3].code === "AI_TOO_MANY_TASKS" &&
  fifth.status < 300;
const result = {
  case: "TC-PERF-014",
  executedAt: new Date().toISOString(),
  account: "t1.systest@fpt.edu.vn",
  connection: "PERSONAL / OPENAI (test passed 2026-11-25 18:45Z)",
  endpoint: `POST /api/v1/assignments/${ASSIGNMENT}/ai-drafts`,
  requests: [...first, fifth],
  waitedSecondsForSlot: waited,
  result: pass ? "Passed" : "Failed",
};
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(result, null, 2));
fs.writeFileSync(path.join(out, "log.txt"), log.join("\n") + "\n");
note(`RESULT: ${result.result}`);

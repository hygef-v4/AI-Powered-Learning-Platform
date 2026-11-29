// TC-PERF-011 (Round 2): bulk finalize and publish of 200 grades in one request, 10 repetitions (LOAD200 assignments 1-10, already graded).
// Usage (repo root): node scripts/nfr/perf011.mjs "<perf round folder>"
import { statePath } from "./state.mjs";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { api } from "./common.mjs";
const out = path.join(process.argv[2], "TC-PERF-011_Bulk publish grades");
fs.mkdirSync(out, { recursive: true });
const ids = JSON.parse(fs.readFileSync(statePath("r2-perf011-ids.json"), "utf8")); // Round 2: 10 bài mới đã chấm nháp
const sql = (q) =>
  execFileSync(
    "docker",
    [
      "exec",
      "systest-postgres-1",
      "psql",
      "-U",
      "postgres",
      "-d",
      "platform",
      "-At",
      "-F",
      "\t",
      "-c",
      q,
    ],
    { encoding: "utf8" },
  ).trim();
const items = (asg) =>
  sql(
    `select id, version from evaluations where assignment_id='${asg}' and kind='ATTEMPT' and status not in ('SUPERSEDED')`,
  )
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      const [evaluationId, v] = l.split("\t");
      return { evaluationId, version: Number(v) };
    });
const states = (asg) =>
  sql(
    `select status||'='||count(*) from evaluations where assignment_id='${asg}' and kind='ATTEMPT' group by status order by 1`,
  ).replace(/\n/g, " ");
const t1 = await api("t1");
const runs = [];
for (const [i, asg] of ids.assignments.slice(0, 10).entries()) {
  const before = states(asg);
  let it = items(asg);
  let t0 = performance.now();
  const f = await t1.post("/api/v1/evaluations:finalize", { items: it });
  const finalizeMs = Math.round(performance.now() - t0);
  it = items(asg);
  t0 = performance.now();
  const p = await t1.post("/api/v1/evaluations:publish", { items: it });
  const publishMs = Math.round(performance.now() - t0);
  runs.push({
    run: i + 1,
    assignmentId: asg,
    items: it.length,
    before,
    finalize: { status: f.status, ms: finalizeMs, summary: JSON.stringify(f.data).slice(0, 160) },
    publish: { status: p.status, ms: publishMs, summary: JSON.stringify(p.data).slice(0, 160) },
    after: states(asg),
  });
  console.log(JSON.stringify(runs.at(-1)));
}
const p95 = (a) => [...a].sort((x, y) => x - y)[Math.ceil(0.95 * a.length) - 1];
const result = {
  case: "TC-PERF-011",
  executedAt: new Date().toISOString(),
  sut: "systest, branch system-test-nfr (fixes KAN-247), class LOAD200, Teacher One, 10 new assignments",
  publishP95Ms: p95(runs.map((r) => r.publish.ms)),
  finalizeP95Ms: p95(runs.map((r) => r.finalize.ms)),
  runs,
};
result.result =
  runs.every((r) => r.items === 200 && r.publish.status === 200 && /PUBLISHED=200/.test(r.after)) &&
  result.publishP95Ms <= 2000
    ? "Pass"
    : "Check";
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(result, null, 2));
console.log(
  result.result,
  "publish p95",
  result.publishP95Ms,
  "finalize p95",
  result.finalizeP95Ms,
);
process.exit(0);

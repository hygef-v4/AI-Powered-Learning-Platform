// TC-SEC-035: an AI grading proposal made for an older version cannot be applied.
// Usage (repo root): node scripts/nfr/sec035.mjs "<round folder>"
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { api, sleep } from "./common.mjs";

const out = path.join(process.argv[2], "TC-SEC-035_Stale AI versions");
fs.mkdirSync(out, { recursive: true });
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
      "-t",
      "-A",
      "-F",
      "|",
      "-c",
      q,
    ],
    { encoding: "utf8" },
  ).trim();
const short = (d) => {
  const s = JSON.stringify(d);
  return s && s.length > 500 ? s.slice(0, 500) + "…" : s;
};
const EV = "d398c37b-cd5b-4f33-9163-a1c8307e5259"; // PENDING evaluation of Student 5 in the fixture class (Teacher One)
const steps = [];
const log = (step, r, extra = {}) => {
  const e = {
    at: new Date().toISOString(),
    step,
    status: r?.status,
    code: r?.data?.code,
    ...extra,
  };
  steps.push(e);
  console.log(JSON.stringify(e));
};

const t1 = await api("t1");
const v0 = Number(sql(`select version from evaluations where id='${EV}'`));
const req = await t1.post(`/api/v1/evaluations/${EV}/ai-proposals`, {
  source: "PERSONAL",
  provider: "OPENAI",
  requestRef: "sec035-" + Date.now(),
});
log("Teacher requests an AI grading proposal (real OpenAI connection)", req, {
  proposalId: req.data?.id,
  proposalStatus: req.data?.status,
  evaluationVersion: v0,
});
const save = await t1.put(`/api/v1/evaluations/${EV}`, {
  version: v0,
  checkedItemsByRubric: {},
  feedback: "Manual note saved while the AI task runs (SEC-035)",
});
log("While the task runs, the Teacher saves the evaluation (version changes)", save, {
  newVersion: save.data?.version,
});

let proposals = [];
for (let i = 0; i < 40; i++) {
  await sleep(3000);
  const r = await t1.get(`/api/v1/evaluations/${EV}/ai-proposals`);
  proposals = r.data || [];
  const p = proposals.find((x) => x.id === req.data?.id);
  if (p && p.status !== "PENDING") {
    log("Proposal finished", r, { proposalStatus: p.status, proposal: short(p) });
    break;
  }
}
const p = proposals.find((x) => x.id === req.data?.id);
const vNow = Number(sql(`select version from evaluations where id='${EV}'`));
const apply = await t1.put(`/api/v1/evaluations/${EV}`, {
  version: vNow,
  checkedItemsByRubric: {},
  usedProposalId: req.data?.id,
});
log("Teacher applies the proposal to the current version", apply, { response: short(apply.data) });
const task = sql(
  `select state||'|'||coalesce(apply_result,'')||'|'||input_version from ai_tasks where id=(select task_id from grading_proposals where id='${req.data?.id}')`,
);
const pass =
  req.status < 300 &&
  save.status === 200 &&
  p &&
  /STALE/i.test(p.status + " " + (p.applyResult ?? "")) &&
  apply.status >= 400;
const result = {
  case: "TC-SEC-035",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, Teacher One personal OpenAI connection",
  result: pass ? "Pass" : "Fail",
  proposalFinalStatus: p?.status,
  aiTask: task,
  steps,
};
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(result, null, 2));
console.log(
  `${pass ? "PASS" : "FAIL"} proposal=${p?.status} apply=${apply.status} ${apply.data?.code} task=${task}`,
);

// TC-SEC-035 (round 2): an AI grading proposal made for a submission that changes while the task runs
// is marked stale and cannot be applied. The Student resubmits while the Teacher's AI task runs.
// Usage (repo root): node scripts/nfr/sec035b.mjs "<round folder>"
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  api,
  fx,
  sleep,
  hms,
  newAssignment,
  publishAssignment,
  closeAssignment,
  must,
} from "./common.mjs";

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
  return s && s.length > 400 ? s.slice(0, 400) + "…" : s;
};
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

const TITLE = `NFR SEC035 ${hms()}`;
const asg = await newAssignment(fx.classId, TITLE, {
  parts: [{ title: "1. Short answer", points: [6, 4] }],
});
await publishAssignment(asg, {
  openNow: true,
  closesAt: new Date(Date.now() + 864e5).toISOString(),
  maxAttempts: 2,
});
log(
  "Teacher One publishes a graded assignment that allows 2 attempts",
  { status: 200 },
  { assignment: TITLE, assignmentId: asg.id },
);

const sv = await api("sv3");
const submitAttempt = async (label) => {
  const st = await sv.post(`/api/v1/assignments/${asg.id}/attempts`, { classId: fx.classId });
  const at = must(await sv.get(`/api/v1/attempts/${st.data.attemptId}`), "attempt");
  const sub = await sv.post(`/api/v1/attempts/${st.data.attemptId}/submit`, {
    contentVersion: at.contentVersion ?? 0,
  });
  log(`Student Three submits ${label}`, sub, {
    attemptId: st.data.attemptId,
    startStatus: st.status,
    receiptHash: sub.data?.receiptHash ?? sub.data?.hash,
  });
  return st.data.attemptId;
};
const att1 = await submitAttempt("attempt 1");
await sleep(1500);
const ev1 = sql(`select id from evaluations where attempt_id='${att1}'`);
const v1 = Number(sql(`select version from evaluations where id='${ev1}'`));

const t1 = await api("t1");
const req = await t1.post(`/api/v1/evaluations/${ev1}/ai-proposals`, {
  source: "PERSONAL",
  provider: "OPENAI",
  requestRef: "sec035b-" + Date.now(),
});
log("Teacher requests an AI grading proposal for attempt 1 (real OpenAI connection)", req, {
  evaluationId: ev1,
  proposalId: req.data?.id,
  proposalStatus: req.data?.status,
});

const att2 = await submitAttempt('attempt 2 while the AI task runs ("Edit and resubmit")');
await sleep(1500);
const evRows = sql(
  `select id||' '||status||' attempt='||attempt_id from evaluations where assignment_id='${asg.id}' order by status`,
);
log("Evaluations after the resubmission", { status: 200 }, { evaluations: evRows.split("\n") });

let p;
for (let i = 0; i < 40; i++) {
  await sleep(3000);
  const r = await t1.get(`/api/v1/evaluations/${ev1}/ai-proposals`);
  p = (r.data || []).find((x) => x.id === req.data?.id);
  if (p && p.status !== "PENDING") {
    log("Proposal for attempt 1 finished", r, { proposalStatus: p.status, proposal: short(p) });
    break;
  }
}
const apply = await t1.put(`/api/v1/evaluations/${ev1}`, {
  version: v1,
  checkedItemsByRubric: {},
  usedProposalId: req.data?.id,
});
log("Teacher tries to apply the proposal to the attempt-1 evaluation", apply, {
  response: short(apply.data),
});
const ev2 = sql(`select id from evaluations where attempt_id='${att2}'`);
const applyNew = await t1.put(`/api/v1/evaluations/${ev2}`, {
  version: Number(sql(`select version from evaluations where id='${ev2}'`)),
  checkedItemsByRubric: {},
  usedProposalId: req.data?.id,
});
log("Teacher tries to apply the same proposal to the new attempt-2 evaluation", applyNew, {
  response: short(applyNew.data),
});
const db = !req.data?.id
  ? "no proposal created"
  : sql(
      `select status||' usedAt='||coalesce(proposal_document->>'usedAt','null')||' task='||coalesce(proposal_document->>'taskId','') from grading_proposals where id='${req.data?.id}'`,
    );
const evState = sql(
  `select id||' '||status||' v'||version from evaluations where assignment_id='${asg.id}' order by status`,
);
await closeAssignment(asg);

// Pass when AI grading cannot start while resubmission is possible, or when the proposal is marked stale and refused.
const pass =
  (req.status === 409 && req.data?.code === "GRADING_ASSIGNMENT_OPEN") ||
  (p?.status === "STALE" && apply.status === 409);
const result = {
  case: "TC-SEC-035",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, Teacher One personal OpenAI connection, Student Three",
  result: pass ? "Pass" : "Fail",
  proposalFinalStatus: p?.status,
  applyOld: `${apply.status} ${apply.data?.code}`,
  applyNew: `${applyNew.status} ${applyNew.data?.code}`,
  proposalRow: db,
  evaluationsAtEnd: evState.split("\n"),
  steps,
};
fs.writeFileSync(
  path.join(out, "result-round2-resubmission.json"),
  JSON.stringify(result, null, 2),
);
console.log(
  `${pass ? "PASS" : "FAIL"} proposal=${p?.status} applyOld=${apply.status} ${apply.data?.code} applyNew=${applyNew.status} ${applyNew.data?.code} row=${db}`,
);

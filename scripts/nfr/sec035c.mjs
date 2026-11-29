// TC-SEC-035 (round 3): after closing, try to change the rubric or reopen the assignment while an AI task runs,
// then try to apply the proposal (also with an outdated evaluation version).
// Usage (repo root): node scripts/nfr/sec035c.mjs "<round folder>"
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
const sv = await api("sv3");
const st = await sv.post(`/api/v1/assignments/${asg.id}/attempts`, { classId: fx.classId });
const at = must(await sv.get(`/api/v1/attempts/${st.data.attemptId}`), "attempt");
log(
  "Student Three submits attempt 1",
  await sv.post(`/api/v1/attempts/${st.data.attemptId}/submit`, {
    contentVersion: at.contentVersion ?? 0,
  }),
  { assignment: TITLE },
);
await closeAssignment(asg);
await sleep(1000);
const ev1 = sql(`select id from evaluations where attempt_id='${st.data.attemptId}'`);
const v1 = Number(sql(`select version from evaluations where id='${ev1}'`));
const T = asg.T;

const req = await T.post(`/api/v1/evaluations/${ev1}/ai-proposals`, {
  source: "PERSONAL",
  provider: "OPENAI",
  requestRef: "sec035c-" + Date.now(),
});
log("Assignment closed; Teacher requests an AI grading proposal (real OpenAI connection)", req, {
  evaluationId: ev1,
  evaluationVersion: v1,
  proposalId: req.data?.id,
  proposalStatus: req.data?.status,
});

// While the task runs: try to change the rubric and to reopen the assignment.
let d = await asg.detail();
const part = d.parts?.[0];
const rub = await T.put(`/api/v1/assignments/${asg.id}/parts/${part.partId ?? part.id}/rubric`, {
  version: d.version,
  criteria: [
    {
      criterionId: crypto.randomUUID(),
      title: "Changed criterion",
      description: "",
      kind: "TEXT",
      items: [{ itemId: crypto.randomUUID(), text: "Changed item", points: 10 }],
    },
  ],
});
log("While the task runs, Teacher tries to change the rubric of the closed assignment", rub, {
  response: short(rub.data),
});
d = await asg.detail();
const reopen = await T.patch(`/api/v1/assignments/${asg.id}/schedule`, {
  version: d.version,
  closesAt: new Date(Date.now() + 864e5).toISOString(),
});
log(
  "While the task runs, Teacher tries to reopen the assignment (move the deadline forward)",
  reopen,
  {
    response: short(reopen.data),
    statusAfter: sql(`select status from assignments where id='${asg.id}'`),
  },
);
let resub = null;
if (sql(`select status from assignments where id='${asg.id}'`) !== "CLOSED") {
  const s2 = await sv.post(`/api/v1/assignments/${asg.id}/attempts`, { classId: fx.classId });
  resub =
    s2.status < 300
      ? await sv.post(`/api/v1/attempts/${s2.data.attemptId}/submit`, { contentVersion: 0 })
      : s2;
  log("Student Three tries to resubmit", resub, { response: short(resub.data) });
}
const hashNow = sql(
  `select status||' hash_same='||(submission_hash=(select receipt_hash from assignment_attempts where id='${st.data.attemptId}'))||' rubric_changed='||(grading_document->'rubricSnapshot' is distinct from grading_document->'rubricSnapshot') from evaluations where id='${ev1}'`,
);

let p;
for (let i = 0; i < 40 && req.status < 300; i++) {
  await sleep(3000);
  const r = await T.get(`/api/v1/evaluations/${ev1}/ai-proposals`);
  p = (r.data || []).find((x) => x.id === req.data?.id);
  if (p && p.status !== "PENDING") {
    log("Proposal finished", r, { proposalStatus: p.status, proposal: short(p) });
    break;
  }
}
// Another tab of the Teacher saves the grade first, so the proposal is now for an outdated evaluation version.
const other = await T.put(`/api/v1/evaluations/${ev1}`, {
  version: v1,
  checkedItemsByRubric: {},
  feedback: "Saved in another tab (SEC-035)",
});
log("Teacher saves the grade in another tab (evaluation version changes)", other, {
  newVersion: other.data?.version,
});
const staleApply = await T.put(`/api/v1/evaluations/${ev1}`, {
  version: v1,
  checkedItemsByRubric: {},
  usedProposalId: req.data?.id,
});
log("Teacher applies the proposal from the outdated screen (old version)", staleApply, {
  response: short(staleApply.data),
});
const db = sql(
  `select status||' usedAt='||coalesce(proposal_document->>'usedAt','null') from grading_proposals where id='${req.data?.id}'`,
);
const result = {
  case: "TC-SEC-035",
  round: "3 (closed assignment)",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, Teacher One personal OpenAI connection, Student Three",
  rubricChange: `${rub.status} ${rub.data?.code}`,
  reopen: `${reopen.status} ${reopen.data?.code}`,
  resubmit: resub && `${resub.status} ${resub.data?.code}`,
  evaluationAfterChanges: hashNow,
  proposalFinalStatus: p?.status,
  applyWithOldVersion: `${staleApply.status} ${staleApply.data?.code}`,
  proposalRow: db,
  steps,
};
fs.writeFileSync(path.join(out, "result-round3-closed.json"), JSON.stringify(result, null, 2));
console.log(
  JSON.stringify({
    rubric: result.rubricChange,
    reopen: result.reopen,
    resubmit: result.resubmit,
    ev: hashNow,
    proposal: p?.status,
    apply: result.applyWithOldVersion,
    db,
  }),
);

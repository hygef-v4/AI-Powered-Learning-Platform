// Performance Round 2, set-up cho TC-PERF-011 (không đo): 10 bài mới trong LOAD200, 200 sinh viên nộp, đóng bài, chấm nháp
// mọi bản (như seed-grades.mjs, bước A–C), chưa chốt/công bố. Ghi id vào r2-perf011-ids.json.
import { statePath } from "./state.mjs";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { api, must, newAssignment, publishAssignment } from "./common.mjs";
const ids = JSON.parse(fs.readFileSync(statePath("load-ids.json"), "utf8"));
const outFile = statePath("r2-perf011-ids.json");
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
    { encoding: "utf8", maxBuffer: 1 << 26 },
  ).trim();
const log = (...a) => console.log(new Date().toISOString(), ...a);
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < items.length) {
        const k = i++;
        await fn(items[k], k);
      }
    }),
  );
}
const list = (s) => (s ? s.split("\n") : []);
let asgs = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, "utf8")).assignments : [];
for (let i = asgs.length; i < 10; i++) {
  const a = await newAssignment(ids.classId, `NFR R2 PERF011 ${String(i + 1).padStart(2, "0")}`, {
    parts: [{ title: "1. Answer", points: [6, 4] }],
  });
  await publishAssignment(a, {
    openNow: true,
    closesAt: new Date(Date.now() + 2 * 864e5).toISOString(),
    maxAttempts: 3,
  });
  asgs.push(a.id);
  fs.writeFileSync(outFile, JSON.stringify({ assignments: asgs }, null, 2));
}
log("assignments", asgs.length);
const inList = asgs.map((a) => `'${a}'`).join(",");
const done = new Set(
  list(
    sql(
      `select account_id||':'||assignment_id from assignment_attempts where assignment_id in (${inList}) and status<>'IN_PROGRESS'`,
    ),
  ),
);
const students = Array.from(
  { length: 200 },
  (_, i) => `load${String(i + 1).padStart(4, "0")}.systest@fpt.edu.vn`,
);
const accId = Object.fromEntries(
  list(sql(`select school_email, id from accounts where school_email like 'load0%'`)).map((l) =>
    l.split("\t"),
  ),
);
let submitted = 0,
  failed = 0;
await pool(students, 8, async (email) => {
  const s = await api(email);
  for (const asg of asgs) {
    if (done.has(`${accId[email]}:${asg}`)) continue;
    const st = await s.post(`/api/v1/assignments/${asg}/attempts`, { classId: ids.classId });
    if (st.status >= 300) {
      failed++;
      if (failed < 5) log("start", email, st.status, JSON.stringify(st.data).slice(0, 160));
      continue;
    }
    const at = (await s.get(`/api/v1/attempts/${st.data.attemptId}`)).data;
    const sub = await s.post(`/api/v1/attempts/${st.data.attemptId}/submit`, {
      contentVersion: at.contentVersion ?? 0,
    });
    if (sub.status >= 300) {
      failed++;
      if (failed < 5) log("submit", email, sub.status, JSON.stringify(sub.data).slice(0, 160));
    } else submitted++;
  }
});
log("submissions", submitted, "failed", failed);
const t1 = await api("t1");
for (const asg of asgs) {
  const d = must(await t1.get(`/api/v1/assignments/${asg}`), "detail");
  if (d.status !== "CLOSED") {
    const r = await t1.post(`/api/v1/assignments/${asg}/close`, { version: d.version });
    if (r.status >= 300) log("close", asg, r.status, r.data?.code);
  }
}
log("closed");
const evs = list(
  sql(
    `select e.id, e.version, e.grading_document->>'rubricSnapshot' from evaluations e where e.assignment_id in (${inList}) and e.status in ('PENDING') and e.kind='ATTEMPT'`,
  ),
).map((l) => {
  const [id, version, snap] = l.split("\t");
  return { id, version: Number(version), snap: JSON.parse(snap) };
});
let graded = 0,
  gfail = 0;
await pool(evs, 8, async (e, k) => {
  const checked = {};
  for (const r of e.snap) {
    const items = r.criteria.flatMap((c) => c.items.map((i) => i.itemId));
    checked[r.rubricId] = k % 3 === 0 ? items.slice(0, 1) : items;
  }
  const r = await t1.put(`/api/v1/evaluations/${e.id}`, {
    version: e.version,
    checkedItemsByRubric: checked,
    feedback: "Load-test grade",
  });
  if (r.status >= 300) {
    gfail++;
    if (gfail < 5) log("grade", e.id, r.status, JSON.stringify(r.data).slice(0, 200));
  } else graded++;
});
log("graded", graded, "failed", gfail);
log(
  "status",
  sql(
    `select status||'='||count(*) from evaluations where assignment_id in (${inList}) and kind='ATTEMPT' group by status`,
  ).replace(/\n/g, " "),
);
process.exit(0);

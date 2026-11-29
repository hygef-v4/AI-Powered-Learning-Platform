// TC-PERF-017 (practice feedback daily limit, U08_FEEDBACK_PER_DAY=3) and TC-PERF-022 (pending work republished after the
// worker is down > 5 min), run together on systest while the worker container is stopped.
// Student load0156 (class LOAD200) saves a FAKE OpenAI key (tasks fail at the provider, no cost), submits a practice
// assignment 4 times and asks for feedback; Teacher One posts an announcement. After > 5 min the worker is started and
// every queued item must be processed exactly once.
// Usage (repo root): node scripts/nfr/perf017-022.mjs "<perf round folder>"
import { statePath } from "./state.mjs";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { api, sleep, hms, newAssignment, publishAssignment, must } from "./common.mjs";

const round = process.argv[2];
const out17 = path.join(round, "TC-PERF-017_Practice feedback limit"),
  out22 = path.join(round, "TC-PERF-022_Sweeper republish");
for (const d of [out17, out22]) fs.mkdirSync(d, { recursive: true });
const ids = JSON.parse(fs.readFileSync(statePath("load-ids.json"), "utf8"));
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
      "|",
      "-c",
      q,
    ],
    { encoding: "utf8" },
  ).trim();
const dc = (...a) => execFileSync("docker", a, { encoding: "utf8" }).trim();
const s17 = [],
  s22 = [];
const note = (arr, step, r, extra = {}) => {
  const e = {
    at: new Date().toISOString(),
    step,
    status: r?.status,
    code: r?.data?.code,
    ...extra,
  };
  arr.push(e);
  console.log(JSON.stringify(e));
};

// Set-up (worker still running): practice assignment allowing 4 attempts, student key
const asg = await newAssignment(ids.classId, `NFR PERF017 practice ${hms()}`, {
  gradingMode: "PRACTICE",
  parts: [{ title: "1. Answer", points: [10] }],
});
await publishAssignment(asg, {
  openNow: true,
  closesAt: new Date(Date.now() + 864e5).toISOString(),
  maxAttempts: 4,
});
note(
  s17,
  "Teacher One publishes a Practice assignment (4 attempts) in LOAD200",
  { status: 200 },
  { assignmentId: asg.id },
);
const sv = await api("load0156.systest@fpt.edu.vn");
const accountId = sql(`select id from accounts where school_email='load0156.systest@fpt.edu.vn'`);
const key = `sk-proj-PERF017${crypto.randomBytes(24).toString("hex")}`;
const ks = await sv.post("/api/v1/me/ai-connections", {
  provider: "OPENAI",
  apiKey: key,
  model: "gpt-6-luna",
});
note(s17, "Student saves a fake OpenAI key (personal connection)", ks);
const submit = async () => {
  const st = must(
    await sv.post(`/api/v1/assignments/${asg.id}/attempts`, { classId: ids.classId }),
    "start",
  );
  const at = must(await sv.get(`/api/v1/attempts/${st.attemptId}`), "attempt");
  must(
    await sv.post(`/api/v1/attempts/${st.attemptId}/submit`, {
      contentVersion: at.contentVersion ?? 0,
    }),
    "submit",
  );
  return st.attemptId;
};
const fb = (att) =>
  sv.post(`/api/v1/attempts/${att}/feedback`, {
    provider: "OPENAI",
    requestRef: `perf017-${crypto.randomUUID()}`,
  });
const usedToday = sql(`select count(*) from practice_feedback where account_id='${accountId}'`);

// Stop the worker
const stopAt = new Date().toISOString();
dc("stop", "systest-worker-1");
note(
  s22,
  "Worker container stopped",
  { status: 0 },
  { worker: dc("inspect", "--format", "{{.State.Status}}", "systest-worker-1") },
);

// TC-PERF-017 requests
const att1 = await submit();
const r1 = await fb(att1);
note(s17, "Request 1 (attempt 1)", r1, {
  feedbackStatus: r1.data?.status,
  earlierToday: usedToday,
});
const r1b = await fb(att1);
note(s17, "Second request on attempt 1 while request 1 is pending", r1b, {
  detail: r1b.data?.detail,
});
const att2 = await submit();
const r2 = await fb(att2);
note(s17, "Request 2 (attempt 2)", r2, { feedbackStatus: r2.data?.status });
const att3 = await submit();
const r3 = await fb(att3);
note(s17, "Request 3 (attempt 3)", r3, { feedbackStatus: r3.data?.status });
const att4 = await submit();
const r4 = await fb(att4);
note(s17, "Request 4 (attempt 4) on the same day", r4, { detail: r4.data?.detail });

// TC-PERF-022 extra work: a class announcement (notifications for 200 students)
const t1 = await api("t1");
const title = `NFR PERF022 ${hms()}`;
const ann = must(
  await t1.post(`/api/v1/classes/${ids.classId}/announcements`, {
    title,
    body: "Created while the worker is stopped.",
    important: false,
    sendEmail: false,
  }),
  "announcement",
);
const tasksQ = `select state, count(*) from ai_tasks where actor_id='${accountId}' and created_at >= '${stopAt}' group by state`;
const notifQ = `select count(*), count(distinct recipient_id) from notifications where source_event_id='${ann.id}' or title like '%${title}%'`;
note(
  s22,
  "Work created while the worker is down",
  { status: 0 },
  { aiTasks: sql(tasksQ), notifications: sql(notifQ), announcementId: ann.id },
);

// Wait > 5 min, then start the worker
await sleep(330_000);
note(
  s22,
  "After 5 min 30 s with the worker down",
  { status: 0 },
  { aiTasks: sql(tasksQ), notifications: sql(notifQ) },
);
const startAt = new Date().toISOString();
dc("start", "systest-worker-1");
for (
  let i = 0;
  i < 60 && dc("inspect", "--format", "{{.State.Health.Status}}", "systest-worker-1") !== "healthy";
  i++
)
  await sleep(5000);
note(s22, "Worker started and healthy", { status: 0 }, { startAt });
await sleep(90_000);
const taskRows = sql(
  `select id||'|'||state||'|v'||version||'|dispatched='||coalesce(to_char(dispatched_at at time zone 'UTC','HH24:MI:SS'),'-')||'|finished='||coalesce(to_char(finished_at at time zone 'UTC','HH24:MI:SS'),'-')||'|'||coalesce(safe_error,'') from ai_tasks where actor_id='${accountId}' and created_at >= '${stopAt}' order by created_at`,
).split("\n");
const fbRows = sql(
  `select attempt_id||'|'||status||'|'||coalesce(task_id::text,'') from practice_feedback where account_id='${accountId}' order by created_at`,
).split("\n");
note(
  s22,
  "90 s after the worker started",
  { status: 0 },
  { aiTasks: sql(tasksQ), notifications: sql(notifQ), taskRows, feedbackRows: fbRows },
);
const logs = (() => {
  try {
    return execFileSync("docker", ["logs", "--since", startAt, "systest-worker-1"], {
      encoding: "utf8",
      maxBuffer: 1 << 26,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (e) {
    return (e.stdout || "") + (e.stderr || "");
  }
})();
const keyLines = logs
  .split("\n")
  .filter((l) => /sweep|republish|quét|gửi lại|AI_TASK|PRACTICE|NOTIFICATION|announcement/i.test(l))
  .map((l) => l.slice(0, 260));
fs.writeFileSync(
  path.join(out22, "worker-log-after-start.txt"),
  keyLines.join("\n").split(key).join("<fake-key>"),
);
// Clean up the fake key
const conns = (await sv.get("/api/v1/me/ai-connections")).data;
for (const c of Array.isArray(conns) ? conns : conns?.items || [])
  await sv.del(`/api/v1/me/ai-connections/${c.id}`);

const r17 = {
  case: "TC-PERF-017",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, backend+worker with U08_FEEDBACK_PER_DAY=3, student load0156 with a fake OpenAI key",
  requests: {
    r1: `${r1.status} ${r1.data?.status ?? r1.data?.code}`,
    sameAttempt: `${r1b.status} ${r1b.data?.code}`,
    r2: `${r2.status} ${r2.data?.status ?? r2.data?.code}`,
    r3: `${r3.status} ${r3.data?.status ?? r3.data?.code}`,
    r4: `${r4.status} ${r4.data?.code}`,
  },
  result:
    r1.status === 200 &&
    r1b.status === 409 &&
    r2.status === 200 &&
    r3.status === 200 &&
    r4.status === 429
      ? "Pass"
      : "Check",
  steps: s17,
};
const r22 = {
  case: "TC-PERF-022",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, worker container stopped " + stopAt + " → started " + startAt,
  steps: s22,
};
fs.writeFileSync(path.join(out17, "result.json"), JSON.stringify(r17, null, 2));
fs.writeFileSync(path.join(out22, "result.json"), JSON.stringify(r22, null, 2));
console.log("PERF-017", r17.result, JSON.stringify(r17.requests));
process.exit(0);

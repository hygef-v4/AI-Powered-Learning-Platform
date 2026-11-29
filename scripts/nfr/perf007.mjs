// TC-PERF-007: notification fan-out to a 200-student class (LOAD200). One student (load0001) is signed in in Chrome;
// Teacher One posts a class announcement; we measure when all 200 notification rows exist and when the student's bell updates.
// Usage (repo root): node scripts/nfr/perf007.mjs "<perf round folder>"
import { statePath } from "./state.mjs";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { api, APP, sleep, hms, browser, closeAll, must } from "./common.mjs";

const out = path.join(process.argv[2], "TC-PERF-007_Notification fan-out");
fs.mkdirSync(out, { recursive: true });
const ids = JSON.parse(fs.readFileSync(statePath("load-ids.json"), "utf8"));
const sql = (q) =>
  execFileSync(
    "docker",
    ["exec", "systest-postgres-1", "psql", "-U", "postgres", "-d", "platform", "-At", "-c", q],
    { encoding: "utf8" },
  ).trim();
const enrolled = Number(
  sql(`select count(*) from enrollments where class_id='${ids.classId}' and status='ACTIVE'`),
);

const s = await browser("load0001.systest@fpt.edu.vn", { name: "perf007" });
await s.goto(APP + `/classes/${ids.classId}`);
await sleep(4000);
const bell = `(() => { const b = [...document.querySelectorAll('[aria-label]')].find((e) => /notification/i.test(e.getAttribute('aria-label'))); return b ? b.getAttribute('aria-label') + ' | ' + b.innerText.trim() : null; })()`;
const bellBefore = await s.eval(bell);
await s.shot(path.join(out, "01-student-before.png"));
const evBefore = s.events.length;

const t1 = await api("t1");
const title = `NFR PERF007 ${hms()}`;
const tSend = Date.now();
const ann = must(
  await t1.post(`/api/v1/classes/${ids.classId}/announcements`, {
    title,
    body: "Fan-out test announcement for 200 students.",
    important: false,
    sendEmail: false,
  }),
  "announcement",
);
const tResp = Date.now();
// Watch the bell in the page and the SSE stream (CDP) for up to 30 s
let bellAt = null,
  bellAfter = null;
for (let i = 0; i < 300 && !bellAt; i++) {
  const b = await s.eval(bell);
  if (b !== bellBefore) {
    bellAt = Date.now();
    bellAfter = b;
    break;
  }
  await sleep(100);
}
const sse = s.events
  .slice(evBefore)
  .filter((e) => e.method === "Network.eventSourceMessageReceived")
  .map((e) => ({
    wall: e.params.timestamp,
    event: e.params.eventName,
    data: String(e.params.data).slice(0, 160),
  }));
await s.shot(path.join(out, "02-student-bell-after.png"));
let rows;
for (let i = 0; i < 60; i++) {
  rows = sql(
    `select count(*)||'|'||to_char(min(created_at) at time zone 'UTC','HH24:MI:SS.MS')||'|'||to_char(max(created_at) at time zone 'UTC','HH24:MI:SS.MS')||'|'||coalesce(extract(epoch from max(created_at) - (select created_at from announcements where id='${ann.id}'))::text,'') from notifications where title like '%${title}%' or (source_event_id='${ann.id}')`,
  );
  if (Number(rows.split("|")[0]) >= enrolled) break;
  await sleep(500);
}
const annCreated = sql(
  `select to_char(created_at at time zone 'UTC','HH24:MI:SS.MS') from announcements where id='${ann.id}'`,
);
await closeAll();
const [count, minAt, maxAt, spread] = rows.split("|");
const result = {
  case: "TC-PERF-007",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, class LOAD200 (200 seeded students), Teacher One, student load0001 in headless Chrome",
  enrolled,
  announcementId: ann.id,
  announcementCreatedUtc: annCreated,
  requestMs: tResp - tSend,
  notifications: {
    count: Number(count),
    firstUtc: minAt,
    lastUtc: maxAt,
    lastMinusAnnouncementS: Number(spread),
  },
  bell: { before: bellBefore, after: bellAfter, msAfterResponse: bellAt ? bellAt - tResp : null },
  sseMessages: sse,
  result:
    Number(count) >= enrolled && Number(spread) <= 5 && bellAt && bellAt - tResp <= 5000
      ? "Pass"
      : "Check",
};
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 1));
process.exit(0);

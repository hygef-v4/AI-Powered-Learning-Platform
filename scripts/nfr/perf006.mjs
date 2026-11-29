// TC-PERF-006: group realtime updates. Member B (load0198) has the group document open in Chrome (/group-docs/{id});
// member A (load0197) claims a section, then marks it Done, for 10 sections in a row. For each request we compare the
// time A's response returned with the time B's browser received the SSE message (CDP Network.eventSourceMessageReceived)
// and the time the change showed in B's page.
// Usage (repo root): node scripts/nfr/perf006.mjs "<perf round folder>"
import { statePath } from "./state.mjs";
import fs from "node:fs";
import path from "node:path";
import {
  api,
  APP,
  sleep,
  hms,
  browser,
  closeAll,
  newAssignment,
  publishAssignment,
  must,
} from "./common.mjs";
const out = path.join(process.argv[2], "TC-PERF-006_Group realtime updates");
fs.mkdirSync(out, { recursive: true });
const ids = JSON.parse(fs.readFileSync(statePath("load-ids.json"), "utf8"));
const G = await newAssignment(ids.classId, `NFR PERF006 realtime ${hms()}`, {
  submissionMode: "GROUP",
  parts: Array.from({ length: 10 }, (_, i) => ({ title: `${i + 1}. Part ${i + 1}`, points: [1] })),
});
await publishAssignment(G, { openNow: true, closesAt: new Date(Date.now() + 864e5).toISOString() });
const A = await api("load0197.systest@fpt.edu.vn");
const doc = must(await A.get(`/api/v1/assignments/${G.id}/my-group-doc`), "doc");
const B = await browser("load0198.systest@fpt.edu.vn", { name: "perf006" });
await B.goto(APP + `/group-docs/${doc.documentId}`);
await sleep(6000);
await B.shot(path.join(out, "01-member-B-before.png"));
// CDP timestamps are monotonic seconds; map them to wall time with one reference event
const wallOf = async () => {
  const r = await B.send("Runtime.evaluate", { expression: "Date.now()", returnByValue: true });
  return r.result.value;
};
const pageText = () => B.eval("document.body.innerText");
const runs = [];
for (const sec of doc.sections.sort((a, b) => a.orderNo - b.orderNo)) {
  for (const action of ["claim", "done"]) {
    const from = B.events.length;
    const before = await pageText();
    const t0 = Date.now();
    const r = await A.post(`/api/v1/group-docs/${doc.documentId}/sections/${sec.id}:${action}`, {});
    const tResp = Date.now();
    let sseAt = null,
      uiAt = null;
    for (let i = 0; i < 100 && (!sseAt || !uiAt); i++) {
      if (!sseAt) {
        const ev = B.events
          .slice(from)
          .find((e) => e.method === "Network.eventSourceMessageReceived");
        if (ev) sseAt = Date.now();
      }
      if (!uiAt && (await pageText()) !== before) uiAt = Date.now();
      if (!sseAt || !uiAt) await sleep(50);
    }
    runs.push({
      section: sec.orderNo,
      action,
      status: r.status,
      requestMs: tResp - t0,
      sseAfterResponseMs: sseAt ? sseAt - tResp : null,
      pageChangedAfterResponseMs: uiAt ? uiAt - tResp : null,
    });
    console.log(JSON.stringify(runs.at(-1)));
    await sleep(1000);
  }
}
await B.shot(path.join(out, "02-member-B-after.png"));
const sseCount = B.events.filter((e) => e.method === "Network.eventSourceMessageReceived").length;
await closeAll();
const worst = Math.max(
  ...runs.map((r) => Math.max(r.sseAfterResponseMs ?? 1e9, r.pageChangedAfterResponseMs ?? 1e9)),
);
const result = {
  case: "TC-PERF-006",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, Group assignment with 10 sections in LOAD200, member A load0197 (API), member B load0198 (headless Chrome, /group-docs page)",
  note: "Times measured on the same host: A's response time vs the moment B's page received the SSE message (CDP) and the moment B's page text changed (polled every 50 ms).",
  sseMessagesReceivedByB: sseCount,
  worstMs: worst,
  runs,
  result: runs.every((r) => r.status === 200) && worst <= 2000 ? "Pass" : "Check",
};
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(result, null, 2));
console.log(result.result, "worst", worst, "ms");
process.exit(0);

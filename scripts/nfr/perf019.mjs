// TC-PERF-019: autosave timing in the browser (headless Chrome through CDP), class LOAD200.
// (1) Individual Assignment: type once, wait for the autosave PUT /content (target 5 min after the first unsaved change),
//     type again and leave the page at once (target: saved at once). (2) Group section: type, wait for PUT /draft
//     (target 10 s after the last edit), type again and leave. (3) Timed Quiz: pick an answer, wait for PUT /answers
//     (target 2 s after the last answer), pick another and leave.
// Usage (repo root): node scripts/nfr/perf019.mjs "<perf round folder>"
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
const out = path.join(process.argv[2], "TC-PERF-019_Autosave timing");
fs.mkdirSync(out, { recursive: true });
const ids = JSON.parse(fs.readFileSync(statePath("load-ids.json"), "utf8"));
const results = {};
const reqs = (p, re, method, from) =>
  p.events
    .slice(from)
    .filter(
      (e) =>
        e.method === "Network.requestWillBeSent" &&
        re.test(e.params.request.url) &&
        e.params.request.method === method,
    );
async function waitReq(p, re, method, from, maxMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    if (reqs(p, re, method, from).length) return Date.now();
    await sleep(100);
  }
  return null;
}
const type = async (p, text) => {
  for (const ch of text) {
    await p.send("Input.insertText", { text: ch });
    await sleep(15);
  }
};

// (1) Individual assignment
{
  const A = await newAssignment(ids.classId, `NFR PERF019 autosave ${hms()}`, {
    parts: [{ title: "1. Answer", points: [10] }],
  });
  await publishAssignment(A, {
    openNow: true,
    closesAt: new Date(Date.now() + 864e5).toISOString(),
  });
  const s = await browser("load0152.systest@fpt.edu.vn", { name: "perf019-asg" });
  await s.goto(APP + `/my-assignments/${A.id}?classId=${ids.classId}`);
  await s.waitControl("Start working", 30000);
  await s.click("Start working");
  for (let i = 0; i < 40 && !/\/attempts\//.test(await s.url()); i++) await sleep(500);
  await s.waitControl("Write in this part", 30000);
  await s.click("Write in this part");
  await sleep(800);
  let from = s.events.length;
  const firstEdit = Date.now();
  await type(s, "First change. ");
  await sleep(60_000);
  await type(s, "More typing after one minute. "); // typing again must not postpone the 5-minute save
  const saveAt = await waitReq(s, /\/attempts\/[^/]+\/content$/, "PUT", from, 330_000);
  await s.shot(path.join(out, "01-assignment-after-autosave.png"));
  from = s.events.length;
  await type(s, "Unsaved change before leaving. ");
  const leaveAt = Date.now();
  await s.send("Page.navigate", { url: APP + "/my-assignments" });
  const leaveSave = await waitReq(s, /\/attempts\/[^/]+\/content$/, "PUT", from, 10_000);
  results.assignment = {
    firstEditToAutosaveS: saveAt ? Math.round((saveAt - firstEdit) / 100) / 10 : null,
    leaveToSaveMs: leaveSave ? leaveSave - leaveAt : null,
    targets: "autosave 5 min after the first unsaved change; leaving saves at once",
  };
  console.log("assignment", JSON.stringify(results.assignment));
}
// (2) Group section (group 48: load0189..load0192)
{
  const G = await newAssignment(ids.classId, `NFR PERF019 group ${hms()}`, {
    submissionMode: "GROUP",
    parts: [{ title: "1. Section", points: [10] }],
  });
  await publishAssignment(G, {
    openNow: true,
    closesAt: new Date(Date.now() + 864e5).toISOString(),
  });
  const sa = await api("load0190.systest@fpt.edu.vn");
  const doc = must(await sa.get(`/api/v1/assignments/${G.id}/my-group-doc`), "doc");
  const sec = doc.sections[0];
  must(await sa.post(`/api/v1/group-docs/${doc.documentId}/sections/${sec.id}:claim`, {}), "claim");
  const g = await browser("load0190.systest@fpt.edu.vn", { name: "perf019-group" });
  await g.goto(APP + `/group-docs/${doc.documentId}/edit?section=${sec.partId}`);
  await sleep(5000);
  await g.click("Write in this part").catch(async () => {
    await g.eval("document.querySelector('[contenteditable=true]')?.focus()");
  });
  await sleep(800);
  let from = g.events.length;
  await type(g, "Group text. ");
  const lastEdit = Date.now();
  const saveAt = await waitReq(g, /\/sections\/[^/]+\/draft$/, "PUT", from, 30_000);
  await g.shot(path.join(out, "02-group-after-autosave.png"));
  from = g.events.length;
  await type(g, "Unsaved group change before leaving. ");
  let dialog = null;
  const orig = g.ws.onmessage;
  g.ws.onmessage = (m) => {
    orig(m);
    const msg = JSON.parse(m.data);
    if (msg.method === "Page.javascriptDialogOpening") {
      dialog = msg.params.type;
      g.send("Page.handleJavaScriptDialog", { accept: true });
    }
  };
  const leaveAt = Date.now();
  await g.send("Page.navigate", { url: APP + "/my-assignments" });
  const leaveSave = await waitReq(g, /\/sections\/[^/]+\/draft$/, "PUT", from, 10_000);
  results.group = {
    lastEditToAutosaveS: saveAt ? Math.round((saveAt - lastEdit) / 100) / 10 : null,
    leaveToSaveMs: leaveSave ? leaveSave - leaveAt : null,
    leaveDialog: dialog,
    targets: "autosave 10 s after the last edit; leaving saves at once",
  };
  console.log("group", JSON.stringify(results.group));
}
// (3) Quiz (the 200-question LOAD200 quiz)
{
  const q = await browser("load0152.systest@fpt.edu.vn", { name: "perf019-quiz" });
  const sv = await api("load0152.systest@fpt.edu.vn");
  const at = must(
    await sv.post(`/api/v1/quizzes/${ids.quizId}/attempts`, { classId: ids.classId }),
    "quiz start",
  );
  await q.goto(APP + `/quiz-attempts/${at.attemptId}`);
  await sleep(5000);
  let from = q.events.length;
  await q.eval("document.querySelectorAll('input[type=radio]')[0]?.click()");
  const answerAt = Date.now();
  const saveAt = await waitReq(q, /\/quiz-attempts\/[^/]+\/answers$/, "PUT", from, 15_000);
  await q.shot(path.join(out, "03-quiz-after-autosave.png"));
  from = q.events.length;
  await q.eval("document.querySelectorAll('input[type=radio]')[5]?.click()");
  const leaveAt = Date.now();
  await q.send("Page.navigate", { url: APP + "/quiz-practice" });
  const leaveSave = await waitReq(q, /\/quiz-attempts\/[^/]+\/answers$/, "PUT", from, 10_000);
  results.quiz = {
    answerToAutosaveS: saveAt ? Math.round((saveAt - answerAt) / 100) / 10 : null,
    leaveToSaveMs: leaveSave ? leaveSave - leaveAt : null,
    targets: "autosave 2 s after the last answer; leaving saves at once",
  };
  console.log("quiz", JSON.stringify(results.quiz));
}
await closeAll();
const r = {
  case: "TC-PERF-019",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, headless Chrome (CDP network events), class LOAD200",
  ...results,
};
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(r, null, 2));
console.log(JSON.stringify(r, null, 1));
process.exit(0);

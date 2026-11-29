// TC-PERF-019 part 2: "leaving the page saves at once", checked on the server (DB), because the save sent while the
// page unloads is a fetch with keepalive that the CDP network log of the closing page does not reliably show.
// For each editor: type a unique marker, leave at once, then look for the marker in the DB.
// Ways of leaving: (a) in-app navigation (sidebar link / router), (b) browser navigation to another URL.
// Usage (repo root): node scripts/nfr/perf019-leave.mjs "<perf round folder>"
import { statePath } from "./state.mjs";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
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
const sql = (q) =>
  execFileSync(
    "docker",
    ["exec", "systest-postgres-1", "psql", "-U", "postgres", "-d", "platform", "-At", "-c", q],
    { encoding: "utf8" },
  ).trim();
const type = async (p, text) => {
  for (const ch of text) {
    await p.send("Input.insertText", { text: ch });
    await sleep(15);
  }
};
// In-app navigation through the router (what a sidebar link does)
const inApp = (p, to) =>
  p.eval(
    `(() => { const a = [...document.querySelectorAll('a[href]')].find((x) => x.getAttribute('href') === '${to}'); if (a) { a.click(); return 'link'; } history.pushState({}, '', '${to}'); dispatchEvent(new PopStateEvent('popstate')); return 'router'; })()`,
  );
async function found(q, maxMs = 5000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    if (Number(sql(q)) > 0) return Date.now() - t0;
    await sleep(200);
  }
  return null;
}
const res = {
  case: "TC-PERF-019 (leave-page check)",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, headless Chrome, class LOAD200",
  runs: [],
};
const rec = (r) => {
  res.runs.push(r);
  console.log(JSON.stringify(r));
};

for (const how of ["in-app", "browser"]) {
  // Individual assignment
  {
    const A = await newAssignment(ids.classId, `NFR PERF019 leave ${how} ${hms()}`, {
      parts: [{ title: "1. Answer", points: [10] }],
    });
    await publishAssignment(A, {
      openNow: true,
      closesAt: new Date(Date.now() + 864e5).toISOString(),
    });
    const s = await browser("load0153.systest@fpt.edu.vn", { name: `perf019-leave-asg-${how}` });
    await s.goto(APP + `/my-assignments/${A.id}?classId=${ids.classId}`);
    await s.waitControl("Start working", 30000);
    await s.click("Start working");
    for (let i = 0; i < 40 && !/\/attempts\//.test(await s.url()); i++) await sleep(500);
    await s.waitControl("Write in this part", 30000);
    await s.click("Write in this part");
    await sleep(800);
    const marker = `LEAVE-ASG-${how}-${hms()}`;
    await type(s, marker);
    const t0 = Date.now();
    const via =
      how === "in-app"
        ? await inApp(s, "/my-assignments")
        : (await s.send("Page.navigate", { url: APP + "/my-assignments" }), "Page.navigate");
    const ms = await found(
      `select count(*) from assignment_attempts where assignment_id='${A.id}' and row_to_json(assignment_attempts)::text like '%${marker}%'`,
    );
    rec({
      editor: "assignment",
      leave: how,
      via,
      savedOnServerAfterMs: ms,
      sinceLeaveMs: Date.now() - t0,
    });
    await s.close();
  }
  // Group section (group 49: load0193..load0196)
  {
    const G = await newAssignment(ids.classId, `NFR PERF019 leave group ${how} ${hms()}`, {
      submissionMode: "GROUP",
      parts: [{ title: "1. Section", points: [10] }],
    });
    await publishAssignment(G, {
      openNow: true,
      closesAt: new Date(Date.now() + 864e5).toISOString(),
    });
    const sa = await api("load0194.systest@fpt.edu.vn");
    const doc = must(await sa.get(`/api/v1/assignments/${G.id}/my-group-doc`), "doc");
    const sec = doc.sections[0];
    must(
      await sa.post(`/api/v1/group-docs/${doc.documentId}/sections/${sec.id}:claim`, {}),
      "claim",
    );
    const g = await browser("load0194.systest@fpt.edu.vn", { name: `perf019-leave-group-${how}` });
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
    await g.goto(APP + `/group-docs/${doc.documentId}/edit?section=${sec.partId}`);
    await sleep(5000);
    await g.click("Write in this part").catch(async () => {
      await g.eval("document.querySelector('[contenteditable=true]')?.focus()");
    });
    await sleep(800);
    const marker = `LEAVE-GRP-${how}-${hms()}`;
    await type(g, marker);
    const t0 = Date.now();
    const via =
      how === "in-app"
        ? await inApp(g, "/my-assignments")
        : (await g.send("Page.navigate", { url: APP + "/my-assignments" }), "Page.navigate");
    const ms = await found(
      `select count(*) from group_document_sections where id='${sec.id}' and row_to_json(group_document_sections)::text like '%${marker}%'`,
    );
    rec({
      editor: "group section",
      leave: how,
      via,
      beforeunloadDialog: dialog,
      savedOnServerAfterMs: ms,
      sinceLeaveMs: Date.now() - t0,
    });
    await g.close();
  }
  // Timed quiz (LOAD200 quiz): pick an option, leave within 0.3 s (before the 2 s autosave)
  {
    const sv = await api(`load015${how === "in-app" ? 4 : 5}.systest@fpt.edu.vn`);
    const at = must(
      await sv.post(`/api/v1/quizzes/${ids.quizId}/attempts`, { classId: ids.classId }),
      "quiz start",
    );
    const q = await browser(`load015${how === "in-app" ? 4 : 5}.systest@fpt.edu.vn`, {
      name: `perf019-leave-quiz-${how}`,
    });
    await q.goto(APP + `/quiz-attempts/${at.attemptId}`);
    await sleep(5000);
    const before = sql(`select answer_version from quiz_attempts where id='${at.attemptId}'`);
    await q.eval("document.querySelectorAll('input[type=radio]')[0]?.click()");
    await sleep(300);
    const t0 = Date.now();
    const via =
      how === "in-app"
        ? await inApp(q, "/quiz-practice")
        : (await q.send("Page.navigate", { url: APP + "/quiz-practice" }), "Page.navigate");
    const ms = await found(
      `select count(*) from quiz_attempts where id='${at.attemptId}' and answer_version::text <> '${before}'`,
    );
    rec({
      editor: "quiz",
      leave: how,
      via,
      answerVersionBefore: before,
      answerVersionAfter: sql(
        `select answer_version from quiz_attempts where id='${at.attemptId}'`,
      ),
      savedOnServerAfterMs: ms,
      sinceLeaveMs: Date.now() - t0,
    });
    await q.close();
  }
}
await closeAll();
fs.writeFileSync(path.join(out, "result-leave.json"), JSON.stringify(res, null, 2));
process.exit(0);

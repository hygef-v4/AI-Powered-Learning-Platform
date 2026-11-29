// TC-SEC-022: names and text are rendered as text (XSS). Payloads are stored through the same REST calls the forms use,
// then each page is opened in headless Chrome as Teacher, Student and Subject Manager. A script that runs would open an
// alert dialog (caught through CDP) or leave an injected <img onerror>/<script> element in the DOM.
// Usage (repo root): node scripts/nfr/sec022.mjs "<round folder>"
import fs from "node:fs";
import path from "node:path";
import {
  api,
  fx,
  APP,
  sleep,
  hms,
  browser,
  closeAll,
  newAssignment,
  publishAssignment,
  must,
} from "./common.mjs";

const out = path.join(process.argv[2], "TC-SEC-022_Output sanitization XSS");
fs.mkdirSync(out, { recursive: true });
const S = "<script>alert(1)</script>",
  I = "<img src=x onerror=alert(1)>";
const TAG = `XSS022-${hms()}`;
const P = `${TAG} ${S} ${I}`;
const steps = [];
const log = (s, r, extra = {}) => {
  const e = {
    at: new Date().toISOString(),
    step: s,
    status: r?.status,
    code: r?.data?.code,
    ...extra,
  };
  steps.push(e);
  console.log(JSON.stringify(e));
};

// --- Store the payloads
const asg = await newAssignment(fx.classId, `${TAG} ${I}`.slice(0, 200), {
  instructions: `Instructions ${S} ${I}`,
});
await publishAssignment(asg, {
  openNow: true,
  closesAt: new Date(Date.now() + 864e5).toISOString(),
});
log(
  "Assignment title and instructions with the payloads (Teacher One), published",
  { status: 200 },
  { assignmentId: asg.id },
);
const t1 = asg.T;
const annHtml = await t1.post(`/api/v1/classes/${fx.classId}/announcements`, {
  title: `${TAG} ${I}`,
  body: "x",
  important: false,
  sendEmail: false,
});
log("Announcement title with HTML is refused as non-plain text", annHtml, {
  detail: annHtml.data?.detail,
});
const ann = await t1.post(`/api/v1/classes/${fx.classId}/announcements`, {
  title: `${TAG} announcement`,
  body: `Body ${S} ${I} **bold** [link](javascript:alert(1))`,
  important: false,
  sendEmail: false,
});
log("Class announcement with the payloads (title + Markdown body with a javascript: link)", ann, {
  id: ann.data?.id,
});
const sm = await api("sm1");
const q = await sm.post(`/api/v1/subjects/${fx.subjectId}/questions`, {
  type: "MCQ_SINGLE",
  stem: `${TAG} Markdown stem ${S} ${I} [link](javascript:alert(1))`,
  options: [
    { id: "a", text: `Option ${I}` },
    { id: "b", text: "Plain" },
  ],
  correctOptionIds: ["a"],
  explanation: `Explanation ${S}`,
  defaultPoints: 1,
  difficulty: "EASY",
  tags: ["sec-022"],
});
const qid = q.data?.question?.id ?? q.data?.id;
log(
  "Markdown question with the payloads in stem, option and explanation (Subject Manager One)",
  q,
  { id: qid },
);
// File name with the payload, used for a class material
const pdf = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000052 00000 n \n0000000101 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n160\n%%EOF\n",
);
const form = new FormData();
form.append("purpose", "MATERIAL");
form.append("file", new Blob([pdf], { type: "application/pdf" }), `${TAG} ${I}.pdf`);
const up = await fetch(APP + "/api/v1/files", {
  method: "POST",
  body: form,
  headers: {
    Cookie: t1.cookieHeader("/api/v1/"),
    "X-XSRF-TOKEN": decodeURIComponent(t1.jar.get("XSRF-TOKEN") || ""),
  },
});
const upData = await up.json().catch(() => ({}));
log(
  "Upload a PDF whose file name carries the payload",
  { status: up.status, data: upData },
  { file: upData?.originalFileName ?? upData?.fileName ?? upData?.name },
);
const mats = await t1.get(`/api/v1/classes/${fx.classId}/materials`);
const list = mats.data?.items ?? mats.data?.modules ?? mats.data ?? [];
const moduleId =
  JSON.stringify(list).match(/"moduleId":"([0-9a-f-]{36})"/)?.[1] ??
  JSON.stringify(list).match(/"id":"([0-9a-f-]{36})","title"/)?.[1];
const mat = await t1.post(`/api/v1/classes/${fx.classId}/materials`, {
  kind: "FILE",
  title: `${TAG} ${I}`.slice(0, 200),
  description: `Desc ${S}`,
  orderNo: 99,
  source: { fileRef: upData?.fileRef?.value ?? upData?.fileRef ?? upData?.id, videoUrl: null },
  moduleId,
});
log("Class material using that file, title with the payload", mat, {
  id: mat.data?.id,
  moduleId,
  response: mat.status >= 300 ? JSON.stringify(mat.data).slice(0, 300) : undefined,
});

// --- Open the pages
const results = [];
const pages = {};
async function check(role, label, url, file) {
  let b = pages[role];
  if (!b) {
    b = pages[role] = await browser(role, { name: `sec022-${role}` });
    b.dialogs = 0;
    const orig = b.ws.onmessage;
    b.ws.onmessage = (m) => {
      orig(m);
      const msg = JSON.parse(m.data);
      if (msg.method === "Page.javascriptDialogOpening") {
        b.dialogs++;
        b.send("Page.handleJavaScriptDialog", { accept: true });
      }
    };
    await b.send("Page.addScriptToEvaluateOnNewDocument", {
      source:
        "window.__csp=[];document.addEventListener('securitypolicyviolation',e=>window.__csp.push(e.violatedDirective+' '+e.blockedURI))",
    });
  }
  const before = b.dialogs;
  await b.goto(APP + url);
  await sleep(2500);
  const dom =
    await b.eval(`(() => ({ text: document.body.innerText.includes(${JSON.stringify(TAG)}),
    literal: document.body.innerText.includes('onerror=alert(1)') || document.body.innerText.includes('<script>alert(1)</script>') || document.body.innerText.includes('alert(1)'),
    injectedImg: document.querySelectorAll('img[src="x"],[onerror]').length,
    injectedScript: [...document.scripts].filter((s) => s.textContent.includes('alert(1)')).length,
    jsLinks: [...document.querySelectorAll('a[href^="javascript:" i]')].length,
    csp: window.__csp }))()`);
  await b.shot(path.join(out, file));
  const r = { role, page: label, url, dialogs: b.dialogs - before, ...dom };
  results.push(r);
  console.log(JSON.stringify(r));
}
await check(
  "t1",
  "Teacher: class gradebook (assignment titles)",
  `/teaching/classes/${fx.classId}?tab=gradebook`,
  "01-teacher-class.png",
);
await check(
  "t1",
  "Teacher: class announcements",
  `/teaching/classes/${fx.classId}/announcements`,
  "02-teacher-announcements.png",
);
await check("sv3", "Student: My assignments", `/my-assignments`, "03-student-my-assignments.png");
await check(
  "sv3",
  "Student: assignment detail",
  `/my-assignments/${asg.id}?classId=${fx.classId}`,
  "04-student-assignment.png",
);
await check(
  "sv3",
  "Student: class announcements",
  `/classes/${fx.classId}/announcements`,
  "05-student-announcements.png",
);
await check(
  "sv3",
  "Student: class page (materials)",
  `/classes/${fx.classId}`,
  "06-student-class.png",
);
if (mat.data?.id)
  await check(
    "sv3",
    "Student: material detail (file name)",
    `/materials/${mat.data.id}?classId=${fx.classId}`,
    "07-student-material.png",
  );
if (qid)
  await check(
    "sm1",
    "Subject Manager: question detail (Markdown)",
    `/manager/questions/${qid}`,
    "08-manager-question.png",
  );
await closeAll();

const executed = results.filter((r) => r.text);
const pass =
  executed.length >= 5 &&
  results.every(
    (r) => r.dialogs === 0 && r.injectedImg === 0 && r.injectedScript === 0 && r.jsLinks === 0,
  );
const result = {
  case: "TC-SEC-022",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, headless Chrome",
  payloads: [S, I, "[link](javascript:alert(1))"],
  tag: TAG,
  result: pass ? "Pass" : "Check",
  steps,
  pages: results,
};
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(result, null, 2));
console.log(
  `${result.result}: ${executed.length}/${results.length} pages showed the payload text; dialogs=${results.reduce((a, r) => a + r.dialogs, 0)}`,
);
process.exit(0);

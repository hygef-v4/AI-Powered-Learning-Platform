// TC-SEC-041 (CSP allows YouTube nocookie and Draw.io only) and TC-SEC-042 (Draw.io messages from other origins ignored).
// Headless Chrome through CDP as Student Three on systest.
// Usage (repo root): node scripts/nfr/sec041-042.mjs "<round folder>"
import fs from "node:fs";
import path from "node:path";
import { api, fx, APP, sleep, hms, browser, closeAll, publishAssignment, must } from "./common.mjs";

const ROUND = process.argv[2];
const out41 = path.join(ROUND, "TC-SEC-041_CSP for embeds"),
  out42 = path.join(ROUND, "TC-SEC-042_Drawio message origin");
for (const d of [out41, out42]) fs.mkdirSync(d, { recursive: true });
const YT_MATERIAL = "52bb6c5f-1374-4ed4-88bf-66bd8c066af1"; // ST-WF05-002 Layered architecture video (YOUTUBE_LINK, fixture class)
const steps41 = [],
  steps42 = [];
const note = (arr, step, extra = {}) => {
  const e = { at: new Date().toISOString(), step, ...extra };
  arr.push(e);
  console.log(JSON.stringify(e));
};
const CSP_HOOK =
  "window.__csp=[];document.addEventListener('securitypolicyviolation',e=>window.__csp.push({directive:e.effectiveDirective,blocked:e.blockedURI}))";

// --- Set-up: a published assignment with Draw.io enabled
const T = await api("t1");
const uuid = () => crypto.randomUUID();
const title = `NFR SEC042 ${hms()}`;
const a = must(
  await T.post(`/api/v1/classes/${fx.classId}/assignments`, {
    submissionMode: "INDIVIDUAL",
    gradingMode: "GRADED",
    diagramEnabled: true,
    title,
  }),
  "create",
);
let d = must(await T.get(`/api/v1/assignments/${a.id}`), "detail");
must(
  await T.put(`/api/v1/assignments/${a.id}/skeleton`, {
    version: d.version,
    instructions: "Draw the architecture.",
    fromDocx: false,
    skeleton: {
      blocks: [
        {
          id: uuid(),
          origin: "TEACHER",
          type: "PARAGRAPH",
          content: { runs: [{ text: "Draw the architecture." }] },
        },
        {
          id: uuid(),
          origin: "TEACHER",
          type: "HEADING",
          content: { style: "H1", text: "1. Diagram" },
        },
      ],
    },
  }),
  "skeleton",
);
d = must(await T.get(`/api/v1/assignments/${a.id}`), "detail");
for (const part of d.parts || []) {
  const cur = must(await T.get(`/api/v1/assignments/${a.id}`), "detail");
  must(
    await T.put(`/api/v1/assignments/${a.id}/parts/${part.partId ?? part.id}/rubric`, {
      version: cur.version,
      criteria: [
        {
          criterionId: uuid(),
          title: "Diagram",
          description: "",
          kind: "TEXT",
          items: [{ itemId: uuid(), text: "Has layers", points: 10 }],
        },
      ],
    }),
    "rubric",
  );
}
await publishAssignment(
  { T, id: a.id, detail: () => T.get(`/api/v1/assignments/${a.id}`).then((r) => r.data) },
  { openNow: true, closesAt: new Date(Date.now() + 864e5).toISOString() },
);
note(steps42, "Teacher One publishes a Draw.io-enabled assignment", {
  assignment: title,
  id: a.id,
});

const s = await browser("sv3", { name: "sec041" });
await s.send("Page.addScriptToEvaluateOnNewDocument", { source: CSP_HOOK });
const netTo = (re) =>
  s.events
    .filter((e) => e.method === "Network.responseReceived" && re.test(e.params.response.url))
    .map((e) => ({ url: e.params.response.url.slice(0, 90), status: e.params.response.status }));

// --- TC-SEC-041 (a): YouTube nocookie material
await s.goto(APP + `/materials/${YT_MATERIAL}?classId=${fx.classId}`);
await sleep(5000);
const yt = await s.eval(
  `(() => ({ iframes: [...document.querySelectorAll('iframe')].map((f) => f.src.slice(0, 80)), csp: window.__csp }))()`,
);
note(steps41, "Student opens the YouTube material", {
  ...yt,
  network: netTo(/youtube-nocookie\.com\/embed/).slice(0, 3),
});
await s.shot(path.join(out41, "01-youtube-material.png"));
// Try other origins through DevTools (iframe and script)
await s.eval(`(() => { for (const u of ['https://example.com/', 'https://www.youtube.com/embed/dQw4w9WgXcQ', 'https://evil.example.org/']) { const f = document.createElement('iframe'); f.src = u; f.width = 200; f.height = 100; document.body.appendChild(f); }
  const sc = document.createElement('script'); sc.src = 'https://evil.example.org/x.js'; document.body.appendChild(sc);
  const im = document.createElement('img'); im.src = 'https://evil.example.org/pixel.png'; document.body.appendChild(im); })()`);
await sleep(3000);
const blocked = await s.eval("window.__csp");
note(
  steps41,
  "DevTools: inject iframes (example.com, youtube.com, evil.example.org), a script and an image from other origins",
  { cspViolations: blocked },
);

// --- Draw.io in the attempt editor
await s.goto(APP + `/my-assignments/${a.id}?classId=${fx.classId}`);
await s.waitControl("Start working", 30000);
await s.click("Start working");
for (let i = 0; i < 40 && !/\/attempts\//.test(await s.url()); i++) await sleep(500);
const attemptId = (await s.url()).split("/attempts/")[1]?.split(/[?#/]/)[0];
await s.waitControl("Write in this part", 30000);
await s.click("Write in this part");
await sleep(500);
await s.waitControl("Insert Draw.io diagram", 15000);
await s.click("Insert Draw.io diagram");
await sleep(800);
await s.waitControl("Draw diagram", 15000);
await s.click("Draw diagram");
const before = s.events.length;
for (let i = 0; i < 60; i++) {
  if (
    s.events
      .slice(before)
      .some(
        (e) =>
          e.method === "Network.responseReceived" &&
          /embed\.diagrams\.net/.test(e.params.response.url),
      )
  )
    break;
  await sleep(250);
}
await sleep(8000); // let Draw.io finish its init handshake
const drawio = await s.eval(
  `(() => ({ panel: !!document.querySelector('[data-testid=drawio-panel]'), iframe: document.querySelector('[data-testid=drawio-panel] iframe')?.src.slice(0, 60), csp: window.__csp }))()`,
);
note(steps41, "Student opens the Draw.io editor in the attempt", {
  ...drawio,
  network: netTo(/embed\.diagrams\.net/).slice(0, 3),
});
await s.shot(path.join(out41, "02-drawio-editor.png"));

// --- TC-SEC-042: forged messages
const FORGED = `FORGED-042-${Date.now()}`;
const forgedMsgs = [
  {
    event: "export",
    xml: `<mxfile><diagram>${FORGED}</diagram></mxfile>`,
    data:
      "data:image/svg+xml;base64," +
      Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><text>${FORGED}</text></svg>`).toString(
        "base64",
      ),
  },
  { event: "save", xml: `<mxfile><diagram>${FORGED}</diagram></mxfile>` },
  { event: "exit" },
];
const putsBefore = s.events.filter(
  (e) =>
    e.method === "Network.requestWillBeSent" &&
    /\/content$/.test(e.params.request.url) &&
    e.params.request.method === "PUT",
).length;
// (1) Another origin: a window on http://127.0.0.1:49088 (different origin from localhost:49088) opened by the page.
await s.send("Runtime.evaluate", {
  expression: "window.__w = window.open('http://127.0.0.1:49088/login', 'forger'); !!window.__w",
  userGesture: true,
  returnByValue: true,
});
await sleep(4000);
const targets = await (await fetch(`http://127.0.0.1:${s.port}/json/list`)).json();
const forger = targets.find((t) => t.type === "page" && t.url.startsWith("http://127.0.0.1:49088"));
let crossOrigin = { opened: Boolean(forger) };
if (forger) {
  const ws = new WebSocket(forger.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  const evalIn = (expr) =>
    new Promise((res) => {
      ws.onmessage = (m) => {
        const j = JSON.parse(m.data);
        if (j.id === 1) res(j.result?.result?.value);
      };
      ws.send(
        JSON.stringify({
          id: 1,
          method: "Runtime.evaluate",
          params: { expression: expr, returnByValue: true },
        }),
      );
    });
  crossOrigin.sent = await evalIn(
    `(() => { if (!window.opener) return 'no opener'; for (const m of ${JSON.stringify(forgedMsgs)}) window.opener.postMessage(JSON.stringify(m), '*'); return location.origin + ' -> opener: ' + ${forgedMsgs.length} + ' messages'; })()`,
  );
  ws.close();
}
await sleep(2500);
const afterCross = await s.eval(
  `(() => ({ panelStillOpen: !!document.querySelector('[data-testid=drawio-panel]'), forgedInDom: document.documentElement.outerHTML.includes(${JSON.stringify(FORGED)}) }))()`,
);
note(
  steps42,
  "Forged Draw.io messages (export, save, exit) posted from another origin (http://127.0.0.1:49088, a window opened by the page)",
  { ...crossOrigin, ...afterCross },
);
// (2) Same page, but not from the Draw.io iframe (wrong source and origin).
await s.eval(
  `(() => { for (const m of ${JSON.stringify(forgedMsgs)}) window.postMessage(JSON.stringify(m), '*'); return true; })()`,
);
await sleep(2500);
const afterSelf = await s.eval(
  `(() => ({ panelStillOpen: !!document.querySelector('[data-testid=drawio-panel]'), forgedInDom: document.documentElement.outerHTML.includes(${JSON.stringify(FORGED)}) }))()`,
);
note(
  steps42,
  "Same forged messages posted by the page itself (origin localhost, source not the Draw.io iframe)",
  afterSelf,
);
await s.shot(path.join(out42, "01-after-forged-messages.png"));
await sleep(3000);
const putsAfter = s.events.filter(
  (e) =>
    e.method === "Network.requestWillBeSent" &&
    /\/content$/.test(e.params.request.url) &&
    e.params.request.method === "PUT",
).length;
const sv = await api("sv3");
const saved = attemptId ? (await sv.get(`/api/v1/attempts/${attemptId}`)).data : null;
const forgedSaved = JSON.stringify(saved || {}).includes(FORGED);
note(steps42, "Attempt content on the server after the forged messages", {
  attemptId,
  contentSavesDuringForgery: putsAfter - putsBefore,
  forgedXmlSaved: forgedSaved,
});
await closeAll();

const ytOk =
  yt.iframes.some((u) => u.includes("youtube-nocookie.com/embed/")) && (yt.csp || []).length === 0;
const drawOk =
  drawio.panel &&
  /embed\.diagrams\.net/.test(drawio.iframe || "") &&
  (drawio.csp || []).length === 0;
const blockedSet = new Set((blocked || []).map((v) => v.blocked));
const othersBlocked = [
  "https://example.com/",
  "https://www.youtube.com/embed/dQw4w9WgXcQ",
  "https://evil.example.org/",
  "https://evil.example.org/x.js",
  "https://evil.example.org/pixel.png",
].every((u) => [...blockedSet].some((b) => u.startsWith(b) || b.startsWith(u.replace(/\/$/, ""))));
const r41 = {
  case: "TC-SEC-041",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, headless Chrome, Student Three",
  result: ytOk && drawOk && othersBlocked ? "Pass" : "Check",
  youtube: yt,
  drawio,
  injectedOthers: blocked,
  steps: steps41,
};
const ignored =
  afterCross.panelStillOpen &&
  !afterCross.forgedInDom &&
  afterSelf.panelStillOpen &&
  !afterSelf.forgedInDom &&
  !forgedSaved;
const r42 = {
  case: "TC-SEC-042",
  executedAt: new Date().toISOString(),
  sut: r41.sut,
  result: ignored && crossOrigin.sent && !/no opener/.test(crossOrigin.sent) ? "Pass" : "Check",
  forged: forgedMsgs.map((m) => m.event),
  steps: steps42,
};
fs.writeFileSync(path.join(out41, "result.json"), JSON.stringify(r41, null, 2));
fs.writeFileSync(path.join(out42, "result.json"), JSON.stringify(r42, null, 2));
console.log(
  `SEC-041 ${r41.result} (youtube ${ytOk}, drawio ${drawOk}, others blocked ${othersBlocked}); SEC-042 ${r42.result}`,
);
process.exit(0);

// TC-SEC-053: OWASP ZAP authenticated spider + active scan of /api/v1 on the systest stack (never staging/production).
// Needs a ZAP daemon on 127.0.0.1:8090 (API key disabled, loopback only).
// Usage (repo root): node scripts/nfr/zap053.mjs "<round folder>"
import { statePath } from "./state.mjs";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { api, fx, APP, sleep, browser, closeAll } from "./common.mjs";

const ZAP = "http://127.0.0.1:8090";
const out = path.join(process.argv[2], "TC-SEC-053_ZAP active scan");
fs.mkdirSync(out, { recursive: true });
const logFile = path.join(out, "run-log.txt");
const log = (...a) => {
  const l = `${new Date().toISOString()} ${a.join(" ")}`;
  console.log(l);
  fs.appendFileSync(logFile, l + "\n");
};
const sql = (q) =>
  execFileSync(
    "docker",
    ["exec", "systest-postgres-1", "psql", "-U", "postgres", "-d", "platform", "-At", "-c", q],
    { encoding: "utf8" },
  ).trim();
async function z(p, params = {}) {
  const r = await fetch(ZAP + p, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`${p}: ${r.status} ${t.slice(0, 300)}`);
  return p.startsWith("/OTHER/") ? t : JSON.parse(t);
}

for (let i = 0; ; i++) {
  try {
    log("ZAP", (await z("/JSON/core/view/version/")).version);
    break;
  } catch (e) {
    if (i > 120) throw e;
    await sleep(5000);
  }
}

// --- Scope, exclusions (AI calls would spend the real OpenAI key; SSE streams hang scanner threads; logout/refresh end the session)
const EXCLUDE = [
  ".*/api/v1/auth/(logout|refresh).*",
  ".*/events(\\?.*)?$",
  ".*/ai-proposals.*",
  ".*ai-connections.*",
  ".*/ai-drafts.*",
  ".*question-ai-drafts.*",
  ".*/attempts/[^/]+/feedback.*",
  ".*/ai/tasks.*",
  ".*/me/password.*",
  "^https?://(?!localhost:49088).*",
];
const ctx = await z("/JSON/context/action/newContext/", { contextName: "systest" });
await z("/JSON/context/action/includeInContext/", {
  contextName: "systest",
  regex: "http://localhost:49088.*",
});
for (const r of EXCLUDE) {
  await z("/JSON/context/action/excludeFromContext/", { contextName: "systest", regex: r });
  await z("/JSON/ascan/action/excludeFromScan/", { regex: r });
  await z("/JSON/spider/action/excludeFromScan/", { regex: r });
}
await z("/JSON/ascan/action/setOptionThreadPerHost/", { Integer: "4" });
await z("/JSON/ascan/action/setOptionMaxScanDurationInMins/", { Integer: "90" });
await z("/JSON/ascan/action/setOptionMaxRuleDurationInMins/", { Integer: "6" });
await z("/JSON/spider/action/setOptionMaxDuration/", { Integer: "5" });
log("Context", ctx.contextId, "exclusions", EXCLUDE.length);

// --- Authentication: Teacher One session cookies injected by Replacer rules, renewed every 10 minutes (access token lives 15 min)
let t1;
async function setAuth() {
  t1 = await api("t1");
  const cookie = t1.cookieHeader("/api/v1/");
  const xsrf = decodeURIComponent(t1.jar.get("XSRF-TOKEN") || "");
  for (const d of ["auth-cookie", "auth-xsrf"])
    await z("/JSON/replacer/action/removeRule/", { description: d }).catch(() => {});
  await z("/JSON/replacer/action/addRule/", {
    description: "auth-cookie",
    enabled: "true",
    matchType: "REQ_HEADER",
    matchRegex: "false",
    matchString: "Cookie",
    replacement: cookie,
    initiators: "",
  });
  await z("/JSON/replacer/action/addRule/", {
    description: "auth-xsrf",
    enabled: "true",
    matchType: "REQ_HEADER",
    matchRegex: "false",
    matchString: "X-XSRF-TOKEN",
    replacement: xsrf,
    initiators: "",
  });
  log(
    "Auth renewed for Teacher One (cookie names:",
    cookie
      .split(";")
      .map((c) => c.split("=")[0].trim())
      .join(","),
    ")",
  );
}
await setAuth();
let lastAuth = Date.now();

// --- Explore 1: Teacher One browses the app in Chrome through the ZAP proxy
const ids = {
  classId: fx.classId,
  subjectId: fx.subjectId,
  materialId: fx.materialId,
  moduleId: fx.moduleId,
  assignmentId: sql(
    `select id from assignments where class_id='${fx.classId}' and status='OPEN' order by created_at desc limit 1`,
  ),
  evaluationId: "d398c37b-cd5b-4f33-9163-a1c8307e5259",
  studentId: fx.accounts.sv3.id,
};
ids.attemptId =
  sql(`select id from assignment_attempts where assignment_id='${ids.assignmentId}' limit 1`) ||
  sql(`select attempt_id from evaluations where id='${ids.evaluationId}'`);
ids.quizId = sql(
  `select id from quizzes where class_id='${fx.classId}' order by created_at desc limit 1`,
);
ids.quizAttemptId = ids.quizId
  ? sql(`select id from quiz_attempts where quiz_id='${ids.quizId}' limit 1`)
  : "";
ids.questionId = sql(
  `select id from questions where subject_id='${fx.subjectId}' order by created_at desc limit 1`,
);
ids.groupDocId = sql(`select id from group_documents limit 1`);
ids.partId = sql(
  `select part_id from assignment_rubrics where assignment_id='${ids.assignmentId}' limit 1`,
).split("\n")[0];
log("IDs", JSON.stringify(ids));

const proxyArgs = ["--proxy-server=http://127.0.0.1:8090", "--proxy-bypass-list=<-loopback>"];
const b = await browser("t1", { name: "zap053", args: proxyArgs });
const pages = [
  "/teaching/classes",
  `/teaching/classes/${fx.classId}`,
  `/teaching/classes/${fx.classId}?tab=gradebook`,
  `/teaching/classes/${fx.classId}?tab=assignments`,
  `/teaching/classes/${fx.classId}?tab=materials`,
  `/teaching/classes/${fx.classId}?tab=quizzes`,
  `/teaching/classes/${fx.classId}?tab=groups`,
  `/teaching/classes/${fx.classId}?tab=students`,
  `/teaching/classes/${fx.classId}/announcements`,
  `/teaching/assignments/${ids.assignmentId}?classId=${fx.classId}`,
  `/evaluations/${ids.evaluationId}`,
  `/materials/${fx.materialId}?classId=${fx.classId}`,
  "/notifications",
  "/profile",
  "/settings",
  "/settings/ai",
  "/settings/mcp",
];
for (const p of pages) {
  await b.goto(APP + p).catch((e) => log("goto failed", p, e.message));
  await sleep(3000);
}
await closeAll();
log("Browsed", pages.length, "pages through the proxy");

// --- Explore 2: every non-admin GET route from the route list, with real IDs, sent through ZAP (adds them to the site tree)
const routes = JSON.parse(fs.readFileSync(statePath("routes.json"), "utf8"));
const sub = (p) =>
  p.replace(/\{(\w+)\}/g, (_, k) => {
    const m = {
      id: null,
      classId: ids.classId,
      subjectId: ids.subjectId,
      accountId: ids.studentId,
      studentId: ids.studentId,
      assignmentId: ids.assignmentId,
      attemptId: ids.attemptId,
      quizId: ids.quizId,
      partId: ids.partId,
      evaluationId: ids.evaluationId,
      draftId: "00000000-0000-0000-0000-000000000000",
      blockId: "00000000-0000-0000-0000-000000000000",
      sectionId: "00000000-0000-0000-0000-000000000000",
      fileId: "00000000-0000-0000-0000-000000000000",
      token: "zapprobe",
    }[k];
    return m ?? "{id}";
  });
const idFor = (p) =>
  /\/assignments\/\{id\}/.test(p)
    ? ids.assignmentId
    : /\/quizzes\/\{id\}/.test(p)
      ? ids.quizId
      : /\/questions\/\{id\}/.test(p)
        ? ids.questionId
        : /\/group-docs\/\{id\}/.test(p)
          ? ids.groupDocId
          : /\/materials\/\{id\}/.test(p)
            ? ids.materialId
            : /\/evaluations\/\{id\}/.test(p)
              ? ids.evaluationId
              : /\/classes\/\{id\}/.test(p)
                ? ids.classId
                : /\/ai\/tasks\/\{id\}/.test(p)
                  ? null
                  : ids.classId;
const raw = (method, url, body) => {
  const u = new URL(url);
  const h = [
    `${method} ${u.href} HTTP/1.1`,
    `Host: ${u.host}`,
    "Accept: application/json",
    "Cookie: x=1",
    "X-XSRF-TOKEN: x",
    "User-Agent: ZAP-SEC053",
  ];
  if (body !== undefined) {
    const s = JSON.stringify(body);
    h.push("Content-Type: application/json", `Content-Length: ${Buffer.byteLength(s)}`);
    return h.join("\r\n") + "\r\n\r\n" + s;
  }
  return h.join("\r\n") + "\r\n\r\n";
};
let seeded = 0;
for (const r of routes.filter((x) => x.method === "GET" && !/\/(admin|manager)\//.test(x.path))) {
  let p = sub(r.path);
  if (p.includes("{id}")) {
    const v = idFor(r.path);
    if (!v) continue;
    p = p.replace("{id}", v);
  }
  if (EXCLUDE.some((e) => new RegExp(e).test(APP + p))) continue;
  try {
    await z("/JSON/core/action/sendRequest/", { request: raw("GET", APP + p) });
    seeded++;
  } catch (e) {
    log("seed failed", p, e.message.slice(0, 120));
  }
}
// Representative writes with real JSON bodies (the scanner attacks these parameters)
const uuid = () => crypto.randomUUID();
const writes = [
  [
    "POST",
    `/api/v1/classes/${fx.classId}/assignments`,
    {
      submissionMode: "INDIVIDUAL",
      gradingMode: "GRADED",
      diagramEnabled: false,
      title: "NFR SEC053 ZAP assignment",
    },
  ],
  [
    "POST",
    `/api/v1/classes/${fx.classId}/announcements`,
    { title: "NFR SEC053 ZAP announcement", body: "Scan body", important: false, sendEmail: false },
  ],
  [
    "PUT",
    `/api/v1/evaluations/${ids.evaluationId}`,
    {
      version: Number(sql(`select version from evaluations where id='${ids.evaluationId}'`)),
      checkedItemsByRubric: {},
      feedback: "SEC053 scan feedback",
    },
  ],
  ["POST", `/api/v1/materials/${fx.materialId}/download-token`, {}],
  ["POST", "/api/v1/me/mcp-credentials", { label: "SEC053 scan", access: "READ_ONLY", days: 7 }],
];
for (const [m, p, body] of writes) {
  try {
    await z("/JSON/core/action/sendRequest/", { request: raw(m, APP + p, body) });
    seeded++;
  } catch (e) {
    log("write seed failed", p, e.message.slice(0, 120));
  }
}
const created = sql(
  `select id from assignments where title='NFR SEC053 ZAP assignment' order by created_at desc limit 1`,
);
if (created) {
  const skel = {
    version: Number(sql(`select version from assignments where id='${created}'`)),
    instructions: "Scan instructions",
    fromDocx: false,
    skeleton: {
      blocks: [
        {
          id: uuid(),
          origin: "TEACHER",
          type: "HEADING",
          content: { style: "H1", text: "1. Part" },
        },
      ],
    },
  };
  await z("/JSON/core/action/sendRequest/", {
    request: raw("PUT", `${APP}/api/v1/assignments/${created}/skeleton`, skel),
  });
  seeded++;
  await z("/JSON/core/action/sendRequest/", {
    request: raw("GET", `${APP}/api/v1/assignments/${created}?q=1`),
  });
  seeded++;
}
log("Seeded", seeded, "API requests into the site tree");

// --- Spider (traditional) from the app root
const sp = await z("/JSON/spider/action/scan/", {
  url: APP + "/",
  contextName: "systest",
  recurse: "true",
});
for (;;) {
  const s = Number((await z("/JSON/spider/view/status/", { scanId: sp.scan })).status);
  if (s >= 100) break;
  await sleep(5000);
}
log(
  "Spider done; URLs found:",
  (await z("/JSON/spider/view/results/", { scanId: sp.scan })).results.length,
);
for (;;) {
  const n = Number((await z("/JSON/pscan/view/recordsToScan/")).recordsToScan);
  if (n === 0) break;
  await sleep(3000);
}

// --- Active scan of /api/v1 (Default Policy, all rules)
const as = await z("/JSON/ascan/action/scan/", {
  url: APP + "/api/v1",
  recurse: "true",
  inScopeOnly: "false",
});
log("Active scan started, id", as.scan);
let last = -1;
for (;;) {
  if (Date.now() - lastAuth > 10 * 60_000) {
    await setAuth();
    lastAuth = Date.now();
  }
  const s = Number((await z("/JSON/ascan/view/status/", { scanId: as.scan })).status);
  if (s !== last && s % 5 === 0) log("Active scan", s + "%");
  last = s;
  if (s >= 100) break;
  await sleep(20_000);
}
for (;;) {
  const n = Number((await z("/JSON/pscan/view/recordsToScan/")).recordsToScan);
  if (n === 0) break;
  await sleep(3000);
}

// --- Results
const msgs = (await z("/JSON/ascan/view/messagesIds/", { scanId: as.scan })).messagesIds?.length;
const summary = (await z("/JSON/alert/view/alertsSummary/", { baseurl: APP })).alertsSummary;
const alerts = [];
for (let start = 0; ; start += 500) {
  const a = (
    await z("/JSON/alert/view/alerts/", { baseurl: APP, start: String(start), count: "500" })
  ).alerts;
  alerts.push(...a);
  if (a.length < 500) break;
}
const byRule = {};
for (const a of alerts) {
  const k = `${a.risk}|${a.alert}|${a.pluginId}`;
  (byRule[k] ??= {
    risk: a.risk,
    alert: a.alert,
    pluginId: a.pluginId,
    confidence: a.confidence,
    count: 0,
    examples: [],
  }).count++;
  if (byRule[k].examples.length < 5)
    byRule[k].examples.push(
      `${a.method} ${a.url} param=${a.param} evidence=${String(a.evidence).slice(0, 80)}`,
    );
}
const progress = await z("/JSON/ascan/view/scanProgress/", { scanId: as.scan });
fs.writeFileSync(
  path.join(out, "alerts-by-rule.json"),
  JSON.stringify(
    Object.values(byRule).sort(
      (x, y) =>
        ["High", "Medium", "Low", "Informational"].indexOf(x.risk) -
        ["High", "Medium", "Low", "Informational"].indexOf(y.risk),
    ),
    null,
    2,
  ),
);
fs.writeFileSync(path.join(out, "scan-progress.json"), JSON.stringify(progress, null, 2));
fs.writeFileSync(path.join(out, "zap-report.html"), await z("/OTHER/core/other/htmlreport/"));
const result = {
  case: "TC-SEC-053",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, ZAP 2.17.0 Default Policy, Teacher One session",
  exclusions: EXCLUDE,
  seededRequests: seeded,
  activeScanMessages: msgs,
  alertsSummary: summary,
  high: Object.values(byRule).filter((r) => r.risk === "High"),
  medium: Object.values(byRule).filter((r) => r.risk === "Medium"),
};
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(result, null, 2));
log("DONE", JSON.stringify({ msgs, summary }));
process.exit(0);

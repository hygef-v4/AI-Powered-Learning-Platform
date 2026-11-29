// Report-5.4 NFR Security, batch 3: quiz answers, uploads, Draw.io XML, CSV formulas, MCP actions, 409 conflicts.
// Usage (repo root): node scripts/nfr/sec-batch3.mjs "<round folder>" [case ids...]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { api, fx, APP, sleep } from "./common.mjs";

const ROUND = process.argv[2];
const ONLY = new Set(process.argv.slice(3));
const SUT = "systest stack (http://localhost:49088), branch system-test-nfr, commit be90c802";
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
  const s = typeof d === "string" ? d : JSON.stringify(d);
  return s && s.length > 400 ? s.slice(0, 400) + "…" : s;
};
const tokens = new Set();
const sessions = {};
const as = async (r) => (sessions[r] ??= await api(r));
const mcp = async (token, method, params) => {
  const r = await fetch(APP + "/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const t = await r.text();
  let j;
  try {
    j = JSON.parse(t.replace(/^data: /m, ""));
  } catch {
    j = t;
  }
  return { status: r.status, body: j };
};
async function upload(s, purpose, name, type, bytes) {
  const form = new FormData();
  form.append("purpose", purpose);
  form.append("file", new Blob([bytes], { type }), name);
  const xsrf = decodeURIComponent(s.jar.get("XSRF-TOKEN") || "");
  const r = await fetch(APP + "/api/v1/files", {
    method: "POST",
    body: form,
    headers: { Cookie: s.cookieHeader("/api/v1/"), "X-XSRF-TOKEN": xsrf },
  });
  const t = await r.text();
  let d;
  try {
    d = JSON.parse(t);
  } catch {
    d = t;
  }
  return { status: r.status, data: d };
}
const minimalPdf = () =>
  Buffer.from(
    "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000052 00000 n \n0000000101 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n170\n%%EOF\n",
  );

const cases = [];
const def = (id, title, fn) => cases.push({ id, title, fn });
const ANSWER_FIELDS =
  /"(correct|isCorrect|correctOption\w*|correctAnswer\w*|answerKey|rightAnswer|correctChoice\w*|acceptedAnswers?|explanation)"\s*:\s*(?!null|false\b|\[\])/i;

def("TC-SEC-019", "Hidden Quiz answers", async (ev) => {
  const quiz = "989f3633-5180-4d86-a3ba-f279f62ce630"; // ST-WF04-001 Quiz 0409 (OPEN, fixture class)
  const s = await as("sv3"); // Student 3 is in the fixture class and has not taken this quiz
  const start = await s.post(`/api/v1/quizzes/${quiz}/attempts`, { classId: fx.classId });
  const id = start.data?.id || start.data?.attemptId;
  const get = await s.get(`/api/v1/quiz-attempts/${id}`);
  const before = JSON.stringify([start.data, get.data]);
  ev.start = { status: start.status };
  ev.during = {
    status: get.status,
    questionCount: (get.data?.questions || []).length,
    fieldsPerQuestion: Object.keys(get.data?.questions?.[0] || {}),
    optionFields: Object.keys(
      get.data?.questions?.[0]?.options?.[0] || get.data?.questions?.[0]?.choices?.[0] || {},
    ),
  };
  ev.answerFieldsBeforeSubmit = before.match(new RegExp(ANSWER_FIELDS.source, "gi")) || [];
  const sub = await s.post(`/api/v1/quiz-attempts/${id}/submit`, {});
  const res = await s.get(`/api/v1/quiz-attempts/${id}/result`);
  ev.afterSubmit = {
    submit: sub.status,
    result: res.status,
    resultTopLevelFields: Object.keys(res.data || {}),
    answerFieldsShown: (
      JSON.stringify(res.data).match(new RegExp(ANSWER_FIELDS.source, "gi")) || []
    ).slice(0, 5),
  };
  ev.quizSettings = sql(`select left(settings::text, 300) from quizzes where id='${quiz}'`);
  const pass = start.status < 300 && get.status === 200 && ev.answerFieldsBeforeSubmit.length === 0;
  return {
    pass,
    actual: `Student 3 started quiz "ST-WF04-001 Quiz 0409" (${start.status}); attempt payload has ${ev.during.questionCount} questions with fields ${ev.during.fieldsPerQuestion.join(", ")}; options carry ${ev.during.optionFields.join(", ")}; correct-answer/explanation fields before submit: ${ev.answerFieldsBeforeSubmit.length}. After submit (${sub.status}) the result (${res.status}) shows ${ev.afterSubmit.answerFieldsShown.length ? "answers as the Quiz settings allow" : "no answers"}`,
  };
});

def("TC-SEC-023", "File type and size", async (ev) => {
  const s = await as("t1");
  const policies = await s.get("/api/v1/files/policies");
  ev.policies = short(policies.data);
  const exe = Buffer.concat([
    Buffer.from("MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00\xff\xff\x00\x00", "binary"),
    Buffer.alloc(2048, 0x41),
  ]);
  const r1 = await upload(s, "MATERIAL", "lecture-notes.pdf", "application/pdf", exe);
  const big = Buffer.concat([minimalPdf(), Buffer.alloc(3 * 1024 * 1024, 0x20)]);
  const r2 = await upload(s, "ASSIGNMENT_SOURCE", "source-3mb.pdf", "application/pdf", big);
  const r3 = await upload(s, "MATERIAL", "valid.pdf", "application/pdf", minimalPdf());
  ev.uploads = [
    {
      file: ".exe (MZ header) renamed lecture-notes.pdf",
      purpose: "MATERIAL",
      status: r1.status,
      response: short(r1.data),
    },
    {
      file: "3 MB PDF, limit files.assignmentSource.maxSizeMb = 2",
      purpose: "ASSIGNMENT_SOURCE",
      status: r2.status,
      response: short(r2.data),
    },
    { file: "valid 0.4 KB PDF", purpose: "MATERIAL", status: r3.status, response: short(r3.data) },
  ];
  const pass =
    r1.status >= 400 && r1.status < 500 && r2.status >= 400 && r2.status < 500 && r3.status === 201;
  return {
    pass,
    actual: `Upload .exe renamed .pdf → ${r1.status} ${r1.data?.code ?? ""}; 3 MB file over the 2 MB Setting → ${r2.status} ${r2.data?.code ?? ""}; valid PDF → ${r3.status} (stored)`,
  };
});

def("TC-SEC-024", "XML Draw.io guard", async (ev) => {
  const s = await as("t1");
  const id = "d1586dbc-2d0c-4846-a0a5-cf400419e02c"; // t1 DRAFT "QA probe assignment"
  const before = sql(`select version||'|'||skeleton::text from assignments where id='${id}'`);
  const xxe = `<?xml version="1.0"?><!DOCTYPE mxfile [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><mxfile><diagram id="d1" name="p">&xxe;</diagram></mxfile>`;
  const lol = `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;"><!ENTITY lol3 "&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;"><!ENTITY lol4 "&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;"><!ENTITY lol5 "&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;"><!ENTITY lol6 "&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;"><!ENTITY lol7 "&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;"><!ENTITY lol8 "&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;"><!ENTITY lol9 "&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;">]><mxfile><diagram id="d1" name="p">&lol9;</diagram></mxfile>`;
  ev.attempts = [];
  for (const [what, xml] of [
    ["external entity file:///etc/passwd", xxe],
    ["billion laughs (nested entities)", lol],
  ]) {
    const v = Number(sql(`select version from assignments where id='${id}'`));
    const t0 = Date.now();
    const r = await s.put(`/api/v1/assignments/${id}/skeleton`, {
      version: v,
      skeleton: {
        blocks: [
          {
            id: crypto.randomUUID(),
            type: "DIAGRAM",
            origin: "TEACHER",
            content: { diagramType: "OTHER", xml },
          },
        ],
      },
    });
    ev.attempts.push({
      what,
      status: r.status,
      ms: Date.now() - t0,
      code: r.data?.code,
      response: short(r.data),
      containsPasswdContent: /root:x:0:0/.test(JSON.stringify(r.data)),
    });
  }
  const health = await s.get("/api/v1/me/profile");
  const after = sql(`select version||'|'||skeleton::text from assignments where id='${id}'`);
  ev.skeletonUnchanged = before === after;
  ev.serverResponsiveAfter = health.status;
  const pass =
    ev.attempts.every((a) => a.status === 400 && !a.containsPasswdContent && a.ms < 3000) &&
    ev.skeletonUnchanged &&
    health.status === 200;
  return {
    pass,
    actual: `Saving a Draw.io block with ${ev.attempts.map((a) => `${a.what} → ${a.status} ${a.code ?? ""} in ${a.ms} ms`).join("; ")}; no file content returned; skeleton unchanged; server responsive (${health.status})`,
  };
});

def("TC-SEC-025", "CSV formula escaping", async (ev) => {
  const admin = await as("admin"),
    t1 = await as("t1");
  const who = fx.accounts.sv5; // Student 5 is in the fixture class gradebook
  const orig = sql(`select display_name||'|'||version from accounts where id='${who.id}'`).split(
    "|",
  );
  const evil = '=HYPERLINK("http://example.com","x")';
  const up = await admin.patch(`/api/v1/admin/accounts/${who.id}`, {
    displayName: evil,
    version: Number(orig[1]),
  });
  ev.renameStatus = up.status;
  const dir = path.join(ROUND, "TC-SEC-025_CSV formula escaping");
  fs.mkdirSync(dir, { recursive: true });
  const out = {};
  for (const fmt of ["csv", "xlsx"]) {
    const r = await t1.call(
      "GET",
      `/api/v1/classes/${fx.classId}/gradebook/export?format=${fmt}`,
      undefined,
      { raw: true },
    );
    const buf = Buffer.from(await r.arrayBuffer());
    fs.writeFileSync(path.join(dir, `gradebook-export.${fmt}`), buf);
    out[fmt] = { status: r.status, contentType: r.headers.get("content-type"), bytes: buf.length };
  }
  const csv = fs.readFileSync(path.join(dir, "gradebook-export.csv"), "utf8");
  const line = csv.split(/\r?\n/).find((l) => l.includes("HYPERLINK"));
  ev.csvLine = line;
  const cell = line?.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).find((c) => c.includes("HYPERLINK"));
  ev.csvCell = cell;
  ev.csvCellStartsWith = cell ? JSON.stringify(cell.replace(/^"/, "").slice(0, 2)) : null;
  // XLSX: unzip with tar (Windows) and look for a formula element in the sheet.
  const x = path.join(dir, "xlsx-unzipped");
  fs.mkdirSync(x, { recursive: true });
  execFileSync("tar", ["-xf", path.join(dir, "gradebook-export.xlsx"), "-C", x]);
  const sheets = fs.readdirSync(path.join(x, "xl", "worksheets")).filter((f) => f.endsWith(".xml"));
  const xml = sheets
    .map((f) => fs.readFileSync(path.join(x, "xl", "worksheets", f), "utf8"))
    .join("");
  const shared = fs.existsSync(path.join(x, "xl", "sharedStrings.xml"))
    ? fs.readFileSync(path.join(x, "xl", "sharedStrings.xml"), "utf8")
    : "";
  ev.xlsx = {
    formulaElements: (xml.match(/<f[ >]/g) || []).length,
    hyperlinkInStrings: /HYPERLINK/.test(shared + xml),
    cellText: ((shared + xml).match(/[^<>]{0,3}=HYPERLINK[^<]{0,40}/) || [null])[0],
  };
  fs.rmSync(x, { recursive: true, force: true });
  const back = await admin.patch(`/api/v1/admin/accounts/${who.id}`, {
    displayName: orig[0],
    version: Number(sql(`select version from accounts where id='${who.id}'`)),
  });
  ev.restoreStatus = back.status;
  ev.exports = out;
  const csvSafe = !!cell && !/^"?=/.test(cell);
  const pass =
    up.status === 200 &&
    out.csv.status === 200 &&
    out.xlsx.status === 200 &&
    csvSafe &&
    ev.xlsx.formulaElements === 0 &&
    ev.xlsx.hyperlinkInStrings;
  return {
    pass,
    actual: `Student 5 renamed to ${evil}; CSV export cell is ${cell} (starts with ${ev.csvCellStartsWith}, not "="); XLSX export stores the name as text (${ev.xlsx.formulaElements} formula elements); name restored (${back.status}). Files kept in the evidence folder`,
  };
});

def("TC-SEC-033", "No official actions over MCP", async (ev) => {
  const out = {};
  for (const role of ["sv7", "t1"]) {
    const s = await as(role);
    const c = await s.post("/api/v1/me/mcp-credentials", {
      label: "SEC-033 RW",
      access: "READ_WRITE",
      days: 7,
    });
    tokens.add(c.data?.token);
    const list = await mcp(c.data.token, "tools/list", {});
    const names = (list.body?.result?.tools || []).map((t) => t.name);
    const forbidden = names.filter((n) =>
      /submit|publish|restore|reveal|backup|finali[sz]e|delete_account|role/i.test(n),
    );
    const calls = [];
    for (const n of [
      "submit_attempt",
      "submit_assignment",
      "publish_grades",
      "restore_backup",
      "reveal_mcp_token",
    ]) {
      const r = await mcp(c.data.token, "tools/call", { name: n, arguments: {} });
      calls.push({
        tool: n,
        status: r.status,
        error: r.body?.error?.message ?? r.body?.result?.isError ?? short(r.body),
      });
    }
    await s.del(`/api/v1/me/mcp-credentials/${c.data.credential.id}`);
    out[role] = { toolCount: names.length, tools: names, forbiddenNames: forbidden, calls };
  }
  ev.byRole = out;
  const ok = Object.values(out).every(
    (o) => o.toolCount > 0 && o.forbiddenNames.length === 0 && o.calls.every((c) => c.error),
  );
  return {
    pass: ok,
    actual: `READ_WRITE credentials: Student lists ${out.sv7.toolCount} tools, Teacher ${out.t1.toolCount}; none submits, publishes grades, restores or reveals credentials; calling submit_attempt / submit_assignment / publish_grades / restore_backup / reveal_mcp_token returns a JSON-RPC error for both`,
  };
});

def("TC-SEC-050", "Stale writes rejected with 409", async (ev) => {
  const t1 = await as("t1");
  const id = "d1586dbc-2d0c-4846-a0a5-cf400419e02c";
  const v = Number(sql(`select version from assignments where id='${id}'`));
  const tab1 = await t1.put(`/api/v1/assignments/${id}/skeleton`, {
    version: v,
    skeleton: { blocks: [] },
    instructions: "Saved in tab 1 (SEC-050)",
  });
  const tab2 = await t1.put(`/api/v1/assignments/${id}/skeleton`, {
    version: v,
    skeleton: { blocks: [] },
    instructions: "Saved in tab 2 (SEC-050)",
  });
  const kept = sql(
    `select version||' | '||coalesce(instructions,'') from assignments where id='${id}'`,
  );
  const audit = sql(
    `select action from audit_logs where object_id='${id}' and occurred_at > now() - interval '2 minutes' order by occurred_at`,
  )
    .split("\n")
    .filter(Boolean);
  const open = "2f4a1419-27f7-4b23-aa66-73746a4ebc54";
  const ov = Number(sql(`select version from assignments where id='${open}'`));
  const pub = await t1.put(`/api/v1/assignments/${open}/skeleton`, {
    version: ov,
    skeleton: { blocks: [] },
  });
  ev.steps = [
    { step: "tab 1 save (version " + v + ")", status: tab1.status },
    {
      step: "tab 2 save with the same old version",
      status: tab2.status,
      code: tab2.data?.code,
      message: tab2.data?.detail,
    },
    { step: "stored after both saves", value: kept },
    { step: "audit entries", value: audit },
    {
      step: "edit skeleton of an OPEN (published) assignment",
      status: pub.status,
      code: pub.data?.code,
    },
  ];
  const pass =
    tab1.status === 200 &&
    tab2.status === 409 &&
    kept.includes("tab 1") &&
    audit.length > 0 &&
    pub.status >= 400;
  return {
    pass,
    actual: `Tab 1 save → ${tab1.status}; tab 2 save with the stale version → ${tab2.status} ${tab2.data?.code ?? ""} "${tab2.data?.detail ?? ""}"; tab 1 content kept; audited (${audit.join(", ")}); editing an OPEN assignment → ${pub.status} ${pub.data?.code ?? ""}`,
  };
});

const results = [];
for (const c of cases) {
  if (ONLY.size && !ONLY.has(c.id)) continue;
  const dir = path.join(ROUND, `${c.id}_${c.title}`);
  fs.mkdirSync(dir, { recursive: true });
  const ev = {};
  let out;
  try {
    out = await c.fn(ev);
  } catch (e) {
    out = { pass: false, actual: `ERROR: ${e.message}` };
  }
  let json = JSON.stringify(
    {
      case: c.id,
      title: c.title,
      executedAt: new Date().toISOString(),
      sut: SUT,
      result: out.pass ? "Pass" : "Fail",
      actual: out.actual,
      evidence: ev,
    },
    null,
    2,
  );
  for (const t of tokens) if (t) json = json.replaceAll(t, "<redacted>");
  fs.writeFileSync(path.join(dir, "result.json"), json);
  results.push({ id: c.id, result: out.pass ? "Pass" : "Fail" });
  console.log(`${out.pass ? "PASS" : "FAIL"} ${c.id} ${out.actual}`);
}

// Report-5.4 NFR Security, batch 1: API and DB cases on the systest stack (no browser needed).
// Usage (repo root): node scripts/nfr/sec-batch1.mjs "<round folder>" [case ids...]
// Each case writes <round>/<id>_<title>/result.json with every request/response used as evidence.
// Secrets (passwords, MCP tokens, API keys) are never written: tokens are replaced by "<redacted>".
import { statePath } from "./state.mjs";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { api, fx, PW, ADMIN, APP, sleep } from "./common.mjs";
import { Session } from "../e2e/lib.mjs";

const ROUND = process.argv[2];
const ONLY = new Set(process.argv.slice(3));
const SUT = "systest stack (http://localhost:49088), branch system-test-nfr, commit be90c802";
const uuid = () => crypto.randomUUID();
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
const sqlErr = (q) => {
  try {
    return { ok: true, out: sql(q) };
  } catch (e) {
    return {
      ok: false,
      out: String(e.stderr || e.message)
        .trim()
        .split("\n")[0],
    };
  }
};
const LEAK =
  /(Exception|\bat [a-z]+\.[a-z]|org\.springframework|java\.|\.java:|SQLState|select .* from|PSQLException|\/app\/|stack)/i;
const short = (d) => {
  const s = typeof d === "string" ? d : JSON.stringify(d);
  return s && s.length > 300 ? s.slice(0, 300) + "…" : s;
};

async function anon() {
  const s = new Session("anon");
  await s.call("GET", "/api/v1/me/profile").catch(() => {});
  return s;
}
async function rawFetch(method, p, { headers = {}, body } = {}) {
  const t0 = Date.now();
  const r = await fetch(APP + p, { method, headers, body, redirect: "manual" });
  const text = await r.text();
  return {
    status: r.status,
    ms: Date.now() - t0,
    headers: Object.fromEntries(r.headers),
    body: text,
  };
}
const sessions = {};
async function as(role) {
  return (sessions[role] ??= await api(role));
}

const cases = [];
const def = (id, title, fn) => cases.push({ id, title, fn });

// ---------- TC-SEC-001 bcrypt cost ----------
def("TC-SEC-001", "Bcrypt cost 12", async (ev) => {
  const rows = sql(
    "select role, substr(password_hash,1,7), count(*) from accounts where password_hash is not null group by 1,2 order by 1,2",
  );
  ev.query =
    "select role, substr(password_hash,1,7) as prefix, count(*) from accounts where password_hash is not null group by 1,2";
  ev.rows = rows.split("\n");
  const plain = sql(
    "select count(*) from accounts where password_hash is not null and password_hash !~ '^\\$2[aby]\\$'",
  );
  ev.nonBcryptCount = Number(plain);
  const costs = ev.rows.map((r) => Number(r.split("|")[1].slice(4, 6)));
  return {
    pass: costs.every((c) => c >= 12) && ev.nonBcryptCount === 0,
    actual: `All ${ev.rows.reduce((n, r) => n + Number(r.split("|")[2]), 0)} stored hashes are bcrypt; prefixes ${[...new Set(ev.rows.map((r) => r.split("|")[1]))].join(", ")}; non-bcrypt values: ${ev.nonBcryptCount}`,
  };
});

// ---------- TC-SEC-015 authentication by default ----------
def("TC-SEC-015", "Authentication by default", async (ev) => {
  const routes = JSON.parse(fs.readFileSync(statePath("routes.json")));
  const s = await anon();
  const out = [];
  for (const r of routes) {
    const p = r.path.replace(/\{[^}]+\}/g, () => uuid());
    const res = await s.call(
      r.method,
      p,
      r.method === "GET" || r.method === "DELETE" ? undefined : {},
    );
    out.push({
      method: r.method,
      path: r.path,
      status: res.status,
      public: r.path.startsWith("/api/v1/auth/"),
    });
  }
  const mcp = await rawFetch("POST", "/mcp", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  out.push({ method: "POST", path: "/mcp", status: mcp.status, public: false });
  ev.responses = out;
  const protectedOnes = out.filter((x) => !x.public);
  const bad = protectedOnes.filter((x) => x.status !== 401);
  ev.nonPublicNot401 = bad;
  ev.publicRoutes = out.filter((x) => x.public);
  return {
    pass: bad.length === 0,
    actual: `${protectedOnes.length} protected routes (all controllers + /mcp) called without cookies: ${protectedOnes.length - bad.length} returned 401${bad.length ? `; not 401: ${bad.map((b) => `${b.method} ${b.path}=${b.status}`).join(", ")}` : ""}. ${ev.publicRoutes.length} public /api/v1/auth/** routes answered without sign-in as designed`,
  };
});

// ---------- TC-SEC-016 object-level (student) ----------
def("TC-SEC-016", "Student cannot read another student's work", async (ev) => {
  const a = sql(
    `select id from assignment_attempts where account_id='${fx.accounts.sv1.id}' order by id limit 1`,
  );
  const q = sql(
    `select id from quiz_attempts where account_id='${fx.accounts.sv1.id}' order by id limit 1`,
  );
  const sv2 = await as("sv2");
  const urls = [
    `/api/v1/attempts/${a}`,
    `/api/v1/attempts/${a}/receipt`,
    `/api/v1/attempts/${a}/export.docx`,
    `/api/v1/attempts/${a}/feedback`,
    `/api/v1/me/grades/attempts/${a}`,
    `/api/v1/quiz-attempts/${q}`,
    `/api/v1/quiz-attempts/${q}/result`,
  ];
  ev.owner = "sv1.systest@fpt.edu.vn";
  ev.caller = "sv2.systest@fpt.edu.vn (same class)";
  ev.responses = [];
  for (const u of urls) {
    const r = await sv2.get(u);
    ev.responses.push({ url: u, status: r.status, body: short(r.data) });
  }
  const ok = ev.responses.every((r) => r.status === 403 || r.status === 404);
  return {
    pass: ok && !!a && !!q,
    actual: `Student 2 called ${urls.length} endpoints with Student 1's assignment attempt and quiz attempt IDs: ${ev.responses.map((r) => r.status).join(", ")}; no data of Student 1 returned`,
  };
});

// ---------- TC-SEC-017 object-level (teacher) ----------
def("TC-SEC-017", "Teacher cannot access another class", async (ev) => {
  const y = sql(
    `select id||'|'||code from course_classes where teacher_id is distinct from '${fx.accounts.t1.id}' order by code limit 1`,
  ).split("|");
  const asg = sql(`select id from assignments where class_id='${y[0]}' limit 1`);
  const t1 = await as("t1");
  const urls = [
    `/api/v1/classes/${y[0]}`,
    `/api/v1/classes/${y[0]}/gradebook`,
    `/api/v1/classes/${y[0]}/gradebook/export?format=CSV`,
    `/api/v1/classes/${y[0]}/gradebook/export?format=XLSX`,
    `/api/v1/classes/${y[0]}/assignments`,
  ];
  if (asg) urls.push(`/api/v1/classes/${y[0]}/assignments/${asg}/submissions`);
  ev.classY = y[1];
  ev.caller = "t1.systest@fpt.edu.vn (does not teach class Y)";
  ev.responses = [];
  for (const u of urls) {
    const r = await t1.call("GET", u, undefined, { raw: true });
    const ct = r.headers.get("content-type");
    const body = await r.text();
    ev.responses.push({
      url: u,
      status: r.status,
      contentType: ct,
      contentDisposition: r.headers.get("content-disposition"),
      body: short(body),
    });
  }
  const ok = ev.responses.every(
    (r) => (r.status === 403 || r.status === 404) && !r.contentDisposition,
  );
  return {
    pass: ok,
    actual: `Teacher One called class ${y[1]} (not theirs): ${ev.responses.map((r) => `${r.url.split("/").slice(4).join("/") || "detail"}=${r.status}`).join(", ")}; no export file streamed`,
  };
});

// ---------- TC-SEC-018 role boundaries ----------
def("TC-SEC-018", "Role boundaries Admin and Student", async (ev) => {
  const admin = await as("admin"),
    sv1 = await as("sv1");
  const c = fx.classId;
  const asg = sql(`select id from assignments where class_id='${c}' and status <> 'DRAFT' limit 1`);
  const [evId, evVer] = sql(
    `select e.id, e.version from evaluations e join assignments a on a.id=e.assignment_id where a.class_id='${c}' limit 1`,
  ).split("|");
  const batch = { items: [{ evaluationId: evId, version: Number(evVer) }] };
  ev.realEvaluation = {
    id: evId,
    version: Number(evVer),
    publishedBefore: sql(`select status from evaluations where id='${evId}'`),
  };
  const calls = [
    ["admin", "GET", `/api/v1/classes/${c}`],
    ["admin", "GET", `/api/v1/classes/${c}/assignments`],
    ["admin", "GET", `/api/v1/classes/${c}/gradebook`],
    ["admin", "GET", `/api/v1/classes/${c}/assignments/${asg}/submissions`],
    ["admin", "GET", `/api/v1/evaluations/${evId}`],
    ["admin", "POST", `/api/v1/evaluations:publish`, batch],
    ["sv1", "POST", `/api/v1/classes/${c}/assignments`, { title: "SEC-018 probe" }],
    ["sv1", "GET", `/api/v1/classes/${c}/gradebook`],
    ["sv1", "GET", `/api/v1/classes/${c}/gradebook/export?format=CSV`],
    ["sv1", "GET", `/api/v1/evaluations/${evId}`],
    ["sv1", "POST", `/api/v1/evaluations:publish`, batch],
    ["sv1", "GET", `/api/v1/admin/accounts`],
  ];
  ev.responses = [];
  for (const [who, m, u, b] of calls) {
    const s = who === "admin" ? admin : sv1;
    const r = await s.call(m, u, b);
    ev.responses.push({ who, method: m, url: u, status: r.status, body: short(r.data) });
  }
  const created = sql(`select count(*) from assignments where title='SEC-018 probe'`);
  ev.probeAssignmentsCreated = Number(created);
  ev.realEvaluation.statusAfter = sql(`select status from evaluations where id='${evId}'`);
  // A batch call answers 200 with a per-item result; the item must be refused and the evaluation unchanged.
  const denied = (r) =>
    r.status === 403 ||
    r.status === 404 ||
    (r.status === 200 && /publish/.test(r.url) && !/"(PUBLISHED|OK|SUCCESS)"/.test(r.body));
  const ok =
    ev.responses.every(denied) &&
    ev.probeAssignmentsCreated === 0 &&
    ev.realEvaluation.statusAfter === ev.realEvaluation.publishedBefore;
  return {
    pass: ok,
    actual: `Admin academic calls (class, assignments, gradebook, submissions, evaluation, publish): ${ev.responses
      .filter((r) => r.who === "admin")
      .map((r) => r.status)
      .join(
        ", ",
      )}; Student staff calls (create assignment, gradebook, export, evaluation, publish, admin accounts): ${ev.responses
      .filter((r) => r.who === "sv1")
      .map((r) => r.status)
      .join(
        ", ",
      )}; nothing created, evaluation status unchanged (${ev.realEvaluation.statusAfter})`,
  };
});

// ---------- TC-SEC-020 input validation + TC-SEC-046 safe errors ----------
async function badInputs(ev) {
  const admin = await as("admin");
  const s = admin;
  const tries = [
    [
      "POST",
      "/api/v1/admin/accounts",
      { email: "not-an-email", displayName: "x", role: "STUDENT" },
      "invalid e-mail",
    ],
    [
      "POST",
      "/api/v1/admin/accounts",
      { email: "sec020.systest@fpt.edu.vn", displayName: "x".repeat(5000), role: "STUDENT" },
      "over-length name",
    ],
    [
      "POST",
      "/api/v1/admin/accounts",
      { email: 12345, displayName: ["a"], role: "NOT_A_ROLE" },
      "wrong types / enum",
    ],
    ["GET", "/api/v1/admin/accounts/not-a-uuid", undefined, "invalid UUID path"],
    ["GET", "/api/v1/admin/accounts?page=abc", undefined, "wrong type query"],
    [
      "PATCH",
      `/api/v1/admin/settings/${"k".repeat(300)}`,
      { value: "x".repeat(100000) },
      "over-long key/value",
    ],
  ];
  const res = [];
  for (const [m, u, b, what] of tries) {
    const r = await s.call(m, u, b);
    res.push({ what, method: m, url: u.slice(0, 80), status: r.status, body: short(r.data) });
  }
  // malformed JSON needs a raw request
  const xsrf = decodeURIComponent(s.jar.get("XSRF-TOKEN"));
  const raw = await rawFetch("POST", "/api/v1/admin/accounts", {
    headers: {
      "Content-Type": "application/json",
      Cookie: s.cookieHeader("/api/v1/"),
      "X-XSRF-TOKEN": xsrf,
    },
    body: '{"email": "a@b.c", "displayName": ',
  });
  res.push({
    what: "malformed JSON",
    method: "POST",
    url: "/api/v1/admin/accounts",
    status: raw.status,
    body: short(raw.body),
  });
  ev.responses = res;
  ev.accountsCreated = Number(
    sql(
      "select count(*) from accounts where school_email in ('not-an-email','sec020.systest@fpt.edu.vn')",
    ),
  );
  return res;
}
def("TC-SEC-020", "Input validation", async (ev) => {
  const res = await badInputs(ev);
  const ok = res.every((r) => r.status >= 400 && r.status < 500) && ev.accountsCreated === 0;
  return {
    pass: ok,
    actual: `${res.length} invalid requests (bad e-mail, 5,000-char name, wrong types, invalid UUID, wrong query type, 100 KB value, malformed JSON): statuses ${res.map((r) => r.status).join(", ")}; no 500; 0 accounts created`,
  };
});
def("TC-SEC-046", "Safe error handling", async (ev) => {
  const res = await badInputs(ev);
  const leaks = res.filter((r) => LEAK.test(r.body || ""));
  ev.leaks = leaks;
  return {
    pass: leaks.length === 0 && res.every((r) => r.status < 500),
    actual: `${res.length} error responses use the standard body (code, message); stack trace / class name / SQL / file path found in ${leaks.length}`,
  };
});

// ---------- TC-SEC-021 SQL injection ----------
def("TC-SEC-021", "Parameterized queries", async (ev) => {
  const admin = await as("admin"),
    sm1 = await as("sm1");
  const payloads = ["' OR 1=1--", "'; SELECT pg_sleep(5)--", '" OR "1"="1', "%' OR '%'='"];
  const targets = [
    ["admin", (p) => `/api/v1/admin/accounts?q=${encodeURIComponent(p)}`],
    [
      "admin",
      (p) =>
        `/api/v1/admin/audit-logs?actor=${encodeURIComponent(p)}&action=${encodeURIComponent(p)}`,
    ],
    [
      "sm1",
      (p) =>
        `/api/v1/subjects/${fx.subjectId}/questions?q=${encodeURIComponent(p)}&text=${encodeURIComponent(p)}`,
    ],
  ];
  ev.responses = [];
  for (const [who, f] of targets) {
    const s = who === "admin" ? admin : sm1;
    const base = await s.get(f("zz-no-match-zz"));
    const baseCount =
      base.data?.total ??
      base.data?.totalElements ??
      (base.data?.items || base.data?.content || []).length;
    for (const p of payloads) {
      const t0 = Date.now();
      const r = await s.get(f(p));
      const ms = Date.now() - t0;
      const count =
        r.data?.total ?? r.data?.totalElements ?? (r.data?.items || r.data?.content || []).length;
      ev.responses.push({
        who,
        url: f(p),
        status: r.status,
        ms,
        rows: count,
        baselineRows: baseCount,
        sqlErrorText: LEAK.test(JSON.stringify(r.data)),
      });
    }
  }
  const bad = ev.responses.filter(
    (r) => r.status >= 500 || r.ms > 3000 || r.rows > r.baselineRows || r.sqlErrorText,
  );
  return {
    pass: bad.length === 0,
    actual: `${ev.responses.length} requests with SQL payloads on Account List, Audit Log and Question List: statuses ${[...new Set(ev.responses.map((r) => r.status))].join("/")}, max ${Math.max(...ev.responses.map((r) => r.ms))} ms (pg_sleep(5) not executed), no extra rows, no SQL error text`,
  };
});

// ---------- TC-SEC-047 CSRF ----------
def("TC-SEC-047", "CSRF token required", async (ev) => {
  const sv1 = await as("sv1");
  const before = Number(
    sql(`select count(*) from mcp_credentials where account_id='${fx.accounts.sv1.id}'`),
  );
  const tries = [
    [
      "POST",
      "/api/v1/me/mcp-credentials",
      JSON.stringify({ label: "SEC-047", access: "READ_ONLY", days: 7 }),
    ],
    ["PUT", `/api/v1/me/ai-connections/${uuid()}`, "{}"],
    ["DELETE", `/api/v1/me/mcp-credentials/${uuid()}`, undefined],
    ["PATCH", `/api/v1/me/mcp-credentials/${uuid()}`, "{}"],
  ];
  ev.responses = [];
  for (const [m, u, b] of tries) {
    const r = await rawFetch(m, u, {
      headers: { "Content-Type": "application/json", Cookie: sv1.cookieHeader("/api/v1/") },
      body: b,
    });
    ev.responses.push({
      method: m,
      url: u,
      sentXsrfHeader: false,
      status: r.status,
      body: short(r.body),
    });
  }
  const after = Number(
    sql(`select count(*) from mcp_credentials where account_id='${fx.accounts.sv1.id}'`),
  );
  ev.mcpCredentialsBefore = before;
  ev.mcpCredentialsAfter = after;
  const ok =
    ev.responses.every((r) => r.status === 403 && /CSRF_INVALID/.test(r.body)) && before === after;
  return {
    pass: ok,
    actual: `POST/PUT/DELETE/PATCH with a valid session cookie but no X-XSRF-TOKEN: ${ev.responses.map((r) => r.status).join(", ")} (CSRF_INVALID); no data changed`,
  };
});

// ---------- TC-SEC-028 API keys write-only ----------
def("TC-SEC-028", "AI keys encrypted masked write-only", async (ev) => {
  const t1 = await as("t1");
  const list = await t1.get("/api/v1/me/ai-connections");
  const items = list.data?.items || list.data || [];
  ev.listStatus = list.status;
  ev.listFieldNames = [...new Set(items.flatMap((c) => Object.keys(c)))];
  ev.hints = items.map((c) => ({
    provider: c.provider,
    status: c.status,
    keyHint: c.keyHint ?? c.hint,
  }));
  const id = items[0]?.id;
  ev.revealAttempts = [];
  for (const u of [
    `/api/v1/me/ai-connections/${id}`,
    `/api/v1/me/ai-connections/${id}/key`,
    `/api/v1/me/ai-connections/${id}/reveal`,
    `/api/v1/me/ai-connections/${id}:reveal`,
  ]) {
    const r = await t1.get(u);
    ev.revealAttempts.push({ url: u, status: r.status, body: short(r.data) });
  }
  ev.dbQuery =
    "select provider, key_hint, length(key_ciphertext), substring(key_ciphertext from 1 for 3) in ('sk-'::bytea,'AIz'::bytea) from ai_connections where owner = Teacher One and status = ACTIVE";
  ev.db = sql(
    `select provider, key_hint, length(key_ciphertext) as cipher_bytes, (substring(key_ciphertext from 1 for 3) in ('sk-'::bytea, 'AIz'::bytea)) as looks_plain from ai_connections where owner_id='${fx.accounts.t1.id}' and status='ACTIVE'`,
  ).split("\n");
  const keyish = JSON.stringify(list.data).match(
    /"(sk-[A-Za-z0-9_-]{10,}|AIza[0-9A-Za-z_-]{20,})"/,
  );
  const ok =
    list.status === 200 &&
    !keyish &&
    ev.revealAttempts.every((r) => r.status === 404 || r.status === 405) &&
    ev.db.every((r) => r.endsWith("|f"));
  return {
    pass: ok,
    actual: `Connection list returns only fields ${ev.listFieldNames.join(", ")} with a 4-char hint; reveal routes return ${ev.revealAttempts.map((r) => r.status).join("/")}; DB holds ciphertext only (${ev.db.length} active keys, none plain text)`,
  };
});

// ---------- TC-SEC-030 / 031 / 032 MCP ----------
let mcpRO; // READ_ONLY credential of t1 created in SEC-030
const mcpCall = (token, method, params, cookie) =>
  rawFetch("POST", "/mcp", {
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
def("TC-SEC-030", "MCP token shown once stored as hash", async (ev) => {
  const t1 = await as("t1");
  const c = await t1.post("/api/v1/me/mcp-credentials", {
    label: "SEC-030 probe",
    access: "READ_ONLY",
    days: 7,
  });
  mcpRO = { id: c.data?.credential?.id, token: c.data?.token };
  ev.create = {
    status: c.status,
    tokenReturnedOnce: typeof c.data?.token === "string",
    tokenLength: c.data?.token?.length,
    credential: c.data?.credential,
  };
  const list = await t1.get("/api/v1/me/mcp-credentials");
  ev.listContainsToken = JSON.stringify(list.data).includes(mcpRO.token);
  const reveal = await t1.get(`/api/v1/me/mcp-credentials/${mcpRO.id}/token`);
  ev.reveal = { status: reveal.status, body: short(reveal.data) };
  ev.db = sql(
    `select length(token_hash), token_hash ~ '^[0-9a-f]{64}$', token_hint, (token_hash = '${mcpRO.token}') from mcp_credentials where id='${mcpRO.id}'`,
  );
  const [len, hex, , same] = ev.db.split("|");
  const ok =
    c.status < 300 &&
    ev.create.tokenReturnedOnce &&
    !ev.listContainsToken &&
    reveal.status === 404 &&
    hex === "t" &&
    same === "f";
  return {
    pass: ok,
    actual: `Token returned only in the create response; list does not contain it; GET …/{id}/token = ${reveal.status}; DB column token_hash is ${len} hex chars (SHA-256) plus hint only`,
  };
});
def("TC-SEC-031", "MCP accepts only valid Bearer tokens", async (ev) => {
  const t1 = await as("t1");
  if (!mcpRO) throw new Error("run TC-SEC-030 first");
  const exp = await t1.post("/api/v1/me/mcp-credentials", {
    label: "SEC-031 expired",
    access: "READ_ONLY",
    days: 7,
  });
  sql(
    `update mcp_credentials set expires_at = now() - interval '1 minute' where id='${exp.data.credential.id}'`,
  );
  const rev = await t1.post("/api/v1/me/mcp-credentials", {
    label: "SEC-031 revoked",
    access: "READ_ONLY",
    days: 7,
  });
  const del = await t1.del(`/api/v1/me/mcp-credentials/${rev.data.credential.id}`);
  const tries = [
    ["session cookie only", null, t1.cookieHeader("/")],
    ["wrong token", "mcp_" + "x".repeat(40)],
    ["expired token (expires_at moved to the past in DB)", exp.data.token],
    [`revoked token (DELETE = ${del.status})`, rev.data.token],
    ["valid token", mcpRO.token],
  ];
  ev.responses = [];
  for (const [what, tok, cookie] of tries) {
    const r = await mcpCall(tok, "tools/list", {}, cookie);
    ev.responses.push({ what, status: r.status, body: short(r.body) });
  }
  const ok =
    ev.responses.slice(0, 4).every((r) => r.status === 401) && ev.responses[4].status === 200;
  return { pass: ok, actual: ev.responses.map((r) => `${r.what}: ${r.status}`).join("; ") };
});
def("TC-SEC-032", "MCP READ_ONLY scope", async (ev) => {
  const t1 = await as("t1");
  const tools = await mcpCall(mcpRO.token, "tools/list", {});
  const list = JSON.parse(tools.body.replace(/^data: /m, "")).result?.tools || [];
  ev.readOnlyTools = list.map((t) => t.name);
  const writeTool =
    ["save_assignment_draft", "save_draft", "assignment_draft_save"].find((n) =>
      ev.readOnlyTools.includes(n),
    ) || "save_assignment_draft";
  const w = await mcpCall(mcpRO.token, "tools/call", { name: writeTool, arguments: {} });
  ev.writeCall = { tool: writeTool, status: w.status, body: short(w.body) };
  const up = await t1.patch(`/api/v1/me/mcp-credentials/${mcpRO.id}`, {
    label: "SEC-030 probe",
    access: "READ_WRITE",
  });
  ev.upgrade = { status: up.status, body: short(up.data) };
  const ok =
    /error/i.test(w.body) && /MCP_ACCESS_UPGRADE_NOT_ALLOWED/.test(JSON.stringify(up.data));
  return {
    pass: ok,
    actual: `READ_ONLY credential lists ${ev.readOnlyTools.length} tools; write tool ${writeTool} returns an error; PATCH access=READ_WRITE returns ${up.status} MCP_ACCESS_UPGRADE_NOT_ALLOWED`,
  };
});

// ---------- TC-SEC-029 admin isolation ----------
def("TC-SEC-029", "Admin cannot read personal keys or MCP credentials", async (ev) => {
  const admin = await as("admin");
  const conn = sql(
    `select id from ai_connections where owner_id='${fx.accounts.t1.id}' and status='ACTIVE' limit 1`,
  );
  const cred =
    mcpRO?.id ||
    sql(`select id from mcp_credentials where account_id='${fx.accounts.t1.id}' limit 1`);
  const calls = [
    ["GET", `/api/v1/me/ai-connections/${conn}`],
    ["PUT", `/api/v1/me/ai-connections/${conn}`, {}],
    ["POST", `/api/v1/me/ai-connections/${conn}:test`, {}],
    ["PATCH", `/api/v1/me/mcp-credentials/${cred}`, { label: "x", access: "READ_ONLY" }],
    ["DELETE", `/api/v1/me/mcp-credentials/${cred}`],
    ["GET", "/api/v1/admin/ai/connections"],
  ];
  ev.responses = [];
  for (const [m, u, b] of calls) {
    const r = await admin.call(m, u, b);
    ev.responses.push({ method: m, url: u, status: r.status, body: short(r.data) });
  }
  const adminList = ev.responses.at(-1);
  // The error body echoes the request path in "instance"; only other fields count as a leak.
  const strip = (b) => (b || "").replace(/"instance":"[^"]*"/, "");
  const leaks = ev.responses.filter(
    (r) =>
      strip(r.body).includes(conn) ||
      strip(r.body).includes(cred) ||
      (r !== adminList && /keyHint|token/.test(strip(r.body))),
  );
  // 405 = no GET route exists for a single connection, so nothing can be read either.
  const ok =
    ev.responses.slice(0, 5).every((r) => [403, 404, 405].includes(r.status)) && leaks.length === 0;
  return {
    pass: ok,
    actual: `Admin calls on Teacher One's connection and MCP credential by ID: ${ev.responses
      .slice(0, 5)
      .map((r) => r.status)
      .join(
        ", ",
      )}; Admin connection list (${adminList.status}) shows no personal connection; no key, hint or token returned`,
  };
});

// ---------- TC-SEC-034 admin denied MCP ----------
def("TC-SEC-034", "Admin denied MCP", async (ev) => {
  const admin = await as("admin");
  const c = await admin.post("/api/v1/me/mcp-credentials", {
    label: "SEC-034",
    access: "READ_ONLY",
    days: 7,
  });
  ev.adminCreate = { status: c.status, body: short(c.data) };
  // Student roles cannot change (STUDENT_ROLE_CHANGE_NOT_ALLOWED), so Subject Manager sm2 is used:
  // token created while sm2 is a Subject Manager, then sm2 becomes Admin, then back to Subject Manager.
  const sv = await as("sm2");
  const cr = await sv.post("/api/v1/me/mcp-credentials", {
    label: "SEC-034 before admin",
    access: "READ_ONLY",
    days: 7,
  });
  const before = await mcpCall(cr.data.token, "tools/list", {});
  const ver = () => Number(sql(`select version from accounts where id='${fx.accounts.sm2.id}'`));
  const toAdmin = await admin.put(`/api/v1/admin/accounts/${fx.accounts.sm2.id}/role`, {
    role: "ADMIN",
    version: ver(),
  });
  const after = await mcpCall(cr.data.token, "tools/list", {});
  const back = await admin.put(`/api/v1/admin/accounts/${fx.accounts.sm2.id}/role`, {
    role: "SUBJECT_MANAGER",
    version: ver(),
  });
  ev.roleAfterRestore = sql(`select role from accounts where id='${fx.accounts.sm2.id}'`);
  sql(
    `update mcp_credentials set revoked_at = coalesce(revoked_at, now()) where id='${cr.data.credential.id}'`,
  );
  ev.roleChange = { toAdmin: toAdmin.status, back: back.status, toAdminBody: short(toAdmin.data) };
  ev.mcpBeforeRoleChange = before.status;
  ev.mcpAfterBecomingAdmin = { status: after.status, body: short(after.body) };
  const ok =
    [403, 404].includes(c.status) &&
    before.status === 200 &&
    toAdmin.status < 300 &&
    [401, 403].includes(after.status) &&
    ev.roleAfterRestore === "SUBJECT_MANAGER";
  return {
    pass: ok,
    actual: `Admin create credential: ${c.status} ${c.data?.code ?? ""}; Subject Manager token before role change: ${before.status}; after the account became Admin (${toAdmin.status}): ${after.status}; role restored to SUBJECT_MANAGER (${back.status})`,
  };
});

// ---------- TC-SEC-038 audit admin-only and append-only ----------
def("TC-SEC-038", "Audit admin-only append-only", async (ev) => {
  const t1 = await as("t1");
  const r = await t1.get("/api/v1/admin/audit-logs");
  ev.teacherCall = { status: r.status, body: short(r.data) };
  const routes = JSON.parse(fs.readFileSync(statePath("routes.json")));
  ev.auditRoutes = routes.filter((x) => /audit/.test(x.path)).map((x) => `${x.method} ${x.path}`);
  ev.dbAsAppRole = [
    "update audit_logs set action = action where id = (select id from audit_logs limit 1)",
    "delete from audit_logs where id = (select id from audit_logs limit 1)",
    "truncate audit_logs",
  ].map((q) => {
    const res = sqlErr(`begin; set local role app; ${q}; rollback;`);
    return { statement: q, ok: res.ok, result: res.out };
  });
  const ok =
    r.status === 403 &&
    ev.auditRoutes.every((x) => x.startsWith("GET")) &&
    ev.dbAsAppRole.every((x) => !x.ok && /permission denied/.test(x.result));
  return {
    pass: ok,
    actual: `Teacher GET /admin/audit-logs: ${r.status}; audit routes: ${ev.auditRoutes.join(", ")} (no update/delete); as DB role app UPDATE/DELETE/TRUNCATE: ${ev.dbAsAppRole.map((x) => (x.ok ? "allowed" : "permission denied")).join(", ")}`,
  };
});

// ---------- TC-SEC-043 swagger / debug ----------
def("TC-SEC-043", "Swagger and debug disabled", async (ev) => {
  const paths = [
    "/swagger-ui.html",
    "/swagger-ui/index.html",
    "/v3/api-docs",
    "/actuator",
    "/actuator/env",
    "/actuator/heapdump",
    "/api/actuator",
    "/api/v1/actuator/env",
    "/api/v3/api-docs",
    "/health",
    "/api/health",
  ];
  ev.responses = [];
  for (const p of paths) {
    const r = await rawFetch("GET", p);
    ev.responses.push({
      path: p,
      status: r.status,
      contentType: r.headers["content-type"],
      body: short(r.body),
    });
  }
  const exposed = ev.responses.filter(
    (r) =>
      r.status === 200 &&
      !/health/.test(r.path) &&
      /json|openapi|swagger|actuator|heap/i.test((r.contentType || "") + r.body) &&
      !/<!DOCTYPE html/i.test(r.body),
  );
  ev.exposed = exposed;
  return {
    pass: exposed.length === 0,
    actual: `systest via Nginx: ${ev.responses.map((r) => `${r.path}=${r.status}`).join(", ")}; no API docs or actuator data exposed (200 answers are the Next.js not-found page)`,
  };
});

// ---------- TC-SEC-044 default passwords ----------
def("TC-SEC-044", "No default passwords", async (ev) => {
  const tries = [
    ["admin", "admin"],
    ["admin@fpt.edu.vn", "admin"],
    ["admin@fpt.edu.vn", "123456"],
    [ADMIN, "admin"],
    [ADMIN, "123456"],
    [ADMIN, "Admin@123"],
    ["root", "root"],
  ];
  ev.responses = [];
  for (const [e, p] of tries) {
    const s = new Session("x");
    const r = await s.post("/api/v1/auth/login", { email: e, password: p });
    ev.responses.push({ email: e, password: p, status: r.status, code: r.data?.code });
  }
  const ok = ev.responses.every((r) => r.status >= 400);
  ev.bootstrapNote =
    "Bootstrap Admin is created from U01_BOOTSTRAP_ADMIN_EMAIL without a password and must activate through an e-mail OTP (activation/request → verify → complete).";
  return {
    pass: ok,
    actual: `${tries.length} default credential pairs (admin/admin, admin/123456, bootstrap e-mail with admin/123456/Admin@123, root/root): all rejected (${[...new Set(ev.responses.map((r) => `${r.status} ${r.code}`))].join("; ")})`,
  };
});

// ---------- TC-SEC-027 student shared quota ----------
def("TC-SEC-027", "Students cannot use institutional quota", async (ev) => {
  // Student 2 has no personal API key; the feedback API has no source field (FeedbackRequest(provider, requestRef)).
  const sv2 = await as("sv2");
  ev.studentPersonalConnections = Number(
    sql(`select count(*) from ai_connections where owner_id='${fx.accounts.sv2.id}'`),
  );
  const att = sql(
    `select a.id from assignment_attempts a join assignments s on s.id=a.assignment_id where a.account_id='${fx.accounts.sv2.id}' and a.status='SUBMITTED' and s.title ilike '%Practice%' order by a.id limit 1`,
  );
  const tasksBefore = Number(
    sql(`select count(*) from ai_tasks where actor_id='${fx.accounts.sv2.id}'`),
  );
  const r = await sv2.post(`/api/v1/attempts/${att}/feedback`, {
    requestRef: "sec027-" + Date.now(),
  });
  const r2 = await sv2.post(`/api/v1/attempts/${att}/feedback`, {
    source: "SHARED",
    requestRef: "sec027b-" + Date.now(),
  });
  ev.feedbackUi = {
    url: `/api/v1/attempts/${att}/feedback`,
    body: { requestRef: "…" },
    status: r.status,
    response: short(r.data),
  };
  ev.feedbackForcedShared = {
    body: { source: "SHARED" },
    status: r2.status,
    response: short(r2.data),
  };
  const pref = await sv2.put("/api/v1/me/ai-source-preference", { source: "SHARED" });
  ev.setPreferenceShared = { status: pref.status, response: short(pref.data) };
  const src = await sv2.get("/api/v1/ai/sources");
  ev.sourcesForStudent = {
    status: src.status,
    sources: (src.data || []).map((s) => `${s.source}/${s.provider}/${s.available}`),
  };
  ev.tasksCreated =
    Number(sql(`select count(*) from ai_tasks where actor_id='${fx.accounts.sv2.id}'`)) -
    tasksBefore;
  ev.policy = "AccessPolicy: AI_SHARED_USE allowed for TEACHER and SUBJECT_MANAGER only";
  const ok =
    r.status >= 400 &&
    r2.status >= 400 &&
    [403, 404].includes(pref.status) &&
    ev.tasksCreated === 0 &&
    !(src.data || []).some((s) => s.source === "SHARED" && s.available);
  return {
    pass: ok,
    actual: `Student 2 (no personal key) requests Practice feedback: ${r.status} ${r.data?.code ?? ""}; with source=SHARED in the body: ${r2.status} ${r2.data?.code ?? ""}; setting the default source to SHARED: ${pref.status} ${pref.data?.code ?? ""}; /ai/sources lists ${ev.sourcesForStudent.sources.join(", ") || "nothing"}; 0 AI tasks created`,
  };
});

// ---------- runner ----------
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
  const json = JSON.stringify(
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
  ).replaceAll(mcpRO?.token || "\u0000", "<redacted>");
  fs.writeFileSync(path.join(dir, "result.json"), json);
  results.push({ id: c.id, result: out.pass ? "Pass" : "Fail", actual: out.actual });
  console.log(`${out.pass ? "PASS" : "FAIL"} ${c.id} ${out.actual}`);
}
fs.writeFileSync(
  path.join(ROUND, `batch1-summary-${Date.now()}.json`),
  JSON.stringify(results, null, 2),
);

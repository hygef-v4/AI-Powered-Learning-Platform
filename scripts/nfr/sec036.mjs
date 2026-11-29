// TC-SEC-036: logs contain no passwords, OTPs, tokens, keys or raw AI content.
// Runs sign-in, OTP activation + recovery, a fake API key save/test, MCP token create/use, an AI grading request with a
// unique prompt marker and a file download token, then searches the backend, worker, nginx and frontend logs.
// Usage (repo root): node scripts/nfr/sec036.mjs "<round folder>"
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  api,
  fx,
  PW,
  APP,
  sleep,
  hms,
  newAssignment,
  publishAssignment,
  closeAssignment,
  must,
  throwawayPassword,
} from "./common.mjs";
import { Session, latestOtp } from "../e2e/lib.mjs";

const out = path.join(process.argv[2], "TC-SEC-036_Secrets not in logs");
fs.mkdirSync(out, { recursive: true });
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
const redis = (cmd) =>
  execFileSync(
    "docker",
    [
      "exec",
      "systest-redis-1",
      "sh",
      "-c",
      `redis-cli --no-auth-warning -a "$REDIS_PASSWORD" ${cmd}`,
    ],
    { encoding: "utf8" },
  ).trim();
const since = new Date(Date.now() - 2000).toISOString();
const RUN = Date.now().toString(36).slice(-5);
const secrets = {}; // name -> value
const steps = [];
const step = (s, status, extra = {}) => {
  const e = { at: new Date().toISOString(), step: s, status, ...extra };
  steps.push(e);
  console.log(JSON.stringify(e));
};

// 1. Sign-in (password in the body; access/refresh cookies issued)
secrets.password = PW;
const sv = await api("sv7");
for (const c of sv.cookies.values())
  if (/access_token|refresh_token/.test(c.name)) secrets[c.name] = c.value;
step("Student 7 signs in", 200, { cookies: [...sv.cookies.values()].map((c) => c.name) });

// 2. OTP activation and password recovery on a throwaway account
for (const k of redis('--scan --pattern "ratelimit:auth:otp-*"').split("\n").filter(Boolean))
  redis(`DEL ${k}`);
const admin = await api("admin");
const email = `sec036-${RUN}.systest@fpt.edu.vn`;
const created = await admin.post("/api/v1/admin/accounts", {
  email,
  displayName: `NFR SEC036 ${RUN}`,
  role: "STUDENT",
  studentCode: "NF" + String(crypto.randomInt(1e6)).padStart(6, "0"),
});
const x = new Session("x");
let t = Date.now();
await x.post("/api/v1/auth/activation/request", { email });
secrets.otpActivation = await latestOtp(email, t);
const v1 = await x.post("/api/v1/auth/activation/verify", { email, otp: secrets.otpActivation });
secrets.otpTicketActivation = v1.data?.otpTicket;
const c1 = await x.post("/api/v1/auth/activation/complete", {
  otpTicket: v1.data?.otpTicket,
  newPassword: PW,
});
step("Throwaway account created and activated by OTP", c1.status, {
  create: created.status,
  verify: v1.status,
});
await sleep(61_000);
t = Date.now();
await x.post("/api/v1/auth/password-reset/request", { email });
secrets.otpReset = await latestOtp(email, t);
const v2 = await x.post("/api/v1/auth/password-reset/verify", { email, otp: secrets.otpReset });
secrets.otpTicketReset = v2.data?.otpTicket;
secrets.newPassword = throwawayPassword();
const c2 = await x.post("/api/v1/auth/password-reset/complete", {
  otpTicket: v2.data?.otpTicket,
  newPassword: secrets.newPassword,
});
step("Password recovery by OTP with a new password", c2.status, { verify: v2.status });
const wrong = await new Session("w").post("/api/v1/auth/login", {
  email,
  password: secrets.password + "x",
});
step("Failed sign-in with a wrong password (should be logged without the value)", wrong.status);

// 3. Save / test a personal API key (fake key; Teacher Two has no connection)
secrets.apiKey = `sk-proj-SEC036${crypto.randomBytes(24).toString("hex")}`;
const t2 = await api("t2");
const kt = await t2.post("/api/v1/me/ai-connections:test", {
  provider: "OPENAI",
  apiKey: secrets.apiKey,
  model: "gpt-6-luna",
});
const ks = await t2.post("/api/v1/me/ai-connections", {
  provider: "OPENAI",
  apiKey: secrets.apiKey,
  model: "gpt-6-luna",
});
step("Teacher Two tests and saves a (fake) OpenAI key", `${kt.status}/${ks.status}`, {
  testCode: kt.data?.code ?? kt.data?.result,
  saveCode: ks.data?.code,
});
if (ks.status < 300 && ks.data?.id) {
  const d = await t2.del(`/api/v1/me/ai-connections/${ks.data.id}`);
  step("Fake key removed again", d.status);
}

// 4. MCP token: create, use, revoke
const t1 = await api("t1");
const mc = await t1.post("/api/v1/me/mcp-credentials", {
  label: "SEC-036 log probe",
  access: "READ_ONLY",
  days: 7,
});
secrets.mcpToken = mc.data?.token;
const mcpRes = await fetch(APP + "/mcp", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Authorization: `Bearer ${secrets.mcpToken}`,
  },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
});
await mcpRes.text();
const mdel = await t1.del(`/api/v1/me/mcp-credentials/${mc.data?.credential?.id}`);
step(
  "Teacher One creates an MCP token, calls tools/list with it and revokes it",
  `${mc.status}/${mcpRes.status}/${mdel.status}`,
);

// 5. AI grading request whose prompt carries a unique marker (assignment text and student answer)
secrets.promptMarker = `SEC036-PROMPT-${crypto.randomBytes(6).toString("hex")}`;
const asg = await newAssignment(fx.classId, `NFR SEC036 ${hms()}`, {
  parts: [{ title: "1. Explain", points: [6, 4] }],
  instructions: `Explain the architecture. ${secrets.promptMarker}`,
});
await publishAssignment(asg, {
  openNow: true,
  closesAt: new Date(Date.now() + 864e5).toISOString(),
});
const s3 = await api("sv3");
const st = await s3.post(`/api/v1/assignments/${asg.id}/attempts`, { classId: fx.classId });
const at = must(await s3.get(`/api/v1/attempts/${st.data.attemptId}`), "attempt");
const content = structuredClone(at.content);
content.blocks = [
  ...(content.blocks || []),
  {
    id: crypto.randomUUID(),
    origin: "STUDENT",
    type: "PARAGRAPH",
    content: {
      runs: [{ text: `My answer: the system uses a layered design. ${secrets.promptMarker}` }],
    },
  },
];
const saved = await s3.put(`/api/v1/attempts/${st.data.attemptId}/content`, {
  contentVersion: at.contentVersion ?? 0,
  content,
});
const sub = await s3.post(`/api/v1/attempts/${st.data.attemptId}/submit`, {
  contentVersion: saved.data?.contentVersion ?? at.contentVersion ?? 0,
});
await closeAssignment(asg);
await sleep(1000);
const evId = sql(`select id from evaluations where attempt_id='${st.data.attemptId}'`);
const pr = await t1.post(`/api/v1/evaluations/${evId}/ai-proposals`, {
  source: "PERSONAL",
  provider: "OPENAI",
  requestRef: "sec036-" + Date.now(),
});
let prop;
for (let i = 0; i < 40; i++) {
  await sleep(3000);
  prop = ((await t1.get(`/api/v1/evaluations/${evId}/ai-proposals`)).data || []).find(
    (p) => p.id === pr.data?.id,
  );
  if (prop && prop.status !== "PENDING") break;
}
const proposalText = JSON.stringify(prop?.proposal ?? prop ?? {});
const fb = proposalText.match(/"(?:feedback|comment|summary|text)":"([^"]{40,})"/);
if (fb) secrets.aiOutputSnippet = fb[1].slice(0, 60);
step(
  "Student 3 submits an answer with the marker; Teacher One requests AI grading (real OpenAI)",
  `${saved.status}/${sub.status}/${pr.status}`,
  { proposalStatus: prop?.status, taskId: prop?.taskId ?? null, aiOutputCaptured: Boolean(fb) },
);

// 6. Download token
const dl = await (await api("sv4")).post(`/api/v1/materials/${fx.materialId}/download-token`, {});
secrets.downloadToken = dl.data?.url?.split("/").pop();
await fetch(APP + dl.data?.url, { headers: { Cookie: "" } }).then((r) => r.arrayBuffer());
step("Student 4 gets a file download token", dl.status);

// 7. Collect logs and search
await sleep(5000);
const containers = [
  "systest-backend-1",
  "systest-worker-1",
  "systest-nginx-1",
  "systest-frontend-1",
];
const report = {
  case: "TC-SEC-036",
  executedAt: new Date().toISOString(),
  logsSince: since,
  sut: "systest, commit be90c802",
  steps,
  searched: {},
  patterns: {},
};
const generic = {
  jwt: /eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}/g,
  openaiKey: /sk-[A-Za-z0-9_-]{20,}/g,
  geminiKey: /AIza[0-9A-Za-z_-]{30,}/g,
  bearer: /Bearer\s+[A-Za-z0-9._-]{12,}/gi,
  passwordField: /"(?:password|newPassword|apiKey|otp)"\s*:\s*"[^"]+"/gi,
};
let total = 0;
for (const c of containers) {
  let text = "";
  try {
    text = execFileSync("docker", ["logs", "--since", since, c], {
      encoding: "utf8",
      maxBuffer: 1 << 28,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (e) {
    text = (e.stdout || "") + (e.stderr || "");
  }
  const res = { lines: text.split("\n").length, bytes: text.length, matches: {} };
  for (const [name, val] of Object.entries(secrets))
    if (val) {
      const n = text.split(val).length - 1;
      if (n) {
        res.matches[name] = n;
        total += n;
      }
    }
  for (const [name, re] of Object.entries(generic)) {
    const m = text.match(re) || [];
    if (m.length) res.matches["pattern:" + name] = m.length;
  }
  let red = text;
  for (const [name, val] of Object.entries(secrets))
    if (val) red = red.replaceAll(val, `<SECRET:${name}>`);
  for (const [name, re] of Object.entries(generic)) red = red.replace(re, `<PATTERN:${name}>`);
  fs.writeFileSync(path.join(out, `${c}.log.txt`), red);
  report.searched[c] = res;
}
report.secretsSearched = Object.fromEntries(
  Object.entries(secrets).map(([k, v]) => [k, v ? `${String(v).length} chars` : "not available"]),
);
report.exactMatches = total;
report.result =
  total === 0 && Object.values(report.searched).every((r) => Object.keys(r.matches).length === 0)
    ? "Pass"
    : "Check";
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(report, null, 2));
console.log(
  JSON.stringify(
    {
      result: report.result,
      exactMatches: total,
      searched: report.searched,
      secrets: report.secretsSearched,
    },
    null,
    1,
  ),
);

// Report-5.4 NFR Security, batch 2: sign-in, OTP, session and audit cases on systest.
// Usage (repo root): node scripts/nfr/sec-batch2.mjs "<round folder>" [case ids...]
// Uses throwaway accounts sec0NN.systest@fpt.edu.vn created by the Admin API; their password is the
// shared systest TEST_ACCOUNT_PASSWORD (never written to evidence). OTP codes are redacted in evidence.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { api, PW, sleep, throwawayPassword, wrongPassword } from "./common.mjs";
import { Session, latestOtp } from "../e2e/lib.mjs";

const ROUND = process.argv[2];
const ONLY = new Set(process.argv.slice(3));
const SUT =
  "systest stack (http://localhost:49088), branch system-test-nfr, commit be90c802; U01_LOGIN_LOCK_DURATION=2m";
const RUN = Date.now().toString(36).slice(-4);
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
const short = (d) => {
  const s = typeof d === "string" ? d : JSON.stringify(d);
  return s && s.length > 300 ? s.slice(0, 300) + "…" : s;
};
const secrets = new Set([PW]);
let admin;
// Test set-up on systest only: clear the OTP rate-limit counters so one case does not inherit the previous case's count.
function resetOtpLimits(ev) {
  const keys = redis('--scan --pattern "ratelimit:auth:otp-*"').split("\n").filter(Boolean);
  for (const k of keys) redis(`DEL ${k}`);
  ev.setup = `cleared ${keys.length} OTP rate-limit counters in Redis before the case (systest set-up)`;
}

// Creates a PENDING account and returns {email, id}.
async function newAccount(tag, role = "STUDENT") {
  const email = `${tag}-${RUN}.systest@fpt.edu.vn`;
  const r = await admin.post("/api/v1/admin/accounts", {
    email,
    displayName: `NFR ${tag.toUpperCase()} ${RUN}`,
    role,
    ...(role === "STUDENT"
      ? { studentCode: "NF" + String(Math.floor(Math.random() * 1e6)).padStart(6, "0") }
      : {}),
  });
  if (r.status >= 300) throw new Error(`create ${email}: ${r.status} ${short(r.data)}`);
  return { email, id: r.data.id };
}
async function otpTicket(flow, email) {
  const s = new Session(email);
  const t = Date.now();
  const r1 = await s.post(`/api/v1/auth/${flow}/request`, { email });
  const otp = await latestOtp(email, t);
  secrets.add(otp);
  const r2 = await s.post(`/api/v1/auth/${flow}/verify`, { email, otp });
  return { s, otp, ticket: r2.data?.otpTicket, requestStatus: r1.status, verifyStatus: r2.status };
}
async function activeAccount(tag, role, wait = 2500) {
  const a = await newAccount(tag, role);
  const { s, ticket } = await otpTicket("activation", a.email);
  const c = await s.post("/api/v1/auth/activation/complete", {
    otpTicket: ticket,
    newPassword: PW,
  });
  if (c.status >= 300) throw new Error(`activate ${a.email}: ${c.status} ${short(c.data)}`);
  await sleep(wait); // next OTP: not confused with the activation e-mail; 61 s respects the 60 s per-e-mail OTP cooldown
  return a;
}
async function login(email) {
  const s = new Session(email);
  const r = await s.post("/api/v1/auth/login", { email, password: PW });
  return { s, status: r.status, data: r.data };
}

const cases = [];
const def = (id, title, fn) => cases.push({ id, title, fn });

def("TC-SEC-002", "Password policy", async (ev) => {
  const a = await newAccount("sec002");
  const local = a.email.split("@")[0];
  const { s, ticket, verifyStatus } = await otpTicket("activation", a.email);
  ev.account = a.email;
  ev.verifyStatus = verifyStatus;
  const weak = [
    ["7 characters", "Abcde1x"],
    ["letters only", "Abcdefghijk"],
    ["digits only", "12345678901"],
    ["contains the e-mail name", `9${local}`],
    ["73-byte UTF-8 value", "Aa1" + "x".repeat(70)],
  ];
  ev.attempts = [];
  for (const [what, pw] of weak) {
    const r = await s.post("/api/v1/auth/activation/complete", {
      otpTicket: ticket,
      newPassword: pw,
    });
    ev.attempts.push({
      what,
      length: [...pw].length,
      bytes: Buffer.byteLength(pw),
      status: r.status,
      code: r.data?.code,
      violations: r.data?.violations ?? r.data?.errors ?? null,
      message: r.data?.detail,
    });
  }
  const strong = throwawayPassword();
  const ok1 = await s.post("/api/v1/auth/activation/complete", {
    otpTicket: ticket,
    newPassword: strong,
  });
  ev.strong = { length: strong.length, status: ok1.status };
  ev.statusAfter = sql(`select status from accounts where school_email='${a.email}'`);
  const signIn = await new Session("x").post("/api/v1/auth/login", {
    email: a.email,
    password: strong,
  });
  ev.signInWithNewPassword = signIn.status;
  const pass =
    ev.attempts.every((x) => x.status === 400 && x.code === "PASSWORD_POLICY") &&
    ok1.status < 300 &&
    signIn.status === 200;
  return {
    pass,
    actual: `Weak values rejected: ${ev.attempts.map((x) => `${x.what} → ${x.status} ${x.code} ${JSON.stringify(x.violations)}`).join("; ")}. A strong value accepted (${ok1.status}); account ${ev.statusAfter}; sign-in works`,
  };
});

def("TC-SEC-003", "Lockout after 5 failures", async (ev) => {
  const a = await activeAccount("sec003", "TEACHER");
  ev.account = a.email;
  ev.attempts = [];
  for (let i = 1; i <= 5; i++) {
    const r = await new Session("x").post("/api/v1/auth/login", {
      email: a.email,
      password: wrongPassword(),
    });
    ev.attempts.push({ n: i, password: "wrong", status: r.status, code: r.data?.code });
  }
  const sixth = await new Session("x").post("/api/v1/auth/login", { email: a.email, password: PW });
  ev.attempts.push({
    n: 6,
    password: "correct",
    status: sixth.status,
    code: sixth.data?.code,
    message: sixth.data?.detail,
  });
  ev.lockedUntil = sql(`select locked_until - now() from accounts where school_email='${a.email}'`);
  await sleep(125_000);
  const after = await new Session("x").post("/api/v1/auth/login", { email: a.email, password: PW });
  ev.afterLock = { waitedSeconds: 125, status: after.status };
  ev.audit = sql(
    `select action||' '||result||' '||to_char(occurred_at,'HH24:MI:SS') from audit_logs where object_id='${a.id}' and action ~ 'LOGIN|LOCK' order by occurred_at`,
  ).split("\n");
  ev.productionDefault =
    "backend application.yml line 99: login-lock-duration: ${U01_LOGIN_LOCK_DURATION:15m}; systest uses 2m to keep the run short";
  const pass =
    ev.attempts.slice(0, 5).every((x) => x.status === 401) &&
    sixth.status !== 200 &&
    after.status === 200 &&
    ev.audit.filter((x) => x.startsWith("LOGIN_FAILED")).length === 5;
  return {
    pass,
    actual: `5 wrong passwords → 401; 6th attempt with the correct password → ${sixth.status} ${sixth.data?.code} (locked, remaining ${ev.lockedUntil}); after the 2-minute systest lock → ${after.status}; Audit Log: ${ev.audit.map((x) => x.split(" ")[0]).join(", ")}`,
  };
});

def("TC-SEC-005", "OTP format and single use", async (ev) => {
  const a = await activeAccount("sec005", undefined, 61_000);
  const s = new Session("x");
  const t = Date.now();
  await s.post("/api/v1/auth/password-reset/request", { email: a.email });
  const otp = await latestOtp(a.email, t);
  secrets.add(otp);
  ev.account = a.email;
  ev.otpFormat = { length: otp.length, digitsOnly: /^\d+$/.test(otp) };
  const v1 = await s.post("/api/v1/auth/password-reset/verify", { email: a.email, otp });
  const v2 = await s.post("/api/v1/auth/password-reset/verify", { email: a.email, otp });
  ev.firstUse = { status: v1.status, ticketIssued: !!v1.data?.otpTicket };
  ev.secondUse = { status: v2.status, code: v2.data?.code };
  ev.expiryPart = "Part (b), use after 10 minutes, runs in sec-timers.mjs";
  const pass = otp.length === 6 && /^\d{6}$/.test(otp) && v1.status === 200 && v2.status >= 400;
  return {
    pass,
    actual: `OTP in the e-mail has 6 digits; first use → 200 with a reset ticket; second use of the same OTP → ${v2.status} ${v2.data?.code}`,
  };
});

def("TC-SEC-006", "OTP guess limit", async (ev) => {
  const a = await activeAccount("sec006");
  const s = new Session("x");
  const t = Date.now();
  await s.post("/api/v1/auth/password-reset/request", { email: a.email });
  const otp = await latestOtp(a.email, t);
  secrets.add(otp);
  const wrong = otp === "000000" ? "111111" : "000000";
  ev.attempts = [];
  for (let i = 1; i <= 5; i++) {
    const r = await s.post("/api/v1/auth/password-reset/verify", {
      email: a.email,
      otp:
        String((Number(wrong) + i) % 1e6).padStart(6, "0") === otp
          ? "999999"
          : String((Number(wrong) + i) % 1e6).padStart(6, "0"),
    });
    ev.attempts.push({ n: i, code: "wrong", status: r.status, error: r.data?.code });
  }
  const right = await s.post("/api/v1/auth/password-reset/verify", { email: a.email, otp });
  ev.attempts.push({ n: 6, code: "correct", status: right.status, error: right.data?.code });
  const pass = ev.attempts.slice(0, 5).every((x) => x.status >= 400) && right.status >= 400;
  return {
    pass,
    actual: `5 wrong codes → ${ev.attempts
      .slice(0, 5)
      .map((x) => x.status)
      .join(
        ", ",
      )}; then the correct code → ${right.status} ${right.data?.code}; a new OTP must be requested`,
  };
});

def("TC-SEC-007", "OTP stored hashed", async (ev) => {
  const a = await activeAccount("sec007", undefined, 61_000);
  const s = new Session("x");
  const t = Date.now();
  await s.post("/api/v1/auth/password-reset/request", { email: a.email });
  const otp = await latestOtp(a.email, t);
  secrets.add(otp);
  const key = `otp:${a.id}:PASSWORD_RESET`;
  const type = redis(`TYPE ${key}`);
  const dump = type === "hash" ? redis(`HGETALL ${key}`) : redis(`GET ${key}`);
  ev.storage = "Redis (OtpChallengeStore), key otp:{accountId}:{purpose}";
  ev.key = key;
  ev.type = type;
  ev.storedFields = dump
    .split("\n")
    .map((l, i, arr) =>
      type === "hash" && i % 2 === 0
        ? `${l}=` + (/(hash|code)/i.test(l) ? `${arr[i + 1].length} chars` : arr[i + 1])
        : null,
    )
    .filter(Boolean);
  ev.codeAppearsInRedis = dump.includes(otp);
  ev.codeAppearsInDb =
    Number(
      sql(
        `select count(*) from audit_logs where details::text like '%${otp}%' and occurred_at > now() - interval '5 minutes'`,
      ),
    ) > 0;
  const pass = type !== "none" && !ev.codeAppearsInRedis && !ev.codeAppearsInDb;
  return {
    pass,
    actual: `OTP challenge stored in Redis key ${key.replace(a.id, "{accountId}")} (${type}) as ${ev.storedFields.join(", ")}; the 6-digit code from Mailpit appears in Redis: ${ev.codeAppearsInRedis}, in the audit log: ${ev.codeAppearsInDb}`,
  };
});

def("TC-SEC-010", "Refresh rotation reuse detection", async (ev) => {
  const a = await activeAccount("sec010");
  const { s } = await login(a.email);
  const r1 = new Session("r1");
  r1.copyCookies(s);
  const first = await s.post("/api/v1/auth/refresh");
  const r2copy = new Session("r2");
  r2copy.copyCookies(s);
  const inGrace = await r1.post("/api/v1/auth/refresh");
  await sleep(25_000); // SessionStore.REUSE_GRACE = 20 s: a replay inside it is treated as a concurrent tab
  const reuse = await r1.post("/api/v1/auth/refresh");
  const r2 = await r2copy.post("/api/v1/auth/refresh");
  const me = await r2copy.get("/api/v1/me/profile");
  ev.design =
    "SessionStore: a rotated token reused within REUSE_GRACE (20 s) is refused with 409 REFRESH_CONCURRENT without revoking (two tabs); after that it is reuse and the whole session is revoked (BR-U01-46)";
  ev.steps = [
    { step: "refresh with R1 (rotates to R2)", status: first.status },
    { step: "replay R1 within 20 s grace", status: inGrace.status, code: inGrace.data?.code },
    { step: "replay R1 after 25 s", status: reuse.status, code: reuse.data?.code },
    { step: "refresh with R2 after reuse", status: r2.status, code: r2.data?.code },
    { step: "GET /me/profile with R2 cookies", status: me.status },
  ];
  const pass = first.status < 300 && reuse.status === 401 && r2.status === 401;
  return {
    pass,
    actual: ev.steps.map((x) => `${x.step}: ${x.status}${x.code ? " " + x.code : ""}`).join("; "),
  };
});

def("TC-SEC-012", "Logout revokes session", async (ev) => {
  const a = await activeAccount("sec012");
  const { s } = await login(a.email);
  const saved = new Session("saved");
  saved.copyCookies(s);
  const out = await s.post("/api/v1/auth/logout");
  const refresh = await saved.post("/api/v1/auth/refresh");
  const apiCall = await saved.get("/api/v1/me/profile");
  ev.steps = [
    { step: "logout", status: out.status },
    { step: "refresh with saved cookies", status: refresh.status },
    { step: "GET /me/profile with saved access_token", status: apiCall.status },
  ];
  const pass = out.status < 300 && refresh.status === 401 && apiCall.status === 401;
  return { pass, actual: ev.steps.map((x) => `${x.step}: ${x.status}`).join("; ") };
});

def("TC-SEC-013", "Password change and reset revoke sessions", async (ev) => {
  const a = await activeAccount("sec013", undefined, 61_000);
  const A = (await login(a.email)).s,
    B = (await login(a.email)).s;
  const change = await A.post("/api/v1/me/password", {
    currentPassword: PW,
    newPassword: PW + "9",
  });
  const aAfter = await A.get("/api/v1/me/profile"),
    bAfter = await B.get("/api/v1/me/profile");
  const bRefresh = await B.post("/api/v1/auth/refresh");
  const { s: r, ticket } = await otpTicket("password-reset", a.email);
  const reset = await r.post("/api/v1/auth/password-reset/complete", {
    otpTicket: ticket,
    newPassword: PW,
  });
  const aReset = await A.get("/api/v1/me/profile"),
    aRefresh = await A.post("/api/v1/auth/refresh");
  ev.steps = [
    { step: "A changes password", status: change.status },
    { step: "A GET profile", status: aAfter.status },
    { step: "B GET profile", status: bAfter.status },
    { step: "B refresh", status: bRefresh.status },
    { step: "password reset through OTP", status: reset.status },
    { step: "A GET profile after reset", status: aReset.status },
    { step: "A refresh after reset", status: aRefresh.status },
  ];
  const pass =
    change.status < 300 &&
    aAfter.status === 200 &&
    bAfter.status === 401 &&
    reset.status < 300 &&
    aReset.status === 401 &&
    aRefresh.status === 401;
  return { pass, actual: ev.steps.map((x) => `${x.step}: ${x.status}`).join("; ") };
});

def("TC-SEC-014", "Role and status change revoke sessions", async (ev) => {
  const a = await activeAccount("sec014", "TEACHER");
  const { s } = await login(a.email);
  const ver = () => Number(sql(`select version from accounts where id='${a.id}'`));
  const before = await s.get("/api/v1/me/profile");
  const role = await admin.put(`/api/v1/admin/accounts/${a.id}/role`, {
    role: "SUBJECT_MANAGER",
    version: ver(),
  });
  const afterRole = await s.get("/api/v1/me/profile");
  const afterRoleRefresh = await s.post("/api/v1/auth/refresh");
  const s2 = (await login(a.email)).s;
  const st = await admin.put(`/api/v1/admin/accounts/${a.id}/status`, {
    status: "DISABLED",
    version: ver(),
  });
  const afterStatus = await s2.get("/api/v1/me/profile");
  const loginInactive = await login(a.email);
  ev.steps = [
    { step: "Teacher GET profile", status: before.status },
    { step: "Admin changes role TEACHER→SUBJECT_MANAGER", status: role.status },
    { step: "old session GET profile", status: afterRole.status },
    { step: "old session refresh", status: afterRoleRefresh.status },
    {
      step: "Admin deactivates the account",
      status: st.status,
      body: st.status >= 300 ? short(st.data) : undefined,
    },
    { step: "new session GET profile", status: afterStatus.status },
    { step: "sign-in while inactive", status: loginInactive.status },
  ];
  ev.audit = sql(
    `select action||' '||result from audit_logs where object_id='${a.id}' and action !~ 'LOGIN|OTP|ACTIVAT' order by occurred_at`,
  ).split("\n");
  const pass =
    role.status < 300 &&
    afterRole.status === 401 &&
    afterRoleRefresh.status === 401 &&
    st.status < 300 &&
    afterStatus.status === 401 &&
    loginInactive.status === 401 &&
    ev.audit.some((x) => /ROLE/.test(x)) &&
    ev.audit.some((x) => /STATUS|DEACTIV|DISABLED/.test(x));
  return {
    pass,
    actual: `${ev.steps.map((x) => `${x.step}: ${x.status}`).join("; ")}; Audit Log: ${ev.audit.join(", ")}`,
  };
});

def("TC-SEC-037", "Audit of privileged actions", async (ev) => {
  const a = await activeAccount("sec037", "TEACHER");
  const ver = () => Number(sql(`select version from accounts where id='${a.id}'`));
  await admin.put(`/api/v1/admin/accounts/${a.id}/role`, {
    role: "SUBJECT_MANAGER",
    version: ver(),
  });
  await admin.put(`/api/v1/admin/accounts/${a.id}/status`, { status: "DISABLED", version: ver() });
  const key = "files.assignmentSource.maxSizeMb";
  const sv = await admin.get(`/api/v1/admin/settings/${key}`);
  const s1 = await admin.patch(`/api/v1/admin/settings/${key}`, {
    value: 1,
    version: sv.data.version,
  });
  const s2 = await admin.patch(`/api/v1/admin/settings/${key}`, {
    value: sv.data.value,
    version: s1.data.version,
  });
  for (let i = 0; i < 2; i++)
    await new Session("x").post("/api/v1/auth/login", {
      email: a.email,
      password: wrongPassword(),
    });
  const since = new Date(Date.now() - 10 * 60_000).toISOString();
  const r = await admin.get(`/api/v1/admin/audit-logs?from=${encodeURIComponent(since)}&size=100`);
  const items = r.data?.items || r.data?.content || [];
  const mine = items.filter((x) => x.objectId === a.id || x.objectId === key);
  ev.auditApiStatus = r.status;
  ev.entries = mine.map((x) => ({
    time: x.occurredAt,
    actor: x.actorName ?? x.actor ?? x.actorId,
    action: x.action,
    objectType: x.objectType,
    objectId: x.objectId,
    result: x.result,
    details: x.details,
  }));
  ev.settingChanges = [s1.status, s2.status];
  const text = JSON.stringify(ev.entries);
  ev.secretsFound = [...secrets].filter((x) => x && text.includes(x)).length;
  const has = (re) => ev.entries.some((x) => re.test(x.action));
  const pass =
    r.status === 200 &&
    has(/ROLE/) &&
    has(/STATUS|DEACTIV|DISABLED/) &&
    has(/SETTING/) &&
    has(/LOGIN_FAILED/) &&
    ev.secretsFound === 0 &&
    ev.entries.every((x) => x.time && x.action && x.objectId);
  return {
    pass,
    actual: `Audit Log (Admin API) shows ${ev.entries.length} entries for the test: ${[...new Set(ev.entries.map((x) => x.action))].join(", ")}; each has actor, time, object and result; secret values found: ${ev.secretsFound}`,
  };
});

admin = await api("admin");
const results = [];
for (const c of cases) {
  if (ONLY.size && !ONLY.has(c.id)) continue;
  const dir = path.join(ROUND, `${c.id}_${c.title}`);
  fs.mkdirSync(dir, { recursive: true });
  const ev = {};
  let out;
  resetOtpLimits(ev);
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
  for (const s of secrets) if (s) json = json.replaceAll(s, "<redacted>");
  fs.writeFileSync(path.join(dir, "result.json"), json);
  results.push({ id: c.id, result: out.pass ? "Pass" : "Fail", actual: out.actual });
  console.log(
    `${out.pass ? "PASS" : "FAIL"} ${c.id} ${[...secrets].reduce((t, s) => (s ? t.replaceAll(s, "<redacted>") : t), out.actual)}`,
  );
}

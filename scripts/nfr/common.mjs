// Shared set-up for the Report-5.2 manual case scripts on the systest stack.
// Run scripts from the repo root after: . scripts/nfr/systest/e2e-env.ps1
import { statePath } from "./state.mjs";
import fs from "node:fs";
import crypto from "node:crypto";
// Without e2e-env.ps1, load the same few variables from the stack env file (values are never printed).
if (!process.env.TEST_ACCOUNT_PASSWORD) {
  for (const line of fs.readFileSync(statePath("stack.env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^(TEST_ACCOUNT_PASSWORD|U01_BOOTSTRAP_ADMIN_EMAIL)=(.*)$/);
    if (m) process.env[m[1]] = m[2];
  }
  process.env.E2E_BASE_URL ??= "http://localhost:49088";
  process.env.E2E_MAILPIT_URL ??= "http://localhost:49025";
}
const { launch } = await import("./cdp.mjs");
const { Session } = await import("../e2e/lib.mjs");

export const APP = "http://localhost:49088",
  MAIL = "http://localhost:49025";
export const PW = process.env.TEST_ACCOUNT_PASSWORD;
export const ADMIN = process.env.U01_BOOTSTRAP_ADMIN_EMAIL;
export const fx = JSON.parse(fs.readFileSync(statePath("fixtures.json"), "utf8"));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Mật khẩu hợp lệ dùng một lần cho tài khoản test vừa tạo trên systest; sinh lúc chạy, không ghi vào bằng chứng. */
export const throwawayPassword = () => `Aa1${crypto.randomBytes(6).toString("hex")}`;
/** Giá trị sai cố ý cho các case đăng nhập thất bại. */
export const wrongPassword = () => `wrong-${crypto.randomBytes(4).toString("hex")}`;
export const email = (role) =>
  role === "admin" ? ADMIN : role.includes("@") ? role : `${role}.systest@fpt.edu.vn`;
export const NAMES = {
  admin: "System Test Admin",
  sm1: "Subject Manager One",
  t1: "Teacher One",
  t2: "Teacher Two",
  sv1: "Student One",
  sv2: "Student Two",
  sv3: "Student Three",
  sv4: "Student Four",
  sv5: "Student Five",
  sv6: "Student Six",
};
export const today = () => new Date().toISOString().slice(0, 10);
export const ddmm = () => {
  const d = new Date();
  return String(d.getUTCDate()).padStart(2, "0") + String(d.getUTCMonth() + 1).padStart(2, "0");
};
export const hms = () => new Date().toISOString().slice(11, 19).replace(/:/g, "");
export const STACK_DEVIATION =
  "URLs are those of the systest stack (app :49088, Mailpit :49025) instead of :8088 / :8025; same compose files and commit.";
export const FIX_SUT =
  "Commit e781ca66 plus the two fix commits of PR #122 (KAN-215) and PR #123 (KAN-216), image platform-backend:systest-fix for backend and worker; frontend unchanged (platform-frontend:systest)";

let nextPort = 49300 + (process.pid % 1400) * 10;
// Returns the next port that nothing listens on, so runs in parallel never share a debugging port.
async function freePort() {
  const net = await import("node:net");
  for (;;) {
    const p = nextPort++;
    const ok = await new Promise((res) => {
      const srv = net
        .createServer()
        .once("error", () => res(false))
        .once("listening", () => srv.close(() => res(true)))
        .listen(p, "127.0.0.1");
    });
    if (ok) return p;
  }
}
const opened = [];
// Launches a fresh headless Chrome profile and signs in as the role (unless signIn is false).
export async function browser(role, { signIn = true, name, args = [] } = {}) {
  const page = await launch(`${name ?? role}-${process.pid}`, { port: await freePort(), args });
  opened.push(page);
  if (signIn) await page.signIn(APP, email(role), PW);
  return page;
}
export async function closeAll() {
  for (const p of opened.splice(0)) {
    await Promise.race([p.close(), sleep(4000)]);
    try {
      p.proc.kill();
    } catch {}
  }
}

// API session for set-up and read-back (same REST API the web UI calls).
export async function api(role) {
  const s = new Session(role);
  await s.login(email(role), PW);
  return s;
}
export const items = (d) => d?.items || d?.content || (Array.isArray(d) ? d : []);
export function must(r, what) {
  if (r.status >= 300)
    throw new Error(`${what}: HTTP ${r.status} ${JSON.stringify(r.data).slice(0, 400)}`);
  return r.data;
}

// Set-up helpers through the REST API (the same calls the web forms make).
export async function newSubject(code, name, managerKey = "sm1") {
  const adm = await api("admin");
  return must(
    await adm.post("/api/v1/admin/subjects", {
      code,
      name,
      description: `${name} (Report-5.2 set-up)`,
      managerId: fx.accounts[managerKey].id,
    }),
    "create subject " + code,
  );
}
// A student can be in one active class per subject: remove the student from other classes of the subject (status REMOVED).
export async function releaseFromSubject(studentKey, subjectId, managerKey = "sm1") {
  const sm = await api(managerKey);
  const { execFileSync } = await import("node:child_process");
  const ids = execFileSync(
    "docker",
    [
      "exec",
      "systest-postgres-1",
      "psql",
      "-U",
      "postgres",
      "-d",
      "platform",
      "-At",
      "-c",
      `select e.class_id from enrollments e join course_classes c on c.id = e.class_id where e.account_id = '${fx.accounts[studentKey].id}' and e.status = 'ACTIVE' and c.subject_id = '${subjectId}'`,
    ],
    { encoding: "utf8" },
  )
    .split("\n")
    .filter(Boolean);
  for (const cid of ids)
    must(
      await sm.put(
        `/api/v1/manager/classes/${cid}/enrollments/${fx.accounts[studentKey].id}/status`,
        { status: "REMOVED" },
      ),
      "release " + studentKey,
    );
  return ids.length;
}
// Creates a class taught by teacherKey; open: true opens it; students: fixture keys to enroll.
export async function newClass(
  subjectId,
  code,
  { teacherKey = "t1", managerKey = "sm1", open = false, students = [] } = {},
) {
  const sm = await api(managerKey);
  let cls = must(
    await sm.post("/api/v1/manager/classes", {
      subjectId,
      code,
      name: `${code} class`,
      description: "Report-5.2 set-up",
      startsOn: today(),
      teacherId: fx.accounts[teacherKey].id,
    }),
    "create class " + code,
  );
  if (open)
    cls = must(
      await sm.put(`/api/v1/manager/classes/${cls.id}/status`, {
        status: "OPEN",
        version: cls.version,
      }),
      "open class " + code,
    );
  for (const k of students) {
    const r = must(
      await sm.post(`/api/v1/manager/classes/${cls.id}/enrollments`, {
        accountId: fx.accounts[k].id,
      }),
      `enroll ${k}`,
    );
    if (!/ENROLLED|RESTORED/.test(r?.result ?? "")) throw new Error(`enroll ${k}: ${r?.result}`);
  }
  return cls;
}

// Assignment set-up through the REST calls the assignment editor makes (create, skeleton, rubric per part).
// parts: [{ title, points: [p1, p2] }] -> one HEADING per part, one rubric criterion per part with one item per point value.
export async function newAssignment(
  classId,
  title,
  {
    teacherKey = "t1",
    submissionMode = "INDIVIDUAL",
    gradingMode = "GRADED",
    parts = [{ title: "1. Answer", points: [6, 4] }],
    instructions = "Answer every part.",
  } = {},
) {
  const T = await api(teacherKey);
  const a = must(
    await T.post(`/api/v1/classes/${classId}/assignments`, {
      submissionMode,
      gradingMode,
      diagramEnabled: false,
      title,
    }),
    "create assignment",
  );
  const uuid = () => crypto.randomUUID();
  const blocks = [
    {
      id: uuid(),
      origin: "TEACHER",
      type: "PARAGRAPH",
      content: { runs: [{ text: instructions }] },
    },
    ...parts.map((p) => ({
      id: uuid(),
      origin: "TEACHER",
      type: "HEADING",
      content: { style: "H1", text: p.title },
    })),
  ];
  let d = must(await T.get(`/api/v1/assignments/${a.id}`), "detail");
  must(
    await T.put(`/api/v1/assignments/${a.id}/skeleton`, {
      version: d.version,
      skeleton: { blocks },
      instructions,
      fromDocx: false,
    }),
    "skeleton",
  );
  d = must(await T.get(`/api/v1/assignments/${a.id}`), "detail");
  for (const [i, part] of (d.parts || []).entries()) {
    const cur = must(await T.get(`/api/v1/assignments/${a.id}`), "detail");
    const pts = parts[i]?.points ?? [5];
    must(
      await T.put(`/api/v1/assignments/${a.id}/parts/${part.partId ?? part.id}/rubric`, {
        version: cur.version,
        criteria: pts.map((p, k) => ({
          criterionId: uuid(),
          title: `Criterion ${k + 1}`,
          description: "",
          kind: "TEXT",
          items: [{ itemId: uuid(), text: `Meets requirement ${k + 1}`, points: p }],
        })),
      }),
      "rubric",
    );
  }
  return { T, id: a.id, detail: () => T.get(`/api/v1/assignments/${a.id}`).then((r) => r.data) };
}
// Finalize ("Complete") and publish through the API. schedule: { openNow, opensAt, closesAt, lateUntil, maxAttempts }.
export async function publishAssignment(asg, schedule) {
  let d = await asg.detail();
  if (d.status === "DRAFT") {
    must(
      await asg.T.post(`/api/v1/assignments/${asg.id}/review`, { version: d.version }),
      "finalize",
    );
    d = await asg.detail();
  }
  return must(
    await asg.T.post(`/api/v1/assignments/${asg.id}/publish`, {
      version: d.version,
      maxAttempts: null,
      confirmUngroupedStudents: true,
      ...schedule,
    }),
    "publish",
  );
}

// Student work through the web UI: start, write one answer per part, submit (submitting saves first).
export async function submitViaUi(s, assignmentId, classId, answers) {
  await s.goto(APP + `/my-assignments/${assignmentId}?classId=${classId}`);
  await s.waitControl("Start working", 30000);
  await s.click("Start working");
  for (let i = 0; i < 40 && !/\/attempts\//.test(await s.url()); i++) await sleep(500);
  for (const a of answers) {
    await s.waitControl("Write in this part", 30000);
    await s.click("Write in this part");
    await sleep(500);
    for (const ch of a) {
      await s.send("Input.insertText", { text: ch });
      await sleep(8);
    }
    await sleep(400);
  }
  await s.click("Submit");
  await sleep(800);
  const from = s.events.length;
  await s.click("Submit", { last: true });
  const r = await s.nextResponse(/\/submit$/, from);
  await sleep(1500);
  return { attemptUrl: await s.url(), status: r?.status };
}
// Close submissions early through the API (same call as "Close submissions").
export async function closeAssignment(asg) {
  const d = await asg.detail();
  return must(
    await asg.T.post(`/api/v1/assignments/${asg.id}/close`, { version: d.version }),
    "close",
  );
}

// Teacher grading through the web UI: gradebook tab -> assignment -> the student's row "Grade" -> points per rubric item -> save;
// publish: true also clicks "Publish grade" and "Confirm" in the dialog. Returns { gradeUrl, save, publish } (HTTP statuses).
export async function gradeViaUi(
  t,
  classId,
  title,
  studentName,
  points,
  { comment, publish = true } = {},
) {
  await t.goto(APP + `/teaching/classes/${classId}?tab=gradebook`);
  await t.waitControl(`${title}\nIndividual`, 30000).catch(() => {});
  await t.click(title, { exact: false });
  await sleep(2500);
  await t.eval(
    `[...document.querySelectorAll('tr')].find((r) => r.innerText.includes(${JSON.stringify(studentName)}))?.querySelector('[aria-label=Grade]')?.click()`,
  );
  await t.waitControl("Save changes", 30000);
  await sleep(1500);
  const gradeUrl = await t.url();
  for (const [i, p] of points.entries())
    await t.fill(`Points for item Meets requirement ${i + 1}`, String(p));
  if (comment) await t.fill("Overall comments", comment);
  await sleep(500);
  let from = t.events.length;
  await t.click("Save changes");
  const save = (await t.nextResponse(/\/evaluations\//, from))?.status;
  await sleep(1500);
  let pub;
  if (publish) {
    await t.click("Publish grade");
    await t.waitControl("Confirm", 15000);
    await sleep(500);
    from = t.events.length;
    await t.click("Confirm", { last: true });
    pub = (await t.nextResponse(/evaluations:publish/, from))?.status;
    await sleep(2000);
    await t.click("Close", { last: true }).catch(() => {});
    await sleep(500);
  }
  return { gradeUrl, save, publish: pub };
}

// Newest Mailpit messages to an address created after a time.
export async function mails(to, afterMs = 0) {
  const list = await (
    await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent("to:" + to)}&limit=50`)
  ).json();
  return (list.messages || []).filter((m) => new Date(m.Created).getTime() >= afterMs);
}
export async function mailText(id) {
  return await (await fetch(`${MAIL}/api/v1/message/${id}`)).json();
}
export const mailLine = (m) =>
  `${m.Created.slice(0, 19)}Z  to ${m.To.map((t) => t.Address).join(", ")}  "${m.Subject}"`;

// Runs the body with an Evidence object and always finishes it and closes browsers.
export async function run(ev, body) {
  let error;
  try {
    await body();
  } catch (e) {
    error = e;
    console.error(e.stack || e.message);
    // Debug aid: screenshot of every open page into detail\ when a case stops.
    for (const [i, p] of opened.entries()) {
      try {
        await ev.shot(p, `error-page-${i + 1}`, "page when the script stopped", { key: false });
      } catch {
        /* closed */
      }
    }
  } finally {
    ev.finish(error);
    await closeAll();
  }
}

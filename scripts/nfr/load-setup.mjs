// Load-test set-up on systest (Report-5.4 Performance) + TC-PERF-013 import timings.
// Creates subject NFRLOAD, imports 500 questions (timed), validates a 1,000-account Excel (timed), creates class LOAD200,
// enrolls 200 seeded load students by e-mail (timed), activates 200 questions, builds a 200-question quiz, 30 assignments
// and a file material. Writes load-ids.json (NFR_STATE_DIR) and the PERF-013 result.
// Usage (repo root): node scripts/nfr/load-setup.mjs "<perf round folder>"
import { statePath } from "./state.mjs";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { api, fx, APP, sleep, today, newAssignment, publishAssignment, must } from "./common.mjs";

const require = createRequire(import.meta.url);
const XLSX = require("../../frontend/node_modules/xlsx");
const out = path.join(process.argv[2], "TC-PERF-013_Bulk imports");
fs.mkdirSync(out, { recursive: true });
const idsFile = statePath("load-ids.json");
const ids = fs.existsSync(idsFile) ? JSON.parse(fs.readFileSync(idsFile, "utf8")) : {};
const save = () => fs.writeFileSync(idsFile, JSON.stringify(ids, null, 2));
const log = (...a) => console.log(new Date().toISOString(), ...a);
const xlsx = (rows, sheet = "Sheet1") => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), sheet);
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
};
async function upload(sess, url, buf, name) {
  const form = new FormData();
  form.append(
    "file",
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    name,
  );
  const t0 = performance.now();
  const r = await fetch(APP + url, {
    method: "POST",
    body: form,
    headers: {
      Cookie: sess.cookieHeader("/api/v1/"),
      "X-XSRF-TOKEN": decodeURIComponent(sess.jar.get("XSRF-TOKEN") || ""),
    },
  });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, ms: Math.round(performance.now() - t0), data };
}
const perf013 = ids.perf013 ?? {};

const admin = await api("admin"),
  sm = await api("sm1"),
  t1 = await api("t1");
// 1. Subject
if (!ids.subjectId) {
  const s = must(
    await admin.post("/api/v1/admin/subjects", {
      code: "LDT500",
      name: "NFR Load Test Subject",
      description: "Report-5.4 performance set-up",
      managerId: fx.accounts.sm1.id,
    }),
    "subject",
  );
  ids.subjectId = s.id;
  save();
  log("subject", s.id);
}
// 2. PERF-013 (b) question import: 500 MCQ rows, Subject Manager One
if (!perf013.questions) {
  const rows = Array.from({ length: 500 }, (_, i) => ({
    noi_dung: `Load question ${i + 1}: which layer handles HTTP requests in design ${i + 1}?`,
    loai: "MCQ_SINGLE",
    lua_chon_1: `Controller ${i + 1}`,
    lua_chon_2: `Repository ${i + 1}`,
    lua_chon_3: `Entity ${i + 1}`,
    lua_chon_4: `Database ${i + 1}`,
    dap_an_dung: "1",
    giai_thich: "Controllers receive requests.",
    diem: 1,
    do_kho: "EASY",
    tag: "load",
  }));
  const buf = xlsx(rows);
  fs.writeFileSync(path.join(out, "questions-500.xlsx"), buf);
  const r = await upload(
    sm,
    `/api/v1/subjects/${ids.subjectId}/questions:import?dryRun=false`,
    buf,
    "questions-500.xlsx",
  );
  perf013.questions = {
    rows: 500,
    bytes: buf.length,
    status: r.status,
    ms: r.ms,
    summary: JSON.stringify(r.data).slice(0, 300),
  };
  log("question import", r.status, r.ms, "ms");
  ids.perf013 = perf013;
  save();
}
// 3. PERF-013 (a) account import validation: 1,000 rows, Admin
if (!perf013.accounts) {
  const rows = Array.from({ length: 1000 }, (_, i) => ({
    email: `import${String(i + 1).padStart(4, "0")}.systest@fpt.edu.vn`,
    display_name: `Import Student ${i + 1}`,
    role: "STUDENT",
    student_code: `IM${String(i + 1).padStart(6, "0")}`,
  }));
  const buf = xlsx(rows);
  fs.writeFileSync(path.join(out, "accounts-1000.xlsx"), buf);
  const r = await upload(
    admin,
    "/api/v1/admin/accounts/imports:validate",
    buf,
    "accounts-1000.xlsx",
  );
  perf013.accounts = {
    rows: 1000,
    bytes: buf.length,
    status: r.status,
    ms: r.ms,
    validCount: r.data?.validCount,
    rejectedCount: r.data?.rejectedCount,
  };
  log("account validate", r.status, r.ms, "ms", r.data?.validCount, r.data?.rejectedCount);
  ids.perf013 = perf013;
  save();
}
// 4. Class LOAD200 + PERF-013 (c) enrollment of 200 e-mails
if (!ids.classId) {
  let cls = must(
    await sm.post("/api/v1/manager/classes", {
      subjectId: ids.subjectId,
      code: "LDT500-C200",
      name: "NFR Load 200 class",
      description: "Report-5.4 performance set-up",
      startsOn: today(),
      teacherId: fx.accounts.t1.id,
    }),
    "class",
  );
  cls = must(
    await sm.put(`/api/v1/manager/classes/${cls.id}/status`, {
      status: "OPEN",
      version: cls.version,
    }),
    "open class",
  );
  ids.classId = cls.id;
  save();
  log("class", cls.id);
}
if (!perf013.enrollment) {
  const text = Array.from(
    { length: 200 },
    (_, i) => `load${String(i + 1).padStart(4, "0")}.systest@fpt.edu.vn`,
  ).join("\n");
  const t0 = performance.now();
  const r = await sm.post(`/api/v1/manager/classes/${ids.classId}/enrollments:batch`, { text });
  const ms = Math.round(performance.now() - t0);
  const results = Array.isArray(r.data) ? r.data : [];
  const byResult = results.reduce(
    (a, x) => ((a[x.result ?? x.outcome ?? "?"] = (a[x.result ?? x.outcome ?? "?"] || 0) + 1), a),
    {},
  );
  perf013.enrollment = { emails: 200, status: r.status, ms, byResult };
  log("enrollment", r.status, ms, "ms", JSON.stringify(byResult));
  ids.perf013 = perf013;
  save();
}
fs.writeFileSync(
  path.join(out, "result.json"),
  JSON.stringify(
    {
      case: "TC-PERF-013",
      executedAt: new Date().toISOString(),
      sut: "systest, commit be90c802, API calls of the import screens (timed client-side, includes upload)",
      ...perf013,
    },
    null,
    2,
  ),
);

// 5. Activate 200 imported questions and build a 200-question quiz
if (!ids.quizId) {
  const list = [];
  for (let page = 0; list.length < 500 && page < 10; page++) {
    const r = must(
      await sm.get(`/api/v1/subjects/${ids.subjectId}/questions?page=${page}&size=100`),
      "questions",
    );
    const items = r.items ?? r.content ?? r;
    if (!items.length) break;
    list.push(...items);
  }
  const drafts = list.filter((q) => q.status === "DRAFT").slice(0, 200);
  if (drafts.length)
    log(
      "activate",
      (
        await sm.post(`/api/v1/subjects/${ids.subjectId}/questions:activate`, {
          items: drafts.map((q) => ({ id: q.id, version: q.version })),
        })
      ).status,
      drafts.length,
    );
  const active = [];
  for (let page = 0; page < 10; page++) {
    const r = must(
      await sm.get(
        `/api/v1/subjects/${ids.subjectId}/questions?page=${page}&size=100&status=ACTIVE`,
      ),
      "active",
    );
    const items = (r.items ?? r.content ?? r).filter((q) => q.status === "ACTIVE");
    active.push(...items);
    if ((r.items ?? r.content ?? r).length < 100) break;
  }
  log("active questions", active.length);
  const existing = (await t1.get(`/api/v1/classes/${ids.classId}/quizzes`)).data?.find?.(
    (x) => (x.title ?? x.quiz?.title) === "NFR Load Quiz 200",
  );
  let q = existing
    ? { id: existing.id ?? existing.quizId, version: existing.version }
    : must(
        await t1.post(`/api/v1/classes/${ids.classId}/quizzes`, { title: "NFR Load Quiz 200" }),
        "quiz",
      ).quiz;
  if (q.version === undefined)
    q = must(await t1.get(`/api/v1/quizzes/${q.id}`), "quiz detail").quiz;
  q = must(
    await t1.patch(`/api/v1/quizzes/${q.id}`, {
      title: "NFR Load Quiz 200",
      instructions: "Load test quiz",
      activityMonitoringEnabled: false,
      version: q.version,
      settings: {
        shuffleQuestions: false,
        shuffleOptions: false,
        timeLimitMinutes: 120,
        maxAttempts: 10,
        showScoreAfterSubmit: true,
        showCorrectAnswers: false,
      },
    }),
    "quiz settings",
  ).quiz;
  q = must(
    await t1.put(`/api/v1/quizzes/${q.id}/items`, {
      version: q.version,
      items: active.slice(0, 200).map((x) => ({ questionId: x.id, points: 1 })),
    }),
    "quiz items",
  ).quiz;
  q = must(
    await t1.post(`/api/v1/quizzes/${q.id}/publish`, { version: q.version }),
    "quiz publish",
  ).quiz;
  ids.quizId = q.id;
  save();
  log("quiz", q.id, q.status);
}
// 6. 30 published assignments (one part, rubric 6 + 4 points)
ids.assignments ??= [];
for (let i = ids.assignments.length; i < 30; i++) {
  const a = await newAssignment(
    ids.classId,
    `NFR Load assignment ${String(i + 1).padStart(2, "0")}`,
    { parts: [{ title: "1. Answer", points: [6, 4] }] },
  );
  await publishAssignment(a, {
    openNow: true,
    closesAt: new Date(Date.now() + 7 * 864e5).toISOString(),
    maxAttempts: 3,
  });
  ids.assignments.push(a.id);
  save();
  log("assignment", i + 1, a.id);
}
// 7. A file material in the class (for the material list and download token)
if (!ids.moduleId) {
  const mod = must(
    await sm.post(`/api/v1/subjects/${ids.subjectId}/modules`, { title: "NFR Load module" }),
    "module",
  );
  ids.moduleId = mod.id ?? mod.moduleId;
  save();
  log("module", ids.moduleId);
  log(
    "attach quiz",
    (await sm.post(`/api/v1/material-modules/${ids.moduleId}/quizzes`, { quizId: ids.quizId }))
      .status,
  );
}
if (!ids.materialId) {
  const pdf = fs.readFileSync(new URL("./load-material.pdf", import.meta.url));
  const form = new FormData();
  form.append("purpose", "MATERIAL");
  form.append("file", new Blob([pdf], { type: "application/pdf" }), "load-material.pdf");
  const up = await (
    await fetch(APP + "/api/v1/files", {
      method: "POST",
      body: form,
      headers: {
        Cookie: t1.cookieHeader("/api/v1/"),
        "X-XSRF-TOKEN": decodeURIComponent(t1.jar.get("XSRF-TOKEN") || ""),
      },
    })
  ).json();
  const m = must(
    await t1.post(`/api/v1/classes/${ids.classId}/materials`, {
      kind: "FILE",
      title: "NFR Load material",
      description: "Load test",
      orderNo: 1,
      source: { fileRef: up?.fileRef?.value ?? up?.fileRef, videoUrl: null },
      moduleId: ids.moduleId,
    }),
    "material",
  );
  ids.materialId = m.id;
  save();
  log("material", m.id);
}
log(
  "DONE",
  JSON.stringify({
    subjectId: ids.subjectId,
    classId: ids.classId,
    quizId: ids.quizId,
    assignments: ids.assignments.length,
    materialId: ids.materialId,
  }),
);
process.exit(0);

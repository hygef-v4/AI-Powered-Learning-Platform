// Seeds the system-test fixtures on the systest stack (English names, same set as Report-5.3):
// Admin (bootstrap), sm1, sm2, t1, t2, sv1–sv12; subject SWD392 managed by sm1; class SE-ST1 taught by t1 with sv1–sv5;
// one subject module with a PDF material. Idempotent. Prints and writes IDs only, never passwords.
// Run from the repo root after: . scripts/nfr/systest/e2e-env.ps1
import { statePath } from "./state.mjs";
import fs from "node:fs";
import { Session, activate, env, BASE } from "../e2e/lib.mjs";

if (!/^http:\/\/(localhost|127\.0\.0\.1):49088$/.test(BASE))
  throw new Error("refusing to seed outside the systest stack: " + BASE);
const PW = env("TEST_ACCOUNT_PASSWORD");
const ADMIN = env("U01_BOOTSTRAP_ADMIN_EMAIL");
const items = (d) => d?.items || d?.content || (Array.isArray(d) ? d : []);
const must = (r, what) => {
  if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
};

const people = [
  { key: "sm1", name: "Subject Manager One", role: "SUBJECT_MANAGER" },
  { key: "sm2", name: "Subject Manager Two", role: "SUBJECT_MANAGER" },
  { key: "t1", name: "Teacher One", role: "TEACHER" },
  { key: "t2", name: "Teacher Two", role: "TEACHER" },
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => ({
    key: `sv${i}`,
    name: `Student ${["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"][i - 1]}`,
    role: "STUDENT",
    code: `ST1000${String(i).padStart(2, "0")}`,
  })),
];
const out = { accounts: {} };

const admin = new Session("admin");
if ((await admin.post("/api/v1/auth/login", { email: ADMIN, password: PW })).status >= 300) {
  await activate(ADMIN, PW);
  await admin.login(ADMIN, PW);
}
console.log("admin active");

for (const p of people) {
  const email = `${p.key}.systest@fpt.edu.vn`;
  let acc = items(
    (await admin.get(`/api/v1/admin/accounts?q=${encodeURIComponent(email)}`)).data,
  ).find((a) => a.email === email);
  if (!acc)
    acc = must(
      await admin.post("/api/v1/admin/accounts", {
        email,
        displayName: p.name,
        role: p.role,
        ...(p.code ? { studentCode: p.code } : {}),
      }),
      "create " + email,
    );
  if (acc.status !== "ACTIVE") await activate(email, PW);
  out.accounts[p.key] = { id: acc.id ?? acc.accountId, email };
  console.log("account", p.key, out.accounts[p.key].id);
}

let subject = items((await admin.get("/api/v1/admin/subjects?q=SWD392")).data).find(
  (s) => s.code === "SWD392",
);
if (!subject)
  subject = must(
    await admin.post("/api/v1/admin/subjects", {
      code: "SWD392",
      name: "Software Architecture and Design",
      description: "System test subject",
      managerId: out.accounts.sm1.id,
    }),
    "subject",
  );
out.subjectId = subject.id;
console.log("subject", subject.id);

const sm1 = new Session("sm1");
await sm1.login(out.accounts.sm1.email, PW);
let cls = items((await sm1.get("/api/v1/manager/classes")).data).find((c) => c.code === "SE-ST1");
if (!cls)
  cls = must(
    await sm1.post("/api/v1/manager/classes", {
      subjectId: subject.id,
      code: "SE-ST1",
      name: "SE-ST1 System Test Class",
      description: "System test class",
      startsOn: new Date().toISOString().slice(0, 10),
      teacherId: out.accounts.t1.id,
    }),
    "class",
  );
if (cls.status !== "OPEN")
  console.log(
    "class status",
    must(
      await sm1.put(`/api/v1/manager/classes/${cls.id}/status`, {
        status: "OPEN",
        version: cls.version,
      }),
      "open class",
    ).status,
  );
for (const i of [1, 2, 3, 4, 5]) {
  const r = await sm1.post(`/api/v1/manager/classes/${cls.id}/enrollments`, {
    accountId: out.accounts[`sv${i}`].id,
  });
  console.log("enroll", `sv${i}`, r.status, r.data?.result ?? r.data?.code ?? "");
}
out.classId = cls.id;

// Subject module and one PDF material for download tests.
const modulesPath = `/api/v1/subjects/${subject.id}/modules`;
const materialsPath = `/api/v1/subjects/${subject.id}/materials`;
let module = items((await sm1.get(modulesPath)).data).find((m) => m.title === "Week 1");
if (!module) module = must(await sm1.post(modulesPath, { title: "Week 1" }), "module");
let material = items((await sm1.get(materialsPath)).data).find(
  (m) => m.title === "Lecture 01 - Architecture overview",
);
if (!material) {
  const pdf = fs.readFileSync(new URL("./fixtures/lecture-01.pdf", import.meta.url));
  const form = new FormData();
  form.append("purpose", "MATERIAL");
  form.append("file", new Blob([pdf], { type: "application/pdf" }), "lecture-01.pdf");
  if (!sm1.jar.has("XSRF-TOKEN")) await sm1.get("/api/v1/me/profile");
  const res = await fetch(BASE + "/api/v1/files", {
    method: "POST",
    body: form,
    headers: {
      Cookie: sm1.cookieHeader(),
      "X-XSRF-TOKEN": decodeURIComponent(sm1.jar.get("XSRF-TOKEN")),
      Accept: "application/json",
    },
  });
  sm1.absorb(res);
  const up = await res.json();
  if (res.status >= 300) throw new Error("upload: " + res.status + " " + JSON.stringify(up));
  const fileRef = typeof up.fileRef === "string" ? up.fileRef : up.fileRef?.value;
  material = must(
    await sm1.post(materialsPath, {
      kind: "FILE",
      title: "Lecture 01 - Architecture overview",
      description: "Course introduction slides (system test fixture)",
      orderNo: 0,
      moduleId: module.id,
      source: { fileRef },
    }),
    "material",
  );
}
out.moduleId = module.id;
out.materialId = material.id;
console.log("material", material.id, material.status ?? "");

fs.writeFileSync(statePath("fixtures.json"), JSON.stringify(out, null, 2));
console.log("fixtures done");

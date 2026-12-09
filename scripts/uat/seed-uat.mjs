// Tạo dữ liệu chạy thử UAT trên staging: ba bộ tách biệt UAT1, UAT2, UAT3. Chạy lại được, phần đã có thì bỏ qua.
// Cách dùng: node scripts/uat/seed-uat.mjs <việc> <địa chỉ staging>
//   việc: check | set1 | set2 | set3 | all | reminder | late | practice2
// Script hỏi mật khẩu khi chạy (không hiện, không lưu). Có thể đặt sẵn bằng biến môi trường UAT_*.
import { randomUUID } from "node:crypto";
import { Session, activateAccount, ask, checkMailpit, listItems, requireOk, requireTestOrigin, sleep } from "./api.mjs";

const DOMAIN = "uat.alap.test";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const DONE_STATUSES = ["OPEN", "SCHEDULED", "CLOSED"];
const TIMED = {
  reminder: { title: "UAT Reminder", gradingMode: "GRADED", closesIn: DAY + 10 * MINUTE },
  late: { title: "UAT Late", gradingMode: "GRADED", closesIn: 15 * MINUTE, lateFor: 30 * MINUTE },
  practice2: { title: "UAT Practice 2", gradingMode: "PRACTICE", closesIn: 15 * MINUTE },
};
const TASKS = ["check", "set1", "set2", "set3", "all", ...Object.keys(TIMED)];
const QUESTIONS = [
  "Describe the goal of the system and who uses it.",
  "List the main functions of the system and explain one of them.",
  "Explain one risk of the system and how to reduce it.",
];
const QUIZ_BANK = [
  ["Which HTTP method is used to read data?", ["GET", "POST", "PUT", "DELETE"], [1]],
  ["Which HTTP methods change data on the server?", ["POST", "GET", "PUT", "HEAD"], [1, 3]],
  ["Which diagram shows actors and use cases?", ["Use case diagram", "ER diagram", "Class diagram", "Gantt chart"], [1]],
  ["Which diagram shows tables and their relationships?", ["Sequence diagram", "ER diagram", "Use case diagram", "Mind map"], [2]],
  ["Which of these are types of software testing?", ["Unit testing", "Integration testing", "Data entry", "File copying"], [1, 2]],
  ["What does SQL keyword SELECT do?", ["Deletes rows", "Adds rows", "Reads rows", "Renames a table"], [3]],
  ["Which status code means not found?", ["200", "301", "404", "500"], [3]],
  ["Which tool keeps the history of source code?", ["Git", "Paint", "Excel", "Calculator"], [1]],
];

const emailOf = (set, key) => `${set}.${key}@${DOMAIN}`;
const students = (count) => Array.from({ length: count }, (_, index) => `sv${index + 1}`);

async function readTarget(origin) {
  const { origin: base, local } = requireTestOrigin(origin);
  const read = async (name, label, hidden) => process.env[name] ?? await ask(label, hidden);
  const target = {
    base,
    adminEmail: await read("UAT_ADMIN_EMAIL", "Email Admin"),
    adminPassword: await read("UAT_ADMIN_PASSWORD", "Mật khẩu Admin (không hiện khi gõ)", true),
    password: await read("UAT_PASSWORD", "Mật khẩu chung cho mọi tài khoản UAT (ít nhất 8 ký tự, có chữ và số)", true),
    mailpit: { url: process.env.UAT_MAILPIT_URL ?? `${base}/mailpit` },
  };
  if (!local) {
    target.mailpit.user = await read("UAT_MAILPIT_USER", "Tên đăng nhập Mailpit");
    target.mailpit.password = await read("UAT_MAILPIT_PASSWORD", "Mật khẩu Mailpit", true);
  }
  if (target.password.length < 8 || !/\p{L}/u.test(target.password) || !/\d/.test(target.password)) {
    throw new Error("Mật khẩu chung phải có ít nhất 8 ký tự, có chữ và số.");
  }
  return target;
}

/** Phiên hết hạn sau ít phút, nên mỗi bước đăng nhập lại khi cần. */
const openSession = (target, email) => new Session(target.base).login(email, target.password);
const openAdmin = (target) => new Session(target.base).login(target.adminEmail, target.adminPassword);

// ---- Tài khoản, môn, lớp ----

/** Mã sinh viên duy nhất toàn hệ thống: UA + số bộ + 5 chữ số. */
const buildStudentCode = (set, key) => `UA${set.slice(3)}${key.slice(2).padStart(5, "0")}`;

function findRole(key) {
  if (key.startsWith("sm")) return { role: "SUBJECT_MANAGER", label: "Subject Manager" };
  return key.startsWith("sv") ? { role: "STUDENT", label: "Student" } : { role: "TEACHER", label: "Teacher" };
}

async function findAccount(admin, email) {
  const found = requireOk(await admin.get(`/api/v1/admin/accounts?q=${encodeURIComponent(email)}`), "Tìm tài khoản");
  return listItems(found).find((account) => account.email === email);
}

async function setUpAccounts(target, set, keys) {
  const admin = await openAdmin(target);
  const accounts = {};
  for (const key of keys) {
    const email = emailOf(set, key);
    const { role, label } = findRole(key);
    accounts[key] = await findAccount(admin, email) ?? requireOk(await admin.post("/api/v1/admin/accounts", {
      email, role, displayName: `${set.toUpperCase()} ${label} ${key.replace(/\D/g, "")}`,
      ...(role === "STUDENT" ? { studentCode: buildStudentCode(set, key) } : {}),
    }), `Tạo ${email}`);
  }
  const pending = keys.filter((key) => accounts[key].status !== "ACTIVE");
  console.log(`  Tài khoản: ${keys.length}, cần kích hoạt: ${pending.length}`);
  for (const [index, key] of pending.entries()) {
    await activateAccount(target, emailOf(set, key), target.password);
    console.log(`  Đã kích hoạt ${emailOf(set, key)} (${index + 1}/${pending.length})`);
  }
  return Object.fromEntries(keys.map((key) => [key, accounts[key].id ?? accounts[key].accountId]));
}

async function setUpSubject(target, code, managerId) {
  const admin = await openAdmin(target);
  const found = requireOk(await admin.get(`/api/v1/admin/subjects?q=${code}`), "Tìm môn");
  return listItems(found).find((subject) => subject.code === code)
    ?? requireOk(await admin.post("/api/v1/admin/subjects", {
      code, name: `UAT subject ${code}`, description: "Data for the UAT dry run", managerId,
    }), `Tạo môn ${code}`);
}

async function setUpClass(manager, subjectId, code, teacherId, studentIds) {
  const found = listItems(requireOk(await manager.get("/api/v1/manager/classes"), "Tìm lớp"));
  const current = found.find((entry) => entry.code === code)
    ?? requireOk(await manager.post("/api/v1/manager/classes", {
      subjectId, code, name: `UAT class ${code}`, description: "", teacherId,
      startsOn: new Date().toISOString().slice(0, 10),
    }), `Tạo lớp ${code}`);
  if (current.status !== "OPEN") {
    requireOk(await manager.put(`/api/v1/manager/classes/${current.id}/status`, {
      status: "OPEN", version: current.version,
    }), `Mở lớp ${code}`);
  }
  for (const accountId of studentIds) {
    const enrolled = await manager.post(`/api/v1/manager/classes/${current.id}/enrollments`, { accountId });
    if (enrolled.status !== 409) requireOk(enrolled, `Thêm sinh viên vào ${code}`);
  }
  console.log(`  Lớp ${code}: ${studentIds.length} sinh viên`);
  return current.id;
}

// ---- Câu hỏi và quiz ----

async function setUpQuestions(manager, subjectId) {
  const path = `/api/v1/subjects/${subjectId}/questions`;
  const existing = listItems(requireOk(await manager.get(`${path}?size=100`), "Đọc câu hỏi"));
  const questions = [];
  for (const [stem, options, correct] of QUIZ_BANK) {
    const found = existing.find((question) => question.stem === stem);
    questions.push(found ?? requireOk(await manager.post(path, {
      type: correct.length > 1 ? "MCQ_MULTI" : "MCQ_SINGLE",
      stem,
      options: options.map((text, index) => ({ id: String(index + 1), text })),
      correctOptionIds: correct.map(String),
      explanation: "", defaultPoints: 1, difficulty: "MEDIUM", tags: ["UAT"],
    }), "Tạo câu hỏi").question);
  }
  const drafts = questions.filter((question) => question.status !== "ACTIVE");
  if (drafts.length) {
    const result = requireOk(await manager.post(`${path}:activate`, {
      items: drafts.map(({ id, version }) => ({ id, version })),
    }), "Đưa câu hỏi vào sử dụng");
    if (result.failed) throw new Error(`Có ${result.failed} câu hỏi chưa đưa vào sử dụng được.`);
  }
  console.log(`  Câu hỏi đang dùng có tag UAT: ${questions.length}`);
  return questions.map((question) => question.id);
}

async function setUpQuiz(teacher, classId, questionIds) {
  const title = "UAT Quiz 2";
  const classPath = `/api/v1/classes/${classId}`;
  const found = listItems(requireOk(await teacher.get(`${classPath}/quizzes`), "Đọc quiz")).find((quiz) => quiz.title === title);
  const quizId = found?.id ?? requireOk(await teacher.post(`${classPath}/quizzes`, { title }), "Tạo quiz").quiz.id;
  const path = `/api/v1/quizzes/${quizId}`;
  let current = requireOk(await teacher.get(path), "Đọc quiz");
  if (current.quiz.status !== "DRAFT") return;
  current = requireOk(await teacher.patch(path, {
    title, instructions: "", activityMonitoringEnabled: false, version: current.quiz.version,
    settings: {
      shuffleQuestions: false, shuffleOptions: false, timeLimitMinutes: 2, maxAttempts: 2,
      showScoreAfterSubmit: true, showCorrectAnswers: true,
    },
  }), "Cài đặt quiz");
  current = requireOk(await teacher.put(`${path}/items`, {
    version: current.quiz.version, items: questionIds.slice(0, 4).map((questionId) => ({ questionId, points: 1 })),
  }), "Chọn câu hỏi cho quiz");
  requireOk(await teacher.post(`${path}/publish`, { version: current.quiz.version }), "Phát hành quiz");
  const [module] = listItems(requireOk(await teacher.get(`${classPath}/modules`), "Đọc module"));
  if (module) requireOk(await teacher.post(`/api/v1/material-modules/${module.id}/quizzes`, { quizId }), "Gắn quiz");
  console.log(`  Quiz: ${title}`);
}

async function setUpModule(manager, subjectId) {
  const path = `/api/v1/subjects/${subjectId}/modules`;
  if (listItems(requireOk(await manager.get(path), "Đọc module")).length === 0) {
    requireOk(await manager.post(path, { title: "UAT Quizzes" }), "Tạo module");
  }
}

// ---- Bài tập ----

async function findAssignment(teacher, classId, title) {
  const page = requireOk(await teacher.get(`/api/v1/classes/${classId}/assignments?includeClosed=true`), "Tìm bài tập");
  return listItems(page).find((assignment) => assignment.title === title);
}

const buildTeacherBlock = (type, content) => ({ id: randomUUID(), origin: "TEACHER", type, content });

const buildParagraph = (text) => ({
  id: randomUUID(), origin: "STUDENT", type: "PARAGRAPH", content: { runs: [{ text }] },
});

/** Soạn bài tới trạng thái Finalized; bài đã có thì làm tiếp phần còn thiếu. */
async function setUpAssignment(teacher, classId, options) {
  const { title, gradingMode = "GRADED", submissionMode = "INDIVIDUAL", questionCount = 2, diagram = false } = options;
  const found = await findAssignment(teacher, classId, title);
  const created = found ?? requireOk(await teacher.post(`/api/v1/classes/${classId}/assignments`, {
    title, submissionMode, gradingMode, diagramEnabled: diagram,
  }), `Tạo bài ${title}`);
  const path = `/api/v1/assignments/${created.id}`;
  const read = async () => requireOk(await teacher.get(path), `Đọc bài ${title}`);
  let current = await read();
  if (current.status !== "DRAFT") return current;
  if (!current.skeleton?.blocks?.length) {
    const questions = QUESTIONS.slice(0, questionCount);
    requireOk(await teacher.put(`${path}/skeleton`, {
      version: current.version, fromDocx: false, instructions: "Answer every question in English or Vietnamese.",
      skeleton: {
        blocks: [
          buildTeacherBlock("PARAGRAPH", { runs: [{ text: "A campus lends equipment to students." }] }),
          ...questions.flatMap((text, index) => [
            buildTeacherBlock("HEADING", { style: "H1", text: `Question ${index + 1}` }),
            buildTeacherBlock("PARAGRAPH", { runs: [{ text }] }),
          ]),
        ],
      },
    }), `Nhập câu hỏi ${title}`);
    current = await read();
  }
  for (const part of current.parts) {
    requireOk(await teacher.put(`${path}/parts/${part.partId ?? part.id}/rubric`, {
      version: current.version,
      criteria: [{
        criterionId: randomUUID(), title: "Content", description: "", kind: "TEXT",
        items: [["The answer is on topic", 1], ["The answer gives a reason", 2], ["The answer gives an example", 2]]
          .map(([text, points]) => ({ itemId: randomUUID(), text, points })),
      }],
    }), `Nhập rubric ${title}`);
    current = await read();
  }
  if (options.monitoring) {
    requireOk(await teacher.patch(path, {
      version: current.version, activityMonitoringEnabled: true,
      activityNotice: "Your activity on this page is recorded while you work.",
    }), `Bật theo dõi hoạt động ${title}`);
    current = await read();
  }
  requireOk(await teacher.post(`${path}/review`, { version: current.version }), `Hoàn tất ${title}`);
  return read();
}

async function publishAssignment(teacher, assignment, { closesIn, lateFor = 0, maxAttempts = 2 }) {
  if (DONE_STATUSES.includes(assignment.status)) return;
  const closesAt = Date.now() + closesIn;
  requireOk(await teacher.post(`/api/v1/assignments/${assignment.id}/publish`, {
    version: assignment.version, openNow: true, maxAttempts, confirmUngroupedStudents: true,
    closesAt: new Date(closesAt).toISOString(),
    ...(lateFor ? { lateUntil: new Date(closesAt + lateFor).toISOString() } : {}),
  }), `Phát hành ${assignment.title}`);
}

async function submitWork(target, email, classId, assignmentId) {
  const student = await openSession(target, email);
  const attempt = requireOk(await student.post(`/api/v1/assignments/${assignmentId}/attempts`, { classId }),
    `Bắt đầu làm bài ${email}`);
  const path = `/api/v1/attempts/${attempt.attemptId}`;
  const blocks = [];
  let answered = 0;
  for (const block of attempt.content.blocks) {
    if (block.origin === "STUDENT") continue;
    blocks.push(block);
    if (block.type === "HEADING") {
      answered += 1;
      blocks.push(buildParagraph(`Answer ${answered} of ${email.split("@")[0]}: the system helps students borrow equipment `
        + "because it keeps clear records. For example, a manager can see who has an item."));
    }
  }
  const saved = requireOk(await student.put(`${path}/content`, {
    contentVersion: attempt.contentVersion, content: { blocks },
  }), `Lưu bài ${email}`);
  requireOk(await student.post(`${path}/submit`, { contentVersion: saved.contentVersion }), `Nộp bài ${email}`);
}

async function readSubmissions(teacher, classId, assignmentId) {
  const path = `/api/v1/classes/${classId}/assignments/${assignmentId}/submissions?size=100`;
  return requireOk(await teacher.get(path), "Đọc bài nộp").rows;
}

/** Nộp thay các sinh viên chưa nộp, để chạy lại không tạo thêm lượt. */
async function submitMissing(target, teacher, classId, assignmentId, set, keys) {
  const rows = await readSubmissions(teacher, classId, assignmentId);
  const submitted = new Set(rows.filter((row) => row.submittedAt).map((row) => row.student.email));
  for (const key of keys) {
    const email = emailOf(set, key);
    if (!submitted.has(email)) await submitWork(target, email, classId, assignmentId);
  }
}

async function closeAssignment(teacher, assignmentId) {
  const path = `/api/v1/assignments/${assignmentId}`;
  const current = requireOk(await teacher.get(path), "Đọc bài");
  if (current.status !== "CLOSED") requireOk(await teacher.post(`${path}/close`, { version: current.version }), "Đóng bài");
}

async function listEvaluations(teacher, classId, assignmentId, count) {
  for (let poll = 0; poll < 40; poll++) {
    const rows = (await readSubmissions(teacher, classId, assignmentId)).filter((row) => row.evaluationId);
    if (rows.length >= count) return rows;
    await sleep(1_500);
  }
  throw new Error("Chưa đủ bài nộp để chấm. Chạy lại lệnh để làm tiếp.");
}

/** Chấm và công bố điểm khác nhau cho từng sinh viên, để biểu đồ phân bố điểm có nhiều cột. */
async function publishScores(teacher, classId, assignmentId, count) {
  const rows = (await listEvaluations(teacher, classId, assignmentId, count)).filter((row) => row.status !== "PUBLISHED");
  const items = [];
  for (const [index, row] of rows.entries()) {
    const evaluation = requireOk(await teacher.get(`/api/v1/evaluations/${row.evaluationId}`), "Đọc bài chấm");
    const itemScoresByRubric = Object.fromEntries(evaluation.rubrics.map((rubric) => [
      rubric.rubricId,
      Object.fromEntries(rubric.criteria.flatMap((criterion) => criterion.items)
        .map((item, order) => [item.itemId, order <= index % 4 ? item.points : 0])),
    ]));
    const saved = requireOk(await teacher.put(`/api/v1/evaluations/${row.evaluationId}`, {
      version: evaluation.version ?? row.version, checkedItemsByRubric: {}, itemScoresByRubric, feedback: "UAT sample grade.",
    }), "Lưu điểm");
    items.push({ evaluationId: row.evaluationId, version: saved.version });
  }
  if (items.length === 0) return;
  const result = requireOk(await teacher.post("/api/v1/evaluations:publish", { items }), "Công bố điểm");
  const failed = result.items.filter((item) => item.outcome !== "SUCCESS");
  if (failed.length) throw new Error(`Có ${failed.length} bài chưa công bố được: ${failed[0].code}`);
}

// ---- Ba bộ dữ liệu ----

async function seedSet1(target) {
  const set = "uat1";
  const ids = await setUpAccounts(target, set,
    ["sm1", "t1", "t2", "sv1", "sv2", "sv3", "sv5", "sv6", "sv7"]);
  const subject = await setUpSubject(target, "UAT1", ids.sm1);
  const manager = await openSession(target, emailOf(set, "sm1"));
  const classId = await setUpClass(manager, subject.id, "UAT1-ST1", ids.t1, [ids.sv1, ids.sv2, ids.sv3, ids.sv5]);
  await setUpClass(manager, subject.id, "UAT1-ST2", ids.t2, [ids.sv7]);
  await setUpModule(manager, subject.id);
  const questionIds = await setUpQuestions(manager, subject.id);
  await setUpQuiz(await openSession(target, emailOf(set, "t1")), classId, questionIds);
}

async function seedSet2(target) {
  const set = "uat2";
  const everyone = students(20);
  const ids = await setUpAccounts(target, set, ["sm1", "t1", "t2", ...everyone]);
  const subject = await setUpSubject(target, "UAT2", ids.sm1);
  const large = await setUpSubject(target, "UAT2B", ids.sm1);
  const manager = await openSession(target, emailOf(set, "sm1"));
  const classId = await setUpClass(manager, subject.id, "UAT2-ST1", ids.t1, students(5).map((key) => ids[key]));
  const largeClassId = await setUpClass(manager, large.id, "UAT2-20", ids.t1, everyone.map((key) => ids[key]));
  const openTeacher = () => openSession(target, emailOf(set, "t1"));

  let teacher = await openTeacher();
  const graded = await setUpAssignment(teacher, classId, { title: "UAT Graded 1", diagram: true, monitoring: true });
  await publishAssignment(teacher, graded, { closesIn: 7 * DAY, maxAttempts: 3 });
  await submitMissing(target, teacher, classId, graded.id, set, ["sv5"]);
  console.log("  Bài UAT Graded 1: đang mở, sv5 đã nộp");

  await seedClosedAssignment(target, openTeacher, set, largeClassId, "UAT AI Grading", students(8));
  console.log("  Bài UAT AI Grading: đã đóng, 8 bài chưa chấm");
  const scoredId = await seedClosedAssignment(target, openTeacher, set, largeClassId, "UAT Scores 20", everyone);
  teacher = await openTeacher();
  await publishScores(teacher, largeClassId, scoredId, everyone.length);
  console.log("  Bài UAT Scores 20: đã công bố 20 điểm");
}

async function seedClosedAssignment(target, openTeacher, set, classId, title, keys) {
  let teacher = await openTeacher();
  const assignment = await setUpAssignment(teacher, classId, { title });
  if (assignment.status === "CLOSED") return assignment.id;
  await publishAssignment(teacher, assignment, { closesIn: DAY, maxAttempts: 1 });
  await submitMissing(target, teacher, classId, assignment.id, set, keys);
  teacher = await openTeacher();
  await closeAssignment(teacher, assignment.id);
  return assignment.id;
}

async function seedSet3(target) {
  const set = "uat3";
  const members = students(6);
  const ids = await setUpAccounts(target, set, ["sm1", "t1", ...members]);
  const subject = await setUpSubject(target, "UAT3", ids.sm1);
  const leaderSubject = await setUpSubject(target, "UAT3B", ids.sm1);
  const manager = await openSession(target, emailOf(set, "sm1"));
  const classId = await setUpClass(manager, subject.id, "UAT3-GRP", ids.t1, members.map((key) => ids[key]));
  const leaderClassId = await setUpClass(manager, leaderSubject.id, "UAT3-GRP2", ids.t1, [ids.sv1, ids.sv2, ids.sv3]);
  const teacher = await openSession(target, emailOf(set, "t1"));
  await setUpAssignment(teacher, classId, { title: "UAT Group 1", submissionMode: "GROUP", questionCount: 3 });
  console.log("  Bài UAT Group 1: đã Finalized, chưa phát hành");

  const groupsPath = `/api/v1/classes/${leaderClassId}/groups`;
  const groups = requireOk(await teacher.get(groupsPath), "Đọc nhóm");
  if (groups.groups.length === 0) {
    requireOk(await teacher.put(groupsPath, {
      version: groups.version,
      groups: [{ key: "uat", name: "UAT Team", leaderId: ids.sv1, memberIds: [ids.sv1, ids.sv2, ids.sv3] }],
    }), "Tạo nhóm");
  }
  const open = await setUpAssignment(teacher, leaderClassId, {
    title: "UAT Group 2", submissionMode: "GROUP", questionCount: 3,
  });
  await publishAssignment(teacher, open, { closesIn: 7 * DAY });
  console.log("  Bài UAT Group 2: đang mở cho nhóm sv1 (trưởng), sv2, sv3");
}

/** Bài tính giờ của Chí Cường: mỗi lần chạy tạo một bài mới, trùng tên thì thêm số lần. */
async function seedTimed(target, task) {
  const { title, gradingMode, closesIn, lateFor } = TIMED[task];
  const teacher = await openSession(target, emailOf("uat2", "t1"));
  const classes = listItems(requireOk(await teacher.get("/api/v1/teaching/classes"), "Tìm lớp"));
  const current = classes.find((entry) => entry.code === "UAT2-ST1");
  if (!current) throw new Error("Chưa có lớp UAT2-ST1. Chạy set2 trước.");
  const classId = current.id ?? current.classId;
  let name = title;
  for (let copy = 2; await findAssignment(teacher, classId, name); copy++) name = `${title} (${copy})`;
  const assignment = await setUpAssignment(teacher, classId, { title: name, gradingMode });
  await publishAssignment(teacher, assignment, { closesIn, lateFor });
  console.log(`  ${name}: hạn nộp ${new Date(Date.now() + closesIn).toLocaleString("vi-VN")}`
    + (lateFor ? `, nộp trễ đến ${new Date(Date.now() + closesIn + lateFor).toLocaleString("vi-VN")}` : ""));
}

// ---- Chạy ----

async function run() {
  const [task, origin] = process.argv.slice(2);
  if (!TASKS.includes(task) || !origin) {
    throw new Error(`Cách dùng: node scripts/uat/seed-uat.mjs <${TASKS.join(" | ")}> <địa chỉ staging>`);
  }
  const target = await readTarget(origin);
  console.log(`Máy chủ: ${target.base}`);
  if (TIMED[task]) return seedTimed(target, task);
  await openAdmin(target);
  console.log("Đăng nhập Admin: được");
  await checkMailpit(target.mailpit);
  console.log("Đọc hộp thư Mailpit: được");
  const seeds = { set1: seedSet1, set2: seedSet2, set3: seedSet3 };
  const chosen = task === "all" ? Object.keys(seeds) : [task];
  for (const name of chosen) {
    if (!seeds[name]) continue;
    console.log(`Bộ ${name}`);
    await seeds[name](target);
  }
}

run().then(() => console.log("Xong."), (error) => {
  console.error(`Dừng: ${error.message}${error.cause ? ` (${error.cause.code ?? ""} ${error.cause.message})` : ""}`);
  process.exitCode = 1;
});

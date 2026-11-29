// TC-PERF-020: scheduled open/close and auto-submit on systest (class LOAD200).
// Individual assignment S and Group assignment G open at T+2 min and close at T+5 min; a timed Quiz (1 min) is started
// and left unsubmitted. Students leave work in progress; we poll the DB for the status changes.
// Usage (repo root): node scripts/nfr/perf020.mjs "<perf round folder>"
import { statePath } from "./state.mjs";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { api, sleep, hms, newAssignment, publishAssignment, must } from "./common.mjs";
const out = path.join(process.argv[2], "TC-PERF-020_Scheduled open close auto-submit");
fs.mkdirSync(out, { recursive: true });
const ids = JSON.parse(fs.readFileSync(statePath("load-ids.json"), "utf8"));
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
      "-At",
      "-F",
      "|",
      "-c",
      q,
    ],
    { encoding: "utf8" },
  ).trim();
const steps = [];
const note = (step, extra = {}) => {
  const e = { at: new Date().toISOString(), step, ...extra };
  steps.push(e);
  console.log(JSON.stringify(e));
};
const uuid = () => crypto.randomUUID();
const round = (d) => new Date(Math.ceil(d / 60000) * 60000);
const opensAt = round(Date.now() + 2 * 60000),
  closesAt = new Date(opensAt.getTime() + 3 * 60000);

const S = await newAssignment(ids.classId, `NFR PERF020 individual ${hms()}`, {
  parts: [{ title: "1. Answer", points: [10] }],
});
await publishAssignment(S, {
  openNow: false,
  opensAt: opensAt.toISOString(),
  closesAt: closesAt.toISOString(),
  maxAttempts: 1,
});
const G = await newAssignment(ids.classId, `NFR PERF020 group ${hms()}`, {
  submissionMode: "GROUP",
  parts: [{ title: "1. Section", points: [10] }],
});
await publishAssignment(G, {
  openNow: false,
  opensAt: opensAt.toISOString(),
  closesAt: closesAt.toISOString(),
});
note("Individual and Group assignments published with a schedule", {
  S: S.id,
  G: G.id,
  opensAt: opensAt.toISOString(),
  closesAt: closesAt.toISOString(),
  statusNow: sql(`select status from assignments where id in ('${S.id}','${G.id}')`).replace(
    /\n/g,
    " ",
  ),
});

// Timed quiz: 3 questions, 1-minute limit, started now and left open
const t1 = await api("t1");
const qs = sql(
  `select id from questions where subject_id='${ids.subjectId}' and status='ACTIVE' limit 3`,
).split("\n");
let q = must(
  await t1.post(`/api/v1/classes/${ids.classId}/quizzes`, { title: `NFR PERF020 timed ${hms()}` }),
  "quiz",
).quiz;
q = must(
  await t1.patch(`/api/v1/quizzes/${q.id}`, {
    title: q.title,
    instructions: "Timed",
    activityMonitoringEnabled: false,
    version: q.version,
    settings: {
      shuffleQuestions: false,
      shuffleOptions: false,
      timeLimitMinutes: 1,
      maxAttempts: 1,
      showScoreAfterSubmit: true,
      showCorrectAnswers: false,
    },
  }),
  "settings",
).quiz;
q = must(
  await t1.put(`/api/v1/quizzes/${q.id}/items`, {
    version: q.version,
    items: qs.map((x) => ({ questionId: x, points: 1 })),
  }),
  "items",
).quiz;
q = must(await t1.post(`/api/v1/quizzes/${q.id}/publish`, { version: q.version }), "publish").quiz;
const qsv = await api("load0151.systest@fpt.edu.vn");
const qa = must(
  await qsv.post(`/api/v1/quizzes/${q.id}/attempts`, { classId: ids.classId }),
  "quiz start",
);
must(
  await qsv.put(`/api/v1/quiz-attempts/${qa.attemptId}/answers`, {
    answerVersion: qa.answerVersion,
    answers: { [qa.questions[0].questionId]: [qa.questions[0].options[0].optionId] },
  }),
  "quiz answer",
);
note("Timed quiz (1 min) started by load0151, one answer saved, not submitted", {
  quizAttempt: qa.attemptId,
  deadlineAt: qa.deadlineAt,
});

// Poll until both assignments are closed and the quiz attempt is submitted (max 9 min)
const sv = await api("load0150.systest@fpt.edu.vn"),
  lead = await api("load0001.systest@fpt.edu.vn");
let openedAt = {},
  closedAt = {},
  startedWork = false,
  attemptId,
  groupDoc;
for (let i = 0; i < 108; i++) {
  const rows = Object.fromEntries(
    sql(`select id, status from assignments where id in ('${S.id}','${G.id}')`)
      .split("\n")
      .map((l) => l.split("|")),
  );
  for (const [k, id] of [
    ["S", S.id],
    ["G", G.id],
  ]) {
    if (rows[id] === "OPEN" && !openedAt[k]) {
      openedAt[k] = new Date().toISOString();
      note(`${k} is OPEN`);
    }
    if (rows[id] === "CLOSED" && !closedAt[k]) {
      closedAt[k] = new Date().toISOString();
      note(`${k} is CLOSED`);
    }
  }
  if (openedAt.S && openedAt.G && !startedWork) {
    startedWork = true;
    const st = await sv.post(`/api/v1/assignments/${S.id}/attempts`, { classId: ids.classId });
    attemptId = st.data?.attemptId;
    const at = (await sv.get(`/api/v1/attempts/${attemptId}`)).data;
    const content = structuredClone(at.content);
    content.blocks.push({
      id: uuid(),
      origin: "STUDENT",
      type: "PARAGRAPH",
      content: { runs: [{ text: "Work in progress (PERF-020)" }] },
    });
    const sv1 = await sv.put(`/api/v1/attempts/${attemptId}/content`, {
      contentVersion: at.contentVersion ?? 0,
      content,
    });
    const gd = await lead.get(`/api/v1/assignments/${G.id}/my-group-doc`);
    groupDoc = gd.data?.documentId;
    const sec = (gd.data?.sections ?? gd.data?.document?.sections ?? [])[0];
    let gsave = null;
    if (groupDoc && sec) {
      const cl = await lead.post(`/api/v1/group-docs/${groupDoc}/sections/${sec.id}:claim`, {});
      gsave = await lead.put(`/api/v1/group-docs/${groupDoc}/sections/${sec.id}/draft`, {
        version: cl.data?.version ?? sec.version,
        blocks: [
          {
            id: uuid(),
            origin: "STUDENT",
            type: "PARAGRAPH",
            content: { runs: [{ text: "Group work in progress (PERF-020)" }] },
          },
        ],
      });
    }
    note(
      "Work left in progress: load0150 individual attempt saved; load0001 (leader) saved a group section draft",
      {
        attemptId,
        save: sv1.status,
        groupDoc,
        groupDocStatus: gd.status,
        groupSave: gsave?.status,
        groupSaveCode: gsave?.data?.code,
      },
    );
  }
  const quiz = sql(
    `select status||'|'||coalesce(to_char(submitted_at at time zone 'UTC','HH24:MI:SS'),'')||'|'||coalesce(submit_mode,'') from quiz_attempts where id='${qa.attemptId}'`,
  );
  if (closedAt.S && closedAt.G && /SUBMITTED/.test(quiz) && i > 0) {
    const a = attemptId
      ? sql(
          `select status||'|'||coalesce(submit_mode,'')||'|'||coalesce(to_char(submitted_at at time zone 'UTC','HH24:MI:SS'),'') from assignment_attempts where id='${attemptId}'`,
        )
      : "";
    const g = groupDoc
      ? sql(
          `select status||'|'||coalesce(submit_mode,'')||'|'||coalesce(auto_submit_reason,'')||'|'||coalesce(to_char(submitted_at at time zone 'UTC','HH24:MI:SS'),'') from group_documents where id='${groupDoc}'`,
        )
      : "";
    if (((!attemptId || /SUBMITTED/.test(a)) && (!groupDoc || /SUBMITTED/.test(g))) || i > 100) {
      note("Final state", { individualAttempt: a, groupDocument: g, quizAttempt: quiz });
      break;
    }
  }
  await sleep(5000);
}
const qrow = sql(
  `select to_char(deadline_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')||'|'||to_char(submitted_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')||'|'||coalesce(submit_mode,'') from quiz_attempts where id='${qa.attemptId}'`,
).split("|");
const arow = attemptId
  ? sql(
      `select to_char(submitted_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')||'|'||coalesce(submit_mode,'')||'|'||status from assignment_attempts where id='${attemptId}'`,
    ).split("|")
  : [];
const grow = groupDoc
  ? sql(
      `select coalesce(to_char(submitted_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),'')||'|'||coalesce(submit_mode,'')||'|'||status from group_documents where id='${groupDoc}'`,
    ).split("|")
  : [];
const sec = (a, b) => (a && b ? Math.round((Date.parse(a) - Date.parse(b)) / 1000) : null);
const lag = {
  openS: sec(openedAt.S, opensAt.toISOString()),
  openG: sec(openedAt.G, opensAt.toISOString()),
  closeS: sec(closedAt.S, closesAt.toISOString()),
  closeG: sec(closedAt.G, closesAt.toISOString()),
  autoSubmitIndividual: sec(arow[0], closesAt.toISOString()),
  autoSubmitGroup: sec(grow[0], closesAt.toISOString()),
  autoSubmitQuiz: sec(qrow[1], qrow[0]),
};
const result = {
  case: "TC-PERF-020",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, class LOAD200",
  opensAt,
  closesAt,
  lagSeconds: lag,
  individualAttempt: arow,
  groupDocument: grow,
  quizAttempt: { deadlineAt: qrow[0], submittedAt: qrow[1], mode: qrow[2] },
  note: "poll interval 5 s; auto-submit lag is measured from the deadline (target: deadline + 30 s grace + 60 s)",
  steps,
};
const okOpen = [lag.openS, lag.openG, lag.closeS, lag.closeG].every((x) => x !== null && x <= 60);
const okAuto = [lag.autoSubmitIndividual, lag.autoSubmitGroup, lag.autoSubmitQuiz].every(
  (x) => x !== null && x <= 90,
);
result.result = okOpen && okAuto ? "Pass" : "Check";
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(result, null, 2));
console.log(result.result, JSON.stringify(lag));
process.exit(0);

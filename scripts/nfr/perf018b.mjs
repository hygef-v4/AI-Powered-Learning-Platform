// TC-PERF-018 (d): a call already sent to the provider with the school key finishes after Admin turns the key off.
// Uses the school Gemini connection already configured on systest (its key is never read or printed).
// Teacher One requests an AI assignment draft from the school source; as soon as the task is sent to the provider,
// Admin turns the school connection off. The running task must end with its result; a new request must be refused.
// The connection is turned back on at the end.
// Usage (repo root): node scripts/nfr/perf018b.mjs "<round folder>"
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { api, hms, must, newAssignment, sleep } from "./common.mjs";
import { statePath } from "./state.mjs";

const out = path.join(process.argv[2], "TC-PERF-018_Settings propagation");
fs.mkdirSync(out, { recursive: true });
const ids = JSON.parse(fs.readFileSync(statePath("load-ids.json"), "utf8"));
const sql = (query) =>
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
      query,
    ],
    { encoding: "utf8" },
  ).trim();

// psql prints timestamps as "2026-12-17 15:32:18.15+00".
const parsePgTime = (value) => Date.parse(value.replace(" ", "T").replace(/\+00$/, "Z"));
const steps = [];
const note = (step, extra = {}) => {
  const entry = { at: new Date().toISOString(), step, ...extra };
  steps.push(entry);
  console.log(JSON.stringify(entry));
};

const admin = await api("admin");
const connections = must(await admin.get("/api/v1/admin/ai/connections"), "connections");
const schoolConnection = (Array.isArray(connections) ? connections : connections.items || []).find(
  (c) => c.status === "ACTIVE" && c.provider === "GEMINI",
);
if (!schoolConnection) throw new Error("No active school Gemini connection on systest");
const tested = must(
  await admin.post(`/api/v1/admin/ai/connections/${schoolConnection.id}:test`, {}),
  "connection test",
);
note("Admin tests the school Gemini connection", {
  connectionId: schoolConnection.id,
  model: tested.model,
  testResult: tested.lastTestResult,
});

const teacher = await api("t1");
const assignment = await newAssignment(ids.classId, `NFR PERF018 in-flight ${hms()}`);
const requestDraft = (label) =>
  teacher.post(`/api/v1/assignments/${assignment.id}/ai-drafts`, {
    request:
      "Tạo đề bài thực hành phân tích và thiết kế cho hệ thống quản lý thư viện đại học: " +
      "5 phần, mỗi phần có yêu cầu chi tiết, tiêu chí chấm và gợi ý sơ đồ.",
    materialIds: [],
    sourceFileRefs: [],
    source: "SHARED",
    provider: null,
    requestRef: `perf018b-${label}-${Date.now()}`,
    options: null,
  });

const requestedAt = new Date().toISOString();
const requested = await requestDraft("running");
note("Teacher One requests an AI assignment draft from the school source", {
  status: requested.status,
  code: requested.data?.code,
  draftId: requested.data?.draftId,
});
must(requested, "draft request");
const taskOf = () =>
  sql(
    `select id||'|'||state||'|'||coalesce(dispatched_at::text,'')||'|'||coalesce(finished_at::text,'')
       ||'|'||coalesce(apply_result,'')||'|'||coalesce(safe_error,'')||'|'||coalesce(connection_id::text,'')
     from ai_tasks where task_type='ASSIGNMENT_DRAFT' and source='SHARED' and created_at >= '${requestedAt}' order by created_at asc limit 1`,
  );

let task = "";
for (let i = 0; i < 300; i++) {
  task = taskOf();
  const [, state, dispatchedAt, finishedAt] = task.split("|");
  if (dispatchedAt && !finishedAt) break;
  if (finishedAt) throw new Error(`Task finished before it could be observed in flight: ${state}`);
  await sleep(100);
}
const [taskId, stateAtDispatch, dispatchedAt] = task.split("|");
note("Task sent to the provider (dispatched_at set, not finished)", {
  taskId,
  state: stateAtDispatch,
  dispatchedAt,
});

const current = must(await admin.get("/api/v1/admin/ai/connections"), "connections");
const version = (Array.isArray(current) ? current : current.items || []).find(
  (c) => c.id === schoolConnection.id,
).version;
const disabled = await admin.put(`/api/v1/admin/ai/connections/${schoolConnection.id}/status`, {
  enabled: false,
  version,
});
const disabledAt = new Date().toISOString();
note("Admin turns the school connection off while the call runs", {
  status: disabled.status,
  connectionStatus: disabled.data?.status,
  taskStateThen: taskOf().split("|")[1],
});

let finished = "";
for (let i = 0; i < 240; i++) {
  finished = taskOf();
  if (finished.split("|")[3]) break;
  await sleep(500);
}
const [, finalState, , finishedAt, applyResult, safeError, connectionId] = finished.split("|");
// The task result is applied to the draft (apply_result APPLIED); the task payload is then cleared.
note("Running task ends", { finalState, finishedAt, applyResult, safeError, connectionId });
const draft = await teacher.get(`/api/v1/assignments/${assignment.id}/ai-drafts/${requested.data.draftId}`);
note("Teacher One reads the draft", {
  status: draft.status,
  draftStatus: draft.data?.status,
  proposalBytes: Buffer.byteLength(JSON.stringify(draft.data?.proposal ?? null)),
});

const refused = await requestDraft("after-off");
note("Teacher One sends a new request from the school source after the key is off", {
  status: refused.status,
  code: refused.data?.code,
});

const restore = must(await admin.get("/api/v1/admin/ai/connections"), "connections");
const restoreVersion = (Array.isArray(restore) ? restore : restore.items || []).find(
  (c) => c.id === schoolConnection.id,
).version;
const enabled = await admin.put(`/api/v1/admin/ai/connections/${schoolConnection.id}/status`, {
  enabled: true,
  version: restoreVersion,
});
note("Admin turns the school connection back on (clean-up)", {
  status: enabled.status,
  connectionStatus: enabled.data?.status,
});

const result = {
  case: "TC-PERF-018",
  part: "(d) a call already sent to the provider is not cut off when the school key is turned off",
  executedAt: new Date().toISOString(),
  sut:
    "systest stack; real school Gemini key (model gemini-3.1-flash-lite) already configured; " +
    "Teacher One, class LOAD200; Admin changes through the REST API",
  taskId,
  dispatchedAt,
  disabledAt,
  finishedAt,
  steps,
};
result.result =
  disabled.status === 200 &&
  Date.parse(disabledAt) > parsePgTime(dispatchedAt) &&
  Date.parse(disabledAt) < parsePgTime(finishedAt) &&
  finalState === "READY" &&
  applyResult === "APPLIED" &&
  draft.status === 200 &&
  draft.data?.status === "READY" &&
  refused.status >= 400 &&
  /AI_SOURCE_UNAVAILABLE/.test(refused.data?.code ?? "")
    ? "Pass"
    : "Check";
fs.writeFileSync(path.join(out, "result-018b.json"), JSON.stringify(result, null, 2));
console.log(result.result);
process.exit(0);

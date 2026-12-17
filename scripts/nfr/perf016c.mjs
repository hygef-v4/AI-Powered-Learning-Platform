// TC-PERF-016 (c): MCP result limit at system level through read_own_work.
// A student submits a Practice assignment whose text is over 256 KB, then reads it back through MCP.
// Control: a short submission of the same student is returned in full.
// Usage (repo root): node scripts/nfr/perf016c.mjs "<round folder>"
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { statePath } from "./state.mjs";
import { api, APP, hms, must, newAssignment, publishAssignment } from "./common.mjs";

const out = path.join(process.argv[2], "TC-PERF-016_MCP size limits");
fs.mkdirSync(out, { recursive: true });
const ids = JSON.parse(fs.readFileSync(statePath("load-ids.json"), "utf8"));
const STUDENT = "load0158.systest@fpt.edu.vn";
const BLOCK_CHARS = 19_000;
const LARGE_BLOCKS = 15;

const asg = await newAssignment(ids.classId, `NFR PERF016 large practice ${hms()}`, {
  gradingMode: "PRACTICE",
  parts: [{ title: "1. Answer", points: [10] }],
});
await publishAssignment(asg, {
  openNow: true,
  closesAt: new Date(Date.now() + 864e5).toISOString(),
  maxAttempts: 4,
});
const sv = await api(STUDENT);

function buildAnswerBlocks(blockCount, label) {
  const sentence =
    "The layered architecture keeps presentation, business rules and data access apart so each layer can be tested. ";
  return Array.from({ length: blockCount }, (_, i) => ({
    id: crypto.randomUUID(),
    origin: "STUDENT",
    type: "PARAGRAPH",
    content: {
      runs: [{ text: `${label} paragraph ${i + 1}. ${sentence.repeat(200)}`.slice(0, BLOCK_CHARS) }],
    },
  }));
}

async function submitAttempt(answerBlocks) {
  const started = must(
    await sv.post(`/api/v1/assignments/${asg.id}/attempts`, { classId: ids.classId }),
    "start",
  );
  const attempt = must(await sv.get(`/api/v1/attempts/${started.attemptId}`), "attempt");
  const content = { blocks: [...attempt.content.blocks, ...answerBlocks] };
  const saved = must(
    await sv.put(`/api/v1/attempts/${started.attemptId}/content`, {
      contentVersion: attempt.contentVersion ?? 0,
      content,
    }),
    "save",
  );
  must(
    await sv.post(`/api/v1/attempts/${started.attemptId}/submit`, {
      contentVersion: saved.contentVersion ?? attempt.contentVersion + 1,
    }),
    "submit",
  );
  const answerChars = answerBlocks.reduce((sum, b) => sum + b.content.runs[0].text.length, 0);
  return { attemptId: started.attemptId, answerBlocks: answerBlocks.length, answerChars };
}

const small = await submitAttempt(buildAnswerBlocks(1, "Short answer"));
const large = await submitAttempt(buildAnswerBlocks(LARGE_BLOCKS, "Long answer"));

const credential = must(
  await sv.post("/api/v1/me/mcp-credentials", { label: "PERF-016c", access: "READ_ONLY", days: 7 }),
  "mcp credential",
);
async function callTool(name, args) {
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name, arguments: args },
  });
  const startedAt = Date.now();
  const response = await fetch(APP + "/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${credential.token}`,
    },
    body,
  });
  const text = await response.text();
  const parsed = JSON.parse(text.replace(/^data: /m, ""));
  const resultText = parsed.result?.content?.[0]?.text ?? "";
  return {
    http: response.status,
    ms: Date.now() - startedAt,
    responseBytes: Buffer.byteLength(text),
    isError: parsed.result?.isError ?? null,
    error: parsed.error ?? null,
    resultTextStart: resultText.slice(0, 200),
    submissionChars: (() => {
      try {
        return JSON.parse(resultText).submission?.length ?? null;
      } catch {
        return null;
      }
    })(),
  };
}

const smallRead = await callTool("read_own_work", { attemptId: small.attemptId });
const largeRead = await callTool("read_own_work", { attemptId: large.attemptId });
await sv.del(`/api/v1/me/mcp-credentials/${credential.credential.id}`);

const result = {
  case: "TC-PERF-016",
  part: "(c) result over 256 KB at system level",
  executedAt: new Date().toISOString(),
  sut: "systest stack; Student load0158 in class LOAD200; Practice assignment; MCP credential READ_ONLY",
  assignmentId: asg.id,
  smallAttempt: { ...small, read: smallRead },
  largeAttempt: { ...large, read: largeRead },
};
result.result =
  smallRead.http === 200 &&
  smallRead.isError === false &&
  smallRead.submissionChars >= small.answerChars &&
  largeRead.http === 200 &&
  largeRead.isError === true &&
  largeRead.resultTextStart.includes("MCP_RESULT_TOO_LARGE") &&
  largeRead.responseBytes < 1024
    ? "Pass"
    : "Check";
fs.writeFileSync(path.join(out, "result-016c.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
process.exit(0);

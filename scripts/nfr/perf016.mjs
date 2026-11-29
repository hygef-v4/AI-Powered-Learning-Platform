// TC-PERF-016: MCP parameter (64 KB) and result (256 KB) size limits.
// Set-up: a throwaway subject "NFR PERF016" managed by Subject Manager One with 100 DRAFT questions of ~3,000 characters.
// Usage (repo root): node scripts/nfr/perf016.mjs "<round folder>"
import fs from "node:fs";
import path from "node:path";
import { api, APP, hms, newSubject } from "./common.mjs";
const out = path.join(process.argv[2], "TC-PERF-016_MCP size limits");
fs.mkdirSync(out, { recursive: true });
const sm = await api("sm1");
const tag = hms();
const subj = await newSubject(`PF${tag.slice(0, 4)}`, `NFR PERF016 ${tag}`);
const filler = "Layered architecture separates presentation, business and data access concerns. "
  .repeat(37)
  .slice(0, 3000);
let created = 0;
for (let i = 1; i <= 100; i++) {
  const r = await sm.post(`/api/v1/subjects/${subj.id}/questions`, {
    type: "MCQ_SINGLE",
    stem: `PERF016 Q${i} ${filler}`,
    options: [
      { id: "a", text: "Yes" },
      { id: "b", text: "No" },
    ],
    correctOptionIds: ["a"],
    explanation: "Size test.",
    defaultPoints: 1,
    difficulty: "EASY",
    tags: ["perf-016"],
  });
  if (r.status < 300) created++;
  else if (i === 1) throw new Error(JSON.stringify(r.data));
}
const cred = await sm.post("/api/v1/me/mcp-credentials", {
  label: "PERF-016",
  access: "READ_ONLY",
  days: 7,
});
const mcp = async (name, args) => {
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name, arguments: args },
  });
  const t = Date.now();
  const r = await fetch(APP + "/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${cred.data.token}`,
    },
    body,
  });
  const txt = await r.text();
  let j;
  try {
    j = JSON.parse(txt.replace(/^data: /m, ""));
  } catch {
    j = { raw: txt.slice(0, 200) };
  }
  return {
    http: r.status,
    requestBytes: Buffer.byteLength(body),
    responseBytes: Buffer.byteLength(txt),
    ms: Date.now() - t,
    error: j.error ?? null,
    resultIsError: j.result?.isError ?? null,
    resultText: JSON.stringify(j.result ?? {}).slice(0, 300),
  };
};
const big = await mcp("get_my_capabilities", { pad: "x".repeat(65 * 1024) });
const justUnder = await mcp("list_my_subjects", {});
const page20 = await mcp("list_bank_questions", { subjectId: subj.id, size: 20 });
const page100 = await mcp("list_bank_questions", { subjectId: subj.id, size: 100 });
await sm.del(`/api/v1/me/mcp-credentials/${cred.data.credential.id}`);
const tooLarge = JSON.stringify(page100).includes("MCP_RESULT_TOO_LARGE");
const res = {
  case: "TC-PERF-016",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, Subject Manager One READ_ONLY MCP credential (revoked afterwards)",
  setup: {
    subject: subj.name ?? `NFR PERF016 ${tag}`,
    subjectId: subj.id,
    questionsCreated: created,
    stemChars: 3000,
  },
  params65KB: big,
  control: { list_my_subjects: justUnder, list_bank_questions_size20: page20 },
  result256KB: page100,
  result:
    /64 KB/.test(JSON.stringify(big.error)) && big.error?.code === -32602 && tooLarge
      ? "Pass"
      : "Check",
};
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(res, null, 2));
console.log(
  JSON.stringify({
    result: res.result,
    created,
    params: big.error,
    page20: { bytes: page20.responseBytes, err: page20.error },
    page100: {
      bytes: page100.responseBytes,
      err: page100.error,
      text: page100.resultText.slice(0, 200),
    },
  }),
);
process.exit(0);

// TC-PERF-016 (b): result over the limit through read_question_bank_context on the 100-question subject.
import fs from "node:fs";
import path from "node:path";
import { api, APP } from "./common.mjs";
const file = path.join(process.argv[2], "TC-PERF-016_MCP size limits", "result.json");
const res = JSON.parse(fs.readFileSync(file, "utf8"));
const sm = await api("sm1");
const cred = await sm.post("/api/v1/me/mcp-credentials", {
  label: "PERF-016b",
  access: "READ_ONLY",
  days: 7,
});
const call = async (name, args) => {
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
    j = {};
  }
  return {
    tool: name,
    http: r.status,
    responseBytes: Buffer.byteLength(txt),
    ms: Date.now() - t,
    error: j.error ?? null,
    isError: j.result?.isError ?? null,
    text: (j.result?.content?.[0]?.text ?? "").slice(0, 160),
  };
};
const tries = [
  await call("read_question_bank_context", { subjectId: res.setup.subjectId }),
  await call("read_question_bank_context", { subjectId: res.setup.subjectId, size: 100 }),
];
await sm.del(`/api/v1/me/mcp-credentials/${cred.data.credential.id}`);
res.result256KBviaContext = tries;
const tooLarge = tries.some((t) => /MCP_RESULT_TOO_LARGE/.test(t.text));
res.result = res.params65KB.error?.code === -32602 && tooLarge ? "Pass" : "Check";
fs.writeFileSync(file, JSON.stringify(res, null, 2));
console.log(JSON.stringify({ result: res.result, tries }));
process.exit(0);

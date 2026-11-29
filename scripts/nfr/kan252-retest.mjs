// KAN-252 retest (part of TC-SEC-053): POST a non-JSON body to the material and module create APIs as Teacher One / sm1.
// Expected after the fix: 415 (client error), never 503. A JSON body with invalid data must still return 400.
// Cookies and the XSRF token are never printed. Usage (repo root): node scripts/nfr/kan252-retest.mjs "<out dir>"
import fs from "node:fs";
import path from "node:path";
import { APP, api, fx } from "./common.mjs";

const out = process.argv[2];
if (!out) throw new Error('Usage: node scripts/nfr/kan252-retest.mjs "<out dir>"');
fs.mkdirSync(out, { recursive: true });

async function send(session, apiPath, contentType, body) {
  const headers = {
    Accept: "application/json",
    Cookie: session.cookieHeader(apiPath),
    "Content-Type": contentType,
  };
  if (session.jar.has("XSRF-TOKEN"))
    headers["X-XSRF-TOKEN"] = decodeURIComponent(session.jar.get("XSRF-TOKEN"));
  const started = Date.now();
  const res = await fetch(APP + apiPath, { method: "POST", headers, body, redirect: "manual" });
  const text = await res.text();
  let code = null;
  try {
    code = JSON.parse(text).code ?? null;
  } catch {}
  return { path: apiPath, contentType, status: res.status, code, ms: Date.now() - started };
}

const teacher = await api("t1");
const manager = await api("sm1");
await teacher.get("/api/v1/me/profile");
await manager.get("/api/v1/me/profile");
const materials = `/api/v1/classes/${fx.classId}/materials`;
const modules = `/api/v1/subjects/${fx.subjectId}/modules`;
const checks = [];
for (const [session, apiPath] of [
  [teacher, materials],
  [manager, modules],
]) {
  checks.push(await send(session, apiPath, "application/x-www-form-urlencoded", "a=b"));
  checks.push(await send(session, apiPath, "text/plain", "hello"));
  checks.push(await send(session, apiPath, "application/json", "{}"));
}
const nonJson = checks.filter((c) => c.contentType !== "application/json");
const pass = nonJson.every((c) => c.status === 415) && checks.every((c) => c.status < 500);
const result = {
  case: "KAN-252 retest (TC-SEC-053)",
  executedAt: new Date().toISOString(),
  checks,
  pass,
};
fs.writeFileSync(path.join(out, "kan252-retest.json"), JSON.stringify(result, null, 2));
for (const c of checks)
  console.log(
    `${c.status} ${c.code ?? "-"} ${c.contentType} ${c.path.replace(/[0-9a-f-]{36}/g, "{id}")}`,
  );
console.log(pass ? "PASS: non-JSON bodies return 415, no 5xx" : "FAIL: see kan252-retest.json");
process.exit(pass ? 0 : 1);

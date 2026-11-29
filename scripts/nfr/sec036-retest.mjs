// TC-SEC-036 retest after the nginx fix: issue a material download token, download through nginx (also once with the
// download URL as Referer), then search the nginx access log for the token. The token itself is never printed.
// Usage: node scripts/nfr/sec036-retest.mjs "<out dir>"
import { statePath } from "./state.mjs";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { api, APP } from "./common.mjs";
const out = process.argv[2];
const ids = JSON.parse(fs.readFileSync(statePath("load-ids.json"), "utf8"));
const sv = await api("load0002.systest@fpt.edu.vn");
const tok = await sv.post(`/api/v1/materials/${ids.materialId}/download-token`, {});
const url = String(tok.data?.url);
const token = url.split("/api/v1/files/download/")[1]?.split(/[?#]/)[0];
if (!token || token.length < 16) throw new Error(`no token: HTTP ${tok.status}`);
const since = new Date().toISOString();
const res = await fetch(APP + url, { headers: { Cookie: sv.cookieHeader(url) } });
const bytes = (await res.arrayBuffer()).byteLength;
await fetch(APP + "/api/v1/health", { headers: { Referer: APP + url } }).catch(() => null);
await new Promise((r) => setTimeout(r, 1500));
const logs = execFileSync("docker", ["logs", "--since", since, "systest-nginx-1"], {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "pipe"],
});
const lines = logs
  .split(/\r?\n/)
  .filter((l) => l.includes("/api/v1/files/download/") || l.includes("/api/v1/health"));
const result = {
  case: "TC-SEC-036 retest (nginx access log)",
  executedAt: new Date().toISOString(),
  sut: "systest, nginx 1.30.8 with infra/nginx/snippets/http.conf (server_tokens off, REDACTED download token)",
  tokenIssued: { status: tok.status, length: token.length },
  download: { status: res.status, bytes },
  tokenFoundInNginxLog: logs.includes(token),
  loggedLines: lines.map((l) => l.split(token).join("<TOKEN>")),
};
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(result, null, 2));
console.log(
  JSON.stringify(
    {
      download: result.download,
      tokenFoundInNginxLog: result.tokenFoundInNginxLog,
      loggedLines: result.loggedLines,
    },
    null,
    1,
  ),
);

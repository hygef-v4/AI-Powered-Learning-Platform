// TC-PERF-021: job retry schedule while Mailpit (SMTP) is down. The OTP e-mail job for load0999 requested at
// 2026-11-26T02:35:18Z (Mailpit stopped since the Docker restart at 02:22:58Z) is followed in the worker and backend logs
// until it is failed for good, then Mailpit is started and we check that no duplicate e-mail arrives.
// Usage (repo root): node scripts/nfr/perf021.mjs "<perf round folder>" <job key> <since ISO> <until ISO>
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
const [round, KEY, SINCE, UNTIL] = process.argv.slice(2);
const out = path.join(round, "TC-PERF-021_Job retry schedule");
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const grab = () =>
  ["systest-worker-1", "systest-backend-1"].flatMap((c) => {
    let t = "";
    try {
      t = execFileSync("docker", ["logs", "--since", SINCE, c], {
        encoding: "utf8",
        maxBuffer: 1 << 28,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (e) {
      t = (e.stdout || "") + (e.stderr || "");
    }
    return t
      .split("\n")
      .filter((l) => l.includes(KEY))
      .map((l) => `${c.replace("systest-", "").replace("-1", "")}  ${l.slice(0, 300)}`);
  });
while (Date.now() < Date.parse(UNTIL)) await sleep(15_000);
const lines = grab();
fs.writeFileSync(path.join(out, "job-log-lines.txt"), lines.join("\n") + "\n");
// Recover: start Mailpit and wait 2 minutes for any late (duplicate) delivery
const startAt = new Date().toISOString();
execFileSync("docker", ["start", "systest-mailpit-1"]);
await sleep(120_000);
const search = await (
  await fetch(
    `http://localhost:49025/api/v1/search?query=${encodeURIComponent("to:load0999.systest@fpt.edu.vn")}&limit=50`,
  )
).json();
const after = (search.messages || [])
  .filter((m) => m.Created >= SINCE)
  .map((m) => `${m.Created} ${m.Subject}`);
const times = lines.map((l) => l.match(/(\d{4}-\d\d-\d\dT[\d:.]+Z)/)?.[1]).filter(Boolean);
const gaps = times
  .slice(1)
  .map((t, i) => Math.round((Date.parse(t) - Date.parse(times[i])) / 1000));
const result = {
  case: "TC-PERF-021",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802; e-mail job = OTP_DELIVERY (password-reset OTP for load0999); SMTP down = Mailpit container stopped",
  jobKey: KEY,
  logLines: lines.length,
  timestamps: times,
  gapsSeconds: gaps,
  mailpitStartedAt: startAt,
  mailsToRecipientAfterRecovery: after,
};
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 1));
process.exit(0);

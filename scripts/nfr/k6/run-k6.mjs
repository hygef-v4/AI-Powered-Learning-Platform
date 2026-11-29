// Generic k6 driver for Report-5.4 performance cases on systest. Run from the repo root:
//   node scripts/nfr/k6/run-k6.mjs <script.js> "<evidence folder>" [KEY=VALUE ...]
// Reads the test password from stack.env (never printed), samples docker stats before/after and every 30 s,
// records container restarts / OOM, and copies the script + k6 summary into the evidence folder.
import { statePath, K6_BIN } from "../state.mjs";
import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";

const [script, dir, ...extra] = process.argv.slice(2);
fs.mkdirSync(dir, { recursive: true });
const env = Object.fromEntries(
  fs
    .readFileSync(statePath("stack.env"), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^(TEST_ACCOUNT_PASSWORD|U01_BOOTSTRAP_ADMIN_EMAIL)=(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);
const containers = [
  "systest-backend-1",
  "systest-worker-1",
  "systest-nginx-1",
  "systest-postgres-1",
  "systest-redis-1",
  "systest-rabbitmq-1",
];
const stats = () =>
  execFileSync(
    "docker",
    [
      "stats",
      "--no-stream",
      "--format",
      "{{.Name}} cpu={{.CPUPerc}} mem={{.MemUsage}}",
      ...containers,
    ],
    { encoding: "utf8" },
  ).trim();
const inspect = () =>
  execFileSync(
    "docker",
    [
      "inspect",
      "--format",
      "{{.Name}} restarts={{.RestartCount}} oom={{.State.OOMKilled}} started={{.State.StartedAt}}",
      ...containers,
    ],
    { encoding: "utf8" },
  ).trim();
const before = { at: new Date().toISOString(), stats: stats(), inspect: inspect() };
const summaryFile = path.join(dir, "k6-summary.json");
const args = [
  "run",
  "--quiet",
  "-e",
  `TEST_ACCOUNT_PASSWORD=${env.TEST_ACCOUNT_PASSWORD}`,
  "-e",
  `ADMIN_EMAIL=${env.U01_BOOTSTRAP_ADMIN_EMAIL}`,
  "-e",
  `SUMMARY_FILE=${summaryFile}`,
  "-e",
  `LOAD_IDS=${statePath("load-ids.json")}`,
];
for (const kv of extra) args.push("-e", kv);
args.push(script);
const samples = [];
const timer = setInterval(() => {
  try {
    samples.push({ at: new Date().toISOString(), stats: stats() });
  } catch {
    /* ignore */
  }
}, 30_000);
let stdout = "",
  stderr = "";
const t0 = Date.now();
const p = spawn(K6_BIN, args);
p.stdout.on("data", (d) => {
  stdout += d;
  process.stdout.write(d);
});
p.stderr.on("data", (d) => {
  stderr += d;
  process.stderr.write(d);
});
const code = await new Promise((r) => p.on("close", r));
clearInterval(timer);
const after = { at: new Date().toISOString(), stats: stats(), inspect: inspect() };
const summary = JSON.parse((stdout.match(/SUMMARY (.*)/) || [])[1] || "null");
fs.copyFileSync(script, path.join(dir, path.basename(script)));
const redact = (s) => s.split(env.TEST_ACCOUNT_PASSWORD).join("<password>");
fs.writeFileSync(path.join(dir, "k6-output.txt"), redact(stdout + "\n--- stderr ---\n" + stderr));
const peak = {};
for (const s of samples)
  for (const line of s.stats.split("\n")) {
    const [name, cpu, mem] = line.split(" ");
    const c = parseFloat(cpu.slice(4));
    if (!(name in peak) || c > peak[name].cpu)
      peak[name] = { cpu: c, mem: line.split("mem=")[1], at: s.at };
  }
fs.writeFileSync(
  path.join(dir, "docker.json"),
  JSON.stringify({ before, after, peakCpu: peak, samples }, null, 2),
);
fs.writeFileSync(
  path.join(dir, "run.json"),
  JSON.stringify(
    {
      script: path.basename(script),
      exitCode: code,
      durationS: Math.round((Date.now() - t0) / 1000),
      k6: "v2.4.0",
      summary,
      restartsBefore: before.inspect,
      restartsAfter: after.inspect,
    },
    null,
    2,
  ),
);
console.log(
  "RUN-DONE",
  JSON.stringify({ code, durationS: Math.round((Date.now() - t0) / 1000), summary }),
);

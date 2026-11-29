// Driver for TC-SEC-049: clears the OTP counters (systest set-up), runs the k6 phase, then counts the OTP e-mails in Mailpit.
// Usage (repo root): node scripts/nfr/k6/run-sec049.mjs ip|email "<case folder>"
import { K6_BIN } from "../state.mjs";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
const [phase, dir] = process.argv.slice(2);
fs.mkdirSync(dir, { recursive: true });
const MAIL = "http://localhost:49025",
  E1 = "sec036-j73j0.systest@fpt.edu.vn",
  E2 = "sec005b-dpuy.systest@fpt.edu.vn";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const redis = (cmd) =>
  execFileSync(
    "docker",
    [
      "exec",
      "systest-redis-1",
      "sh",
      "-c",
      `redis-cli --no-auth-warning -a "$REDIS_PASSWORD" ${cmd}`,
    ],
    { encoding: "utf8" },
  ).trim();
const reset = () => {
  const keys = redis('--scan --pattern "ratelimit:auth:otp-*"').split("\n").filter(Boolean);
  for (const k of keys) redis(`DEL ${k}`);
  return keys.length;
};
const mails = async (to, after) => {
  const r = await (
    await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}&limit=50`)
  ).json();
  return (r.messages || [])
    .filter((m) => Date.parse(m.Created) >= after)
    .map((m) => ({ at: m.Created, subject: m.Subject }));
};
const k6 = (env) => {
  const p = spawnSync(
    K6_BIN,
    [
      "run",
      "--quiet",
      ...Object.entries(env).flatMap(([k, v]) => ["-e", `${k}=${v}`]),
      path.join(import.meta.dirname, "sec049-otp-rate-limit.js"),
    ],
    { encoding: "utf8" },
  );
  const outp = (p.stdout || "") + (p.stderr || "");
  const m = outp.match(/ROWS (.*?)" source=console/);
  if (!m) throw new Error(outp.slice(-800));
  return JSON.parse(JSON.parse(`"${m[1]}"`));
};
const res = {
  case: "TC-SEC-049",
  phase,
  sut: "systest, commit be90c802, k6 v2.4.0, one client IP (172.25.0.1 behind nginx)",
  limits: "U01_RL_OTP_COOLDOWN=60s, U01_RL_OTP_PER_EMAIL_PER_HOUR=5, U01_RL_OTP_PER_IP_PER_HOUR=20",
};
res.countersClearedBefore = reset();
const start = Date.now() - 1000;
if (phase === "ip") {
  res.requests = k6({ PHASE: "ip", E2 });
  await sleep(8000);
  res.mailsToExistingAccountAfter21st = await mails(E2, start);
  res.countersClearedForControl = reset();
  const c0 = Date.now() - 1000;
  const r = await fetch("http://localhost:49088/api/v1/auth/password-reset/request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: E2 }),
  });
  await sleep(8000);
  res.control = { status: r.status, mails: await mails(E2, c0) };
  res.pass =
    res.requests.every((x) => x.status === 202) &&
    res.mailsToExistingAccountAfter21st.length === 0 &&
    res.control.mails.length === 1;
} else {
  res.requests = k6({ PHASE: "email", E1 });
  await sleep(8000);
  res.mails = await mails(E1, start);
  res.pass = res.requests.every((x) => x.status === 202) && res.mails.length === 5;
}
res.countersClearedAfter = reset();
res.executedAt = new Date().toISOString();
fs.writeFileSync(path.join(dir, `result-${phase}.json`), JSON.stringify(res, null, 2));
console.log(
  JSON.stringify({
    phase,
    pass: res.pass,
    statuses: res.requests.map((x) => `${x.n}:${x.status}@${x.atSec}`).join(" "),
    mails: (res.mails || res.mailsToExistingAccountAfter21st).length,
    control: res.control?.mails.length,
  }),
);

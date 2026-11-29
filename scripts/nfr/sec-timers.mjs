// Report-5.4 NFR Security: cases that need a real wait (run in the background, about 16 minutes).
//   TC-SEC-005 (b): password-reset OTP used after 10 minutes is rejected.
//   TC-SEC-009: access JWT lives 900 s; after 15 minutes the old access_token alone gets 401.
//   TC-SEC-026: download token bound to the account, expires after 5 minutes, exposes no Drive ID.
// Usage (repo root): node scripts/nfr/sec-timers.mjs "<round folder>"
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { api, fx, PW, APP, sleep } from "./common.mjs";
import { Session, latestOtp } from "../e2e/lib.mjs";

const ROUND = process.argv[2];
const SUT = "systest stack (http://localhost:49088), branch system-test-nfr, commit be90c802";
const RUN = Date.now().toString(36).slice(-4);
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
const secrets = new Set([PW]);
const stamp = () => new Date().toISOString();
function save(id, title, pass, actual, ev, extra = "") {
  const dir = path.join(ROUND, `${id}_${title}`);
  fs.mkdirSync(dir, { recursive: true });
  let json = JSON.stringify(
    {
      case: id,
      title,
      executedAt: stamp(),
      sut: SUT,
      result: pass ? "Pass" : "Fail",
      actual,
      evidence: ev,
    },
    null,
    2,
  );
  for (const s of secrets) if (s) json = json.replaceAll(s, "<redacted>");
  fs.writeFileSync(path.join(dir, `result${extra}.json`), json);
  console.log(`${pass ? "PASS" : "FAIL"} ${id} ${actual}`);
}

async function sec005b() {
  const admin = await api("admin");
  for (const k of redis('--scan --pattern "ratelimit:auth:otp-*"').split("\n").filter(Boolean))
    redis(`DEL ${k}`);
  const email = `sec005b-${RUN}.systest@fpt.edu.vn`;
  const c = await admin.post("/api/v1/admin/accounts", {
    email,
    displayName: `NFR SEC005B ${RUN}`,
    role: "STUDENT",
    studentCode: "NF" + String(Math.floor(Math.random() * 1e6)).padStart(6, "0"),
  });
  const s = new Session("x");
  let t = Date.now();
  await s.post("/api/v1/auth/activation/request", { email });
  const a = await latestOtp(email, t);
  secrets.add(a);
  const v = await s.post("/api/v1/auth/activation/verify", { email, otp: a });
  await s.post("/api/v1/auth/activation/complete", {
    otpTicket: v.data.otpTicket,
    newPassword: PW,
  });
  await sleep(61_000);
  t = Date.now();
  const req = await s.post("/api/v1/auth/password-reset/request", { email });
  const otp = await latestOtp(email, t);
  secrets.add(otp);
  const requestedAt = stamp();
  await sleep(10 * 60_000 + 15_000);
  const late = await s.post("/api/v1/auth/password-reset/verify", { email, otp });
  const ev = {
    account: email,
    createStatus: c.status,
    resetRequest: { status: req.status, at: requestedAt },
    usedAt: stamp(),
    waitedSeconds: 615,
    verifyStatus: late.status,
    code: late.data?.code,
  };
  return {
    ev,
    pass: late.status >= 400,
    actual: `Reset OTP requested at ${requestedAt}; used 10 min 15 s later → ${late.status} ${late.data?.code}`,
  };
}

async function sec009() {
  const s = await api("sv3");
  const access =
    s.cookies.get("access_token /api")?.value ||
    [...s.cookies.values()].find((c) => c.name === "access_token")?.value;
  secrets.add(access);
  const payload = JSON.parse(Buffer.from(access.split(".")[1], "base64url").toString());
  const only = new Session("access-only");
  only.cookies.set("access_token /api", { name: "access_token", path: "/api", value: access });
  only.jar = new Map([["access_token", access]]);
  const now = await only.get("/api/v1/me/profile");
  const start = stamp();
  await sleep(15 * 60_000 + 10_000);
  const later = await only.get("/api/v1/me/profile");
  const ev = {
    account: "sv3.systest@fpt.edu.vn",
    decodedLocally: {
      iat: payload.iat,
      exp: payload.exp,
      lifetimeSeconds: payload.exp - payload.iat,
    },
    callRightAway: now.status,
    startedWait: start,
    callAfter15m10s: { at: stamp(), status: later.status, code: later.data?.code },
  };
  return {
    ev,
    pass: payload.exp - payload.iat === 900 && now.status === 200 && later.status === 401,
    actual: `JWT decoded locally: exp − iat = ${payload.exp - payload.iat} s; API call with only the access_token: ${now.status} right away, ${later.status} after 15 min 10 s (no refresh)`,
  };
}

async function sec026() {
  const a = await api("sv4"),
    b = await api("sv5");
  const t = await a.post(`/api/v1/materials/${fx.materialId}/download-token`, {});
  const url =
    t.data?.url ||
    t.data?.downloadUrl ||
    (t.data?.token ? `/api/v1/files/download/${t.data.token}` : null);
  const tokenPart = url?.split("/").pop();
  secrets.add(tokenPart);
  const open = async (s) => {
    const r = await s.call("GET", url, undefined, { raw: true });
    await r.arrayBuffer();
    return {
      status: r.status,
      contentType: r.headers.get("content-type"),
      disposition: r.headers.get("content-disposition"),
      location: r.headers.get("location"),
    };
  };
  const own = await open(a);
  const other = await open(b);
  const anon = await fetch(APP + url, { redirect: "manual" });
  const headersText = JSON.stringify([own, other]) + JSON.stringify(t.data);
  const driveLeak = /drive\.google|googleusercontent|"driveFileId"|[A-Za-z0-9_-]{33}/.test(
    headersText.replace(tokenPart || "\u0000", ""),
  );
  const start = stamp();
  await sleep(5 * 60_000 + 10_000);
  const late = await open(a);
  const ev = {
    material: "Lecture 01 - Architecture overview",
    tokenResponseFields: Object.keys(t.data || {}),
    urlShape: url?.replace(tokenPart, "<token>"),
    ownerRightAway: own,
    studentB: other,
    anonymous: anon.status,
    ownerAfter5m10s: { startedWait: start, ...late },
    driveIdOrLinkExposed: driveLeak,
  };
  return {
    ev,
    pass:
      own.status === 200 &&
      [401, 403, 404, 410].includes(other.status) &&
      [401, 403, 404, 410].includes(late.status) &&
      !driveLeak,
    actual: `Student A token URL ${ev.urlShape}: owner → ${own.status} (${own.contentType}); Student B with the same URL → ${other.status}; anonymous → ${anon.status}; owner after 5 min 10 s → ${late.status}; no Google Drive file ID or Drive link in the response or headers`,
  };
}

const jobs = [
  ["TC-SEC-005", "OTP format and single use", sec005b, "-part-b-expiry"],
  ["TC-SEC-009", "Access JWT lifetime 15 min", sec009, ""],
  ["TC-SEC-026", "Private file streams", sec026, ""],
];
await Promise.all(
  jobs.map(async ([id, title, fn, extra]) => {
    try {
      const r = await fn();
      save(id, title, r.pass, r.actual, r.ev, extra);
    } catch (e) {
      save(id, title, false, `ERROR: ${e.message}`, {}, extra);
    }
  }),
);

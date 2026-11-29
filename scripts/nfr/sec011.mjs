// TC-SEC-011: refresh session idle timeout and maximum lifetime, on systest started with
// U01_REFRESH_IDLE_TTL=2m and U01_REFRESH_MAX_TTL=5m (envchange.override.yml).
// (a) load0998 signs in, stays idle 2 min 10 s, then refreshes. (b) load0997 signs in and refreshes every 60 s for 6.5 min.
// Usage (repo root): node scripts/nfr/sec011.mjs "<security round folder>"
import fs from "node:fs";
import path from "node:path";
import { api, sleep } from "./common.mjs";
const out = path.join(process.argv[2], "TC-SEC-011_Refresh idle and max lifetime");
fs.mkdirSync(out, { recursive: true });
const steps = [];
const note = (who, step, r, extra = {}) => {
  const e = {
    at: new Date().toISOString(),
    who,
    step,
    status: r?.status,
    code: r?.data?.code,
    ...extra,
  };
  steps.push(e);
  console.log(JSON.stringify(e));
};

async function idle() {
  const s = await api("load0998.systest@fpt.edu.vn");
  const t0 = Date.now();
  note("a", "Signed in", { status: 200 });
  await sleep(130_000);
  const r = await s.post("/api/v1/auth/refresh", {});
  note("a", "Refresh after 2 min 10 s idle", r, {
    secondsSinceSignIn: Math.round((Date.now() - t0) / 1000),
  });
  const me = await s.get("/api/v1/me/profile");
  note("a", "API call with the same cookies afterwards", me);
  return { refresh: r.status, api: me.status };
}
async function max() {
  const s = await api("load0997.systest@fpt.edu.vn");
  const t0 = Date.now();
  note("b", "Signed in", { status: 200 });
  const res = [];
  for (let i = 1; i <= 6; i++) {
    await sleep(60_000 - ((Date.now() - t0) % 60_000) + 5_000 * 0 + 0);
    const r = await s.post("/api/v1/auth/refresh", {});
    const sec = Math.round((Date.now() - t0) / 1000);
    note("b", `Refresh ${i}`, r, { secondsSinceSignIn: sec });
    res.push({ i, sec, status: r.status });
    if (r.status >= 400) break;
  }
  await sleep(25_000);
  const last = await s.post("/api/v1/auth/refresh", {});
  note("b", "Refresh again after the limit", last, {
    secondsSinceSignIn: Math.round((Date.now() - t0) / 1000),
  });
  res.push({ i: "after", sec: Math.round((Date.now() - t0) / 1000), status: last.status });
  return res;
}
const [a, b] = await Promise.all([idle(), max()]);
const okBefore = b.filter((x) => x.sec < 300 && x.i !== "after").every((x) => x.status === 200);
const rejectedAfter = b.filter((x) => x.sec >= 300).every((x) => x.status === 401);
const result = {
  case: "TC-SEC-011",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, backend+worker with U01_REFRESH_IDLE_TTL=2m, U01_REFRESH_MAX_TTL=5m",
  idle: a,
  maxLifetime: b,
  result:
    a.refresh === 401 && okBefore && rejectedAfter && b.some((x) => x.sec >= 300)
      ? "Pass"
      : "Check",
  steps,
};
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(result, null, 2));
console.log(result.result);
process.exit(0);

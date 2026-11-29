// TC-PERF-008 (b): one dashboard source made slow (> 2 s): the subjects table is locked for 8 s in another DB session.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { api, sleep } from "./common.mjs";
const dir = path.join(process.argv[2], "TC-PERF-008_Admin dashboard");
fs.mkdirSync(dir, { recursive: true });
const admin = await api("admin");
const sections = (d) =>
  Object.fromEntries(
    Object.entries(d || {})
      .filter(([k]) => k !== "calculatedAt")
      .map(([k, v]) => [
        k,
        v?.availability ??
          (v && typeof v === "object"
            ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, b?.availability]))
            : v),
      ]),
  );
const timed = async () => {
  const t = Date.now();
  const r = await admin.get("/api/v1/admin/dashboard");
  return { status: r.status, ms: Date.now() - t, sections: sections(r.data) };
};
const normal = await timed();
const lock = spawn(
  "docker",
  [
    "exec",
    "systest-postgres-1",
    "psql",
    "-U",
    "postgres",
    "-d",
    "platform",
    "-c",
    "BEGIN; LOCK TABLE subjects IN ACCESS EXCLUSIVE MODE; SELECT pg_sleep(8); COMMIT;",
  ],
  { stdio: "ignore" },
);
await sleep(1500);
const slow = await timed();
await new Promise((r) => lock.on("exit", r));
await sleep(500);
const after = await timed();
const res = {
  case: "TC-PERF-008",
  part: "slow source",
  executedAt: new Date().toISOString(),
  method:
    "subjects table held with ACCESS EXCLUSIVE lock for 8 s in a separate psql session (systest only)",
  normal,
  whileSubjectsSlow: slow,
  afterLockReleased: after,
};
fs.writeFileSync(path.join(dir, "result-slow-source.json"), JSON.stringify(res, null, 2));
console.log(JSON.stringify(res));
process.exit(0);

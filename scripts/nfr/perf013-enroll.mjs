// TC-PERF-013 (c): ghi danh 200 e-mail vào một lớp mới (môn mới mỗi lần để không vướng "đang ở lớp khác cùng môn").
// Usage: node scripts/nfr/perf013-enroll.mjs <runs> [--profile] [outDir]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { api, fx, today, must } from "./common.mjs";
const runs = Number(process.argv[2] ?? 1);
const profile = process.argv.includes("--profile");
const outDir = process.argv.slice(3).find((a) => !a.startsWith("--"));
const sql = (q) =>
  execFileSync(
    "docker",
    [
      "exec",
      "systest-postgres-1",
      "psql",
      "-U",
      "postgres",
      "-d",
      "platform",
      "-At",
      "-F",
      "\t",
      "-c",
      q,
    ],
    { encoding: "utf8" },
  ).trim();
const admin = await api("admin"),
  sm = await api("sm1");
const text = Array.from(
  { length: 200 },
  (_, i) => `load${String(i + 1).padStart(4, "0")}.systest@fpt.edu.vn`,
).join("\n");
const results = [];
for (let n = 0; n < runs; n++) {
  const tag = Date.now().toString(36).toUpperCase().slice(-5);
  const s = must(
    await admin.post("/api/v1/admin/subjects", {
      code: `EN${tag}`,
      name: `NFR enroll ${tag}`,
      description: "TC-PERF-013 retest",
      managerId: fx.accounts.sm1.id,
    }),
    "subject",
  );
  let cls = must(
    await sm.post("/api/v1/manager/classes", {
      subjectId: s.id,
      code: `EN${tag}-C`,
      name: `NFR enroll ${tag}`,
      description: "TC-PERF-013 retest",
      startsOn: today(),
      teacherId: fx.accounts.t1.id,
    }),
    "class",
  );
  cls = must(
    await sm.put(`/api/v1/manager/classes/${cls.id}/status`, {
      status: "OPEN",
      version: cls.version,
    }),
    "open class",
  );
  if (profile) sql("select pg_stat_statements_reset()");
  const t0 = performance.now();
  const r = await sm.post(`/api/v1/manager/classes/${cls.id}/enrollments:batch`, { text });
  const ms = Math.round(performance.now() - t0);
  const byResult = (Array.isArray(r.data) ? r.data : []).reduce(
    (a, x) => ((a[x.result] = (a[x.result] || 0) + 1), a),
    {},
  );
  results.push({ run: n + 1, classId: cls.id, status: r.status, ms, byResult });
  console.log(JSON.stringify(results.at(-1)));
  if (profile) {
    console.log(
      sql(
        `select calls, round(total_exec_time::numeric,1), left(regexp_replace(query,'[[:space:]]+',' ','g'),140) from pg_stat_statements where dbid=(select oid from pg_database where datname='platform') order by total_exec_time desc limit 25`,
      ),
    );
    console.log(
      "total",
      sql(
        `select sum(calls), round(sum(total_exec_time)::numeric) from pg_stat_statements where dbid=(select oid from pg_database where datname='platform')`,
      ),
    );
  }
}
if (outDir) {
  const out = path.join(outDir, "TC-PERF-013_Bulk imports");
  fs.mkdirSync(out, { recursive: true });
  const result = {
    case: "TC-PERF-013 (enrollment by 200 e-mails)",
    executedAt: new Date().toISOString(),
    targetMs: 5000,
    runs: results,
    result: results.every((r) => r.status === 200 && r.byResult.ENROLLED === 200 && r.ms <= 5000)
      ? "Pass"
      : "Check",
  };
  fs.writeFileSync(path.join(out, "enrollment-retest.json"), JSON.stringify(result, null, 2));
  console.log(result.result);
}
process.exit(0);

// TC-PERF-010: Gradebook CSV and XLSX export of LOAD200 (200 students x 30 assignments), 10 times each, as Teacher One.
// Checks the time of each export, the row count and that no export file is left on the server (backend/worker temp + data dirs).
// Usage (repo root): node scripts/nfr/perf010.mjs "<perf round folder>"
import { statePath } from "./state.mjs";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { api, APP } from "./common.mjs";
const require = createRequire(import.meta.url);
const XLSX = require("../../frontend/node_modules/xlsx");
const out = path.join(process.argv[2], "TC-PERF-010_Gradebook export");
fs.mkdirSync(out, { recursive: true });
const ids = JSON.parse(fs.readFileSync(statePath("load-ids.json"), "utf8"));
const files = () =>
  ["systest-backend-1", "systest-worker-1"]
    .map(
      (c) =>
        c +
        ":\n" +
        execFileSync(
          "docker",
          [
            "exec",
            c,
            "sh",
            "-c",
            "find /tmp /app/data -type f 2>/dev/null | grep -v hsperfdata | sort",
          ],
          { encoding: "utf8" },
        ),
    )
    .join("\n");
const before = files();
const t1 = await api("t1");
const runs = [];
for (const format of ["csv", "xlsx"])
  for (let i = 1; i <= 10; i++) {
    const t0 = performance.now();
    const r = await fetch(
      `${APP}/api/v1/classes/${ids.classId}/gradebook/export?format=${format}`,
      { headers: { Cookie: t1.cookieHeader("/api/v1/") } },
    );
    const buf = Buffer.from(await r.arrayBuffer());
    const ms = Math.round(performance.now() - t0);
    let rows = null,
      cols = null;
    if (r.status === 200) {
      const wb =
        format === "csv"
          ? XLSX.read(buf.toString("utf8").replace(/^﻿/, ""), { type: "string" })
          : XLSX.read(buf, { type: "buffer" });
      const data = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {
        header: 1,
        blankrows: false,
      });
      rows = data.length - 1;
      cols = data[0]?.length;
      if (i === 1) fs.writeFileSync(path.join(out, `gradebook-export.${format}`), buf);
    } else if (i === 1) console.log(format, r.status, buf.toString("utf8").slice(0, 200));
    runs.push({
      format,
      run: i,
      status: r.status,
      ms,
      bytes: buf.length,
      dataRows: rows,
      columns: cols,
      disposition: r.headers.get("content-disposition"),
    });
    console.log(JSON.stringify(runs.at(-1)));
  }
const after = files();
const max = (f) => Math.max(...runs.filter((r) => r.format === f).map((r) => r.ms));
const result = {
  case: "TC-PERF-010",
  executedAt: new Date().toISOString(),
  sut: "systest, commit be90c802, class LOAD200 (200 students x 30 assignments), Teacher One",
  maxMs: { csv: max("csv"), xlsx: max("xlsx") },
  rows: [...new Set(runs.map((r) => r.dataRows))],
  newServerFiles: after !== before,
  serverFilesBefore: before,
  serverFilesAfter: after,
  runs,
};
result.result =
  runs.every((r) => r.status === 200 && r.ms <= 10000 && r.dataRows === 200) && after === before
    ? "Pass"
    : "Check";
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(result, null, 2));
console.log(
  result.result,
  JSON.stringify(result.maxMs),
  result.rows,
  "new files:",
  result.newServerFiles,
);
process.exit(0);

// TC-PERF-012: upload of a ~50 MB PDF as a class material (Teacher One, LOAD200), text extraction time, and viewing /
// downloading by a student while the extraction runs.
// Usage (repo root): node scripts/nfr/perf012.mjs "<perf round folder>"
import { statePath } from "./state.mjs";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { api, APP, sleep, must } from "./common.mjs";
const out = path.join(process.argv[2], "TC-PERF-012_Large material upload");
fs.mkdirSync(out, { recursive: true });
const ids = JSON.parse(fs.readFileSync(statePath("load-ids.json"), "utf8"));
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
      "|",
      "-c",
      q,
    ],
    { encoding: "utf8" },
  ).trim();

// Build a valid text PDF of about 50 MB (2,100 pages, uncompressed text streams; limit 50 MiB)
const PAGES = 2100,
  LINES = 60;
const parts = [],
  offsets = [];
let size = 0;
const push = (s) => {
  const b = Buffer.from(s, "latin1");
  parts.push(b);
  size += b.length;
};
push("%PDF-1.4\n");
const obj = (n, body) => {
  offsets[n] = size;
  push(`${n} 0 obj\n${body}\nendobj\n`);
};
obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
obj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
const kids = [];
for (let p = 0; p < PAGES; p++) {
  const pageNo = 4 + p * 2,
    contNo = pageNo + 1;
  kids.push(`${pageNo} 0 R`);
  let text = "BT /F1 8 Tf 30 800 Td 10 TL\n";
  for (let l = 0; l < LINES; l++)
    text += `(Page ${p + 1} line ${l + 1}: layered architecture separates presentation, business logic, persistence and database concerns for maintainability and testing. ${"x".repeat(240)}) Tj T*\n`;
  text += "ET";
  obj(
    pageNo,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contNo} 0 R >>`,
  );
  obj(contNo, `<< /Length ${Buffer.byteLength(text, "latin1")} >>\nstream\n${text}\nendstream`);
}
obj(2, `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${PAGES} >>`);
const count = 4 + PAGES * 2;
const xref = size;
let x = `xref\n0 ${count}\n0000000000 65535 f \n`;
for (let i = 1; i < count; i++) x += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
push(x + `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
// PERF012_PDF: path of a real PDF to upload instead of the generated text-only one.
const PDF_FILE = process.env.PERF012_PDF || null;
const pdf = PDF_FILE ? fs.readFileSync(PDF_FILE) : Buffer.concat(parts);
const PDF_NAME = PDF_FILE ? path.basename(PDF_FILE) : "perf012-large-material.pdf";
console.log("pdf bytes", pdf.length);

// The stack runs on the same host, so the upload is throttled to a normal network speed
// (PERF012_UPLOAD_MBIT, default 10 Mbit/s) instead of going at loopback speed.
const UPLOAD_MBIT = Number(process.env.PERF012_UPLOAD_MBIT || 10);
const BOUNDARY = `----perf012${Date.now()}`;
const multipartBody = Buffer.concat([
  Buffer.from(
    `--${BOUNDARY}\r\nContent-Disposition: form-data; name="purpose"\r\n\r\nMATERIAL\r\n` +
      `--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="${PDF_NAME}"\r\n` +
      "Content-Type: application/pdf\r\n\r\n",
  ),
  pdf,
  Buffer.from(`\r\n--${BOUNDARY}--\r\n`),
]);

function createThrottledStream(body, mbitPerSecond) {
  const CHUNK_BYTES = 64 * 1024;
  const bytesPerMs = (mbitPerSecond * 1_000_000) / 8 / 1000;
  let offset = 0;
  const startedAt = performance.now();
  return new ReadableStream({
    async pull(controller) {
      if (offset >= body.length) {
        controller.close();
        return;
      }
      const dueAt = startedAt + offset / bytesPerMs;
      const waitMs = dueAt - performance.now();
      if (waitMs > 0) await sleep(waitMs);
      controller.enqueue(body.subarray(offset, offset + CHUNK_BYTES));
      offset += CHUNK_BYTES;
    },
  });
}

const t1 = await api("t1");
const tUp = performance.now();
const up = await fetch(APP + "/api/v1/files", {
  method: "POST",
  body: createThrottledStream(multipartBody, UPLOAD_MBIT),
  duplex: "half",
  headers: {
    "Content-Type": `multipart/form-data; boundary=${BOUNDARY}`,
    "Content-Length": String(multipartBody.length),
    Cookie: t1.cookieHeader("/api/v1/"),
    "X-XSRF-TOKEN": decodeURIComponent(t1.jar.get("XSRF-TOKEN") || ""),
  },
});
const upData = await up.json().catch(() => ({}));
const uploadMs = Math.round(performance.now() - tUp);
console.log("upload", up.status, uploadMs, "ms", JSON.stringify(upData).slice(0, 200));
const tMat = performance.now();
const mat = must(
  await t1.post(`/api/v1/classes/${ids.classId}/materials`, {
    kind: "FILE",
    title: "NFR PERF012 50 MB material",
    description: "Large PDF",
    orderNo: 50,
    source: { fileRef: upData?.fileRef?.value ?? upData?.fileRef, videoUrl: null },
    moduleId: ids.moduleId,
  }),
  "material",
);
const createMs = Math.round(performance.now() - tMat);
const createdAt = Date.now();
const st = () =>
  sql(
    `select coalesce(text_status,'null')||'|'||byte_size||'|'||coalesce(length(extracted_text),0) from material_versions where material_id='${mat.id}' order by version_no desc limit 1`,
  );
// While the extraction runs: a student opens the material and downloads it
const sv = await api("load0002.systest@fpt.edu.vn");
const during = [];
let status = st(),
  extractedAfterMs = null;
for (let i = 0; i < 200; i++) {
  if (i < 3) {
    const t0 = performance.now();
    const v = await sv.get(`/api/v1/materials/${mat.id}?classId=${ids.classId}`);
    const viewMs = Math.round(performance.now() - t0);
    const t2 = performance.now();
    const tok = await sv.post(`/api/v1/materials/${mat.id}/download-token`, {});
    const tokMs = Math.round(performance.now() - t2);
    let dl = null;
    if (tok.status === 200) {
      const t3 = performance.now();
      // The download link needs the student's session, like in the browser.
      const r = await fetch(APP + tok.data.url, {
        headers: { Cookie: sv.cookieHeader("/api/v1/") },
      });
      const b = Buffer.from(await r.arrayBuffer());
      dl = { status: r.status, bytes: b.length, ms: Math.round(performance.now() - t3) };
    }
    during.push({
      at: new Date().toISOString(),
      textStatus: st(),
      view: `${v.status} ${viewMs} ms`,
      token: `${tok.status} ${tokMs} ms`,
      download: dl,
    });
    console.log(JSON.stringify(during.at(-1)));
  }
  status = st();
  if (/^(EXTRACTED|NO_TEXT|FAILED)/.test(status)) {
    extractedAfterMs = Date.now() - createdAt;
    break;
  }
  await sleep(2000);
}
const backendImageCreated = execFileSync(
  "docker",
  ["inspect", "systest-backend-1", "--format", "{{.Created}}"],
  { encoding: "utf8" },
).trim();
const result = {
  case: "TC-PERF-012",
  executedAt: new Date().toISOString(),
  sut:
    `systest, backend image built ${backendImageCreated}, Teacher One, class LOAD200; ` +
    `upload throttled to ${UPLOAD_MBIT} Mbit/s; student downloads with the student session`,
  uploadMbit: UPLOAD_MBIT,
  pdf: PDF_FILE
    ? { bytes: pdf.length, file: PDF_NAME, source: "PERF012_PDF" }
    : { bytes: pdf.length, pages: PAGES, source: "generated text-only PDF" },
  upload: { status: up.status, ms: uploadMs },
  createMaterial: { ms: createMs, id: mat.id },
  finalTextStatus: status,
  extractionMs: extractedAfterMs,
  duringExtraction: during,
};
result.result =
  up.status < 300 &&
  uploadMs <= 60000 &&
  extractedAfterMs !== null &&
  extractedAfterMs <= 120000 &&
  during.every((d) => /^200/.test(d.view) && d.download?.status === 200)
    ? "Pass"
    : "Check";
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(result, null, 2));
console.log(result.result, JSON.stringify({ uploadMs, extractedAfterMs, status }));
process.exit(0);

// TC-SEC-052: OWASP ZAP baseline (passive only) of the staging site, anonymous.
// Spider (GET only, no form posts, 2 threads, at most 3 minutes) + AJAX-free passive scan; no active scan, no sign-in.
// Needs a ZAP daemon on 127.0.0.1:8090 (API key disabled, loopback only).
// Usage (repo root): node scripts/nfr/zap052.mjs "<round folder>"
import fs from "node:fs";
import path from "node:path";

const ZAP = "http://127.0.0.1:8090";
const TARGET = "https://staging.alapedu.online:8443";
const out = path.join(process.argv[2], "TC-SEC-052_ZAP baseline staging");
fs.mkdirSync(out, { recursive: true });
const logFile = path.join(out, "run-log.txt");
const log = (...a) => {
  const l = `${new Date().toISOString()} ${a.join(" ")}`;
  console.log(l);
  fs.appendFileSync(logFile, l + "\n");
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function z(p, params = {}) {
  const r = await fetch(ZAP + p, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`${p}: ${r.status} ${t.slice(0, 300)}`);
  return JSON.parse(t);
}
for (let i = 0; ; i++) {
  try {
    log("ZAP", (await z("/JSON/core/view/version/")).version);
    break;
  } catch (e) {
    if (i > 60) throw e;
    await sleep(3000);
  }
}

await z("/JSON/context/action/newContext/", { contextName: "staging" });
await z("/JSON/context/action/includeInContext/", {
  contextName: "staging",
  regex: `${TARGET.replace(/\./g, "\\.")}.*`,
});
await z("/JSON/spider/action/excludeFromScan/", {
  regex: "^(?!https://staging\\.alapedu\\.online:8443).*",
});
await z("/JSON/spider/action/excludeFromScan/", { regex: ".*/api/v1/auth/.*" });
await z("/JSON/spider/action/excludeFromScan/", { regex: ".*/mailpit.*" });
await z("/JSON/spider/action/setOptionPostForm/", { Boolean: "false" });
await z("/JSON/spider/action/setOptionProcessForm/", { Boolean: "false" });
await z("/JSON/spider/action/setOptionThreadCount/", { Integer: "2" });
await z("/JSON/spider/action/setOptionMaxDuration/", { Integer: "3" });
await z("/JSON/spider/action/setOptionMaxDepth/", { Integer: "5" });
await z("/JSON/pscan/action/enableAllScanners/");
log(
  "Options set: GET-only spider, 2 threads, max 3 min, depth 5; passive rules all enabled; no active scan",
);

// Seed: the main public pages and assets of the SPA, then spider
for (const p of [
  "/",
  "/login",
  "/forgot-password",
  "/activate",
  "/robots.txt",
  "/sitemap.xml",
  "/api/v1/health",
  "/api/v1/me",
]) {
  try {
    await z("/JSON/core/action/accessUrl/", { url: TARGET + p, followRedirects: "true" });
  } catch (e) {
    log("accessUrl", p, e.message.slice(0, 120));
  }
}
const { scan } = await z("/JSON/spider/action/scan/", {
  url: TARGET + "/",
  contextName: "staging",
  recurse: "true",
});
for (;;) {
  const s = (await z("/JSON/spider/view/status/", { scanId: scan })).status;
  if (s === "100") break;
  await sleep(3000);
}
const urls = (await z("/JSON/spider/view/results/", { scanId: scan })).results;
log("Spider done:", urls.length, "URLs");
for (;;) {
  const n = Number((await z("/JSON/pscan/view/recordsToScan/")).recordsToScan);
  if (n === 0) break;
  await sleep(2000);
}
log("Passive scan queue empty");

const msgs = Number(
  (await z("/JSON/core/view/numberOfMessages/", { baseurl: TARGET })).numberOfMessages,
);
const alerts = (await z("/JSON/core/view/alerts/", { baseurl: TARGET, start: "0", count: "5000" }))
  .alerts;
const byRisk = {};
const grouped = {};
for (const a of alerts) {
  byRisk[a.risk] = (byRisk[a.risk] || 0) + 1;
  const k = `${a.risk} | ${a.alert} (plugin ${a.pluginId})`;
  (grouped[k] ??= { risk: a.risk, confidence: a.confidence, cwe: a.cweid, count: 0, sample: [] })
    .count++;
  if (grouped[k].sample.length < 3)
    grouped[k].sample.push(
      `${a.method} ${a.url}${a.evidence ? ` :: ${String(a.evidence).slice(0, 120)}` : ""}`,
    );
}
fs.writeFileSync(path.join(out, "spider-urls.txt"), urls.join("\n") + "\n");
fs.writeFileSync(
  path.join(out, "alerts-summary.json"),
  JSON.stringify(
    {
      target: TARGET,
      at: new Date().toISOString(),
      messages: msgs,
      spiderUrls: urls.length,
      byRisk,
      grouped,
    },
    null,
    2,
  ),
);
const rep = await z("/JSON/reports/action/generate/", {
  title: "TC-SEC-052 ZAP baseline (passive) - staging",
  template: "traditional-html",
  reportDir: path.resolve(out),
  reportFileName: "zap-baseline-staging.html",
  sites: TARGET,
});
log("Report", rep.generate ?? JSON.stringify(rep));
log("Messages", msgs, "alerts by risk", JSON.stringify(byRisk));
for (const [k, v] of Object.entries(grouped).sort()) log(" -", k, "x" + v.count, "|", v.sample[0]);
process.exit(0);

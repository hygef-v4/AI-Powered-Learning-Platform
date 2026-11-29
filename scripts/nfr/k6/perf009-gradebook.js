// TC-PERF-009: Gradebook view of LOAD200 (200 students x 30 assignments). 10 VUs for 5 min as Teacher One.
// Each iteration opens a gradebook page (20 rows, page 1-10, sometimes with a name search), then thinks 1-2 s.
import http from "k6/http";
import { check, sleep } from "k6";
const APP = __ENV.APP || "http://localhost:49088";
const IDS = JSON.parse(open(__ENV.LOAD_IDS || "../../../.tmp/systemtest/load-ids.json"));
export const options = {
  scenarios: { gradebook: { executor: "constant-vus", vus: 10, duration: "5m" } },
  thresholds: {
    "http_req_duration{call:gradebook}": ["p(95)<1000"],
    http_req_failed: ["rate<0.01"],
  },
};
export function setup() {
  const r = http.post(
    `${APP}/api/v1/auth/login`,
    JSON.stringify({ email: "t1.systest@fpt.edu.vn", password: __ENV.TEST_ACCOUNT_PASSWORD }),
    { headers: { "Content-Type": "application/json" } },
  );
  if (r.status !== 200) throw new Error("t1 sign-in " + r.status);
  return { access: r.cookies.access_token[0].value };
}
export default function (d) {
  const page = 1 + Math.floor(Math.random() * 10);
  const q =
    Math.random() < 0.2
      ? `&q=Load%20Student%20${String(Math.floor(Math.random() * 200) + 1).padStart(4, "0")}`
      : "";
  const r = http.get(
    `${APP}/api/v1/classes/${IDS.classId}/gradebook?page=${q ? 1 : page}&size=20${q}`,
    { cookies: { access_token: { value: d.access, replace: true } }, tags: { call: "gradebook" } },
  );
  check(r, { 200: (x) => x.status === 200 });
  if (r.status !== 200) console.log(`gradebook ${r.status} ${String(r.body).slice(0, 160)}`);
  sleep(1 + Math.random());
}
export function handleSummary(d) {
  const t = (k) => {
    const m = d.metrics[k];
    return m
      ? {
          count: m.values.count,
          p95: Math.round(m.values["p(95)"]),
          avg: Math.round(m.values.avg),
          max: Math.round(m.values.max),
        }
      : null;
  };
  return {
    stdout:
      "SUMMARY " +
      JSON.stringify({
        requests: d.metrics.http_reqs.values.count,
        failedRate: d.metrics.http_req_failed.values.rate,
        checksFailed: d.metrics.checks.values.fails,
        gradebook: t("http_req_duration{call:gradebook}"),
      }) +
      "\n",
    [__ENV.SUMMARY_FILE || "perf009-summary.json"]: JSON.stringify(d, null, 2),
  };
}

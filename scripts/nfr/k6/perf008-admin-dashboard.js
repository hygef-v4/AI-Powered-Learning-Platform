// TC-PERF-008: Admin Dashboard counts under 20 virtual users for 5 minutes (each VU loads the page's 3 calls, then thinks 1 s).
import http from "k6/http";
import { check, sleep } from "k6";
const APP = __ENV.APP || "http://localhost:49088";
export const options = {
  scenarios: { dashboard: { executor: "constant-vus", vus: 20, duration: "5m" } },
  thresholds: {
    "http_req_duration{call:dashboard}": ["p(95)<1000"],
    "http_req_duration{call:activity}": ["p(95)<1000"],
    "http_req_duration{call:backups}": ["p(95)<1000"],
    http_req_failed: ["rate<0.01"],
  },
};
export function setup() {
  const r = http.post(
    `${APP}/api/v1/auth/login`,
    JSON.stringify({ email: __ENV.ADMIN_EMAIL, password: __ENV.TEST_ACCOUNT_PASSWORD }),
    { headers: { "Content-Type": "application/json" } },
  );
  const c = r.cookies.access_token && r.cookies.access_token[0];
  if (!c) throw new Error("admin sign-in failed: " + r.status);
  return { cookie: `access_token=${c.value}` };
}
export default function (data) {
  const p = { headers: { Cookie: data.cookie } };
  const res = http.batch([
    ["GET", `${APP}/api/v1/admin/dashboard`, null, { ...p, tags: { call: "dashboard" } }],
    ["GET", `${APP}/api/v1/admin/dashboard/activity`, null, { ...p, tags: { call: "activity" } }],
    [
      "GET",
      `${APP}/api/v1/admin/dashboard/backups?page=0&size=10`,
      null,
      { ...p, tags: { call: "backups" } },
    ],
  ]);
  for (const r of res) check(r, { "status 200": (x) => x.status === 200 });
  sleep(1);
}
export function handleSummary(d) {
  const t = (k) => {
    const m = d.metrics[k];
    return m
      ? {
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
        dashboard: t("http_req_duration{call:dashboard}"),
        activity: t("http_req_duration{call:activity}"),
        backups: t("http_req_duration{call:backups}"),
        checksFailed: d.metrics.checks.values.fails,
      }) +
      "\n",
    [__ENV.SUMMARY_FILE || "perf008-summary.json"]: JSON.stringify(d, null, 2),
  };
}

// TC-PERF-001: mixed non-AI student API load. 100 VUs (seeded load students in class LOAD200), ramp-up 2 min, steady 10 min.
// Each iteration calls one endpoint group chosen by weight, then thinks 1–3 s.
import http from "k6/http";
import { check, sleep } from "k6";
const APP = __ENV.APP || "http://localhost:49088";
const IDS = JSON.parse(open(__ENV.LOAD_IDS || "../../../.tmp/systemtest/load-ids.json"));
const GROUPS = [
  "dashboard",
  "assignments",
  "assignmentDetail",
  "quizzes",
  "notifications",
  "materials",
  "downloadToken",
];
const th = {};
for (const g of GROUPS) th[`http_req_duration{group:${g}}`] = ["p(95)<500"];
export const options = {
  scenarios: {
    mixed: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "2m", target: 100 },
        { duration: "10m", target: 100 },
        { duration: "20s", target: 0 },
      ],
      gracefulRampDown: "10s",
    },
  },
  thresholds: { ...th, http_req_failed: ["rate<0.01"] },
};
let C = null;
function keep(r) {
  for (const k of ["access_token", "refresh_token", "XSRF-TOKEN"]) {
    const v = (r.cookies[k] || []).filter((c) => c.value).pop();
    if (v) (C ??= {})[k] = v.value;
  }
}
function ck(extra = {}) {
  const o = {};
  for (const [k, v] of Object.entries(C || {}))
    if (k !== "refresh_token") o[k] = { value: v, replace: true };
  return { ...o, ...extra };
}
function xsrf() {
  return decodeURIComponent((C && C["XSRF-TOKEN"]) || "");
}
let signedIn = false;
function signIn() {
  const email = `load${String(__VU).padStart(4, "0")}.systest@fpt.edu.vn`;
  const r = http.post(
    `${APP}/api/v1/auth/login`,
    JSON.stringify({ email, password: __ENV.TEST_ACCOUNT_PASSWORD }),
    { headers: { "Content-Type": "application/json" }, tags: { group: "signin" } },
  );
  if (r.status !== 200) throw new Error(`sign-in ${email}: ${r.status}`);
  keep(r);
  signedIn = true;
}
export default function () {
  if (!signedIn) signIn();
  const g = GROUPS[Math.floor(Math.random() * GROUPS.length)];
  const p = { tags: { group: g }, cookies: ck() };
  let r;
  switch (g) {
    case "dashboard":
      r = http.get(`${APP}/api/v1/me/classes/${IDS.classId}`, p);
      break;
    case "assignments":
      r = http.get(`${APP}/api/v1/me/assignments`, p);
      break;
    case "assignmentDetail":
      r = http.get(
        `${APP}/api/v1/me/assignments/${IDS.assignments[Math.floor(Math.random() * IDS.assignments.length)]}?classId=${IDS.classId}`,
        p,
      );
      break;
    case "quizzes":
      r = http.get(`${APP}/api/v1/me/quizzes?classId=${IDS.classId}`, p);
      break;
    case "notifications":
      r = http.get(`${APP}/api/v1/me/notifications`, p);
      break;
    case "materials":
      r = http.get(`${APP}/api/v1/me/classes/${IDS.classId}/materials`, p);
      break;
    case "downloadToken":
      r = http.post(`${APP}/api/v1/materials/${IDS.materialId}/download-token`, "{}", {
        headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": xsrf() },
        tags: { group: g },
        cookies: ck(),
      });
      break;
  }
  check(r, { "2xx": (x) => x.status >= 200 && x.status < 300 });
  if (r.status >= 300 && Math.random() < 0.05)
    console.log(`${g} ${r.status} ${String(r.body).slice(0, 160)}`);
  sleep(1 + Math.random() * 2);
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
  const groups = Object.fromEntries(GROUPS.map((g) => [g, t(`http_req_duration{group:${g}}`)]));
  return {
    stdout:
      "SUMMARY " +
      JSON.stringify({
        requests: d.metrics.http_reqs.values.count,
        failedRate: d.metrics.http_req_failed.values.rate,
        checksFailed: d.metrics.checks.values.fails,
        all: t("http_req_duration"),
        groups,
      }) +
      "\n",
    [__ENV.SUMMARY_FILE || "perf001-summary.json"]: JSON.stringify(d, null, 2),
  };
}

// TC-PERF-002: sign-in and refresh under load. 100 VUs, each with its own seeded account (load0101..load0200), for 5 min.
// Each iteration: sign in, think 10 s, refresh, think 10 s, refresh, think 10 s, sign out (a fresh session every ~30 s per user).
import http from "k6/http";
import { check, sleep } from "k6";
const APP = __ENV.APP || "http://localhost:49088";
export const options = {
  scenarios: { auth: { executor: "constant-vus", vus: 100, duration: "5m", gracefulStop: "30s" } },
  thresholds: {
    "http_req_duration{call:login}": ["p(95)<500"],
    "http_req_duration{call:refresh}": ["p(95)<500"],
    http_req_failed: ["rate<0.01"],
  },
};
const J = { headers: { "Content-Type": "application/json" } };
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
export default function () {
  const email = `load${String(100 + __VU).padStart(4, "0")}.systest@fpt.edu.vn`;
  const l = http.post(
    `${APP}/api/v1/auth/login`,
    JSON.stringify({ email, password: __ENV.TEST_ACCOUNT_PASSWORD }),
    { ...J, tags: { call: "login" } },
  );
  C = null;
  check(l, { "login 200": (r) => r.status === 200 });
  keep(l);
  if (l.status !== 200) {
    console.log(`login ${l.status} ${String(l.body).slice(0, 120)}`);
    sleep(5);
    return;
  }
  for (let i = 0; i < 2; i++) {
    sleep(8 + Math.random() * 4);
    const r = http.post(`${APP}/api/v1/auth/refresh`, "{}", {
      headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": xsrf() },
      tags: { call: "refresh" },
      cookies: ck({ refresh_token: { value: C.refresh_token, replace: true } }),
    });
    keep(r);
    check(r, { "refresh 2xx": (x) => x.status >= 200 && x.status < 300 });
    if (r.status >= 300) console.log(`refresh ${r.status} ${String(r.body).slice(0, 120)}`);
  }
  sleep(8 + Math.random() * 4);
  http.post(`${APP}/api/v1/auth/logout`, "{}", {
    headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": xsrf() },
    tags: { call: "logout" },
    cookies: ck({ refresh_token: { value: C.refresh_token, replace: true } }),
  });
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
        login: t("http_req_duration{call:login}"),
        refresh: t("http_req_duration{call:refresh}"),
      }) +
      "\n",
    [__ENV.SUMMARY_FILE || "perf002-summary.json"]: JSON.stringify(d, null, 2),
  };
}

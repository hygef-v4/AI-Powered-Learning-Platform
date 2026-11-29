// TC-PERF-002 (đo năng lực, quyết định 3A): sign-in ở tốc độ đến cố định RATE lượt/giây trong 3 phút, mỗi lượt đăng nhập
// rồi đăng xuất ngay bằng một tài khoản seed (load0101..load0200). Dùng để đề xuất mục tiêu dạng throughput cho bcrypt 12.
import http from "k6/http";
import { check } from "k6";
const APP = __ENV.APP || "http://localhost:49088";
const RATE = Number(__ENV.RATE || 2);
export const options = {
  scenarios: {
    auth: {
      executor: "constant-arrival-rate",
      rate: RATE,
      timeUnit: "1s",
      duration: "3m",
      preAllocatedVUs: 100,
      maxVUs: 100,
      gracefulStop: "40s",
    },
  },
  thresholds: { "http_req_duration{call:login}": ["p(95)<1000"], http_req_failed: ["rate<0.01"] },
};
const J = { "Content-Type": "application/json" };
let n = 0;
export default function () {
  const email = `load${String(101 + ((__VU * 7 + n++) % 100)).padStart(4, "0")}.systest@fpt.edu.vn`;
  const l = http.post(
    `${APP}/api/v1/auth/login`,
    JSON.stringify({ email, password: __ENV.TEST_ACCOUNT_PASSWORD }),
    { headers: J, tags: { call: "login" } },
  );
  check(l, { "login 200": (r) => r.status === 200 });
  if (l.status !== 200) {
    console.log(`login ${l.status} ${String(l.body).slice(0, 120)}`);
    return;
  }
  const x = (l.cookies["XSRF-TOKEN"] || []).filter((c) => c.value).pop();
  http.post(`${APP}/api/v1/auth/logout`, "{}", {
    headers: { ...J, "X-XSRF-TOKEN": x ? decodeURIComponent(x.value) : "" },
    tags: { call: "logout" },
  });
}
export function handleSummary(d) {
  const m = d.metrics["http_req_duration{call:login}"];
  const t = m
    ? {
        p50: Math.round(m.values.med),
        p90: Math.round(m.values["p(90)"]),
        p95: Math.round(m.values["p(95)"]),
        max: Math.round(m.values.max),
      }
    : null;
  return {
    stdout:
      "SUMMARY " +
      JSON.stringify({
        rate: RATE,
        iterations: d.metrics.iterations.values.count,
        dropped: d.metrics.dropped_iterations ? d.metrics.dropped_iterations.values.count : 0,
        failedRate: d.metrics.http_req_failed.values.rate,
        checksFailed: d.metrics.checks.values.fails,
        login: t,
      }) +
      "\n",
    [__ENV.SUMMARY_FILE || "perf002-capacity-summary.json"]: JSON.stringify(d, null, 2),
  };
}

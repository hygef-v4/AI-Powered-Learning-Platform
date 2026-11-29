// TC-PERF-004: 100 students (load0001..load0100, class LOAD200) each save a 2,000-block document in the same Assignment
// (three draft saves about 20 s apart, as autosave/manual saves would), then submit.
import http from "k6/http";
import { check, sleep } from "k6";
const APP = __ENV.APP || "http://localhost:49088";
const IDS = JSON.parse(open(__ENV.LOAD_IDS || "../../../.tmp/systemtest/load-ids.json"));
const ASG = __ENV.ASSIGNMENT || IDS.assignments[0];
const VUS = Number(__ENV.VUS || 100);
export const options = {
  scenarios: {
    asg: { executor: "per-vu-iterations", vus: VUS, iterations: 1, maxDuration: "15m" },
  },
  thresholds: {
    "http_req_duration{call:login}": ["p(95)<120000"],
    "http_req_duration{call:start}": ["p(95)<60000"],
    "http_req_duration{call:save}": ["p(95)<500"],
    "http_req_duration{call:submit}": ["p(95)<1000"],
    http_req_failed: ["rate<0.01"],
  },
};
let C = null;
function keep(r) {
  for (const k of ["access_token", "XSRF-TOKEN"]) {
    const v = (r.cookies[k] || []).filter((c) => c.value).pop();
    if (v) (C ??= {})[k] = v.value;
  }
}
function ck() {
  const o = {};
  for (const [k, v] of Object.entries(C || {})) o[k] = { value: v, replace: true };
  return o;
}
const J = () => ({
  "Content-Type": "application/json",
  "X-XSRF-TOKEN": decodeURIComponent(C["XSRF-TOKEN"] || ""),
});
const uuid = () =>
  "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
const START = Number(__ENV.START_AT || 0);
// Sign-ins are spread out (about 1.3/s is what bcrypt allows on this stack, see TC-PERF-002), then all VUs start the measured work together at START_AT.
function waitStart() {
  if (START) sleep(Math.max(0, (START - Date.now()) / 1000));
}
export default function () {
  sleep((__VU - 1) * 0.8);
  const email = `load${String(__VU).padStart(4, "0")}.systest@fpt.edu.vn`;
  const l = http.post(
    `${APP}/api/v1/auth/login`,
    JSON.stringify({ email, password: __ENV.TEST_ACCOUNT_PASSWORD }),
    { headers: { "Content-Type": "application/json" }, tags: { call: "login" }, timeout: "120s" },
  );
  if (l.status !== 200) throw new Error(`login ${email} ${l.status}`);
  keep(l);
  waitStart();
  sleep(Math.random() * 5);
  const st = http.post(
    `${APP}/api/v1/assignments/${ASG}/attempts`,
    JSON.stringify({ classId: IDS.classId }),
    { headers: J(), tags: { call: "start" }, cookies: ck() },
  );
  check(st, { "start 2xx": (r) => r.status >= 200 && r.status < 300 });
  if (st.status >= 300) {
    console.log(`start ${st.status} ${String(st.body).slice(0, 200)}`);
    return;
  }
  const attemptId = st.json().attemptId;
  const at = http
    .get(`${APP}/api/v1/attempts/${attemptId}`, { tags: { call: "load" }, cookies: ck() })
    .json();
  let version = at.contentVersion ?? 0;
  const base = at.content.blocks;
  const extra = 2000 - base.length;
  for (let round = 1; round <= 3; round++) {
    const blocks = base.concat(
      Array.from({ length: extra }, (_, i) => ({
        id: uuid(),
        origin: "STUDENT",
        type: "PARAGRAPH",
        content: {
          runs: [
            {
              text: `Round ${round}, paragraph ${i + 1}: the presentation layer calls the service layer, which uses repositories.`,
            },
          ],
        },
      })),
    );
    const r = http.put(
      `${APP}/api/v1/attempts/${attemptId}/content`,
      JSON.stringify({ contentVersion: version, content: { ...at.content, blocks } }),
      { headers: J(), tags: { call: "save" }, cookies: ck() },
    );
    check(r, { "save 200": (x) => x.status === 200 });
    if (r.status === 200) version = r.json().contentVersion;
    else console.log(`save ${r.status} ${String(r.body).slice(0, 200)}`);
    sleep(15 + Math.random() * 10);
  }
  const sub = http.post(
    `${APP}/api/v1/attempts/${attemptId}/submit`,
    JSON.stringify({ contentVersion: version }),
    { headers: J(), tags: { call: "submit" }, cookies: ck() },
  );
  check(sub, { "submit 2xx": (x) => x.status >= 200 && x.status < 300 });
  if (sub.status >= 300) console.log(`submit ${sub.status} ${String(sub.body).slice(0, 200)}`);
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
        start: t("http_req_duration{call:start}"),
        save: t("http_req_duration{call:save}"),
        submit: t("http_req_duration{call:submit}"),
        bodyBytesSent: d.metrics.data_sent.values.count,
      }) +
      "\n",
    [__ENV.SUMMARY_FILE || "perf004-summary.json"]: JSON.stringify(d, null, 2),
  };
}

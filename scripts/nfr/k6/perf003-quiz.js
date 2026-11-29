// TC-PERF-003: 100 students (load0001..load0100 in LOAD200) take the same 200-question Quiz at the same time.
// Each VU: sign in, start an attempt, answer the 200 questions one by one (the page saves the whole answer map after
// each answer; think 1.5–3 s between answers), then submit and load the score.
import http from "k6/http";
import { check, sleep } from "k6";
const APP = __ENV.APP || "http://localhost:49088";
const IDS = JSON.parse(open(__ENV.LOAD_IDS || "../../../.tmp/systemtest/load-ids.json"));
const QUESTIONS = Number(__ENV.QUESTIONS || 200);
export const options = {
  scenarios: {
    quiz: { executor: "per-vu-iterations", vus: 100, iterations: 1, maxDuration: "20m" },
  },
  thresholds: {
    "http_req_duration{call:login}": ["p(95)<120000"],
    "http_req_duration{call:start}": ["p(95)<60000"],
    "http_req_duration{call:save}": ["p(95)<200"],
    "http_req_duration{call:submit}": ["p(95)<500"],
    "http_req_duration{call:result}": ["p(95)<500"],
    http_req_failed: ["rate<0.01"],
  },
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
const J = () => ({ "Content-Type": "application/json", "X-XSRF-TOKEN": xsrf() });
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
  sleep(Math.random() * 5); // students open the quiz within a few seconds of each other
  const st = http.post(
    `${APP}/api/v1/quizzes/${IDS.quizId}/attempts`,
    JSON.stringify({ classId: IDS.classId }),
    { headers: J(), tags: { call: "start" }, cookies: ck() },
  );
  check(st, { "start 2xx": (r) => r.status >= 200 && r.status < 300 });
  if (st.status >= 300) {
    console.log(`start ${st.status} ${String(st.body).slice(0, 200)}`);
    return;
  }
  const view = st.json();
  let version = view.answerVersion;
  const answers = {};
  const qs = view.questions.slice(0, QUESTIONS);
  for (const q of qs) {
    sleep(1.5 + Math.random() * 1.5);
    answers[q.questionId] = [q.options[Math.floor(Math.random() * q.options.length)].optionId];
    const r = http.put(
      `${APP}/api/v1/quiz-attempts/${view.attemptId}/answers`,
      JSON.stringify({ answers, answerVersion: version }),
      { headers: J(), tags: { call: "save" }, cookies: ck() },
    );
    check(r, { "save 200": (x) => x.status === 200 });
    if (r.status === 200) version = r.json().answerVersion;
    else console.log(`save ${r.status} ${String(r.body).slice(0, 160)}`);
  }
  sleep(2);
  const sub = http.post(`${APP}/api/v1/quiz-attempts/${view.attemptId}/submit`, null, {
    headers: { "X-XSRF-TOKEN": xsrf() },
    tags: { call: "submit" },
    cookies: ck(),
  });
  check(sub, { "submit 200": (x) => x.status === 200 });
  if (sub.status !== 200) console.log(`submit ${sub.status} ${String(sub.body).slice(0, 200)}`);
  const res = http.get(`${APP}/api/v1/quiz-attempts/${view.attemptId}/result`, {
    tags: { call: "result" },
    cookies: ck(),
  });
  check(res, { "result 200": (x) => x.status === 200 });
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
        result: t("http_req_duration{call:result}"),
      }) +
      "\n",
    [__ENV.SUMMARY_FILE || "perf003-summary.json"]: JSON.stringify(d, null, 2),
  };
}

// TC-PERF-005: 50 groups x 4 members (load0001..load0200, LOAD200 Group assignment with 5 sections) work at the same time.
// Each member claims its own section, saves the draft 5 times (8–12 s apart, 20 paragraphs) and marks it Done.
// The leader then claims section 5, releases it and assigns it to the second member.
import http from "k6/http";
import { check, sleep } from "k6";
const APP = __ENV.APP || "http://localhost:49088";
const IDS = JSON.parse(open(__ENV.LOAD_IDS || "../../../.tmp/systemtest/load-ids.json"));
export const options = {
  scenarios: {
    groups: { executor: "per-vu-iterations", vus: 200, iterations: 1, maxDuration: "15m" },
  },
  thresholds: {
    "http_req_duration{call:login}": ["p(95)<120000"],
    "http_req_duration{call:save}": ["p(95)<500"],
    "http_req_duration{call:claim}": ["p(95)<300"],
    "http_req_duration{call:assign}": ["p(95)<300"],
    "http_req_duration{call:release}": ["p(95)<300"],
    "http_req_duration{call:done}": ["p(95)<300"],
    "http_req_duration{call:open}": ["p(95)<60000"],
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
const P = (call) => ({
  headers: {
    "Content-Type": "application/json",
    "X-XSRF-TOKEN": decodeURIComponent(C["XSRF-TOKEN"] || ""),
  },
  tags: { call },
  cookies: ck(),
});
const uuid = () =>
  "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
function ok(r, what) {
  const good = r.status >= 200 && r.status < 300;
  check(r, { [`${what} 2xx`]: () => good });
  if (!good) console.log(`${what} ${r.status} ${String(r.body).slice(0, 180)}`);
  return good;
}
const START = Number(__ENV.START_AT || 0);
// Sign-ins are spread out (about 1.3/s is what bcrypt allows on this stack, see TC-PERF-002), then all VUs start the measured work together at START_AT.
function waitStart() {
  if (START) sleep(Math.max(0, (START - Date.now()) / 1000));
}
export default function () {
  sleep((__VU - 1) * 0.8);
  const n = __VU,
    g = Math.floor((n - 1) / 4),
    m = (n - 1) % 4;
  const l = http.post(
    `${APP}/api/v1/auth/login`,
    JSON.stringify({
      email: `load${String(n).padStart(4, "0")}.systest@fpt.edu.vn`,
      password: __ENV.TEST_ACCOUNT_PASSWORD,
    }),
    { headers: { "Content-Type": "application/json" }, tags: { call: "login" }, timeout: "120s" },
  );
  if (l.status !== 200) {
    console.log(`login ${n} ${l.status}`);
    return;
  }
  keep(l);
  waitStart();
  const d = http.get(
    `${APP}/api/v1/assignments/${__ENV.GROUP_ASSIGNMENT || IDS.groupAssignmentId}/my-group-doc`,
    { tags: { call: "open" }, cookies: ck() },
  );
  if (!ok(d, "open")) return;
  const doc = d.json();
  const sec = (k) => doc.sections.find((s) => s.orderNo === k);
  const mine = sec(m + 1);
  let r = http.post(
    `${APP}/api/v1/group-docs/${doc.documentId}/sections/${mine.id}:claim`,
    "{}",
    P("claim"),
  );
  if (!ok(r, "claim")) return;
  let version = r.json().version;
  for (let i = 1; i <= 5; i++) {
    sleep(8 + Math.random() * 4);
    const blocks = Array.from({ length: 20 }, (_, k) => ({
      id: uuid(),
      origin: "STUDENT",
      type: "PARAGRAPH",
      content: {
        runs: [{ text: `Save ${i}, paragraph ${k + 1} of section ${m + 1} by group ${g + 1}.` }],
      },
    }));
    r = http.put(
      `${APP}/api/v1/group-docs/${doc.documentId}/sections/${mine.id}/draft`,
      JSON.stringify({ version, blocks }),
      P("save"),
    );
    if (ok(r, "save")) version = r.json().version ?? version;
  }
  sleep(2);
  ok(
    http.post(
      `${APP}/api/v1/group-docs/${doc.documentId}/sections/${mine.id}:done`,
      "{}",
      P("done"),
    ),
    "done",
  );
  if (m === 0) {
    const s5 = sec(5);
    sleep(1);
    ok(
      http.post(
        `${APP}/api/v1/group-docs/${doc.documentId}/sections/${s5.id}:claim`,
        "{}",
        P("claim"),
      ),
      "claim5",
    );
    sleep(1);
    ok(
      http.post(
        `${APP}/api/v1/group-docs/${doc.documentId}/sections/${s5.id}:release`,
        "{}",
        P("release"),
      ),
      "release5",
    );
    sleep(1);
    const second = doc.members.find(
      (x) => x.studentCode === `LD${String(g * 4 + 2).padStart(6, "0")}`,
    );
    ok(
      http.post(
        `${APP}/api/v1/group-docs/${doc.documentId}/sections/${s5.id}:assign`,
        JSON.stringify({ assigneeId: second.accountId, replaceHolder: false }),
        P("assign"),
      ),
      "assign5",
    );
  }
}
export function handleSummary(d) {
  const t = (k) => {
    const x = d.metrics[k];
    return x
      ? {
          count: x.values.count,
          p95: Math.round(x.values["p(95)"]),
          avg: Math.round(x.values.avg),
          max: Math.round(x.values.max),
        }
      : null;
  };
  const calls = Object.fromEntries(
    ["login", "open", "claim", "save", "done", "release", "assign"].map((c) => [
      c,
      t(`http_req_duration{call:${c}}`),
    ]),
  );
  return {
    stdout:
      "SUMMARY " +
      JSON.stringify({
        requests: d.metrics.http_reqs.values.count,
        failedRate: d.metrics.http_req_failed.values.rate,
        checksFailed: d.metrics.checks.values.fails,
        calls,
      }) +
      "\n",
    [__ENV.SUMMARY_FILE || "perf005-summary.json"]: JSON.stringify(d, null, 2),
  };
}

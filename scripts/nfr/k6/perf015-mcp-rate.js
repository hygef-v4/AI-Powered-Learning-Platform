// TC-PERF-015: MCP rate limit per credential (60 calls per minute). Credential A sends 70 tool calls in about 35 s;
// credential B calls at the same time (one call every 3 s) and must not be affected.
import http from "k6/http";
import { sleep } from "k6";
import { Counter, Trend } from "k6/metrics";
const APP = __ENV.APP || "http://localhost:49088";
export const options = {
  scenarios: {
    credA: {
      executor: "per-vu-iterations",
      vus: 1,
      iterations: 70,
      exec: "callA",
      maxDuration: "90s",
    },
    credB: {
      executor: "per-vu-iterations",
      vus: 1,
      iterations: 12,
      exec: "callB",
      maxDuration: "90s",
    },
  },
};
const okA = new Counter("a_ok"),
  limitedA = new Counter("a_rate_limited"),
  otherA = new Counter("a_other");
const okB = new Counter("b_ok"),
  limitedB = new Counter("b_rate_limited"),
  otherB = new Counter("b_other");
const dur = new Trend("mcp_call_ms", true);
function call(token, n) {
  const r = http.post(
    `${APP}/mcp`,
    JSON.stringify({
      jsonrpc: "2.0",
      id: n,
      method: "tools/call",
      params: { name: "get_my_capabilities", arguments: {} },
    }),
    {
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${token}`,
      },
    },
  );
  dur.add(r.timings.duration);
  const body = (r.body || "").replace(/^data: /m, "");
  let j = {};
  try {
    j = JSON.parse(body);
  } catch (e) {
    /* not JSON */
  }
  return j.error ? j.error.code : r.status === 200 ? "ok" : `http${r.status}`;
}
export function callA() {
  const c = call(__ENV.TOKEN_A, __ITER);
  if (c === "ok") okA.add(1);
  else if (c === -32029) limitedA.add(1);
  else otherA.add(1);
  sleep(0.5);
}
export function callB() {
  const c = call(__ENV.TOKEN_B, __ITER);
  if (c === "ok") okB.add(1);
  else if (c === -32029) limitedB.add(1);
  else otherB.add(1);
  sleep(3);
}
export function handleSummary(d) {
  const v = (m) => (d.metrics[m] ? d.metrics[m].values.count : 0);
  return {
    stdout:
      "SUMMARY " +
      JSON.stringify({
        A: { ok: v("a_ok"), rateLimited: v("a_rate_limited"), other: v("a_other") },
        B: { ok: v("b_ok"), rateLimited: v("b_rate_limited"), other: v("b_other") },
        p95ms: d.metrics.mcp_call_ms.values["p(95)"],
        durationS: d.state.testRunDurationMs / 1000,
      }) +
      "\n",
  };
}

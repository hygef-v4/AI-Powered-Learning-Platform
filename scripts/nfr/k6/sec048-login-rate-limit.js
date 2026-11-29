// TC-SEC-048: sign-in is rate-limited per IP (30 failed sign-ins per 5 minutes).
// 30 wrong-password sign-ins for an unknown e-mail, then the 31st and 32nd with the CORRECT password of a test account.
import http from "k6/http";
export const options = { vus: 1, iterations: 1 };
const APP = __ENV.APP || "http://localhost:49088";
const H = { headers: { "Content-Type": "application/json" } };
// E-mail chưa có tài khoản; đổi bằng -e UNKNOWN_EMAIL=...
const UNKNOWN_EMAIL = __ENV.UNKNOWN_EMAIL || "nobody-sec048@fpt.edu.vn";
const wrongPassword = (i) => `wrong-${i}-${Math.random().toString(36).slice(2)}`;
export default function () {
  const rows = [];
  const t0 = Date.now();
  for (let i = 1; i <= 32; i++) {
    const correct = i > 30;
    const body = correct
      ? { email: __ENV.OK_EMAIL, password: __ENV.TEST_ACCOUNT_PASSWORD }
      : { email: UNKNOWN_EMAIL, password: wrongPassword(i) };
    const r = http.post(`${APP}/api/v1/auth/login`, JSON.stringify(body), H);
    let code = null;
    try {
      code = r.json("code");
    } catch (e) {
      /* no body */
    }
    rows.push({
      n: i,
      password: correct ? "correct" : "wrong",
      status: r.status,
      code,
      retryAfter: r.headers["Retry-After"] || null,
      ms: Math.round(r.timings.duration),
      atSec: ((Date.now() - t0) / 1000).toFixed(1),
    });
  }
  console.log("ROWS " + JSON.stringify(rows));
}

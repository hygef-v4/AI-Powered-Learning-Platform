// TC-SEC-049: OTP requests are rate-limited (60 s cooldown and 5/hour per e-mail, 20/hour per IP).
// PHASE=email: 7 requests for one e-mail at 0 s, 5 s, 62 s, 124 s, 186 s, 248 s, 310 s.
// PHASE=ip: 20 requests for 20 unknown e-mails, then the 21st and 22nd for an existing account.
import http from "k6/http";
import { sleep } from "k6";
export const options = { vus: 1, iterations: 1 };
const APP = __ENV.APP || "http://localhost:49088";
const H = { headers: { "Content-Type": "application/json" } };
const send = (email) =>
  http.post(`${APP}/api/v1/auth/password-reset/request`, JSON.stringify({ email }), H);
export default function () {
  const rows = [],
    t0 = Date.now();
  const rec = (n, email, r) =>
    rows.push({
      n,
      email,
      status: r.status,
      ms: Math.round(r.timings.duration),
      atSec: ((Date.now() - t0) / 1000).toFixed(1),
    });
  if (__ENV.PHASE === "email") {
    const plan = [0, 5, 62, 124, 186, 248, 310];
    plan.forEach((at, i) => {
      const wait = at - (Date.now() - t0) / 1000;
      if (wait > 0) sleep(wait);
      rec(i + 1, __ENV.E1, send(__ENV.E1));
    });
  } else {
    for (let i = 1; i <= 20; i++)
      rec(i, `nobody-sec049-${i}@fpt.edu.vn`, send(`nobody-sec049-${i}@fpt.edu.vn`));
    rec(21, __ENV.E2, send(__ENV.E2));
    rec(22, __ENV.E2, send(__ENV.E2));
  }
  console.log("ROWS " + JSON.stringify(rows));
}

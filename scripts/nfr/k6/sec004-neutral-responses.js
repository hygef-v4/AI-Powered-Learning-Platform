// TC-SEC-004: sign-in and password-recovery answers do not reveal whether an e-mail exists.
// One iteration = wrong-password sign-in and OTP request for an existing and an unknown e-mail (order alternates).
import http from "k6/http";
export const options = { vus: 1, iterations: 1 };
const APP = __ENV.APP || "http://localhost:49088";
const H = { headers: { "Content-Type": "application/json" } };
export default function () {
  const rows = [];
  const call = (kind, who, email) => {
    const r =
      kind === "login"
        ? http.post(
            `${APP}/api/v1/auth/login`,
            JSON.stringify({ email, password: `wrong-${Math.random().toString(36).slice(2)}` }),
            H,
          )
        : http.post(`${APP}/api/v1/auth/password-reset/request`, JSON.stringify({ email }), H);
    let code = null,
      detail = null;
    try {
      code = r.json("code");
      detail = r.json("detail");
    } catch (e) {
      /* 202 without body */
    }
    rows.push({
      kind,
      who,
      status: r.status,
      code,
      detail,
      body: (r.body || "").replace(/"instance":"[^"]*"/, "").length,
      ms: r.timings.duration,
    });
  };
  const order =
    Number(__ENV.ITER) % 2 === 0
      ? [
          ["existing", __ENV.EXISTING],
          ["unknown", __ENV.UNKNOWN],
        ]
      : [
          ["unknown", __ENV.UNKNOWN],
          ["existing", __ENV.EXISTING],
        ];
  for (const [who, email] of order) call("login", who, email);
  for (const [who, email] of order) call("otp", who, email);
  console.log("ROWS " + JSON.stringify(rows));
}

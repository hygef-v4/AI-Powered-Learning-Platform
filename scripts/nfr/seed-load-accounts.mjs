// Tạo 1.000 tài khoản sinh viên load0001..load1000.systest@fpt.edu.vn trên DB systest (chỉ stack systest, không dùng cho staging/production).
// Dùng lại password_hash của sv1 (do setup-fixtures.mjs tạo), nên mật khẩu là TEST_ACCOUNT_PASSWORD trong stack.env; không in mật khẩu.
// Chạy lại nhiều lần được (on conflict do nothing). Usage (repo root): node scripts/nfr/seed-load-accounts.mjs
import { execFileSync } from "node:child_process";

const psql = (q) =>
  execFileSync(
    "docker",
    [
      "exec",
      "systest-postgres-1",
      "psql",
      "-U",
      "postgres",
      "-d",
      "platform",
      "-At",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      q,
    ],
    { encoding: "utf8" },
  ).trim();

if (psql("select count(*) from accounts where school_email = 'sv1.systest@fpt.edu.vn'") !== "1") {
  console.error("Chưa có sv1.systest@fpt.edu.vn: chạy setup-fixtures.mjs trước.");
  process.exit(1);
}
psql(`insert into accounts(id, school_email, role, status, password_hash, password_changed_at, display_name, student_code)
select gen_random_uuid(), 'load' || lpad(g::text, 4, '0') || '.systest@fpt.edu.vn', 'STUDENT', 'ACTIVE',
  (select password_hash from accounts where school_email = 'sv1.systest@fpt.edu.vn'), now(),
  'Load Student ' || lpad(g::text, 4, '0'), 'LD' || lpad(g::text, 6, '0')
from generate_series(1, 1000) g on conflict do nothing`);
console.log(
  "load accounts:",
  psql("select count(*) from accounts where school_email like 'load%.systest@fpt.edu.vn'"),
);

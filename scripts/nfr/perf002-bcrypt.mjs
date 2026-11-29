// TC-PERF-002: thời gian một lần đăng nhập (bcrypt 12) khi rảnh, và tốc độ khi n lần chạy cùng lúc.
import { api } from "./common.mjs";
const time = async (fn) => {
  const t0 = performance.now();
  await fn();
  return Math.round(performance.now() - t0);
};
const seq = [];
for (let i = 0; i < 6; i++) seq.push(await time(() => api("t1")));
console.log("sequential ms", seq.join(", "));
for (const n of [2, 4, 8, 16]) {
  const t0 = performance.now();
  const each = await Promise.all(Array.from({ length: n }, () => time(() => api("t1"))));
  const total = (performance.now() - t0) / 1000;
  console.log(
    `parallel ${n}: total ${total.toFixed(2)} s, ${(n / total).toFixed(2)} logins/s, max ${Math.max(...each)} ms`,
  );
}
process.exit(0);

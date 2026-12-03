// Gọi API của staging hoặc máy local, đọc OTP trong Mailpit, tự chờ khi bị giới hạn tốc độ. Không in mật khẩu.
import readline from "node:readline";

const LOCAL_HOSTS = ["localhost", "127.0.0.1"];
const RATE_LIMIT_WAIT_MS = 60_000;
const RATE_LIMIT_MAX_WAITS = 70;
const OTP_POLL_MS = 1_500;
const OTP_POLLS = 40;
const OTP_RETRY_MS = 5 * 60_000;
const OTP_MAX_TRIES = 16;

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Chỉ nhận staging (https, cổng 8443) hoặc máy local; production chạy cổng 443 nên luôn bị từ chối. */
export function requireTestOrigin(value) {
  const url = new URL(value);
  const local = LOCAL_HOSTS.includes(url.hostname);
  const staging = url.protocol === "https:" && url.port === "8443";
  if (!local && !staging) throw new Error("Chỉ chạy trên staging (https, cổng 8443) hoặc localhost.");
  return { origin: url.origin, local };
}

/** Hỏi một giá trị; `hidden` thì không hiện ký tự gõ vào. */
export function ask(label, hidden = false) {
  return new Promise((resolve) => {
    const prompt = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    prompt.question(`${label}: `, (answer) => {
      prompt.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer.trim());
    });
    if (hidden) prompt._writeToOutput = () => {};
  });
}

export function requireOk(response, label) {
  if (response.status >= 300) {
    const code = response.data?.code ?? "";
    const detail = response.data?.message ?? response.data?.detail ?? "";
    const issues = (response.data?.issues ?? response.data?.errors ?? []).map((issue) => issue.message ?? issue.code);
    throw new Error(`${label}: HTTP ${response.status} ${code} ${detail} ${issues.join("; ")}`.trim());
  }
  return response.data;
}

export const listItems = (data) => data?.items ?? data?.content ?? (Array.isArray(data) ? data : []);

export class Session {
  constructor(base) {
    this.base = base;
    this.cookies = new Map();
  }

  readCookie(name) {
    return [...this.cookies.values()].find((cookie) => cookie.name === name)?.value;
  }

  buildHeaders(path) {
    const cookies = [...this.cookies.values()].filter((cookie) => path.startsWith(cookie.path));
    const headers = { Accept: "application/json", Cookie: cookies.map((c) => `${c.name}=${c.value}`).join("; ") };
    const csrf = this.readCookie("XSRF-TOKEN");
    if (csrf) headers["X-XSRF-TOKEN"] = decodeURIComponent(csrf);
    return headers;
  }

  saveCookies(response) {
    for (const line of response.headers.getSetCookie()) {
      const [pair, ...attributes] = line.split(";").map((part) => part.trim());
      const split = pair.indexOf("=");
      const name = pair.slice(0, split);
      const value = pair.slice(split + 1);
      const path = attributes.find((attribute) => /^path=/i.test(attribute))?.slice(5) ?? "/";
      if (!value || /max-age=0/i.test(line)) this.cookies.delete(`${name} ${path}`);
      else this.cookies.set(`${name} ${path}`, { name, value, path });
    }
  }

  async call(method, path, body) {
    if (method !== "GET" && !this.readCookie("XSRF-TOKEN")) await this.call("GET", "/api/v1/me/profile");
    for (let wait = 0; ; wait++) {
      const headers = this.buildHeaders(path);
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const response = await fetch(this.base + path, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual",
      });
      this.saveCookies(response);
      if (response.status === 429 && wait < RATE_LIMIT_MAX_WAITS) {
        console.log("  Hệ thống giới hạn tốc độ. Chờ 1 phút rồi thử lại...");
        await sleep(RATE_LIMIT_WAIT_MS);
        continue;
      }
      const text = await response.text();
      try {
        return { status: response.status, data: text ? JSON.parse(text) : null };
      } catch {
        return { status: response.status, data: null };
      }
    }
  }

  get(path) { return this.call("GET", path); }
  post(path, body = {}) { return this.call("POST", path, body); }
  put(path, body) { return this.call("PUT", path, body); }
  patch(path, body) { return this.call("PATCH", path, body); }

  async login(email, password) {
    requireOk(await this.post("/api/v1/auth/login", { email, password }), `Đăng nhập ${email}`);
    return this;
  }
}

async function readMailpit(mailpit, path) {
  const headers = mailpit.user
    ? { Authorization: `Basic ${Buffer.from(`${mailpit.user}:${mailpit.password}`).toString("base64")}` }
    : {};
  const response = await fetch(mailpit.url + path, { headers });
  if (response.status === 401) throw new Error("Sai tên hoặc mật khẩu Mailpit.");
  if (!response.ok) throw new Error(`Mailpit: HTTP ${response.status}`);
  return response.json();
}

export const checkMailpit = (mailpit) => readMailpit(mailpit, "/api/v1/messages?limit=1");

async function findOtp(mailpit, email, since) {
  const query = encodeURIComponent(`to:"${email}"`);
  for (let poll = 0; poll < OTP_POLLS; poll++) {
    const found = await readMailpit(mailpit, `/api/v1/search?query=${query}&limit=5`);
    const mail = found.messages.find((message) =>
      new Date(message.Created).getTime() >= since && message.To.some((to) => to.Address.toLowerCase() === email));
    if (mail) {
      const full = await readMailpit(mailpit, `/api/v1/message/${mail.ID}`);
      const otp = (full.Text || full.HTML).match(/\b(\d{6})\b/)?.[1];
      if (otp) return otp;
    }
    await sleep(OTP_POLL_MS);
  }
  return null;
}

/**
 * Kích hoạt tài khoản. Mỗi IP chỉ xin được 20 OTP một giờ và khi hết lượt hệ thống im lặng, nên không thấy thư thì
 * chờ rồi xin lại. Mốc thời gian lùi 2 phút phòng giờ máy lệch; OTP cũ không dùng được vì tài khoản chưa kích hoạt.
 */
export async function activateAccount(target, email, password) {
  for (let attempt = 1; attempt <= OTP_MAX_TRIES; attempt++) {
    const session = new Session(target.base);
    const since = attempt === 1 ? Date.now() - 2 * 60_000 : Date.now() - 30_000;
    requireOk(await session.post("/api/v1/auth/activation/request", { email }), `Xin OTP ${email}`);
    const otp = await findOtp(target.mailpit, email, since);
    if (!otp) {
      console.log(`  Chưa có OTP của ${email}: có thể hết 20 lượt xin OTP trong giờ này. Chờ 5 phút rồi xin lại...`);
      await sleep(OTP_RETRY_MS);
      continue;
    }
    const verified = await session.post("/api/v1/auth/activation/verify", { email, otp });
    if (verified.status >= 300) {
      await sleep(RATE_LIMIT_WAIT_MS);
      continue;
    }
    requireOk(await session.post("/api/v1/auth/activation/complete", {
      otpTicket: verified.data.otpTicket, newPassword: password,
    }), `Đặt mật khẩu ${email}`);
    return;
  }
  throw new Error(`Không kích hoạt được ${email}. Chạy lại lệnh để làm tiếp.`);
}

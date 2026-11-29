// Minimal Chrome DevTools Protocol driver for manual-test evidence on the systest stack.
// Launches the installed Chrome with its own profile on drive E, drives it by visible labels and saves PNG screenshots.
// Only loopback targets are allowed; typed secrets are never logged.
import { statePath } from "./state.mjs";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CHROME = process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PROFILES = statePath("chrome-profiles");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch(profile, { port, width = 1366, height = 900, args = [] } = {}) {
  // A fresh profile per run: no cookies or cache carried over from an earlier run.
  const dir = path.join(PROFILES, profile);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const proc = spawn(
    CHROME,
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${dir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-sync",
      "--lang=en-US",
      `--window-size=${width},${height}`,
      "--headless=new",
      ...args,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(250);
    try {
      target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(
        (t) => t.type === "page",
      );
    } catch {
      /* not up yet */
    }
  }
  if (!target) throw new Error("Chrome did not start");
  const page = new Page(proc, target.webSocketDebuggerUrl);
  page.port = port;
  await page.open();
  await page.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  return page;
}

class Page {
  constructor(proc, ws) {
    this.proc = proc;
    this.wsUrl = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
  }
  open() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.onopen = async () => {
        for (const d of ["Page", "Runtime", "Network"]) await this.send(`${d}.enable`);
        resolve();
      };
      this.ws.onerror = reject;
      this.ws.onmessage = (m) => {
        const msg = JSON.parse(m.data);
        if (msg.id && this.pending.has(msg.id)) {
          const { res, rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
        } else if (msg.method) this.events.push(msg);
      };
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { res, rej }));
  }
  async eval(expr) {
    const r = await this.send("Runtime.evaluate", {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails)
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  async goto(url) {
    if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+\//.test(url))
      throw new Error("only loopback URLs: " + url);
    await this.send("Page.navigate", { url });
    await this.settle();
  }
  // Waits for the document to load and the network to stay quiet for 600 ms.
  async settle(maxMs = 15000) {
    const end = Date.now() + maxMs;
    while (Date.now() < end && (await this.eval("document.readyState")) !== "complete")
      await sleep(100);
    let quietSince = Date.now(),
      seen = this.events.length;
    while (Date.now() < end) {
      await sleep(150);
      const fresh = this.events
        .slice(seen)
        .some(
          (e) =>
            e.method === "Network.requestWillBeSent" &&
            !/\/notifications\/events/.test(e.params.request.url),
        );
      seen = this.events.length;
      if (fresh) quietSince = Date.now();
      else if (Date.now() - quietSince > 600) return;
    }
  }
  async waitText(text, ms = 15000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (
        await this.eval(
          `document.body && document.body.innerText.includes(${JSON.stringify(text)})`,
        )
      )
        return;
      await sleep(200);
    }
    throw new Error("text not found: " + text);
  }
  // Waits until a visible control with this accessible name (aria-label or text) exists, e.g. an icon-only button.
  async waitControl(label, ms = 15000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const ok = await this
        .eval(`[...document.querySelectorAll('button,a,[role=button]')].some((e) => { const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && (e.getAttribute('aria-label') || e.innerText || '').trim() === ${JSON.stringify(label)}; })`);
      if (ok) return;
      await sleep(200);
    }
    throw new Error(`control not found: ${label}\n--- controls ---\n${await this.dump()}`);
  }
  // Clicks the first visible button, link, tab, menu item or option whose accessible text matches.
  // last: take the last match (for example the submit button inside a dialog that repeats a toolbar label).
  async click(label, { exact = true, last = false } = {}) {
    const ok = await this.eval(`(() => {
      const want = ${JSON.stringify(label)}, exact = ${exact};
      const els = [...document.querySelectorAll('button,a,[role=button],[role=tab],[role=menuitem],[role=option],[role=link],label,summary')];
      const name = (e) => (e.getAttribute('aria-label') || e.innerText || e.value || '').trim().replace(/\\s+/g, ' ');
      const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const hits = els.filter((e) => vis(e) && (exact ? name(e) === want : name(e).includes(want)));
      const el = ${last} ? hits[hits.length - 1] : hits[0];
      if (!el) return false;
      el.scrollIntoView({ block: 'center' }); el.click(); return true;
    })()`);
    if (!ok)
      throw new Error(`no clickable element: ${label}\n--- controls ---\n${await this.dump()}`);
    await this.settle();
  }
  // Fills an input found by its label text, placeholder, aria-label or name, using the native setter so React sees it.
  async fill(label, value) {
    const ok = await this.eval(`(() => {
      const want = ${JSON.stringify(label)};
      const inputs = [...document.querySelectorAll('input,textarea,select')];
      const byLabel = [...document.querySelectorAll('label')].find((l) => [l.innerText.trim(), l.innerText.trim().replace(/\\s*\\*$/, '')].includes(want));
      let el = byLabel && (byLabel.control || byLabel.querySelector('input,textarea,select'));
      el = el || inputs.find((i) => [i.getAttribute('aria-label'), i.placeholder, i.name, i.id].includes(want));
      if (!el) return false;
      let v = ${JSON.stringify(value)};
      if (el.tagName === 'SELECT') { const o = [...el.options].find((x) => x.text.trim() === v || x.value === v); if (!o) return false; v = o.value; }
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    if (!ok) throw new Error(`no input: ${label}\n--- controls ---\n${await this.dump()}`);
  }
  // Focuses the element matched by a CSS selector and types text one character at a time, like a keyboard.
  async type(selector, text) {
    const ok = await this.eval(
      `(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return false; e.focus(); return true; })()`,
    );
    if (!ok)
      throw new Error(
        `no element for selector ${selector}\n--- controls ---\n${await this.dump()}`,
      );
    for (const ch of text) {
      await this.send("Input.insertText", { text: ch });
      await sleep(40);
    }
  }
  // Sets a local file on the n-th file input of the page (like choosing it in the file dialog).
  async upload(file, index = 0) {
    const { root } = await this.send("DOM.getDocument", { depth: -1, pierce: true });
    const { nodeIds } = await this.send("DOM.querySelectorAll", {
      nodeId: root.nodeId,
      selector: "input[type=file]",
    });
    if (!nodeIds[index]) throw new Error("no file input #" + index);
    await this.send("DOM.setFileInputFiles", {
      nodeId: nodeIds[index],
      files: [path.resolve(file)],
    });
    await this.settle();
  }
  // Signs in on /login and waits until the app leaves the sign-in page.
  async signIn(app, email, password) {
    await this.goto(app + "/login");
    // The login form can render late when the PC is busy.
    for (
      let i = 0;
      i < 75 && !(await this.eval(`!!document.querySelector('input[type=password]')`));
      i++
    )
      await sleep(200);
    await this.fill("Email", email);
    await this.fill("Password", password);
    await this.click("Sign in");
    const end = Date.now() + 15000;
    while (Date.now() < end && /\/login/.test(await this.url())) await sleep(200);
    if (/\/login/.test(await this.url()))
      throw new Error(`sign-in did not leave /login: ${(await this.text()).slice(0, 300)}`);
    await this.settle();
  }
  // Saves downloads into dir instead of the default folder.
  async allowDownloads(dir) {
    fs.mkdirSync(dir, { recursive: true });
    // Blob downloads (a[download]) in new headless Chrome follow the browser-level setting, which lives on the browser target.
    const { webSocketDebuggerUrl } = await (
      await fetch(`http://127.0.0.1:${this.port}/json/version`)
    ).json();
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(webSocketDebuggerUrl);
      ws.onopen = () =>
        ws.send(
          JSON.stringify({
            id: 1,
            method: "Browser.setDownloadBehavior",
            params: { behavior: "allow", downloadPath: path.resolve(dir), eventsEnabled: false },
          }),
        );
      ws.onmessage = (m) => {
        const msg = JSON.parse(m.data);
        if (msg.id === 1) {
          ws.close();
          msg.error ? reject(new Error(msg.error.message)) : resolve();
        }
      };
      ws.onerror = reject;
    });
  }
  // Waits for the next response whose URL matches (after event index `from`) and returns it with its body when available.
  async nextResponse(re, from, ms = 15000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const ev = this.events
        .slice(from)
        .find((e) => e.method === "Network.responseReceived" && re.test(e.params.response.url));
      if (ev) {
        const r = ev.params.response;
        let body = null;
        for (let i = 0; i < 20 && body === null; i++) {
          if (
            this.events.some(
              (e) =>
                e.method === "Network.loadingFinished" &&
                e.params.requestId === ev.params.requestId,
            )
          ) {
            try {
              const b = await this.send("Network.getResponseBody", {
                requestId: ev.params.requestId,
              });
              body = Buffer.from(b.body, b.base64Encoded ? "base64" : "utf8");
            } catch {
              body = Buffer.alloc(0);
            }
          } else await sleep(250);
        }
        return { url: r.url, status: r.status, mimeType: r.mimeType, headers: r.headers, body };
      }
      await sleep(150);
    }
    return null;
  }
  // URLs of requests sent so far whose URL matches, oldest first.
  requests(re) {
    return this.events
      .filter((e) => e.method === "Network.requestWillBeSent" && re.test(e.params.request.url))
      .map((e) => e.params.request.url);
  }
  async clearCookies() {
    await this.send("Network.clearBrowserCookies");
  }
  async shot(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const r = await this.send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: false,
    });
    fs.writeFileSync(file, Buffer.from(r.data, "base64"));
    return file;
  }
  // Interactive controls with their names, for finding labels while writing a case script.
  dump() {
    return this
      .eval(`[...document.querySelectorAll('button,a,input,textarea,select,[role=button],[role=tab],label,h1,h2,h3')]
      .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
      .map((e) => e.tagName.toLowerCase() + (e.type ? '[' + e.type + ']' : '') + ' ' + JSON.stringify((e.getAttribute('aria-label') || e.innerText || e.placeholder || e.name || '').trim().slice(0, 80)))
      .join('\\n')`);
  }
  text() {
    return this.eval("document.body.innerText");
  }
  url() {
    return this.eval("location.href");
  }
  // Network responses seen so far whose URL matches, newest last.
  responses(re) {
    return this.events
      .filter((e) => e.method === "Network.responseReceived" && re.test(e.params.response.url))
      .map((e) => ({
        url: e.params.response.url,
        status: e.params.response.status,
        headers: e.params.response.headers,
      }));
  }
  async close() {
    try {
      await this.send("Browser.close");
    } catch {
      /* already closed */
    }
    this.proc.kill();
  }
}

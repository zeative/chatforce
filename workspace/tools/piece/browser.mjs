// browser.mjs — the browser that is already on this computer, for a picture of a page: found, started without a window,
// driven over the DevTools protocol, and always closed again. One at a time for the whole team.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { WINDOWS, alive, baseEnv, which } from "../os.mjs";

const HOME = homedir();
const MAC = process.platform === "darwin";
const isFile = (p) => !!statSync(p, { throwIfNoEntry: false })?.isFile();
const list = (dir) => {
  try {
    return readdirSync(dir).sort().reverse(); // the newest version first
  } catch {
    return [];
  }
};

// Chrome, Edge, Chromium and Brave, where each system installs them; then the ones Playwright and the engine downloaded.
export function findBrowser({ engine } = {}) {
  const set = process.env.PLAYWRIGHT_MCP_EXECUTABLE_PATH;
  if (set) return isFile(set) ? set : null;
  const found = [];
  if (MAC)
    for (const root of ["/Applications", join(HOME, "Applications")])
      for (const app of ["Google Chrome", "Microsoft Edge", "Chromium", "Brave Browser"]) found.push(join(root, `${app}.app`, "Contents", "MacOS", app));
  else if (WINDOWS)
    for (const root of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA].filter(Boolean))
      for (const exe of ["Google\\Chrome\\Application\\chrome.exe", "Microsoft\\Edge\\Application\\msedge.exe", "Chromium\\Application\\chrome.exe", "BraveSoftware\\Brave-Browser\\Application\\brave.exe"]) found.push(join(root, exe));
  else for (const name of ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser", "microsoft-edge-stable", "microsoft-edge", "brave-browser"]) found.push(which(name));
  const hit = found.find((p) => p && isFile(p));
  if (hit) return hit;
  const inside = MAC
    ? ["chrome-mac/Chromium.app/Contents/MacOS/Chromium", "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing", "chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"]
    : WINDOWS ? ["chrome-win/chrome.exe", "chrome-win64/chrome.exe"] : ["chrome-linux/chrome", "chrome-linux64/chrome"];
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || (MAC ? join(HOME, "Library", "Caches", "ms-playwright") : WINDOWS ? join(process.env.LOCALAPPDATA ?? "", "ms-playwright") : join(HOME, ".cache", "ms-playwright"));
  for (const v of list(cache).filter((f) => /^chromium-\d+$/.test(f))) for (const p of inside) if (isFile(join(cache, v, p))) return join(cache, v, p);
  if (engine)
    for (const base of [engine, join(engine, "data"), join(engine, "userdata")]) {
      const root = join(base, "tools", "chrome-headless-shell");
      for (const os of list(root)) for (const v of list(join(root, os))) {
        const p = join(root, os, v, WINDOWS ? "chrome-headless-shell.exe" : "chrome-headless-shell");
        if (isFile(p)) return p;
      }
    }
  return null;
}

// Waits for a promise, but no longer than ms. Its timer goes as well, or the program would stay until it rings.
function within(ms, promise) {
  let timer;
  return Promise.race([promise, new Promise((r) => (timer = setTimeout(r, ms)))]).finally(() => clearTimeout(timer));
}

// ---------- one at a time ----------
// `dir` is the lock: a folder that says who holds it and where the browser's own folder is. One whose process is gone is
// taken over, and the browser it may have left behind is asked to close.
async function take(dir, wait) {
  const until = Date.now() + wait;
  for (;;) {
    try {
      mkdirSync(dir);
      return;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    let who = null;
    try {
      who = JSON.parse(readFileSync(join(dir, "who.json"), "utf8"));
    } catch {}
    const age = Date.now() - (statSync(dir, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
    if (who ? !alive(who.pid) || age > 5 * 60_000 : age > 10_000) {
      if (who?.profile) await closeLeft(who.profile);
      rmSync(dir, { recursive: true, force: true });
      continue;
    }
    if (Date.now() > until) throw new Error("someone else is still looking at a page; try again in a minute");
    await Bun.sleep(250);
  }
}
const portOf = (profile) => {
  try {
    const [port, path] = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n");
    return Number(port) && path ? `ws://127.0.0.1:${Number(port)}${path.trim()}` : null;
  } catch {
    return null;
  }
};
async function closeLeft(profile) {
  const at = portOf(profile);
  if (!at) return;
  try {
    const c = await connect(at);
    await within(1500, c.send("Browser.close"));
    c.close();
  } catch {}
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}

// ---------- the DevTools protocol ----------
async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((ok, no) => {
    ws.onopen = ok;
    ws.onerror = () => no(new Error("the browser didn't answer"));
  });
  const waiting = new Map();
  const heard = new Set();
  let n = 0;
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data));
    if (!m.id) return heard.forEach((f) => f(m));
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.error) w?.no(new Error(m.error.message));
    else w?.ok(m.result);
  };
  ws.onclose = () => {
    for (const w of waiting.values()) w.no(new Error("the browser closed"));
    waiting.clear();
  };
  return {
    send: (method, params = {}, sessionId) =>
      new Promise((ok, no) => {
        if (ws.readyState !== 1) return no(new Error("the browser closed"));
        const id = ++n;
        waiting.set(id, { ok, no });
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      }),
    on: (f) => (heard.add(f), () => heard.delete(f)),
    close: () => ws.close(),
  };
}

const ARGS = [
  "--headless=new", "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--mute-audio", "--disable-extensions",
  "--disable-background-networking", "--disable-component-update", "--disable-sync", "--disable-default-apps", "--password-store=basic", "--use-mock-keychain",
  ...(process.platform === "linux" ? ["--disable-dev-shm-usage"] : []), // a container has little of it, and big pictures need a lot
  "--force-color-profile=srgb", "--disable-features=Translate,MediaRouter,OptimizationHints",
  // 3D without a graphics card, the same picture everywhere.
  "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
  // A page only gets what this computer serves it, whatever it asks for.
  "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
];
async function start(exe, more) {
  // A Chromium from the Snap store can only write in its own folder.
  const snap = join(HOME, "snap", "chromium", "common");
  const profile = mkdtempSync(join(/\/snap\//.test(exe) && existsSync(snap) ? snap : tmpdir(), "chatforce-look-"));
  const child = spawn(exe, [...ARGS, ...more, `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true, env: { ...baseEnv(), ...(process.platform === "linux" ? { TMPDIR: profile } : {}) } });
  let said = "";
  child.stderr.on("data", (d) => (said = (said + d).slice(-4000)));
  child.on("error", (e) => (said += e.message));
  const kill = () => child.kill("SIGKILL");
  process.on("exit", kill);
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null && child.pid) {
      const gone = new Promise((r) => child.once("exit", r));
      await within(2500, gone); // it was asked to close
      kill();
      await within(2500, gone);
    }
    process.off("exit", kill);
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  };
  for (let i = 0; i < 300 && child.exitCode === null && child.pid; i++) {
    const at = portOf(profile);
    if (at) {
      try {
        return { profile, cdp: await connect(at), stop };
      } catch {}
    }
    await Bun.sleep(50);
  }
  kill();
  await stop();
  throw new Error(`${exe} didn't start${said ? `: ${said.trim().split("\n").at(-1).slice(0, 300)}` : ""}`);
}

// Runs fn with a started browser: open(url, { width, height, scale, touch }) gives a page.
export async function withBrowser({ exe, lock, wait = 90_000, limit = 120_000 }, fn) {
  if (lock) await take(lock, wait);
  let b;
  const stopAll = async () => {
    if (b) {
      await within(1000, b.cdp.send("Browser.close").catch(() => {}));
      b.cdp.close();
      await b.stop();
    }
    if (lock) rmSync(lock, { recursive: true, force: true });
  };
  const onSignal = () => stopAll().finally(() => process.exit(130));
  for (const s of ["SIGINT", "SIGTERM"]) process.once(s, onSignal);
  let timer;
  try {
    try {
      b = await start(exe, []);
    } catch (e) {
      // In a container, and on some Linux systems, the browser can't build a sandbox of its own.
      if (process.platform !== "linux") throw e;
      b = await start(exe, ["--no-sandbox"]);
    }
    if (lock) writeFileSync(join(lock, "who.json"), JSON.stringify({ pid: process.pid, profile: b.profile }));
    return await Promise.race([fn({ open: (url, o) => openPage(b.cdp, url, o) }), new Promise((_, no) => (timer = setTimeout(() => no(new Error("the page took too long")), limit)))]);
  } finally {
    clearTimeout(timer);
    for (const s of ["SIGINT", "SIGTERM"]) process.off(s, onSignal);
    await stopAll();
  }
}

async function openPage(cdp, url, { width = 1440, height = 900, scale = 1, touch = false, settle = 250 } = {}) {
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params) => cdp.send(method, params, sessionId);
  const said = []; // what went wrong in the page, each once
  const say = (text) => {
    const t = String(text).replace(/\s+/g, " ").trim().slice(0, 300);
    if (t && !said.includes(t) && said.length < 20) said.push(t);
  };
  let loaded;
  const load = new Promise((r) => (loaded = r));
  const off = cdp.on((m) => {
    if (m.sessionId !== sessionId) return;
    const p = m.params;
    if (m.method === "Page.loadEventFired") loaded();
    else if (m.method === "Runtime.exceptionThrown") say(p.exceptionDetails.exception?.description?.split("\n").slice(0, 2).join(" ") ?? p.exceptionDetails.text);
    else if (m.method === "Runtime.consoleAPICalled" && p.type === "error") say(p.args.map((a) => a.value ?? a.description ?? a.type).join(" "));
    else if (m.method === "Log.entryAdded" && p.entry.level === "error") say(blocked(p.entry.text) ?? `${p.entry.text}${p.entry.url ? ` (${new URL(p.entry.url, "http://x").pathname.split("/").slice(3).join("/")})` : ""}`);
  });
  const size = (w, h, s = scale) => send("Emulation.setDeviceMetricsOverride", { width: Math.round(w), height: Math.round(h), deviceScaleFactor: s, mobile: false });
  const run = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const ready = async () => {
    await run(`Promise.race([Promise.all([document.fonts?.ready, ...[...document.images].map((i) => i.complete || new Promise((r) => (i.onload = i.onerror = r)))]), new Promise((r) => setTimeout(r, 4000))]).then(() => new Promise((r) => setTimeout(r, ${settle})))`);
  };
  await Promise.all([send("Page.enable"), send("Runtime.enable"), send("Log.enable")]);
  await size(width, height);
  if (touch) await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const nav = await send("Page.navigate", { url });
  if (nav.errorText) throw new Error(`the page didn't open: ${nav.errorText}`);
  await within(15_000, load);
  await ready();
  return {
    said, run, size, ready, send, on: (f) => cdp.on((m) => m.sessionId === sessionId && f(m)),
    // A picture: the window, or `clip` of the whole page.
    async shot({ clip, type = "png", quality } = {}) {
      const r = await send("Page.captureScreenshot", { format: type, ...(quality ? { quality } : {}), ...(clip ? { clip: { scale: 1, x: 0, y: 0, ...clip }, captureBeyondViewport: true } : {}) });
      return Buffer.from(r.data, "base64");
    },
    async pdf() {
      const r = await send("Page.printToPDF", { preferCSSPageSize: true, printBackground: true });
      return Buffer.from(r.data, "base64");
    },
    async close() {
      off();
      await cdp.send("Target.closeTarget", { targetId }).catch(() => {});
    },
  };
}
// The browser's own words for "not a file of this piece" are three lines long.
function blocked(text) {
  const m = /(?:load|connect to|Loading)[^']*'([^']{1,200})'[^]*violates|Refused to[^']*'([^']{1,200})'[^]*Content Security Policy/.exec(text);
  const what = m?.[1] ?? m?.[2];
  return what ? `Blocked: ${what}. Only files in the piece's own folder load.` : null;
}

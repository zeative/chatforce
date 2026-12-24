#!/usr/bin/env bun
// local.mjs — Chatforce on someone's own computer. The desktop app starts this one program and talks to it over its input
// and output (docs/local.md); it fills the folder the first time, starts the web app and the three services, starts again
// what stops, and ends everything when the app goes away.
//
//   echo '{"secret":"<64 hex>"}' | bun tools/local.mjs        by hand: it runs for as long as its input stays open
//
// CF_HOME moves the folder (default ~/.chatforce). In the container this is the work of docker/entrypoint.sh and bin/.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync, cpSync, openSync, closeSync, statSync, truncateSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname, delimiter } from "node:path";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { Database } from "bun:sqlite";
import { BUN, endProcess, replaceFile } from "./os.mjs";

const TOOLS = dirname(fileURLToPath(import.meta.url));
const APP = join(TOOLS, "..", ".."); // the unpacked program: hq/ and workspace/
const ROOT = process.env.CF_HOME || join(homedir(), ".chatforce");
const WORKSPACE = join(ROOT, "workspace");
const AGENTS = join(ROOT, "agents");
const SERVICES = join(AGENTS, ".services");
const LOGS = join(AGENTS, "logs");
const PORTFILE = join(ROOT, "local.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (v) => process.stdout.write(`${JSON.stringify(v)}\n`);

// ---------- the app's side ----------
let stopping = null;
const input = new Promise((ok, no) => {
  let text = "";
  process.stdin.on("data", (chunk) => {
    text += chunk;
    const end = text.indexOf("\n");
    if (end < 0) return;
    try {
      ok(JSON.parse(text.slice(0, end)));
    } catch (e) {
      no(e);
    }
  });
});
for (const e of ["end", "error", "close"]) process.stdin.on(e, stop); // the app went away
for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(sig, stop);
process.stdout.on("error", () => {});

// ---------- the folder ----------
function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}
function writeJson(file, v) {
  writeFileSync(`${file}.tmp`, `${JSON.stringify(v)}\n`);
  replaceFile(`${file}.tmp`, file);
}
// One of these per folder. The lock is a file the system lets go of by itself when the process ends, however it ends.
let held = null; // kept here, or it would be cleaned up, and the lock with it
async function lock() {
  const db = new Database(join(ROOT, "lock.sqlite"), { create: true });
  for (const until = Date.now() + (Number(process.env.CF_LOCK_WAIT_MS) || 15_000); ; await sleep(300)) {
    try {
      db.exec("BEGIN EXCLUSIVE");
      held = db;
      return true;
    } catch {
      if (Date.now() > until) return false;
    }
  }
}
function fill() {
  for (const d of ["workspace", "agents/logs", "agents/.services", "projects", "hq-outbox/settings", "hq-outbox/att", "state", "skills/.claude/skills", "cache"]) mkdirSync(join(ROOT, d), { recursive: true });
  // The team and its settings are yours: put there once, never written over. The code stays with the program.
  const from = join(TOOLS, "..");
  for (const name of readdirSync(from)) if (!["tools", "bin", "test"].includes(name)) cpSync(join(from, name), join(WORKSPACE, name), { recursive: true, force: false, errorOnExist: false });
  // Your Git settings count for the team too, except signing: that would wait for you to touch a key.
  writeFileSync(join(ROOT, "gitconfig"), `${existsSync(join(ROOT, "gitconfig")) ? readFileSync(join(ROOT, "gitconfig"), "utf8") : `[include]\n\tpath = ~/.gitconfig\n[commit]\n\tgpgsign = false\n[tag]\n\tgpgsign = false\n`}`);
  // Left over from before this stopped.
  for (const f of readdirSync(SERVICES)) if (/\.(json|do)$/.test(f)) rmSync(join(SERVICES, f), { force: true });
}
const free = (port) =>
  new Promise((ok) => {
    const s = createServer().once("error", () => ok(false));
    s.listen(port, "127.0.0.1", () => s.close(() => ok(true)));
  });
// The page's address stays the same, because what it remembers belongs to its address.
async function pickPort() {
  const kept = readJson(PORTFILE, {}).port;
  for (let port = Number.isInteger(kept) ? kept : 0, i = 0; ; i++) {
    if (port && (await free(port))) return port;
    if (i > 50) throw new Error("There is no free port on this computer.");
    port = 20_000 + Math.floor(Math.random() * 28_000);
  }
}

// ---------- the programs ----------
const running = new Map(); // name → { child, off, restarts, fails, since }
function run(name, { args, env, first }) {
  const s = { child: null, off: existsSync(join(SERVICES, `${name}.off`)), restarts: 0, fails: 0, since: null, timer: null };
  running.set(name, s);
  const note = () => writeJson(join(SERVICES, `${name}.json`), { on: !s.off, up: !!s.child, since: s.since, restarts: s.restarts, fails: s.fails });
  s.start = () => {
    clearTimeout(s.timer);
    if (stopping || s.off || s.child) return note();
    const log = join(LOGS, `${name}.log`);
    if ((statSync(log, { throwIfNoEntry: false })?.size ?? 0) > 10_000_000) truncateSync(log, 0);
    const out = openSync(log, "a", 0o600);
    const child = spawn(BUN, args, { cwd: WORKSPACE, env, stdio: ["pipe", out, out], windowsHide: true });
    closeSync(out);
    child.stdin.on("error", () => {});
    if (first) child.stdin.write(first);
    s.child = child;
    s.since = Math.floor(Date.now() / 1000);
    const began = Date.now();
    child.once("error", () => {});
    child.once("close", () => {
      if (s.child === child) s.child = null;
      if (stopping) return;
      s.fails = Date.now() - began > 60_000 ? 0 : s.fails + 1;
      if (!s.off && !s.again) s.restarts++;
      note();
      s.timer = setTimeout(s.start, s.again ? 0 : Math.min(500 * 2 ** s.fails, 30_000));
      s.again = false;
    });
    note();
  };
  s.start();
  return s;
}
// What Settings asked for: <service>.do holds "start", "stop" or "restart" (see settings.mjs).
async function obey() {
  for (const f of readdirSync(SERVICES).filter((x) => x.endsWith(".do"))) {
    const name = f.slice(0, -3);
    const what = readFileSync(join(SERVICES, f), "utf8").trim();
    rmSync(join(SERVICES, f), { force: true });
    const s = running.get(name);
    if (!s) continue;
    const off = join(SERVICES, `${name}.off`);
    s.off = what === "stop";
    if (s.off) writeFileSync(off, "");
    else rmSync(off, { force: true });
    if (what === "start") s.start();
    else if (s.child) (s.again = what === "restart"), await endProcess(s.child, 10_000);
    else s.start();
  }
}

function stop() {
  stopping ??= (async () => {
    await Promise.all([...running.values()].map((s) => (clearTimeout(s.timer), s.child && endProcess(s.child, 9000))));
    held?.close();
    process.exit(0);
  })();
}

async function main() {
  const hello = await input;
  if (!/^[0-9a-f]{64}$/.test(String(hello?.secret))) throw new Error("The app sent no secret.");
  say({ state: "starting" });
  mkdirSync(ROOT, { recursive: true, mode: 0o700 });
  if (!(await lock())) {
    say({ state: "failed", error: "Chatforce is already running on this computer." });
    process.exit(75);
  }
  fill();
  const port = await pickPort();
  writeJson(PORTFILE, { port, pid: process.pid, version: hello.version ?? null });
  const env = {
    ...process.env,
    // The app gives the PATH of the person's shell. Bun is on it for the agents, who use it for the board and the channels.
    PATH: [dirname(BUN), ...(typeof hello.path === "string" && hello.path ? [hello.path] : []), process.env.PATH].filter(Boolean).join(delimiter),
    CF_LOCAL: "1", CF_HOME: ROOT, CF_WORKSPACE: WORKSPACE, CF_OUTBOX: join(ROOT, "hq-outbox"),
    DATA_DIR: ROOT, OUTBOX_DIR: join(ROOT, "hq-outbox"), STATE_DIR: join(ROOT, "state"), PORT: String(port),
    GIT_CONFIG_GLOBAL: join(ROOT, "gitconfig"), BUN_INSTALL_CACHE_DIR: join(ROOT, "cache", "bun"), DISABLE_AUTOUPDATER: "1",
  };
  const web = run("web", { args: [join(APP, "hq", "server.mjs")], env, first: `${JSON.stringify({ secret: hello.secret })}\n` });
  run("agents", { args: [join(TOOLS, "agent.mjs"), "daemon"], env });
  run("webchat", { args: [join(TOOLS, "webchat.mjs"), "loop"], env });
  run("settings", { args: [join(TOOLS, "settings.mjs"), "loop"], env });
  const url = `http://127.0.0.1:${port}`;
  for (const until = Date.now() + 30_000; !(await fetch(`${url}/healthz`, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false)); await sleep(60)) {
    if (Date.now() < until && web.fails < 4) continue;
    say({ state: "failed", error: "Chatforce can't start on this computer." });
    return stop();
  }
  say({ state: "ready", url });
  for (; !stopping; await sleep(500)) await obey().catch(() => {});
}

main().catch((e) => {
  say({ state: "failed", error: e.message });
  console.error(e.stack);
  process.exit(1);
});

// engine.mjs — the harness every member runs on. The engine is a headless build of T3 Code's server (MIT; what it is, how
// it is built and which version is in engine/README.md). It drives the coding agents that are installed on this computer
// (Claude Code, Codex, OpenCode, Cursor and others) behind one protocol: long-lived sessions, messages that reach an
// agent while it works, usage limits, approvals, and a checkpoint of the files after every turn.
//
//   const engine = createEngine({ dir, env, log });
//   await engine.ready();                         start it if needed and connect
//   const run = await engine.run({ thread, instance, model, cwd, title, mode, text }, { onLine, onAsk });
//   await run.say("One more thing")               reaches the agent in the middle of its work
//   await run.stop("why")                         ends the turn, the conversation stays
//   const result = await run.done;                { ok, stopped, text, failure, files, tokens, thread }
//
// The protocol is Effect RPC over a WebSocket, as JSON: { _tag: "Request", id, tag, payload } goes out, Chunk and Exit
// come back. Only what Chatforce needs of it is here.

import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, chmodSync, readdirSync, createWriteStream, openSync, closeSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { BUN, TAR, WINDOWS, alive, killGroup, replaceFile } from "./os.mjs";

const PROTOCOL = "2";
const START_MS = 90_000; // a first start sets its database up
const PIN = join(dirname(fileURLToPath(import.meta.url)), "engine.json");
const TERMINAL = new Set(["completed", "failed", "interrupted", "cancelled", "rolled_back"]);
const ITEM_OVER = new Set(["completed", "failed", "cancelled", "interrupted", "declined"]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

// ---------- the program ----------

export const pin = () => JSON.parse(readFileSync(PIN, "utf8"));
export const platform = () => `${process.platform}-${process.arch}`;
const EXE = process.platform === "win32" ? "chatforce-engine.exe" : "chatforce-engine";

// Where the engine is: CF_ENGINE (the Docker image brings one along), or the version of engine.json under `dir`.
export function enginePath(dir) {
  if (process.env.CF_ENGINE) return process.env.CF_ENGINE;
  return join(dir, "versions", pin().version, EXE);
}

// Download the pinned version for this computer, check it, unpack it and drop the ones before it. `progress` gets 0 to 1.
export async function install(dir, progress = () => {}) {
  const exe = enginePath(dir);
  if (existsSync(exe)) return exe;
  if (process.env.CF_ENGINE) throw new Error(`There is no engine at ${exe}.`);
  const { version, base, files } = pin();
  const file = files[platform()];
  if (!file) throw new Error(`Agents can't run on this computer yet (${platform()}). Connect to an environment on another one.`);
  const versions = join(dir, "versions");
  const work = join(versions, `.${version}-${process.pid}`);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const archive = join(work, basename(file.name));
  try {
    const res = await fetch(`${base}/${file.name}`, { redirect: "follow" });
    if (!res.ok || !res.body) throw new Error(`The download answered ${res.status}.`);
    const total = Number(res.headers.get("content-length")) || file.size;
    const hash = createHash("sha256");
    const out = createWriteStream(archive);
    let got = 0;
    for await (const chunk of res.body) {
      hash.update(chunk);
      got += chunk.length;
      if (!out.write(chunk)) await once(out, "drain");
      progress(Math.min(0.99, got / total));
    }
    out.end();
    await once(out, "close");
    if (hash.digest("hex") !== file.sha256) throw new Error("The download was damaged on the way.");
    // tar reads .tar.gz and .zip on macOS and on Windows 10 and later; Linux gets .tar.gz.
    const tar = spawn(TAR, ["-xf", archive, "-C", work], { stdio: "ignore", windowsHide: true });
    const [code] = await once(tar, "close");
    if (code !== 0) throw new Error("The download could not be unpacked.");
    const top = readdirSync(work, { withFileTypes: true }).find((d) => d.isDirectory());
    if (!top || !existsSync(join(work, top.name, EXE))) throw new Error("The download isn't what was expected.");
    if (process.platform !== "win32") chmodSync(join(work, top.name, EXE), 0o755);
    rmSync(join(versions, version), { recursive: true, force: true });
    replaceFile(join(work, top.name), join(versions, version));
  } finally {
    tidy(work);
  }
  for (const v of readdirSync(versions)) if (v !== version && !v.startsWith(".")) tidy(join(versions, v));
  progress(1);
  return exe;
}

// Windows keeps a file that is in use. Then it stays until the next time; that is no reason not to start.
function tidy(folder) {
  try {
    rmSync(folder, { recursive: true, force: true });
  } catch {}
}

// Its agents go with it: by themselves where a signal can be caught, on Windows as the whole tree.
function end(pid) {
  if (WINDOWS) return killGroup(pid);
  try {
    process.kill(pid, "SIGTERM");
  } catch {}
}
// What a process was started with, to be sure a number still means the same program.
function commandLine(pid) {
  const [cmd, args] = WINDOWS ? ["tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"]] : ["ps", ["-p", String(pid), "-o", "command="]];
  return spawnSync(cmd, args, { encoding: "utf8", windowsHide: true }).stdout ?? "";
}
// An engine whose daemon was killed runs on, and holds the data the next one needs.
async function endLeftover(file, exe) {
  const pid = Number(existsSync(file) ? readFileSync(file, "utf8") : 0);
  if (!pid || !alive(pid) || !commandLine(pid).includes(basename(exe))) return;
  end(pid);
  for (let i = 0; i < 60 && alive(pid); i++) await sleep(100);
  if (alive(pid)) process.kill(pid, "SIGKILL");
}

// The tests' stand-in is a script.
const start = (exe, args, options) => (exe.endsWith(".mjs") ? spawn(BUN, [exe, ...args], options) : spawn(exe, args, options));

const freePort = () =>
  new Promise((ok, no) => {
    const s = createServer().once("error", no);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });

// ---------- the connection ----------

// tag: the engine's name for what went wrong. why: what was behind it, when it says more than its own sentence.
class RpcError extends Error {
  constructor(cause) {
    super(causeText(cause));
    const e = [cause].flat().map((c) => c?.error ?? c?.defect ?? c)[0];
    this.tag = e?._tag ?? null;
    this.why = whyText(e?.cause);
  }
}
// What went wrong, out of Effect's cause: the first message a person could read.
function causeText(cause) {
  const list = Array.isArray(cause) ? cause : [cause];
  for (const c of list) {
    const e = c?.error ?? c?.defect ?? c;
    const text = typeof e === "string" ? e : (e?.detail ?? e?.message);
    if (text) return String(text).slice(0, 600);
  }
  return "The engine refused it.";
}

function whyText(cause) {
  const said = [];
  for (let e = cause, i = 0; e && i < 6; e = e.cause, i++) {
    const text = typeof e === "string" ? e : (e.detail ?? e.message);
    if (text && !said.includes(text)) said.push(String(text).slice(0, 600));
  }
  return said.join(": ");
}

async function connect(origin, token, onClose) {
  const res = await fetch(`${origin}/api/auth/websocket-ticket`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`the engine answered ${res.status}`);
  const url = new URL("/ws", origin.replace(/^http/, "ws"));
  url.searchParams.set("orchestrationProtocol", PROTOCOL);
  url.searchParams.set("wsTicket", (await res.json()).ticket);
  const ws = new WebSocket(url);
  const calls = new Map();
  let n = 0;
  let open = false;
  const fail = (e) => {
    for (const c of calls.values()) c.no(e);
    calls.clear();
  };
  const send = (m) => ws.send(JSON.stringify(m));
  ws.onmessage = (e) => {
    const got = JSON.parse(e.data);
    for (const m of Array.isArray(got) ? got : [got]) {
      if (m._tag === "Ping") send({ _tag: "Pong" });
      const c = calls.get(m.requestId);
      if (!c) continue;
      if (m._tag === "Chunk") {
        for (const v of m.values) c.each?.(v);
        send({ _tag: "Ack", requestId: m.requestId });
      } else if (m._tag === "Exit") {
        calls.delete(m.requestId);
        if (m.exit._tag === "Success") c.ok(m.exit.value);
        else c.no(new RpcError(m.exit.cause));
      }
    }
  };
  await new Promise((ok, no) => {
    ws.onopen = () => ((open = true), ok());
    ws.onerror = () => no(new Error("the engine can't be reached"));
    ws.onclose = () => {
      const e = new Error("the connection to the engine was lost");
      no(e);
      fail(e);
      if (open) onClose();
    };
  });
  return {
    call: (tag, payload = {}, each) =>
      new Promise((ok, no) => {
        if (ws.readyState !== WebSocket.OPEN) return no(new Error("the engine isn't connected"));
        const id = String(++n);
        calls.set(id, { ok, no, each });
        send({ _tag: "Request", id, tag, payload, headers: [] });
      }),
    // Starts a stream; the returned function ends it.
    stream: (tag, payload, each, ended) => {
      const id = String(++n);
      calls.set(id, { ok: () => ended?.(), no: (e) => ended?.(e), each });
      send({ _tag: "Request", id, tag, payload, headers: [] });
      return () => {
        if (!calls.delete(id) || ws.readyState !== WebSocket.OPEN) return;
        send({ _tag: "Interrupt", requestId: id });
      };
    },
    close: () => ws.close(),
  };
}

// ---------- a turn, written down ----------
// Runs are kept as the lines `claude -p --output-format stream-json` prints, because the web app, the phone app and the
// chat bridge read that: a text as it grows and then whole, a tool with its input, and its result.
const LINE = {
  text: (text) => ({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } }),
  tool: (id, name, input) => ({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] } }),
  result: (id, content, bad) => ({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content, is_error: bad }] } }),
  begin: (index) => ({ type: "stream_event", event: { type: "content_block_start", index, content_block: { type: "text", text: "" } } }),
  piece: (index, text) => ({ type: "stream_event", event: { type: "content_block_delta", index, delta: { type: "text_delta", text } } }),
  end: (index) => ({ type: "stream_event", event: { type: "content_block_stop", index } }),
};
const words = (v) => (v === undefined || v === null ? "" : typeof v === "string" ? v : Array.isArray(v?.content) ? v.content.map((c) => c.text ?? `[${c.type}]`).join("\n") : JSON.stringify(v, null, 2));

// An item of a turn as a tool call: { name, input, output }, or null for one that isn't a tool.
function asTool(it) {
  switch (it.type) {
    case "command_execution":
      return { name: "Bash", input: { command: it.input, ...(it.description ? { description: it.description } : {}) }, output: it.output ?? (it.exitCode ? `exit ${it.exitCode}` : ""), bad: !!it.exitCode || it.outputIndicatesFailure === true };
    case "file_change": {
      const all = it.changes?.length ? it.changes : [it];
      const input = { file_path: it.fileName, ...(it.additions || it.deletions ? { additions: it.additions ?? 0, deletions: it.deletions ?? 0 } : {}) };
      return { name: it.operation === "create" ? "Write" : "Edit", input, output: it.diffStr ?? all.map((c) => c.diffStr ?? "").filter(Boolean).join("\n") };
    }
    case "file_search":
      return { name: "Grep", input: { pattern: it.pattern ?? it.title ?? "" }, output: (it.results ?? []).map((r) => r.path ?? r.fileName ?? words(r)).join("\n") };
    case "web_search":
      return { name: "WebSearch", input: { query: (it.patterns ?? []).join(", ") || (it.title ?? "") }, output: (it.results ?? []).map((r) => [r.title, r.url].filter(Boolean).join(" ")).join("\n") };
    case "subagent":
      return { name: "Agent", input: { description: it.title ?? "", prompt: it.prompt ?? "" }, output: it.result ?? "" };
    case "todo_list":
      return { name: "TodoWrite", input: { todos: (it.steps ?? []).map((s) => ({ content: s.step ?? s.text ?? "", status: s.status })) }, output: "" };
    case "dynamic_tool":
      return { name: it.toolName ?? it.title ?? "Tool", input: isObj(it.input) ? it.input : { input: words(it.input) }, output: words(it.output) };
    default:
      return null;
  }
}

// ---------- the engine ----------

export function createEngine({ dir, env = {}, log = console.log, progress = () => {}, server = null }) {
  const home = join(dir, "data");
  let child = null;
  let rpc = null;
  let starting = null;
  let closed = false;
  let origin = server?.origin ?? null;
  let token = server?.token ?? null;
  let config = null; // the last server.getConfig
  let settings = ""; // what was last sent, to send only changes
  let projects = null; // folder → the engine's id for it
  const live = new Map(); // thread → the run on it
  const lost = new Set(); // called when the process ends

  const base = () => {
    const out = {};
    // Nothing of a run this process may be part of, nor another engine's settings, reaches the agents.
    for (const [k, v] of Object.entries({ ...process.env, ...env })) if (v !== undefined && !/^(CLAUDECODE$|CLAUDE_CODE_|CLAUDE_AGENT_|ANTHROPIC_|T3CODE_|T3_|CF_)/.test(k)) out[k] = v;
    return { ...out, T3CODE_HOME: home, T3CODE_TELEMETRY_TIER: "off", DO_NOT_TRACK: "1", T3CODE_NO_BROWSER: "1", T3CODE_HOST: "127.0.0.1", DISABLE_AUTOUPDATER: "1" };
  };

  async function launch() {
    if (server) return;
    const exe = await install(dir, progress);
    mkdirSync(home, { recursive: true, mode: 0o700 });
    const pidFile = join(dir, "engine.pid");
    await endLeftover(pidFile, exe);
    const port = await freePort();
    const out = openSync(join(dir, "engine.log"), "w", 0o600);
    const p = start(exe, ["serve", "--host", "127.0.0.1", "--port", String(port)], { cwd: home, env: base(), stdio: ["ignore", out, out], windowsHide: true });
    closeSync(out);
    child = p;
    if (p.pid) writeFileSync(pidFile, String(p.pid));
    p.once("error", (e) => log(`the engine can't start: ${e.message}`));
    p.once("exit", (code, signal) => {
      if (child !== p) return;
      child = null;
      token = null;
      if (!closed) log(`the engine ended (${signal ?? code})`);
      for (const f of lost) f();
    });
    origin = `http://127.0.0.1:${port}`;
    for (const until = Date.now() + START_MS; ; await sleep(150)) {
      if (child !== p) throw new Error(`The engine stopped while it was starting. See ${join(dir, "engine.log")}`);
      const up = await fetch(`${origin}/.well-known/t3/environment`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
      if (up) break;
      if (Date.now() > until) {
        p.kill();
        throw new Error("The engine didn't start in time.");
      }
    }
    // Right after its first start the engine may still be setting its data up.
    for (let i = 0; !token; i++) token = await issueToken(exe).catch((e) => (i < 20 ? sleep(500).then(() => null) : Promise.reject(e)));
  }
  // A key of our own to the engine, for as long as this process runs.
  async function issueToken(exe) {
    const p = start(exe, ["auth", "session", "issue", "--token-only", "--label", "Chatforce", "--ttl", "30d"], { cwd: home, env: base(), stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    let text = "";
    p.stdout.on("data", (d) => (text += d));
    const [code] = await once(p, "close");
    if (code !== 0 || !text.trim()) throw new Error("The engine gave no key.");
    return text.trim().split("\n").at(-1).trim();
  }

  // Several callers, one start. A lost connection to an engine that still runs is picked up again.
  function ready() {
    if (closed) return Promise.reject(new Error("The engine is closed."));
    if (rpc) return Promise.resolve();
    return (starting ??= (async () => {
      if (!token) await launch();
      const link = await connect(origin, token, () => {
        if (rpc === link) rpc = null;
        if (!closed) ready().then(resume, (e) => log(`engine: ${e.message}`));
      });
      config = await link.call("server.getConfig");
      settings = "";
      rpc = link;
    })().finally(() => (starting = null)));
  }
  const call = async (tag, payload, each) => {
    await ready();
    return rpc.call(tag, payload, each);
  };
  const command = (type, thread, more = {}) => call("orchestration.dispatchCommand", { type, commandId: randomUUID(), threadId: thread, ...more });

  // instances: { id: { driver, name, env, secrets, config } }, tools: { name: { type, url, headers, command, args, env } },
  // writer: { instance, model } that writes commit messages, github: a token for pull requests.
  // The engine keeps secret values in its own store; they go in marked as such.
  async function configure({ instances = {}, tools = {}, writer = null, github = null }) {
    const vars = (o = {}, secret = false) => Object.entries(o).map(([name, value]) => ({ name, value: String(value), sensitive: secret }));
    const patch = {
      providerInstances: Object.fromEntries(
        Object.entries(instances).map(([id, i]) => [id, { driver: i.driver, displayName: i.name, enabled: true, environment: [...vars(i.env), ...vars(i.secrets, true)], config: i.config ?? {} }]),
      ),
      mcpServers: Object.fromEntries(
        Object.entries(tools).map(([name, t]) => [name, { enabled: true, transport: t.url ? { type: "http", url: t.url, headers: vars(t.headers, true) } : { type: "stdio", command: t.command, args: t.args ?? [], env: vars(t.env, true) } }]),
      ),
      ...(writer ? { textGenerationModelSelection: { instanceId: writer.instance, model: writer.model } } : {}),
      sourceControlHosts: { github: { tokens: github ? { "github.com": github } : {} } },
      agentFeedback: { mode: "off" },
      enableAgentBrowserAccess: false,
      promptSuggestionsEnabled: false,
      enableProviderUpdateChecks: false,
      responseStreamingMode: "paragraph",
    };
    const next = JSON.stringify(patch);
    await ready();
    if (next === settings) return;
    await call("server.updateSettings", { patch });
    settings = next;
  }

  // The coding agents on this computer, as the engine last saw them.
  async function agents({ refresh = false } = {}) {
    if (refresh) await call("server.refreshProviders", {});
    config = await call("server.getConfig", {});
    return config.providers;
  }
  // A new or changed instance is checked before its first turn.
  async function instanceReady(id) {
    let p;
    for (const until = Date.now() + 30_000; Date.now() < until; await sleep(400)) {
      p = (await agents()).find((x) => x.instanceId === id);
      if (p?.status === "ready" || (p?.status === "error" && p.checkedAt)) break;
    }
    return p;
  }

  // The engine's name for a folder. It keeps one project per folder, also from an earlier start.
  async function project(cwd, title) {
    projects ??= known();
    const ids = await projects.catch((e) => ((projects = null), Promise.reject(e)));
    if (!ids.has(cwd)) {
      const projectId = `cf-${randomUUID()}`;
      await call("projects.mutate", { type: "project.create", commandId: randomUUID(), projectId, title: title || basename(cwd), workspaceRoot: cwd });
      ids.set(cwd, projectId);
    }
    return ids.get(cwd);
  }
  async function known() {
    await ready();
    const ids = new Map();
    await new Promise((ok, no) => {
      const end = rpc.stream("orchestration.subscribeShell", { eventLogId: "none", requestCompletionMarker: true }, (v) => {
        for (const p of v.snapshot?.projects ?? []) ids.set(p.workspaceRoot, p.id);
        if (v.kind === "synchronized") end(), ok();
      }, (e) => no(e ?? new Error("the engine closed the list")));
    });
    return ids;
  }

  // Start a turn. `thread` continues a conversation; without it a new one begins (its id is in the result, and in
  // run.thread at once). `off` lists the tools this member may not use.
  async function run({ thread = null, instance, model, options, cwd, title, mode = "full-access", text, off = [], fresh = false }, { onLine = () => {}, onAsk = () => {} } = {}) {
    const selection = { instanceId: instance, model, ...(options ? { options } : {}) };
    const seen = await instanceReady(instance);
    if (seen && seen.status !== "ready") return { thread, say: async () => false, stop: async () => {}, done: Promise.resolve({ ok: false, text: "", files: [], thread, failure: { class: seen.auth?.status === "unauthenticated" ? "signed_out" : "unavailable", message: seen.message ?? "It isn't ready." } }) };
    const projectId = await project(cwd, title);
    const messageId = `message-${randomUUID()}`;
    const known = thread;
    thread ??= `cf-${randomUUID()}`;
    const r = turn({ thread, messageId, onLine, onAsk });
    live.set(thread, r);
    try {
      if (!known) {
        await call("orchestration.dispatchCommand", {
          type: "thread.create", commandId: randomUUID(), threadId: thread, projectId, title, modelSelection: selection, runtimeMode: mode,
          interactionMode: "default", branch: null, worktreePath: null, createdBy: "user", creationSource: "server",
          ...(off.length ? { toolOverrides: { mcpServers: Object.fromEntries(off.map((n) => [n, false])) } } : {}),
        });
      } else {
        await command("thread.runtime-mode.set", thread, { runtimeMode: mode });
        await command("thread.tool-overrides.set", thread, { toolOverrides: { mcpServers: Object.fromEntries(off.map((n) => [n, false])) } });
      }
      follow(r);
      await command("message.dispatch", thread, {
        messageId, text, attachments: [], modelSelection: selection, createdBy: "user", creationSource: "server",
        ...(fresh ? { freshContext: true } : {}), dispatchMode: { type: "start_immediately" },
      });
    } catch (e) {
      r.finish({ ok: false, failure: { class: known && /not found|unknown thread|does not exist/i.test(e.message) ? "no_thread" : "engine", message: e.message } });
    }
    return r;
  }

  function follow(r) {
    r.unfollow?.();
    r.unfollow = rpc.stream("orchestration.subscribeThread", { threadId: r.thread, eventLogId: config.environment?.eventLogId ?? "none", ...(r.sequence ? { afterSequence: r.sequence } : {}), acceptTextDeltas: true }, r.take, (e) => {
      if (e instanceof RpcError) r.finish({ ok: false, failure: { class: "engine", message: e.message } });
    });
  }
  const resume = () => live.forEach(follow);

  // One turn and what followed it: messages that were said while it ran may add a turn of their own.
  function turn({ thread, messageId, onLine, onAsk }) {
    const runs = new Map(); // run id → status
    const turns = new Set(); // their numbers in the conversation, for what changed in between (getTurnDiff)
    const items = new Map(); // tool id → { it, shown, over }: a tool is written down when it is clear what it does
    const texts = new Map(); // message id → { index, sent, open, over }
    const messageOf = new Map(); // item id → message id
    const waits = new Map(); // question or approval → what was asked
    let index = 0;
    let began = false; // our message is in a run
    let over = false;
    let last = "";
    let failure = null;
    let stopped = null;
    let files = [];
    let changed = null; // how much in all, when the list is only a part of it
    let tokens = null;
    let settle = null;
    const at = Date.now();
    const line = (v) => onLine(JSON.stringify(v));
    let resolve;
    const done = new Promise((ok) => (resolve = ok));

    function grow(id, full, streaming) {
      const t = texts.get(id) ?? { index: index++, sent: "", open: false };
      texts.set(id, t);
      if (t.over) return;
      if (full.length > t.sent.length) {
        if (!t.open) line(LINE.begin(t.index)), (t.open = true);
        line(LINE.piece(t.index, full.slice(t.sent.length)));
        t.sent = full;
      }
      if (streaming) return;
      t.over = true;
      if (t.open) line(LINE.end(t.index));
      if (full.trim()) line(LINE.text((last = full)));
    }
    async function toolOver(it) {
      let whole = it;
      if (it.outputOmitted) whole = (await call("orchestration.getTurnItem", { threadId: thread, itemId: it.id }).catch(() => null))?.item ?? it;
      const t = asTool(whole);
      line(LINE.result(it.id, t.output.slice(0, 60_000), t.bad || it.status === "failed"));
    }
    function item(it) {
      if (it.type === "assistant_message") return messageOf.set(it.id, it.messageId), grow(it.messageId, it.text ?? "", it.streaming || !ITEM_OVER.has(it.status));
      if (it.type === "checkpoint") return void ((files = it.files ?? []), (changed = it.filesTotal ?? null));
      if (it.type === "error" && !it.retry) return void (failure = it.failure);
      if (it.type === "approval_request" || it.type === "user_input_request") {
        if (it.status === "pending" || it.status === "running" || it.status === "waiting") {
          if (!waits.has(it.requestId)) waits.set(it.requestId, it), onAsk(it);
        } else waits.delete(it.requestId);
        return;
      }
      if (it.input === "Preparing workspace") return; // the engine's own first step
      if (!asTool(it)) return;
      const t = items.get(it.id) ?? { shown: false, over: false };
      t.it = it;
      if (!items.has(it.id)) items.set(it.id, t), setTimeout(show, 400, t); // some agents say what it is a moment later
      if (!ITEM_OVER.has(it.status) || t.over) return;
      t.over = true;
      show(t);
      toolOver(it).catch(() => {});
    }
    function show(t) {
      if (t.shown || over) return;
      t.shown = true;
      const { name, input } = asTool(t.it);
      line(LINE.tool(t.it.id, name, input));
    }
    function finish(more = {}) {
      if (over) return;
      items.forEach(show);
      over = true;
      clearTimeout(settle);
      r.unfollow?.();
      if (live.get(thread) === r) live.delete(thread);
      for (const [id, t] of texts) if (!t.over) grow(id, t.sent, false);
      const sum = (k) => files.reduce((n, f) => n + (f[k] ?? 0), 0);
      const out = { ok: !failure && !stopped, stopped, text: last, failure, files, changed: files.length ? { files: changed?.count ?? files.length, add: changed?.additions ?? sum("additions"), del: changed?.deletions ?? sum("deletions") } : null,
        turn: turns.size ? { thread, from: Math.min(...turns) - 1, to: Math.max(...turns) } : null, tokens, steps: items.size, ms: Date.now() - at, thread, ...more };
      line({ type: "result", subtype: out.ok ? "success" : "error_during_execution", is_error: !out.ok, result: out.text || out.failure?.message || "", duration_ms: out.ms, num_turns: out.steps, session_id: thread });
      resolve(out);
    }
    function mark(run) {
      runs.set(run.id, run.status);
      if (Number.isInteger(run.ordinal)) turns.add(run.ordinal);
    }
    function checkOver() {
      clearTimeout(settle);
      if (!began || ![...runs.values()].every((s) => TERMINAL.has(s))) return;
      const states = [...runs.values()];
      if (states.at(-1) === "interrupted" || states.at(-1) === "cancelled") stopped ??= "stopped";
      if (states.at(-1) === "failed") failure ??= { class: "unknown", message: "The run failed." };
      if (states.at(-1) === "completed") failure = null; // an error on the way that the agent got past
      // The checkpoint with the changed files comes right after.
      settle = setTimeout(finish, 1200);
    }
    const r = {
      thread, done, finish, sequence: 0, unfollow: null, waits,
      take(v) {
        if (v.sequence) r.sequence = v.sequence;
        if (v.kind === "snapshot") {
          r.sequence = v.snapshotSequence;
          for (const x of v.projection?.runs ?? []) if (runs.has(x.id) || x.userMessageId === messageId) (began = true), mark(x);
          if (began) for (const it of v.projection.turnItems ?? []) if (runs.has(it.runId)) item(it);
          return checkOver();
        }
        if (v.kind === "text-delta") {
          // The next piece of a text, or its last one.
          const id = v.target === "message" ? v.id : messageOf.get(v.id);
          const t = texts.get(id);
          if (t && v.offset <= t.sent.length) grow(id, t.sent.slice(0, v.offset) + v.chunk, !v.done);
          return;
        }
        if (v.kind !== "event") return;
        const { type, payload: p } = v.event;
        if (type === "run.created" || type === "run.updated") {
          if (p.userMessageId === messageId || began) (began = true), mark(p), checkOver();
        } else if (type === "turn-item.updated" && (runs.has(p.runId) || began)) item(p);
        else if (type === "provider-turn.updated" && p.tokenUsage) tokens = { used: p.tokenUsage.usedTokens, max: p.tokenUsage.maxTokens ?? null };
      },
      // True when the agent has it: in the middle of its turn, or as the next one.
      async say(text) {
        if (over) return false;
        clearTimeout(settle);
        await command("message.dispatch", thread, { messageId: `message-${randomUUID()}`, text, attachments: [], deliveryIntent: "steer", createdBy: "user", creationSource: "server", dispatchMode: { type: "start_immediately" } });
        checkOver();
        return true;
      },
      answer: (requestId, more) => command("runtime-request.respond", thread, { requestId, ...more }),
      async stop(reason = "stopped") {
        if (over) return;
        stopped = reason;
        for (const [id, s] of runs) if (!TERMINAL.has(s)) await command("run.interrupt", thread, { runId: id, reason }).catch(() => {});
        // An agent that doesn't let go is ended with its process.
        setTimeout(async () => {
          if (over) return;
          await call("orchestration.forceStopThread", { threadId: thread }).catch(() => {});
          setTimeout(() => finish({ ok: false }), 3000);
        }, 10_000);
      },
    };
    lost.add(() => finish({ ok: false, failure: { class: "engine", message: "The engine stopped." } }));
    return r;
  }

  async function close() {
    closed = true;
    rpc?.close();
    const p = child;
    if (!p) return;
    const gone = once(p, "exit").then(() => true);
    end(p.pid);
    if (!(await Promise.race([gone, sleep(8000).then(() => false)]))) p.kill("SIGKILL");
  }

  return {
    ready, call, configure, agents, run, project, instanceReady, close, install: () => install(dir, progress),
    forget: (thread) => command("thread.delete", thread),
    get pid() {
      return child?.pid ?? null;
    },
    // For the other services: how to reach this engine.
    get address() {
      return origin && token ? { origin, token } : null;
    },
  };
}

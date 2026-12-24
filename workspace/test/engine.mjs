#!/usr/bin/env bun
// A stand-in for the engine (see tools/engine.mjs), for tests: the same protocol, no agents. It writes down every turn it
// is asked for in calls.jsonl, in the folder two above its own data, and answers from files next to that:
//   answer         what the agent says ("Hello!" without it; FAIL… is a refused key, LIMIT a usage limit)
//   answer-after   milliseconds a turn takes before it answers
//   agents.json    { "<driver>": { installed, status, auth, models } }: which coding agents this computer has
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const DATA = process.env.T3CODE_HOME;
const ROOT = resolve(DATA, "../..");
const KEY = "the-engine-key";
const [cmd, ...args] = process.argv.slice(2);
if (cmd === "auth") {
  console.log(KEY);
  process.exit(0);
}
const file = (name, fallback) => (existsSync(join(ROOT, name)) ? readFileSync(join(ROOT, name), "utf8") : fallback);
const note = (v) => appendFileSync(join(ROOT, "calls.jsonl"), JSON.stringify(v) + "\n");
mkdirSync(DATA, { recursive: true });
const parent = process.ppid;
setInterval(() => process.ppid !== parent && setTimeout(process.exit, 20_000, 0), 2000); // a test that is over leaves nothing behind
let settings = { providerInstances: {}, mcpServers: {} };
let seq = 0;
const threads = new Map(existsSync(join(DATA, "threads.json")) ? JSON.parse(readFileSync(join(DATA, "threads.json"), "utf8")).map((t) => [t.id, { ...t, runs: new Map(), listeners: new Set() }]) : []);
const projects = new Map();
const keep = () => writeFileSync(join(DATA, "threads.json"), JSON.stringify([...threads.values()].map(({ id, projectId, mode, off }) => ({ id, projectId, mode, off }))));
const vars = (list) => Object.fromEntries(list.map((v) => [v.name, v.value]));

function providers() {
  const has = JSON.parse(file("agents.json", "{}"));
  return Object.entries(settings.providerInstances).map(([instanceId, i]) => {
    const own = instanceId !== i.driver; // a member's instance is always fine
    const { auth = "authenticated", ...a } = own ? {} : { installed: false, status: "error", ...(has[i.driver] ?? {}) };
    return { instanceId, driver: i.driver, installed: true, status: "ready", auth: { status: auth }, checkedAt: "now", version: "1.0.0", models: [], ...a };
  });
}
const send = (t, type, payload) => t.listeners.forEach((f) => f({ kind: "event", sequence: ++seq, event: { type, payload } }));
function setRun(t, run, status) {
  run.status = status;
  send(t, "run.updated", { id: run.id, ordinal: run.ordinal, userMessageId: run.message, status });
}
async function work(t, run, c) {
  const say = file("answer", "Hello!");
  setRun(t, run, "running");
  await Bun.sleep(Number(file("answer-after", "0")) || 5);
  if (run.status !== "running") return;
  if (say.startsWith("FAIL") || say.startsWith("LIMIT")) {
    const failure = say.startsWith("FAIL") ? { class: "provider_error", message: "API Error: 401 Invalid API key" } : { class: "usage_limit", message: "Limit reached", resetAt: new Date(Date.now() + 3600_000).toISOString() };
    send(t, "turn-item.updated", { id: `${run.id}-e`, runId: run.id, type: "error", status: "failed", failure });
    return setRun(t, run, "failed");
  }
  const id = `${run.id}-tool`;
  const tool = { id, runId: run.id, type: "command_execution", input: "echo hi" };
  send(t, "turn-item.updated", { ...tool, status: "running" });
  send(t, "turn-item.updated", { ...tool, status: "completed", exitCode: 0, output: say });
  send(t, "turn-item.updated", { id: `${run.id}-c`, runId: run.id, type: "checkpoint", status: "completed", files: [{ path: "a.txt", kind: "modified", additions: 3, deletions: 1 }], filesTotal: { count: 5, additions: 40, deletions: 2 } });
  const text = { id: `${run.id}-text`, runId: run.id, type: "assistant_message", messageId: `${run.id}-m` };
  let sent = "";
  for (const w of say.split(/(?<= )/)) {
    if (!sent) send(t, "turn-item.updated", { ...text, status: "running", streaming: true, text: w });
    else t.listeners.forEach((f) => f({ kind: "text-delta", sequence: ++seq, target: "turn-item", id: text.id, offset: sent.length, chunk: w }));
    sent += w;
  }
  send(t, "turn-item.updated", { ...text, status: "completed", streaming: false, text: sent });
  send(t, "provider-turn.updated", { id: "p", tokenUsage: { usedTokens: Number(file("tokens", "1000")) } });
  setRun(t, run, "completed");
}
const RPC = {
  "server.getConfig": () => ({ environment: { eventLogId: "log" }, providers: providers(), settings }),
  "server.refreshProviders": () => ({}),
  "server.updateSettings": ({ patch }) => {
    settings = { ...settings, ...patch };
    writeFileSync(join(ROOT, "engine-settings.json"), JSON.stringify(settings));
    return settings;
  },
  "projects.mutate": (p) => (projects.set(p.projectId, p.workspaceRoot), p),
  "orchestration.forceStopThread": ({ threadId }) => (threads.get(threadId)?.runs.forEach((r) => setRun(threads.get(threadId), r, "interrupted")), {}),
  "orchestration.getTurnItem": () => ({ item: null }),
  "orchestration.dispatchCommand": (c) => {
    if (c.type === "thread.create") {
      threads.set(c.threadId, { id: c.threadId, projectId: c.projectId, mode: c.runtimeMode, off: c.toolOverrides?.mcpServers ?? {}, runs: new Map(), listeners: new Set() });
      return keep(), { sequence: ++seq };
    }
    const t = threads.get(c.threadId);
    if (!t) throw new Error(`Thread ${c.threadId} was not found.`);
    if (c.type === "thread.runtime-mode.set") t.mode = c.runtimeMode;
    if (c.type === "thread.tool-overrides.set") t.off = c.toolOverrides.mcpServers;
    if (c.type === "run.interrupt") setTimeout(setRun, 20, t, t.runs.get(c.runId), "interrupted");
    if (c.type === "message.dispatch") {
      const active = [...t.runs.values()].find((r) => r.status === "running");
      if (active) note({ steer: true, thread: t.id, input: c.text });
      else {
        const i = settings.providerInstances[c.modelSelection.instanceId];
        note({ instance: c.modelSelection.instanceId, driver: i.driver, model: c.modelSelection.model, thread: t.id, fresh: !!c.freshContext, mode: t.mode, cwd: projects.get(t.projectId), input: c.text, env: vars(i.environment), config: i.config, tools: Object.keys(settings.mcpServers).filter((n) => t.off[n] !== false) });
        const run = { id: `run-${++seq}`, ordinal: t.runs.size + 1, message: c.messageId, status: "starting" };
        t.runs.set(run.id, run);
        send(t, "run.created", { id: run.id, ordinal: run.ordinal, userMessageId: run.message, status: "starting" });
        setTimeout(work, 0, t, run, c);
      }
    }
    return { sequence: ++seq };
  },
};
const STREAMS = {
  "orchestration.subscribeShell": (_, each) => (each({ kind: "snapshot", snapshot: { projects: [...projects].map(([id, workspaceRoot]) => ({ id, workspaceRoot })) } }), each({ kind: "synchronized" }), () => {}),
  "orchestration.subscribeThread": ({ threadId }, each) => {
    const t = threads.get(threadId);
    t.listeners.add(each);
    each({ kind: "snapshot", snapshotSequence: seq, projection: { runs: [...t.runs.values()].map((r) => ({ id: r.id, ordinal: r.ordinal, userMessageId: r.message, status: r.status })), turnItems: [] } });
    return () => t.listeners.delete(each);
  },
};
Bun.serve({
  hostname: args[args.indexOf("--host") + 1],
  port: Number(args[args.indexOf("--port") + 1]),
  fetch(req, server) {
    const { pathname, searchParams } = new URL(req.url);
    if (pathname === "/api/auth/websocket-ticket") return req.headers.get("authorization") === `Bearer ${KEY}` ? Response.json({ ticket: "once" }) : new Response("", { status: 401 });
    if (pathname === "/ws" && searchParams.get("wsTicket") === "once" && server.upgrade(req, { data: new Map() })) return;
    return new Response("engine");
  },
  websocket: {
    message(ws, raw) {
      const m = JSON.parse(raw);
      const out = (v) => ws.send(JSON.stringify(v));
      if (m._tag === "Interrupt") return void ws.data.get(m.requestId)?.();
      if (m._tag !== "Request") return;
      const exit = (e) => out({ _tag: "Exit", requestId: m.id, exit: e });
      try {
        if (STREAMS[m.tag]) return void ws.data.set(m.id, STREAMS[m.tag](m.payload, (v) => out({ _tag: "Chunk", requestId: m.id, values: [v] })));
        exit({ _tag: "Success", value: RPC[m.tag](m.payload) });
      } catch (e) {
        exit({ _tag: "Failure", cause: [{ _tag: "Fail", error: { message: e.message } }] });
      }
    },
  },
});

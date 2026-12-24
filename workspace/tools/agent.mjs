#!/usr/bin/env bun
// agent.mjs — every team member is an independent agent; this file wakes them up.
//
// Each member of team.json with "agent": true works through the engine (engine.mjs), which runs the coding agent of the
// member's model: Claude Code, Codex, OpenCode and others. Every member has a role prompt (tools/agent-prompt.md), a
// memory and conversations of their own: one per project (`<key>@<slug>`) and per model provider
// (`<key>@<slug>|<provider>`, nothing after it for Claude), so one agent can work on several projects without mixing
// context.
//
// The daemon wakes agents from two sources:
//   1. Project boards (tools/board.mjs): a "todo" task whose dependencies are all "done" goes to its owner.
//      Ready tasks run in parallel. When every task of a project is done, the lead is woken once to wrap up.
//   2. The message queue (~/agents/_queue): fed by `start`, `discord.mjs say --to`, `board block` and the web chat.
// Agents never start other agents directly.
// A message for an agent that is already working reaches it in the middle of its work; nothing is thrown away for it.
// Safety: a cap on parallel runs, a free-RAM floor, a load ceiling, a wake budget per task/project,
// a timeout per run and a STOP file (emergency brake).
//
// Which model a run uses, and which key reaches which provider, is decided in manage.mjs (route, envFor, toolsFor).
//
// Usage:
//   bun tools/agent.mjs start <key> "<instruction>" [--project <slug>] [--reply <channelId>/<msgId>] [--system]
//   bun tools/agent.mjs daemon                 queue + scheduler (runs as the "agents" service)
//   bun tools/agent.mjs status                 running agents, queue, budgets, RAM
//   bun tools/agent.mjs stop [--clear]         emergency brake: stop every run (and empty the queue)
//   bun tools/agent.mjs resume                 release the brake
//   bun tools/agent.mjs restart                restart the daemon (the service loop starts it again)
//   bun tools/agent.mjs reset <key>            forget an agent's sessions (files and notes stay)
//   bun tools/agent.mjs reset-budget <T5|P:slug|U:key>   refill a wake budget
//   bun tools/agent.mjs log <key> [n]          results of the last n runs

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, unlinkSync, rmSync, appendFileSync, statSync } from "node:fs";
import { delimiter, join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { HOME, ROOT as FOLDER, OUTBOX, TOOLS, WORKSPACE, AGENTS as ROOT, PROJECTS, SECRETS, GITHUB, LOCAL, ENGINE, ENGINE_STATE, engineState, readJson, writeJson, config, team, parseArgs, die, usage, manager, discord, sayOnce, forgetNotices, channelPost, commandPost } from "./lib.mjs";
import { NO_PROVIDER, writeAtomic } from "./manage.mjs";
import { BUN, PATH, alive, browser, freeMb, leftBehind, load1, which } from "./os.mjs";
import { createEngine } from "./engine.mjs";
import { BOARD as BOARD_FILE, createDesk, gitEnv } from "./code.mjs";

const QUEUE = join(ROOT, "_queue");
const STATE = join(ROOT, "_state.json");
const RUNNING = join(ROOT, "_running.json");
const INFLIGHT = join(ROOT, "_inflight.json"); // the messages of runs at work, for a daemon that is killed
const ASKS = join(ROOT, "_asks.json"); // what agents wait for a yes or no on, read by the web app
const ANSWERS = join(ROOT, "_answers"); // the owner's answers, left there by settings.mjs
const STOP = join(ROOT, "STOP"); // exists: no new runs. With "now" in it: end the ones at work too
const HEARTBEAT = join(ROOT, "daemon.heartbeat");
const EDGES = join(ROOT, "_edges.jsonl"); // who messaged whom, read by the web app
const DISCORD = join(TOOLS, "discord.mjs");
const BOARD = join(TOOLS, "board.mjs");
const WEBCHAT = join(TOOLS, "webchat.mjs");
const PIECE = join(TOOLS, "piece.mjs");

const ORPHAN_MAX_AGE_S = 15 * 60; // orphaned test servers older than this are stopped
const STALE_DEV_MAX_AGE_S = 24 * 3600; // any dev server older than this is stopped
const LIVE_KEEP_MS = 7 * 24 * 3600 * 1000;
const LOG_KEEP_MS = 30 * 24 * 3600 * 1000;
const MERGE_MS = Number(process.env.CF_MERGE_MS) || 15000; // messages to the same agent within this window are merged into one run
const RUN_MB = { light: 450, heavy: 900 }; // RAM reserved per run while it ramps up

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const loadState = () => ({ sessions: {}, tasks: {}, ...readJson(STATE, {}) });
const runKeyOf = (agent, project) => `${agent}@${project || "general"}`;
// A provider can't pick up a conversation another one started. A member whose real work runs on one provider and whose
// routine runs use the light model of another keeps both conversations instead of losing one at every switch.
const sessionKeyOf = (rk, provider) => (provider ? `${rk}|${provider}` : rk);
const budgetKeyOf = (project, task) => (project ? `P:${project}` : task);
const today = () => new Date().toISOString().slice(0, 10);
function limitOf(budgetKey) {
  const l = config().limits;
  return budgetKey?.startsWith("P:") ? l.projectWakes : l.taskWakes;
}

// Who a queued message is from decides how it is treated:
//   owner   the human owner (via the Manager, Discord or the web chat): never held back, interrupts a running agent
//   manager the Manager acting on its own: interrupts too
//   agent   a teammate: may interrupt after the run has gone 3 minutes
//   system  automatic notices: never interrupt, run on the light model
// `hq` says which conversation of the web app it belongs to ({ chat: { key, id } }, { project } or { commands: true }),
// for notices.
const BOSS = new Set(["owner", "manager"]);

// ---------- queue (also used by discord.mjs say --to, board.mjs block and webchat.mjs) ----------

export function newTask(title) {
  mkdirSync(ROOT, { recursive: true });
  const st = loadState();
  const n = Object.keys(st.tasks).filter((k) => k.startsWith("T")).length + 1;
  const id = `T${n}`;
  st.tasks[id] = { title: title.slice(0, 120), created: new Date().toISOString(), wakes: 0 };
  writeJson(STATE, st);
  return id;
}

export function enqueue(job) {
  mkdirSync(QUEUE, { recursive: true });
  const kind = job.kind ?? "agent";
  const file = join(QUEUE, `${Date.now()}-${job.target}-${Math.random().toString(36).slice(2, 6)}.json`);
  writeJson(file, { ...job, kind, at: new Date().toISOString() });
  logEdge({ ...job, kind });
}

// The feed draws who talked to whom. Queue files disappear once served, so keep a small log.
function logEdge(job) {
  try {
    if (job.edge === false || job.kind === "system") return; // from the web app: the DM or channel already shows them; notices are nobody's words
    const from = job.fromKey ?? (job.kind === "owner" ? "owner" : job.kind === "manager" ? "manager" : null);
    if (!from || from === job.target) return;
    if (existsSync(EDGES) && statSync(EDGES).size > 1_000_000) writeFileSync(EDGES, readFileSync(EDGES, "utf8").slice(-200_000).replace(/^[^\n]*\n/, ""));
    const text = String(job.content ?? "").replace(/\s+/g, " ").trim().replace(/[A-Za-z0-9_\-]{28,}/g, "…").slice(0, 140);
    const kind = from === "owner" || from === "manager" ? "wake" : "msg";
    appendFileSync(EDGES, JSON.stringify({ at: new Date().toISOString(), from, to: job.target, kind, ...(job.project ? { project: job.project } : {}), ...(text ? { text } : {}) }) + "\n");
  } catch {}
}

// ---------- helpers ----------

function post(text, which = "log") {
  const env = { ...process.env };
  delete env.CF_AGENT;
  spawn(BUN, [DISCORD, "say", "manager", text, "--channel", config().channels[which] ?? which], { env, stdio: "ignore", windowsHide: true });
}

// Test servers an agent started in the background outlive its run.
const DEV_SERVER = /\bnext (start|dev)\b|next-server|\bvite\b|\bexpo start\b|chrom(e|ium)|headless_shell/i;
let lastReap = 0;
function reapOrphans() {
  if (Date.now() - lastReap < 5 * 60 * 1000) return;
  lastReap = Date.now();
  const killed = [];
  for (const p of leftBehind()) {
    if (!DEV_SERVER.test(p.cmd)) continue;
    const orphan = p.ppid === 1 && p.age >= ORPHAN_MAX_AGE_S; // whoever started it is gone
    if (!orphan && p.age < STALE_DEV_MAX_AGE_S) continue;
    try {
      process.kill(p.pid, "SIGTERM");
      killed.push(`${p.cmd.slice(0, 60)} (${Math.round(p.age / 60)}m)`);
    } catch {}
  }
  if (killed.length) post(`🧹 Stopped leftover test servers: ${killed.join(" · ")}`);
}

// ---------- prompts ----------

// Paths are written with "/" for agents: that works in every shell, Windows included.
const slashed = (path) => path.replaceAll("\\", "/");
// On someone's own computer an agent is a guest.
const LOCAL_NOTE = `- **This is a person's own computer, not a server.** Work inside your project's folder. Leave everything else alone: their
  other files, their settings, programs you didn't start. Install what a project needs inside the project; ask before you
  install anything for the whole computer.
`;

function rolePrompt(key, members) {
  const cfg = config();
  const m = members[key];
  const teammates = Object.entries(members)
    .filter(([k, x]) => k !== key && x.agent)
    .map(([k, x]) => `- \`${k}\` ${x.name}: ${x.role}`)
    .join("\n");
  const channels = Object.entries(cfg.channels)
    .filter(([k]) => k !== "projects")
    .map(([k, v]) => `\`${v}\` (${k})`)
    .join(" · ");
  const vars = {
    name: m.name,
    key,
    role: m.role,
    team: teammates || "(no other agents yet)",
    company: cfg.company,
    owner: cfg.owner.title,
    language: cfg.language,
    lead: cfg.lead,
    channels,
    workspace: slashed(WORKSPACE),
    projects: slashed(PROJECTS),
    agents: slashed(ROOT),
    commands: cfg.channels.commands,
    reports: cfg.channels.reports,
    place: discord() ? "in Discord and in the owner's web app" : "in the owner's web app",
    tools: slashed(TOOLS),
    // A browser can be left out of the image (see the Dockerfile), and not every computer has one that can be used.
    browser: browser()
      ? `- **Look at what you build.** There is a browser: \`"${slashed(browser())}" --headless ${LOCAL ? "" : "--no-sandbox "}--disable-gpu --hide-scrollbars --window-size=1440,900 --screenshot="${slashed(join(tmpdir(), "<name>.png"))}" <url>\`, then open the picture and look (390,844 for a phone). To click and type, use the Playwright tools if you have them.\n`
      : "",
    place_note: LOCAL ? LOCAL_NOTE : "",
    extra: m.instructions ? `## Your own instructions\n\n${m.instructions}` : "",
  };
  return readFileSync(join(TOOLS, "agent-prompt.md"), "utf8").replace(/\{\{(\w+)\}\}/g, (all, k) => vars[k] ?? all);
}

// One message for an agent, with where it came from and how to answer.
function jobText(j) {
  const where = j.channel ? ` in channel ${j.channel}` : "";
  const reply = j.channel && j.messageId ? ` (reply with --reply ${j.channel}/${j.messageId})` : "";
  return `--- from ${j.from}${where}${reply}:\n${j.content}`;
}

function wakeMessage({ agent, project, tasks, jobs, budgetKey, sk, fresh }) {
  const members = team();
  const st = loadState();
  const left = limitOf(budgetKey) - (st.tasks[budgetKey]?.wakes ?? 0);
  const parts = [];
  const p = project ? boardLib.loadProject(project) : null;
  if (p) parts.push(`[Project ${p.name} (\`${p.slug}\`) · folder ${join(PROJECTS, p.slug)} · channel ${p.channel ?? p.slug}]`);
  else if (budgetKey) parts.push(`[Task ${budgetKey}: ${st.tasks[budgetKey]?.title ?? ""}]`);
  // Standing orders from the owner for this project ride along on every wake.
  const directives = p ? join(PROJECTS, p.slug, "docs", "directives.md") : null;
  if (directives && existsSync(directives))
    parts.push(`\n## Standing orders from the ${config().owner.title} (always apply, override older tasks and plans)\n${readFileSync(directives, "utf8").slice(0, 12000)}\n`);
  if (budgetKey) parts.push(`Wakes left: ${left} of ${limitOf(budgetKey)}.`);
  const rk = runKeyOf(agent, project);
  const elsewhere = Object.keys(st.sessions).some((k) => k !== sk && k.split("|")[0] === rk);
  if (fresh || (!st.sessions[sk] && elsewhere))
    parts.push("(New session: you have worked on this before, but that conversation isn't here. Get context from `board show`, task notes, `git log`, the project docs and your NOTES.md before you continue.)");

  if (tasks?.length) {
    parts.push("\n## Your tasks");
    for (const t of tasks) {
      parts.push(`### #${t.id} ${t.title}\n${t.desc || "(no description, see the project docs)"}${t.check ? `\nIt counts as done when this passes: \`${t.check}\`` : ""}${t.note ? `\nLatest note: ${t.note}` : ""}`);
      const deps = t.deps.map((d) => p.tasks.find((x) => x.id === d)).filter(Boolean);
      if (deps.length) {
        parts.push("Results of the tasks you waited for:");
        for (const d of deps) parts.push(`- #${d.id} ${d.title} (${members[d.owner]?.name ?? d.owner}): ${d.note}${d.files?.length ? ` · files: ${d.files.join(", ")}` : ""}`);
      }
    }
    parts.push(
      `\nDone → \`bun "${slashed(BOARD)}" done ${project} <id> "<short result>" --summary "<1-2 plain sentences>" --files <path,...>\` (announced automatically, the next task starts).\n` +
        `Truly stuck → \`bun "${slashed(BOARD)}" block ${project} <id> "<what you need>" --to <key>\`.`,
    );
  }
  if (jobs?.length) parts.push("\n## Messages for you", ...jobs.map(jobText));
  parts.push("\nFinish the work in this run. Speak through `say` only when someone else needs to know.");
  return parts.join("\n");
}

// ---------- models and providers ----------

// Routine runs (no board task, only messages from teammates or the system) use the cheaper light model. For the rest,
// a model set for the project wins over the member's own, and that over the default.
function modelFor(agent, project, light) {
  const cfg = config();
  if (light) return cfg.models.light;
  return (project && readJson(join(ROOT, "project-models.json"), {})[project]) || team()[agent]?.model || cfg.models.default;
}
// Changes when a key, a provider or Claude's sign-in does: then whatever a provider refused is worth trying again.
const accessStamp = () =>
  [
    ...[SECRETS, join(WORKSPACE, "providers.json"), join(HOME, ".claude", ".credentials.json")].map((f) => statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0),
    manager().claudeLogin(), // macOS keeps the sign-in in its Keychain, where no file changes
    ...(engineState().agents ?? []).map((a) => `${a.id}:${a.state}`),
  ].join("|");
// Why a run can't start on its model right now, or null. Work for it waits in the queue and on the board, and starts by
// itself once a provider is connected.
function blockedBy(agent, project, light) {
  const route = manager().route(modelFor(agent, project, light));
  if (!route.ok) return route.error;
  const hold = holds.get(route.provider ?? "");
  if (!hold) return null;
  if (Date.now() < hold.until && hold.stamp === accessStamp()) return hold.error;
  holds.delete(route.provider ?? "");
  return null;
}
// Tell whoever is waiting, in the conversation they wrote in, why nothing happens.
function tellBlocked(error, jobs, project) {
  const places = jobs.filter((j) => BOSS.has(j.kind)).map((j) => j.hq ?? (j.project ? { project: j.project } : { commands: true }));
  if (!jobs.length && project) places.push({ project });
  for (const p of places) sayOnce(p, error);
}
// A run that ended because of its provider, not its work: { error, minutes } or null.
const SIGN_IN = LOCAL ? "Run `claude auth login` in a terminal." : "Run `docker compose exec chatforce claude auth login` on the server.";
function providerFailure(route, failure) {
  if (!failure) return null;
  const text = `${failure.message ?? ""} ${failure.code ?? ""}`;
  const status = Number(text.match(/\b(4\d\d|5\d\d)\b/)?.[1]) || 0;
  if (failure.class === "engine") return { minutes: 0.1, error: "The agents' engine is starting again. Work goes on by itself." };
  if (failure.class === "usage_limit") {
    const reset = Date.parse(failure.resetAt ?? "") - Date.now();
    return { minutes: reset > 0 ? Math.min(reset / 60_000 + 1, 24 * 60) : 15, limit: true, error: `${route.name} has reached its usage limit. Work continues when it resets.` };
  }
  if (route.driver !== "claudeAgent") {
    if (failure.class === "signed_out" || /not (signed|logged) in|unauthenticated/i.test(text)) return { minutes: 5, error: `${route.name} isn't signed in.` };
    if (failure.class === "unavailable") return { minutes: 5, error: `${route.name}: ${failure.message}` };
  }
  if (/hit your (session|usage|weekly) limit|usage limit reached|session limit reached/i.test(text)) return { minutes: 15, limit: true, error: `${route.name} has reached its usage limit. Work continues when it resets.` };
  const ended = `Claude's sign-in has ended. ${SIGN_IN}`;
  if (!route.provider) manager().forgetLogin(); // ask again who is signed in, instead of trusting the last answer
  if (!route.provider && /session expired|could not be refreshed|login expired|time limit|token (has )?(been )?(revoked|expired)/i.test(text)) return { minutes: 15, error: ended };
  if (failure.class === "signed_out" || /not (logged|signed) in/i.test(text)) return { minutes: 10, error: manager().claudeLogin() ? `${route.name} needs a new sign-in.` : NO_PROVIDER };
  if (status === 402 || /credit balance is too low|out of credit|insufficient (credit|balance|quota)/i.test(text)) return { minutes: 15, error: `The ${route.name} account is out of credit.` };
  if (status === 401 || (status === 403 && /key|token|auth|permission/i.test(text)) || /invalid api key|invalid authentication credentials|failed to authenticate|please run \/login/i.test(text))
    return { minutes: 15, error: route.provider || manager().claudeLogin() === "key" ? `${route.name} refused the key. Check it in Settings.` : ended };
  if (status === 404) return { minutes: 15, error: `${route.name} has no model called ${route.model}. Pick another one in Settings.` };
  if (status === 429 || status >= 500 || /connection error|unable to connect|overloaded/i.test(text)) return { minutes: 5, error: `${route.name} isn't answering right now. Work goes on when it does.` };
  return null;
}

// ---------- runs ----------

const running = new Map(); // runKey -> { run, agent, project, since, live, turn, said }
const holds = new Map(); // provider id ("" = Claude) -> { until, stamp, error }: no new runs on it for now
let boardLib;

function prune(dir, keepMs) {
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    try {
      if (Date.now() - statSync(p).mtimeMs > keepMs) unlinkSync(p);
    } catch {}
  }
}
function saveRunning() {
  const out = {};
  // `said`: when a message last reached this run, and where its log was then, for whoever follows the answer.
  for (const [k, r] of running) out[k] = { agent: r.agent, project: r.project ?? null, task: r.run.budgetKey ?? null, since: r.since, live: r.live, thread: r.turn?.thread ?? null, ...(r.said ? { said: r.said } : {}) };
  writeJson(RUNNING, out);
  writeJson(INFLIGHT, [...running.values()].flatMap((r) => r.run.jobs ?? []));
}

function spendWake(budgetKey, label, boss = false) {
  const st = loadState();
  const b = (st.tasks[budgetKey] ??= { title: label ?? "(untitled)", created: new Date().toISOString(), wakes: 0 });
  // Loose chat with one agent (U:<key>) gets a fresh budget every day.
  if (budgetKey.startsWith("U:") && b.day !== today()) Object.assign(b, { day: today(), wakes: 0, limitHit: false });
  if (!boss && b.wakes >= limitOf(budgetKey)) {
    if (!b.limitHit) post(`🛑 Wake budget for ${budgetKey} (${limitOf(budgetKey)}) is used up. Agents stop waking for it until \`agent.mjs reset-budget ${budgetKey}\`.`, "alerts");
    b.limitHit = true;
    writeJson(STATE, st);
    return false;
  }
  b.wakes++;
  writeJson(STATE, st);
  return true;
}

// Work a run didn't get to: its board tasks are ready again, and its messages go back in the queue as they were.
function tasksBack({ project, tasks = [] }) {
  if (!project || !tasks.length) return;
  boardLib.updateProject(project, (pp) => pp.tasks.forEach((t) => tasks.some((x) => x.id === t.id) && t.status === "doing" && (t.status = "todo")));
  boardLib.refreshBoard(project);
}
function requeue(jobs = []) {
  for (const j of jobs) writeJson(join(QUEUE, `${Date.parse(j.at) || Date.now()}-${j.target}-${Math.random().toString(36).slice(2, 6)}.json`), j);
}
function putBack(run, error) {
  tasksBack(run);
  requeue(run.jobs);
  const st = loadState();
  if (st.tasks[run.budgetKey]?.wakes) st.tasks[run.budgetKey].wakes--; // nothing was done with it
  writeJson(STATE, st);
  tellBlocked(error, run.jobs ?? [], run.project);
}

// ---------- the engine ----------

const engine = createEngine({
  dir: ENGINE,
  // Where an agent that is kept to its project's folder may write besides that: the boards and the messages.
  env: { PATH, CHATFORCE_WRITABLE: [ROOT, PROJECTS, tmpdir()].join(delimiter), ...(process.argv[2] === "daemon" ? gitEnv() : {}) },
  log: (m) => console.log(`[${new Date().toISOString()}] ${m}`),
  progress: (p) => sayEngine({ state: p < 1 ? "getting" : "starting", progress: Math.round(p * 100) }),
});
// What the engine calls the coding agents, and what people call them. `auto`: it can review its own risky actions.
const CODERS = {
  claudeAgent: { id: "claude", name: "Claude Code", auto: true },
  codex: { id: "codex", name: "Codex", auto: true },
  opencode: { id: "opencode", name: "OpenCode" },
  antigravity: { id: "antigravity", name: "Antigravity", auto: true },
  kiro: { id: "kiro", name: "Kiro" },
};
let engineNow = {};
function sayEngine(more) {
  const next = { ...engineNow, ...more };
  if (next.state !== "getting") delete next.progress;
  if (next.state !== "failed") delete next.error;
  if (JSON.stringify(next) === JSON.stringify(engineNow)) return;
  engineNow = next;
  mkdirSync(ROOT, { recursive: true });
  writeJson(ENGINE_STATE, next);
}

const instances = new Map(); // engine instance → its settings: one per member and provider, made when it is first needed
let access = { tools: {}, off: () => [], skipped: [] };
// The engine's own instance of every coding agent, so it can say which ones are there and signed in.
const watched = () => Object.fromEntries(Object.entries(CODERS).map(([driver, c]) => [driver, { driver, name: c.name }]));
const configure = async () => {
  access = manager().engineTools();
  const github = existsSync(GITHUB) ? (manager().secrets().GITHUB_PERSONAL_ACCESS_TOKEN ?? null) : null;
  await engine.configure({ instances: { ...watched(), ...Object.fromEntries(instances) }, tools: access.tools, writer, github });
  return { github };
};
// What writes a commit message or a pull request when the owner leaves it empty: the model for light work.
let writer = null;
async function readyWriter() {
  const mgr = manager();
  const route = mgr.route(config().models.light);
  if (!route.ok) return;
  instances.set("writer", { driver: route.driver, name: "Chatforce", env: {}, secrets: mgr.envFor(route, {}), config: route.driver === "claudeAgent" && route.provider ? { customModels: [route.model] } : {} });
  writer = { instance: "writer", model: route.model };
  await configure();
  await engine.instanceReady("writer");
}
// The owner's own look at a project's files and history (code.mjs).
const desk = createDesk({
  engine, account: configure, writer: readyWriter, redact: (s) => manager().redact(String(s)),
  busy: (slug) => [...running.values()].some((r) => r.project === slug),
  ready: () => (engineNow.state === "ready" ? null : engineNow.state === "failed" ? "The agents' engine can't start." : "Just a moment, it is starting."),
});
// Codex keeps itself to the project with a sandbox of the system. Some Linux systems don't let it; then it either works
// without one or not at all, and that is for the owner to say (see modeFor).
let sandbox = null;
function codexSandbox() {
  if (process.platform !== "linux" || !LOCAL) return true;
  return (sandbox ??= spawnSync(which("codex") ?? "codex", ["sandbox", "--", "true"], { stdio: "ignore", timeout: 15_000 }).status === 0);
}
async function look(refresh = false) {
  const list = await engine.agents({ refresh });
  const agents = list.filter((p) => CODERS[p.driver] && p.instanceId === p.driver).map((p) => ({
    ...CODERS[p.driver], driver: p.driver,
    state: p.status === "warning" || p.status === "disabled" ? "checking" : !p.installed ? "missing" : p.status === "ready" ? "ready" : p.auth?.status === "unauthenticated" ? "signed_out" : "missing",
    version: p.version ?? null,
    ...(p.driver === "codex" && p.status === "ready" && !codexSandbox() ? { sandbox: false } : {}),
    models: (p.models ?? []).slice(0, 200).map((m) => ({ id: m.slug, label: m.name ?? m.slug })),
  }));
  sayEngine({ state: "ready", agents });
  return agents.some((a) => a.state === "checking");
}
async function startEngine() {
  for (let wait = 5000; ; wait = Math.min(wait * 2, 5 * 60_000)) {
    try {
      sayEngine({ state: "starting" });
      await engine.ready();
      await configure();
      for (let i = 0; (await look()) && i < 30; i++) await sleep(500);
      break;
    } catch (e) {
      console.error(`[${new Date().toISOString()}] engine: ${e.message}`);
      sayEngine({ state: "failed", error: e.message });
      await sleep(wait);
    }
  }
  // Someone signs in to an agent or installs one, or takes the GitHub account away: that shows within a minute.
  for (;;) {
    await sleep(engineNow.agents?.some((a) => a.state === "ready") ? 60_000 : 10_000);
    await configure().then(() => look(true)).catch((e) => complain("the engine", e));
  }
}

// Where a member works through the engine, set up for this run: the instance's id.
async function instanceFor(agent, m, route, roleFile) {
  const id = `${agent}--${route.provider ?? "claude"}`.slice(0, 64);
  const mgr = manager();
  const own = mgr.secretsFor(agent);
  const secret = {};
  // The board and the channels are commands an agent runs: they have to find this Chatforce, and not another one.
  const plain = { CF_AGENT: agent, CF_HOME: FOLDER, CF_WORKSPACE: WORKSPACE, CF_OUTBOX: OUTBOX, ...(LOCAL ? { CF_LOCAL: "1" } : {}), GIT_AUTHOR_NAME: m.name, GIT_AUTHOR_EMAIL: `${agent}@chatforce.local`, GIT_COMMITTER_NAME: m.name, GIT_COMMITTER_EMAIL: `${agent}@chatforce.local` };
  const env = mgr.envFor(route, { ...own, ...(existsSync(GITHUB) && own.GITHUB_PERSONAL_ACCESS_TOKEN ? { GH_TOKEN: own.GITHUB_PERSONAL_ACCESS_TOKEN } : {}) }); // GH_TOKEN: gh and git
  for (const [k, v] of Object.entries(env)) (/^(ANTHROPIC_(DEFAULT|SMALL|BASE|MODEL)|CLAUDE_CODE_(USE|SUBAGENT|PROVIDER))/.test(k) ? plain : secret)[k] = v;
  let config = {};
  if (route.driver === "claudeAgent") {
    // The board and the channels never need a yes, and on a person's own computer their keys stay unread.
    const settings = join(ROOT, agent, ".claude-settings.json");
    const cmd = (tool, sub = "") => [`bun ${tool}`, `bun "${slashed(tool)}"`].map((c) => `Bash(${c}${sub && ` ${sub}`}:*)`);
    writeAtomic(settings, JSON.stringify({
      permissions: {
        allow: [...cmd(DISCORD, "say"), ...cmd(DISCORD, "read"), ...cmd(BOARD), ...cmd(WEBCHAT, "reply"), ...cmd(WEBCHAT, "post"), ...cmd(PIECE)],
        ...(LOCAL ? { deny: ["~/.ssh", "~/.aws", "~/.gnupg", "~/.config/gcloud"].map((d) => `Read(${d}/**)`).concat(`Read(/${slashed(SECRETS)})`) } : {}),
      },
    }, null, 2) + "\n");
    const arg = (path) => JSON.stringify(slashed(path));
    config = {
      ...(route.provider ? { customModels: [route.model] } : {}),
      launchArgs: [`--append-system-prompt-file ${arg(roleFile)}`, `--settings ${arg(settings)}`, "--strict-mcp-config", `--add-dir ${arg(PROJECTS)}`, `--add-dir ${arg(join(ROOT, agent))}`, ...(LOCAL ? [`--add-dir ${arg(join(WORKSPACE, "..", "skills"))}`] : [])].join(" "),
    };
  }
  const next = { driver: route.driver, name: m.name, env: plain, secrets: secret, config };
  if (JSON.stringify(instances.get(id)) !== JSON.stringify(next)) instances.set(id, next);
  await configure();
  return id;
}
// What an agent may do without asking. "auto" lets it work and has risky actions reviewed; an agent that can't review
// itself runs freely in the container, which is the sandbox either way (see SECURITY.md), and asks on a person's own
// computer, unless they allowed it everything there.
function modeFor(route, cfg) {
  if (!LOCAL && route.driver === "codex") return "full-access"; // its sandbox doesn't work inside a container
  if (cfg.permissionMode === "bypassPermissions") return "full-access";
  if (cfg.permissionMode === "default") return "approval-required";
  if (cfg.permissionMode === "acceptEdits") return "auto-accept-edits";
  return route.auto ? "auto" : LOCAL ? "auto-accept-edits" : "full-access";
}

// ---------- a yes or no from the owner ----------

function saveAsks() {
  const all = [];
  for (const r of running.values())
    for (const it of r.turn?.waits?.values() ?? [])
      all.push({
        id: it.requestId, agent: r.agent, project: r.project ?? null, at: it.startedAt ?? new Date().toISOString(),
        kind: it.type === "user_input_request" ? "question" : "approval",
        text: manager().redact(String(it.prompt ?? it.title ?? "")).slice(0, 4000), reason: manager().redact(String(it.reason ?? "")).slice(0, 1000),
        ...(it.questions ? { questions: it.questions } : {}),
      });
  writeJson(ASKS, all);
}
// settings.mjs checked these: { id, ok } for an approval, { id, answers } for a question.
function takeAnswers() {
  if (!existsSync(ANSWERS)) return;
  for (const f of readdirSync(ANSWERS).filter((x) => x.endsWith(".json"))) {
    const a = readJson(join(ANSWERS, f), null);
    rmSync(join(ANSWERS, f), { force: true });
    for (const r of running.values()) {
      if (!a || !r.turn?.waits?.has(a.id)) continue;
      r.turn.answer(a.id, a.answers ? { answers: a.answers } : { decision: a.ok ? (a.always ? "acceptForSession" : "accept") : "decline", ...(a.text ? { feedback: a.text } : {}) }).catch((e) => complain("an answer", e));
      r.turn.waits.delete(a.id);
      saveAsks();
    }
  }
}

// ---------- a run ----------

async function runAgent(run, retry = false) {
  const { agent, project, tasks = [], jobs = [], budgetKey } = run;
  const cfg = config();
  const m = team()[agent];
  const rk = runKeyOf(agent, project);
  const home = join(ROOT, agent);
  const cwd = project ? join(PROJECTS, project) : home;
  mkdirSync(join(home, "logs"), { recursive: true });
  mkdirSync(PROJECTS, { recursive: true });

  const roleFile = join(home, ".role.md");
  const role = rolePrompt(agent, team());
  writeFileSync(roleFile, role);
  const lightRun = !retry && tasks.length === 0 && jobs.length > 0 && jobs.every((j) => !BOSS.has(j.kind));
  const mgr = manager();
  const route = mgr.route(modelFor(agent, project, lightRun));
  if (!route.ok) return putBack(run, route.error); // it was fine a moment ago, when the run was planned
  const sk = (run.sk = sessionKeyOf(rk, route.provider));
  const before = loadState();
  const noSandbox = LOCAL && route.driver === "codex" && cfg.permissionMode !== "bypassPermissions" && engineNow.agents?.find((a) => a.id === "codex")?.sandbox === false;
  if (noSandbox) return putBack(run, "Codex can't keep itself to the project's folder on this computer. Set Permissions to Full access in Settings, under Runs, or pick another model.");
  const thread = retry ? null : (before.sessions[sk] ?? null);
  run.fresh = !!thread && !!before.fresh?.[sk];

  const liveDir = join(home, "live");
  mkdirSync(liveDir, { recursive: true });
  prune(liveDir, LIVE_KEEP_MS);
  prune(join(home, "logs"), LOG_KEEP_MS);
  const liveName = `${new Date().toISOString().replace(/[:.]/g, "-")}__${project || "general"}.jsonl`;
  const liveFile = join(liveDir, liveName);
  // Every run streams to this file for the web app, without secret values (see liveMask in manage.mjs).
  const mask = mgr.liveMask();
  const write = (lines) => lines.length && appendFileSync(liveFile, lines.join("\n") + "\n");
  write(mask.line(JSON.stringify({ type: "cf_start", agent, project: project ?? null, at: new Date().toISOString(), model: route.ref, tasks: tasks.map((t) => ({ id: t.id, title: t.title })) })));

  const since = Date.now();
  // Whether it told someone something by itself: a finished command that posts in a channel or a chat.
  const speaking = new Set();
  const heard = (l) => {
    if (!l.includes("tool_")) return;
    const c = JSON.parse(l).message?.content?.[0];
    if (c?.type === "tool_use" && /webchat\.mjs[\\"']* +(post|reply)|discord\.mjs[\\"']* +say/.test(c.input?.command ?? "")) speaking.add(c.id);
    else if (c?.type === "tool_result" && speaking.has(c.tool_use_id) && !c.is_error) entry.spoke = true;
  };
  const entry = { run, agent, project, since, live: `${agent}/live/${liveName}`, file: liveFile, turn: null, ending: null };
  running.set(rk, entry);
  saveRunning();
  let res;
  let timer;
  try {
    const instance = await instanceFor(agent, m, route, roleFile);
    for (const t of access.skipped) console.log(`${t.name} is left out, ${t.missing.join(", ")} is missing`);
    // Claude Code takes the role as part of its system prompt. The others read it at the start of a conversation.
    const first = route.driver !== "claudeAgent" && (!thread || run.fresh);
    const text = `${first ? `${role}\n\n---\n\n` : ""}${wakeMessage(run)}`;
    entry.turn = await engine.run(
      { thread, instance, model: route.model, cwd, title: `${m.name} · ${project ?? "general"}`, mode: modeFor(route, cfg), text, off: access.off(agent), fresh: run.fresh },
      { onLine: (l) => (heard(l), write(mask.line(l))), onAsk: saveAsks },
    );
    saveRunning();
    timer = setTimeout(() => entry.turn.stop("time"), cfg.limits.runTimeoutMinutes * 60 * 1000);
    if (entry.ending) entry.turn.stop(entry.ending);
    res = await entry.turn.done;
  } catch (e) {
    res = { ok: false, text: "", files: [], steps: 0, thread, failure: { class: "engine", message: e.message } };
  }
  clearTimeout(timer);
  // The board is not the agent's work, though it writes there with every task.
  const board = project && res.files.find((f) => f.path === BOARD_FILE);
  if (board) {
    res.files = res.files.filter((f) => f !== board);
    const c = { files: res.changed.files - 1, add: res.changed.add - (board.additions ?? 0), del: res.changed.del - (board.deletions ?? 0) };
    res.changed = c.files > 0 ? c : null;
  }
  running.delete(rk);
  saveRunning();
  saveAsks();
  write([...mask.end(), JSON.stringify({ type: "cf_end", code: res.ok ? 0 : 1, at: new Date().toISOString(), ...(res.files.length ? { files: res.files.slice(0, 200), changed: res.changed, turn: res.turn } : {}) })]);
  if (leaving) return; // the daemon is stopping, and has put the work back already
  if (!entry.spoke) answerFor(run, res, mgr);
  finishRun(run, retry, { res, route, m, sk, since, mgr, cfg });
}

// The owner wrote in a channel, and the agent answered the way one does: with its last message. It belongs there. (A
// direct message shows the whole run anyway.)
function answerFor(run, res, mgr) {
  const text = mgr.redact(res.text ?? "").trim().slice(0, 8000);
  if (!text || res.failure) return;
  const places = new Map((run.jobs ?? []).filter((j) => BOSS.has(j.kind) && j.hq && !j.hq.chat).map((j) => [JSON.stringify(j.hq), j.hq]));
  for (const at of places.values()) {
    if (at.commands) commandPost({ from: run.agent, text });
    else channelPost({ from: run.agent, project: at.project ?? null, text });
  }
}

function finishRun(run, retry, { res, route, m, sk, since, mgr, cfg }) {
  const { agent, project, tasks = [], budgetKey } = run;
  const rk = runKeyOf(agent, project);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  writeFileSync(join(ROOT, agent, "logs", `${stamp}.json`), JSON.stringify(mgr.redactDeep({ run: { ...run, tasks: tasks.map((t) => t.id) }, model: route.ref, res }), null, 2));
  // A lost conversation: once more with a new one.
  if (res.failure?.class === "no_thread" && !retry) return void runAgent(run, true);

  const s = loadState();
  if (res.thread && res.failure?.class !== "no_thread") s.sessions[sk] = res.thread;
  if (run.fresh && res.steps + res.text.length) delete s.fresh?.[sk];
  // A conversation whose context keeps growing makes every run expensive and worse. Past the limit, the next one starts
  // without it.
  if (res.tokens?.used > cfg.limits.contextRotateTokens) {
    (s.fresh ??= {})[sk] = new Date().toISOString();
    console.log(`${rk}: ${Math.round(res.tokens.used / 1000)}k tokens of context, the next run starts fresh`);
  }
  writeJson(STATE, s);

  // Trouble with the provider is not the agent's fault: put the work back, and hold that provider for a while.
  const trouble = !res.ok && !res.stopped ? providerFailure(route, res.failure) : null;
  if (trouble) {
    const known = holds.get(route.provider ?? "");
    if (!known || Date.now() > known.until) {
      if (trouble.limit) post(`⏳ ${trouble.error}`, "alerts");
      else console.log(`[${new Date().toISOString()}] ${rk}: ${trouble.error} (${res.failure?.message})`);
    }
    holds.set(route.provider ?? "", { until: Date.now() + trouble.minutes * 60_000, stamp: accessStamp(), error: trouble.error });
    return putBack(run, trouble.error);
  }
  if (res.ok) forgetNotices();
  if (res.stopped === "brake") {
    tasksBack(run);
    post(`⏸️ **${m.name}** stopped by the emergency brake · ${project || budgetKey}. Tasks went back to the queue.`);
    return;
  }

  // A task still "doing" after the run: remind once, then hand it to the lead.
  if (project) {
    for (const t of tasks) {
      const now = boardLib.loadProject(project)?.tasks.find((x) => x.id === t.id);
      if (now?.status !== "doing") continue;
      if (!now.nudged)
        boardLib.updateProject(project, (pp) => Object.assign(pp.tasks.find((x) => x.id === t.id), { status: "todo", nudged: true, note: "The last run ended without done/block. Continue, and close it with board done or block." }));
      else {
        boardLib.updateProject(project, (pp) => Object.assign(pp.tasks.find((x) => x.id === t.id), { status: "blocked", needs: cfg.lead, note: "Two runs ended without a status update" }));
        if (agent !== cfg.lead)
          enqueue({ target: cfg.lead, kind: "system", from: "Manager (system)", project, content: `Task #${t.id} "${t.title}" (${agent}) ended twice without done/block. Check the result, then \`board unblock\` with directions or \`board done\` if it is finished.` });
      }
      boardLib.refreshBoard(project);
    }
  }

  const mins = ((Date.now() - since) / 60000).toFixed(1);
  const what = project ? `${project}${tasks.length ? ` #${tasks.map((t) => t.id).join(",#")}` : ""}` : budgetKey;
  if (res.ok) discord() && post(`✅ **${m.name}** · ${what} · ${mins} min`); // Chatforce shows every run itself
  else post(`${discord() ? "⚠️ " : ""}**${m.name}** ${res.stopped ? "stopped" : "failed"} · ${what}${res.stopped === "time" ? " · it took too long" : ""}. Log: ~/agents/${agent}/logs/${stamp}.json`, "alerts");
}

// ---------- scheduler ----------

// Capacity is weighted by RAM: runs that build (members marked "heavy") need more room. A run younger than
// 3 minutes has not reached its peak yet, so its estimate stays reserved.
const runMb = (agent) => (team()[agent]?.heavy ? RUN_MB.heavy : RUN_MB.light);
const reservedMb = () => [...running.values()].filter((r) => Date.now() - r.since < 180000).reduce((s, r) => s + runMb(r.agent), 0);
function hasCapacity(agent, prio = false) {
  const l = config().limits;
  if (running.size >= l.maxParallel) return false;
  if (freeMb() - reservedMb() < l.minFreeMb + runMb(agent)) return false;
  return prio || running.size === 0 || load1() < l.maxLoad;
}

// A message for an agent that is at work goes into its turn. Automatic notices wait for the next run.
const mayJoin = (job, live) => job.kind !== "system" && !!live.turn && !live.joining;
async function joinTurn(live, job) {
  live.joining = true;
  const jobs = takeJobs(job.target, job.project, job.project ? undefined : job.task, (j) => j.kind !== "system");
  try {
    if (!jobs.length) return;
    const said = { at: Date.now(), from: statSync(live.file, { throwIfNoEntry: false })?.size ?? 0 };
    const text = `## New ${jobs.length > 1 ? "messages" : "message"} while you work\n${jobs.map(jobText).join("\n")}\n\nThe newest message overrides earlier instructions. If it says stop or changes direction, do that instead; if it adds something or asks a question, take care of it and go on with your work.`;
    if (!(await live.turn.say(text))) return requeue(jobs); // it had just ended: the next run gets them
    (live.run.jobs ??= []).push(...jobs);
    live.said = said;
    saveRunning();
  } catch (e) {
    requeue(jobs);
    complain("a message for a running agent", e);
  } finally {
    live.joining = false;
  }
}
const URGENT = /block|bug|error|fail|broken|down|urgent|deadline|reopen/i;
const mergeMsOf = (job) => (job.soon || BOSS.has(job.kind) || URGENT.test(String(job.content ?? "").slice(0, 400)) ? MERGE_MS : config().limits.routineMergeSeconds * 1000);

// A message from the queue. Every agent can write there, so one that nobody could do anything with is dropped.
function readJob(f) {
  const j = readJson(join(QUEUE, f), null);
  if (j && typeof j === "object" && typeof j.target === "string" && j.target) return j.project === undefined || boardLib.loadProject(j.project) ? j : { ...j, project: undefined };
  const s = statSync(join(QUEUE, f), { throwIfNoEntry: false });
  if (s && Date.now() - s.mtimeMs > 10_000) {
    console.log(`dropped ${f}: it isn't a message`);
    rmSync(join(QUEUE, f), { recursive: true, force: true });
  }
  return null;
}
function takeJobs(target, project, task, want = () => true) {
  const out = [];
  for (const f of readdirSync(QUEUE).filter((x) => x.endsWith(".json")).sort()) {
    const path = join(QUEUE, f);
    const j = readJob(f);
    if (!j || j.target !== target || (j.project || "") !== (project || "")) continue;
    if (!project && task !== undefined && j.task !== task) continue;
    if (!want(j)) continue;
    out.push(j);
    try {
      unlinkSync(path);
    } catch {}
  }
  return out;
}

// Of all ready tasks, the owner whose task unblocks the most downstream work goes first.
function downstream(p, id) {
  const seen = new Set();
  const stack = [id];
  while (stack.length) {
    const x = stack.pop();
    for (const t of p.tasks) if (t.deps.includes(x) && !seen.has(t.id)) seen.add(t.id) && stack.push(t.id);
  }
  return seen.size;
}

// Someone who left the team: a message for them goes to the lead instead of vanishing, and the lead hears once about
// board tasks that still carry their name.
function forward(path, job, members) {
  try {
    unlinkSync(path);
  } catch {}
  const lead = config().lead;
  if (!members[lead]?.agent || lead === job.target) return console.log(`dropped a message for ${job.target}: not on the team`);
  const name = members[job.target]?.name ?? job.target;
  // A direct message is in the other one's chat, where the lead can't write.
  const dm = job.hq?.chat ? ` Answer in #commands instead of the direct message: bun ${WEBCHAT} post commands "<your message>".` : "";
  writeJson(path, { ...job, target: lead, ...(dm ? { hq: { commands: true } } : {}), content: `(This was for ${name}, who is no longer on the team. Handle it, or give it to someone who is.${dm})\n${job.content}` });
}
function tellLeftovers(p, members, cfg) {
  const left = p.tasks.filter((t) => t.status !== "done" && t.status !== "doing" && !members[t.owner]?.agent);
  const ids = left.map((t) => t.id).join(",");
  if (ids === (p.leftovers ?? "") || !members[cfg.lead]?.agent) return;
  boardLib.updateProject(p.slug, (pp) => (pp.leftovers = ids));
  if (!ids) return;
  enqueue({
    target: cfg.lead, kind: "system", from: "Manager (system)", project: p.slug,
    content: `These tasks belong to people who are no longer on the team, so nobody starts them: ${left.map((t) => `#${t.id} "${t.title}" (${t.owner})`).join(", ")}. Give each to someone else: \`bun ${BOARD} assign ${p.slug} <id> <key>\`.`,
  });
}

// The same problem comes back at every tick, so it goes in the log once an hour.
const complained = new Map();
function complain(what, e) {
  const key = `${what} ${e.message}`;
  if (Date.now() - (complained.get(key) ?? 0) < 3600_000) return;
  complained.set(key, Date.now());
  console.error(`[${new Date().toISOString()}] ${what}: ${e.stack}`);
}

function tick() {
  reapOrphans();
  takeAnswers();
  if (existsSync(STOP)) {
    if (readFileSync(STOP, "utf8").startsWith("now")) for (const r of running.values()) stopRun(r, "brake");
    return;
  }
  // Until the engine is up, work waits in the queue and on the boards.
  if (engineNow.state !== "ready") {
    if (engineNow.state === "failed") for (const f of readdirSync(QUEUE).filter((x) => x.endsWith(".json"))) tellBlocked(engineNow.error, [readJob(f)].filter((j) => j && BOSS.has(j.kind)), undefined);
    return;
  }
  const cfg = config();
  const members = team();

  // 0. The owner's messages go before board tasks.
  serveQueue(members, (j) => j.kind === "owner");

  // 1. Boards: ready tasks go to their owners, in parallel.
  for (const p of boardLib.listProjects()) {
    if (p.status !== "active") continue;
    try {
      serveBoard(p, members, cfg);
    } catch (e) {
      complain(`the board of ${p.slug}`, e); // the others go on
    }
  }

  // 2. The rest of the queue.
  serveQueue(members, () => true);
}

function serveBoard(p, members, cfg) {
  tellLeftovers(p, members, cfg);
  const ready = p.tasks.filter((t) => t.status === "todo" && boardLib.depsDone(p, t) && members[t.owner]?.agent);
  const weight = new Map();
  for (const t of ready) weight.set(t.owner, Math.max(weight.get(t.owner) ?? 0, downstream(p, t.id)));
  const owners = [...weight.keys()].sort((a, b) => weight.get(b) - weight.get(a));
  for (const owner of owners) {
    if (running.has(runKeyOf(owner, p.slug))) continue;
    if (!hasCapacity(owner)) continue;
    const blocked = blockedBy(owner, p.slug, false);
    if (blocked) {
      tellBlocked(blocked, [], p.slug);
      continue;
    }
    const budgetKey = budgetKeyOf(p.slug);
    if (!spendWake(budgetKey, p.name)) break;
    // Only tasks that are still "todo" when written (one may have been closed since the snapshot).
    const want = new Set(ready.filter((t) => t.owner === owner).map((t) => t.id));
    const mine = [];
    boardLib.updateProject(p.slug, (pp) => {
      for (const t of pp.tasks) if (want.has(t.id) && t.status === "todo") (t.status = "doing"), mine.push(t);
    });
    if (!mine.length) continue;
    boardLib.refreshBoard(p.slug);
    runAgent({ agent: owner, project: p.slug, tasks: mine, jobs: takeJobs(owner, p.slug), budgetKey });
  }
  if (p.tasks.length && p.tasks.every((t) => t.status === "done") && !p.wrapNotified) {
    boardLib.updateProject(p.slug, (pp) => (pp.wrapNotified = true));
    enqueue({
      target: cfg.lead,
      kind: "system",
      soon: true, // someone is waiting for this result
      from: "Manager (system)",
      project: p.slug,
      content: `All tasks of ${p.name} are done. Check the result (board show), add tasks if something is missing, or close it: summarize for the ${cfg.owner.title}, then \`board close ${p.slug} "<summary>"\`.`,
    });
  }
}

function serveQueue(members, want) {
  for (const f of readdirSync(QUEUE).filter((x) => x.endsWith(".json")).sort()) {
    const job = readJob(f);
    if (!job || !want(job)) continue;
    if (Date.now() - Date.parse(job.at ?? 0) < mergeMsOf(job)) continue;
    if (!members[job.target]?.agent) {
      forward(join(QUEUE, f), job, members);
      continue;
    }
    const live = running.get(runKeyOf(job.target, job.project));
    if (live) {
      if (mayJoin(job, live)) joinTurn(live, job);
      continue;
    }
    if (!hasCapacity(job.target, BOSS.has(job.kind))) {
      // Nothing runs and still there is no room: on a small machine that can last, so don't leave the owner guessing.
      if (BOSS.has(job.kind) && !running.size && Date.now() - Date.parse(job.at) > 120_000) tellBlocked("There isn't enough free memory on the server to start a run.", [job], job.project);
      continue;
    }
    const blocked = blockedBy(job.target, job.project, !BOSS.has(job.kind));
    if (blocked) {
      tellBlocked(blocked, [job], job.project);
      continue;
    }
    const budgetKey = budgetKeyOf(job.project, job.task) ?? `U:${job.target}`;
    // The budget is checked before the message is taken, so a message never disappears silently.
    // The owner and the Manager are never held back (their wakes still count).
    if (!spendWake(budgetKey, job.project ? boardLib.loadProject(job.project)?.name : undefined, BOSS.has(job.kind))) continue;
    const jobs = takeJobs(job.target, job.project, job.task);
    if (!jobs.length) continue;
    runAgent({ agent: job.target, project: job.project, jobs, budgetKey });
  }
}

function stopRun(r, why) {
  if (r.ending) return;
  r.ending = why;
  r.turn?.stop(why);
}

// The daemon is told to stop (a restart, an upgrade, the app or the container going down): its runs end with it, so put
// their work back first. The conversation is kept, and the next run picks up where it was.
let leaving = false;
async function shutdown() {
  if (leaving) return;
  leaving = true;
  const st = loadState();
  for (const r of running.values()) if (r.turn?.thread) st.sessions[r.run.sk] = r.turn.thread;
  writeJson(STATE, st);
  for (const r of running.values()) {
    tasksBack(r.run);
    requeue(r.run.jobs);
  }
  running.clear();
  saveRunning();
  writeJson(ASKS, []);
  sayEngine({ state: "starting" });
  await engine.close();
  process.exit(0);
}

async function daemon() {
  boardLib = await import("./board.mjs");
  mkdirSync(QUEUE, { recursive: true });
  for (const sig of ["SIGTERM", "SIGHUP", "SIGINT"]) process.on(sig, shutdown);
  // Started by local.mjs, this ends with it: the end of the input is the sign, also after a crash and on Windows.
  if (LOCAL) process.stdin.on("end", shutdown).on("error", shutdown).resume();
  // Messages of runs that were at work when an earlier daemon was killed.
  requeue(readJson(INFLIGHT, []));
  engineNow = { ...engineState(), state: "starting" };
  // Tasks left "doing" by a previous daemon go back to the queue.
  for (const p of boardLib.listProjects())
    if (p.tasks.some((t) => t.status === "doing")) boardLib.updateProject(p.slug, (pp) => pp.tasks.forEach((t) => t.status === "doing" && (t.status = "todo")));
  saveRunning();
  writeJson(ASKS, []);
  desk.open();
  startEngine();
  console.log(`[${new Date().toISOString()}] agent daemon running (max ${config().limits.maxParallel} in parallel)`);
  for (;;) {
    try {
      tick();
    } catch (e) {
      complain("the daemon", e);
    }
    try {
      writeFileSync(HEARTBEAT, JSON.stringify({ pid: process.pid, at: Date.now() }));
    } catch {}
    await sleep(1500);
  }
}

// ---------- CLI ----------

function status() {
  const st = loadState();
  const l = config().limits;
  const run = readJson(RUNNING, {});
  const q = existsSync(QUEUE) ? readdirSync(QUEUE).filter((f) => f.endsWith(".json")) : [];
  const hb = readJson(HEARTBEAT, null);
  const daemonUp = !!hb && alive(hb.pid);
  console.log(existsSync(STOP) ? "🛑 EMERGENCY BRAKE ON (bun tools/agent.mjs resume)" : daemonUp ? "🟢 agents running" : "🔴 DAEMON DOWN: no `agent.mjs daemon` process (bin/services.sh up)");
  console.log(`Free RAM: ${Math.round(freeMb())} MB · load ${load1()} (holds new runs above ${l.maxLoad}) · max parallel ${l.maxParallel}`);
  console.log(`Running (${Object.keys(run).length}): ${Object.entries(run).map(([k, r]) => `${k} ${Math.round((Date.now() - r.since) / 60000)}m`).join(", ") || "-"}`);
  const eng = engineState();
  console.log(`Engine: ${eng.state ?? "-"}${eng.error ? ` (${eng.error})` : ""} · ${(eng.agents ?? []).filter((a) => a.state !== "missing").map((a) => `${a.name} ${a.state}`).join(", ") || "no agents"}`);
  if (hb) console.log(`Daemon heartbeat: ${Math.round((Date.now() - hb.at) / 1000)}s ago (pid ${hb.pid})${Date.now() - hb.at > 120000 ? " ⚠️ STUCK" : ""}`);
  const oldest = Math.min(Date.now(), ...q.map((f) => Date.parse(readJson(join(QUEUE, f), {}).at ?? "") || Date.now()));
  console.log(`Queue: ${q.map((f) => f.split("-")[1]).join(", ") || "-"}${q.length ? ` · oldest ${Math.round((Date.now() - oldest) / 60000)} min` : ""}`);
  for (const [id, t] of Object.entries(st.tasks).slice(-6)) console.log(`${id}: ${t.title} · ${t.wakes}/${limitOf(id)} wakes${t.limitHit ? " · 🛑 used up" : ""}`);
}

if (import.meta.main) {
  const { pos, flags } = parseArgs(process.argv.slice(2));
  const [cmd, ...rest] = pos;
  if (cmd === "daemon") await daemon();
  else if (cmd === "start") {
    const [key, ...text] = rest;
    const members = team();
    if (!members[key]?.agent || !text.length) die('Usage: start <key> "<instruction>" [--project <slug>] [--reply <channelId>/<msgId>] [--system]');
    const content = text.join(" ");
    const [channel, messageId] = typeof flags.reply === "string" ? flags.reply.split("/") : [];
    const project = typeof flags.project === "string" ? flags.project : undefined;
    if (project && !existsSync(join(PROJECTS, project, "project.json"))) die(`Project ${project} does not exist.`);
    const task = project ? undefined : newTask(content);
    // --system marks automatic notices so they are never mistaken for the owner's orders.
    const kind = flags.system ? "system" : "owner";
    const from = kind === "system" ? "Manager (system)" : `${config().owner.title} (owner, via the Manager)`;
    enqueue({ target: key, kind, from, channel, messageId, content, task, project });
    console.log(`OK: ${project ? `project ${project}` : `task ${task}`} → ${members[key].name}`);
  } else if (cmd === "status") status();
  else if (cmd === "stop") {
    mkdirSync(ROOT, { recursive: true });
    writeFileSync(STOP, `now ${new Date().toISOString()}`); // the daemon ends its runs when it sees this
    if (flags.clear && existsSync(QUEUE)) for (const f of readdirSync(QUEUE)) unlinkSync(join(QUEUE, f));
    console.log("🛑 Emergency brake on.");
  } else if (cmd === "restart") {
    const hb = readJson(HEARTBEAT, null);
    const up = !!hb && alive(hb.pid);
    if (up) process.kill(hb.pid, "SIGTERM");
    console.log(up ? "🔁 daemon stopped; it starts again in a few seconds" : "⚠️ no daemon process found");
  } else if (cmd === "resume") {
    if (existsSync(STOP)) unlinkSync(STOP);
    console.log("🟢 Agents are running again.");
  } else if (cmd === "reset") {
    const st = loadState();
    for (const o of [st.sessions, st.fresh ?? {}]) for (const k of Object.keys(o)) if (k.split("|")[0] === rest[0] || k.startsWith(`${rest[0]}@`)) delete o[k];
    writeJson(STATE, st);
    console.log(`OK: sessions of ${rest[0]} reset`);
  } else if (cmd === "reset-budget") {
    const st = loadState();
    if (st.tasks[rest[0]]) Object.assign(st.tasks[rest[0]], { wakes: 0, limitHit: false });
    writeJson(STATE, st);
    console.log(`OK: budget ${rest[0]} refilled`);
  } else if (cmd === "log") {
    const dir = join(ROOT, rest[0] ?? "", "logs");
    if (!rest[0] || !existsSync(dir)) die("Usage: log <key> [n]");
    for (const f of readdirSync(dir).sort().slice(-(Number(rest[1]) || 3))) {
      const l = readJson(join(dir, f), {});
      const r = l.run ?? {};
      console.log(`== ${f} · ${r.project ?? r.budgetKey ?? ""} · ${l.model ?? ""} · ${l.res?.ok ? "ok" : (l.res?.stopped ?? l.res?.failure?.message ?? "failed")}\n${(l.res?.text ?? "").slice(0, 1500)}\n`);
    }
  } else console.log(usage(import.meta.url));
}

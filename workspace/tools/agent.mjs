#!/usr/bin/env bun
// agent.mjs — every team member is an independent Claude Code agent; this file wakes them up.
//
// Each member of team.json with "agent": true runs as its own `claude -p` process with its own role prompt
// (tools/agent-prompt.md), memory and sessions. Sessions are kept per project (`<key>@<slug>`) and per model provider
// (`<key>@<slug>|<provider>`, nothing after it for Claude), so one agent
// can work on several projects without mixing context.
//
// The daemon wakes agents from two sources:
//   1. Project boards (tools/board.mjs): a "todo" task whose dependencies are all "done" goes to its owner.
//      Ready tasks run in parallel. When every task of a project is done, the lead is woken once to wrap up.
//   2. The message queue (~/agents/_queue): fed by `start`, `discord.mjs say --to`, `board block` and the web chat.
// Agents never start other agents directly.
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
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { HOME, TOOLS, WORKSPACE, AGENTS as ROOT, PROJECTS, SECRETS, GITHUB, CLAUDE, PATHS, readJson, writeJson, config, team, parseArgs, die, usage, manager, discord, sayOnce, forgetNotices } from "./lib.mjs";
import { NO_PROVIDER } from "./manage.mjs";

const QUEUE = join(ROOT, "_queue");
const STATE = join(ROOT, "_state.json");
const RUNNING = join(ROOT, "_running.json");
const STOP = join(ROOT, "STOP");
const HEARTBEAT = join(ROOT, "daemon.heartbeat");
const EDGES = join(ROOT, "_edges.jsonl"); // who messaged whom, read by the web app
const DISCORD = join(TOOLS, "discord.mjs");
const BOARD = join(TOOLS, "board.mjs");
const WEBCHAT = join(TOOLS, "webchat.mjs");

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
    if (job.edge === false) return; // from the web app: the DM or channel already shows them
    const from = job.fromKey ?? (job.kind === "owner" ? "owner" : job.kind === "manager" || job.kind === "system" ? "manager" : null);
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
  spawn("bun", [DISCORD, "say", "manager", text, "--channel", config().channels[which] ?? which], { env, stdio: "ignore" });
}

// /proc/meminfo shows the host, not the container's cgroup cap, so take whichever is tighter.
function freeMb() {
  const m = readFileSync("/proc/meminfo", "utf8").match(/MemAvailable:\s+(\d+)/);
  const host = m ? Number(m[1]) / 1024 : Infinity;
  try {
    const max = readFileSync("/sys/fs/cgroup/memory.max", "utf8").trim();
    if (max === "max") return host;
    const cur = Number(readFileSync("/sys/fs/cgroup/memory.current", "utf8"));
    const inactive = Number(readFileSync("/sys/fs/cgroup/memory.stat", "utf8").match(/^inactive_file (\d+)/m)?.[1] ?? 0);
    return Math.min(host, (Number(max) - cur + inactive) / 1048576);
  } catch {
    return host;
  }
}
const load1 = () => Number(readFileSync("/proc/loadavg", "utf8").split(" ")[0]);

function procTable() {
  const uptime = Number(readFileSync("/proc/uptime", "utf8").split(" ")[0]);
  const procs = new Map();
  for (const pid of readdirSync("/proc").filter((d) => /^\d+$/.test(d))) {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      const f = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      const cmd = readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " ");
      procs.set(Number(pid), { ppid: Number(f[1]), age: uptime - Number(f[19]) / 100, cmd });
    } catch {}
  }
  return procs;
}

// Stop a process with all its children (builds, renders), so nothing keeps running as an orphan.
function killTree(pid, procs = procTable()) {
  const tree = [pid];
  for (let i = 0; i < tree.length; i++) for (const [c, q] of procs) if (q.ppid === tree[i]) tree.push(c);
  for (const t of tree.reverse()) {
    try {
      process.kill(t, "SIGTERM");
    } catch {}
  }
}

// Test servers an agent started in the background outlive its run and get reparented to PID 1.
const DEV_SERVER = /\bnext (start|dev)\b|next-server|\bvite\b|\bexpo start\b|chrom(e|ium)|headless_shell/;
let lastReap = 0;
function reapOrphans() {
  if (Date.now() - lastReap < 5 * 60 * 1000) return;
  lastReap = Date.now();
  const procs = procTable();
  const killed = [];
  for (const [pid, p] of procs) {
    if (!DEV_SERVER.test(p.cmd)) continue;
    const orphan = p.ppid === 1 && p.age >= ORPHAN_MAX_AGE_S;
    if (!orphan && p.age < STALE_DEV_MAX_AGE_S) continue;
    killTree(pid, procs);
    killed.push(`${p.cmd.slice(0, 60)} (${Math.round(p.age / 60)}m)`);
  }
  if (killed.length) post(`🧹 Stopped leftover test servers: ${killed.join(" · ")}`);
}

// ---------- prompts ----------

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
    workspace: WORKSPACE,
    projects: PROJECTS,
    agents: ROOT,
    commands: cfg.channels.commands,
    reports: cfg.channels.reports,
    place: discord() ? "in Discord and in the owner's web app" : "in the owner's web app",
    // The browser can be left out of the image (see the Dockerfile).
    browser: process.env.PLAYWRIGHT_MCP_EXECUTABLE_PATH
      ? `- **Look at what you build.** Chromium is installed: \`chromium --headless --no-sandbox --disable-gpu --hide-scrollbars --window-size=1440,900 --screenshot=/tmp/<name>.png <url>\`, then open the picture with Read (390,844 for a phone). To click and type, use the Playwright tools if you have them.\n`
      : "",
    extra: m.instructions ? `## Your own instructions\n\n${m.instructions}` : "",
  };
  return readFileSync(join(TOOLS, "agent-prompt.md"), "utf8").replace(/\{\{(\w+)\}\}/g, (all, k) => vars[k] ?? all);
}

function wakeMessage({ agent, project, tasks, jobs, budgetKey, cut, sk }) {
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
  if (!st.sessions[sk] && (st.rotated?.[sk] || elsewhere))
    parts.push("(New session: you have worked on this before, but that conversation isn't here. Get context from `board show`, task notes, `git log`, the project docs and your NOTES.md before you continue.)");

  if (tasks?.length) {
    parts.push("\n## Your tasks");
    for (const t of tasks) {
      parts.push(`### #${t.id} ${t.title}\n${t.desc || "(no description, see the project docs)"}${t.note ? `\nLatest note: ${t.note}` : ""}`);
      const deps = t.deps.map((d) => p.tasks.find((x) => x.id === d)).filter(Boolean);
      if (deps.length) {
        parts.push("Results of the tasks you waited for:");
        for (const d of deps) parts.push(`- #${d.id} ${d.title} (${members[d.owner]?.name ?? d.owner}): ${d.note}${d.files?.length ? ` · files: ${d.files.join(", ")}` : ""}`);
      }
    }
    parts.push(
      `\nDone → \`bun ${BOARD} done ${project} <id> "<short result>" --summary "<1-2 plain sentences>" --files <path,...>\` (announced automatically, the next task starts).\n` +
        `Truly stuck → \`bun ${BOARD} block ${project} <id> "<what you need>" --to <key>\`.`,
    );
  }
  if (cut)
    parts.push(
      `\n## ⚠️ YOUR LAST RUN WAS INTERRUPTED\nIt was stopped (including any build or render it had started) because a new message arrived from ${cut}. ` +
        "The newest message below overrides earlier instructions: if it says stop, pause, cancel or change direction, do NOT continue the old work. " +
        "If it is an addition or a question, answer it, then continue the old work from where it stopped (check what already exists, don't start over).",
    );
  if (jobs?.length) {
    parts.push("\n## Messages for you");
    for (const j of jobs) {
      const where = j.channel ? ` in channel ${j.channel}` : "";
      const reply = j.channel && j.messageId ? ` (reply with --reply ${j.channel}/${j.messageId})` : "";
      parts.push(`--- from ${j.from}${where}${reply}:\n${j.content}`);
    }
  }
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
  [SECRETS, join(WORKSPACE, "providers.json"), join(HOME, ".claude", ".credentials.json")]
    .map((f) => {
      try {
        return statSync(f).mtimeMs;
      } catch {
        return 0;
      }
    })
    .join("|");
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
  if (!jobs.length) places.push({ project });
  for (const p of places) sayOnce(p, error);
}
// A run that ended because of its provider, not its work: { error, minutes } or null.
function providerFailure(route, res, text) {
  const status = Number(res?.api_error_status) || 0;
  if (/hit your (session|usage|weekly) limit|usage limit reached|session limit reached/i.test(text)) return { minutes: 15, limit: true, error: `${route.name} has reached its usage limit. Work continues when it resets.` };
  const ended = "Claude's sign-in has ended. Run `docker compose exec chatforce claude auth login` on the server.";
  if (!route.provider) manager().forgetLogin(); // ask again who is signed in, instead of trusting the last answer
  if (!route.provider && /session expired|could not be refreshed|login expired|time limit|token (has )?(been )?(revoked|expired)/i.test(text)) return { minutes: 15, error: ended };
  if (res?.api_error === "no_credential" || /not logged in/i.test(text)) return { minutes: 10, error: manager().claudeLogin() ? `${route.name} needs a new sign-in.` : NO_PROVIDER };
  if (status === 402 || /credit balance is too low|out of credit|insufficient (credit|balance|quota)/i.test(text)) return { minutes: 15, error: `The ${route.name} account is out of credit.` };
  if (status === 401 || (status === 403 && /key|token|auth|permission/i.test(text)) || /invalid api key|invalid authentication credentials|failed to authenticate|please run \/login/i.test(text))
    return { minutes: 15, error: route.provider || manager().claudeLogin() === "key" ? `${route.name} refused the key. Check it in Settings.` : ended };
  if (status === 404) return { minutes: 15, error: `${route.name} has no model called ${route.model}. Pick another one in Settings.` };
  if (status === 429 || status >= 500 || /connection error|unable to connect|overloaded/i.test(text)) return { minutes: 5, error: `${route.name} isn't answering right now. Work goes on when it does.` };
  return null;
}

// ---------- runs ----------

const running = new Map(); // runKey -> { child, agent, project, since, live, interrupted, sid }
const cutKeys = new Map(); // runKey just interrupted -> who interrupted it (told on the next run)
const lastCut = new Map();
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
  for (const [k, r] of running) out[k] = { pid: r.child.pid, since: r.since, live: r.live };
  writeJson(RUNNING, out);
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

function runAgent(run, retry = false) {
  const { agent, project, tasks = [], jobs = [], budgetKey } = run;
  const cfg = config();
  const members = team();
  const m = members[agent];
  const rk = runKeyOf(agent, project);
  const home = join(ROOT, agent);
  const cwd = project ? join(PROJECTS, project) : home;
  mkdirSync(join(home, "logs"), { recursive: true });
  mkdirSync(PROJECTS, { recursive: true });

  // The prompt goes through a file and stdin, never argv: an agent's `pkill -f <pattern>` could otherwise
  // match another agent whose prompt contains that pattern.
  const roleFile = join(home, ".role.md");
  writeFileSync(roleFile, rolePrompt(agent, members));
  const lightRun = !retry && tasks.length === 0 && jobs.length > 0 && jobs.every((j) => !BOSS.has(j.kind));
  const mgr = manager();
  const route = mgr.route(modelFor(agent, project, lightRun));
  if (!route.ok) return putBack(run, route.error); // it was fine a moment ago, when the run was planned
  const sk = (run.sk = sessionKeyOf(rk, route.provider));
  const sid = loadState().sessions[sk];
  // MCP servers by reference: their keys are in the environment, never in argv (visible in `ps`).
  const tools = mgr.toolsFor(agent);
  for (const t of tools.skipped) console.log(`${agent}: ${t.name} is left out, ${t.missing.join(", ")} is missing`);
  // Auto mode has a Claude model review each action. Other models can't do that job, and without it every action would be
  // refused, so their runs work without the review; the container is the sandbox either way (see SECURITY.md).
  const mode = cfg.permissionMode === "auto" && !route.auto ? "bypassPermissions" : cfg.permissionMode;
  const args = [
    "-p",
    "--output-format", "stream-json", "--verbose", "--include-partial-messages",
    "--model", route.model,
    "--permission-mode", mode,
    "--strict-mcp-config", "--mcp-config", JSON.stringify({ mcpServers: tools.servers }),
    "--append-system-prompt-file", roleFile,
    "--add-dir", PROJECTS, home,
    "--allowedTools",
    `Bash(bun ${DISCORD} say:*)`, `Bash(bun ${DISCORD} read:*)`, `Bash(bun ${BOARD}:*)`, `Bash(bun ${WEBCHAT} reply:*)`,
    ...(sid && !retry ? ["--resume", sid] : ["--session-id", randomUUID()]),
  ];
  const secrets = mgr.secretsFor(agent);
  const env = mgr.envFor(route, {
    ...process.env,
    ...secrets,
    ...tools.env,
    ...(existsSync(GITHUB) && secrets.GITHUB_PERSONAL_ACCESS_TOKEN ? { GH_TOKEN: secrets.GITHUB_PERSONAL_ACCESS_TOKEN } : {}), // gh and git
    CF_AGENT: agent,
    CF_TASK: budgetKey ?? "",
    CF_PROJECT: project ?? "",
    GIT_AUTHOR_NAME: m.name,
    GIT_AUTHOR_EMAIL: `${agent}@chatforce.local`,
    GIT_COMMITTER_NAME: m.name,
    GIT_COMMITTER_EMAIL: `${agent}@chatforce.local`,
    PATH: `${process.env.PATH}:${PATHS}`,
  });

  const liveDir = join(home, "live");
  mkdirSync(liveDir, { recursive: true });
  prune(liveDir, LIVE_KEEP_MS);
  prune(join(home, "logs"), LOG_KEEP_MS);
  const liveName = `${new Date().toISOString().replace(/[:.]/g, "-")}__${project || "general"}.jsonl`;
  const liveFile = join(liveDir, liveName);
  // Every run streams to this file for the web app, without secret values (see liveMask in manage.mjs).
  const mask = mgr.liveMask();
  const write = (lines) => lines.length && appendFileSync(liveFile, lines.join("\n") + "\n");
  write(mask.line(JSON.stringify({ type: "cf_start", agent, project: project ?? null, at: new Date().toISOString(), tasks: tasks.map((t) => ({ id: t.id, title: t.title })) })));

  if (cutKeys.has(rk)) (run.cut ??= cutKeys.get(rk)), cutKeys.delete(rk);
  // Build the wake message before spawning: `claude -p` gives up when stdin stays empty for a few seconds.
  const wake = wakeMessage(run);
  // nice: agents and their builds yield to the Manager and other services.
  const child = spawn("nice", ["-n", "10", CLAUDE, ...args], { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
  child.stdin.on("error", () => {});
  child.stdin.end(wake);
  const since = Date.now();
  const entry = { child, run, agent, project, since, live: `${agent}/live/${liveName}`, interrupted: false, sid: null };
  running.set(rk, entry);
  saveRunning();
  child.on("error", (e) => {
    running.delete(rk);
    saveRunning();
    post(`⚠️ **${m.name}** could not start (${rk}): ${e.message}`, "alerts");
  });

  let buf = "";
  let out = ""; // non-JSON lines (CLI errors)
  let resultLine = null;
  let err = "";
  const onLine = (line) => {
    if (!line.trim()) return;
    write(mask.line(line));
    if (line.includes('"type":"result"')) {
      try {
        if (JSON.parse(line).type === "result") resultLine = line;
      } catch {}
    } else if (!entry.sid && line.includes('"subtype":"init"')) {
      try {
        entry.sid = JSON.parse(line).session_id ?? null;
      } catch {}
    } else if (!line.startsWith("{")) out += line + "\n";
  };
  child.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      onLine(buf.slice(0, i));
      buf = buf.slice(i + 1);
    }
  });
  child.stderr.on("data", (d) => (err += d));
  const timer = setTimeout(() => killTree(child.pid), cfg.limits.runTimeoutMinutes * 60 * 1000);

  child.on("close", (code) => {
    clearTimeout(timer);
    running.delete(rk);
    saveRunning();
    if (buf) onLine(buf);
    write([...mask.end(), JSON.stringify({ type: "cf_end", code, at: new Date().toISOString() })]);
    let res = null;
    try {
      res = JSON.parse(resultLine);
    } catch {}
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    writeFileSync(join(home, "logs", `${stamp}.json`), JSON.stringify(mgr.redactDeep({ run: { ...run, tasks: tasks.map((t) => t.id) }, code, res, stderr: err.slice(-4000) }), null, 2));

    const cut = entry.interrupted;
    const braked = existsSync(STOP) || !!cut;
    // A lost or broken session: try once more with a fresh one.
    if ((!res || (res.is_error && !res.num_turns)) && sid && !retry && !braked && /no conversation found|session.{0,40}(not found|invalid|expired)/i.test(err + out)) return runAgent(run, true);
    // The prompt on stdin was not read: try once more, same session.
    if (!res && !run.stdinRetried && !braked && /Input must be provided|no stdin data received/i.test(err)) {
      run.stdinRetried = true;
      return setTimeout(() => runAgent(run, retry), 5000);
    }

    const s = loadState();
    if (res?.session_id) s.sessions[sk] = res.session_id;
    else if (cut && entry.sid) s.sessions[sk] = entry.sid; // an interrupted run keeps its session
    // A session whose context keeps growing makes every run expensive and worse. Past the limit, start fresh.
    const u = res?.usage;
    if (u && res.num_turns) {
      const avg = ((u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.input_tokens ?? 0)) / res.num_turns;
      if (avg > cfg.limits.contextRotateTokens) {
        delete s.sessions[sk];
        (s.rotated ??= {})[sk] = new Date().toISOString();
        post(`♻️ Session ${rk} reset (average context ${Math.round(avg / 1000)}k tokens per turn). The next run starts fresh.`);
      }
    }
    writeJson(STATE, s);

    // Trouble with the provider is not the agent's fault: put the work back, and hold that provider for a while.
    const failed = !(res && !res.is_error);
    const trouble = failed && !braked ? providerFailure(route, res, `${res?.result ?? ""} ${err.slice(-2000)} ${out.slice(-2000)}`) : null;
    if (trouble) {
      const known = holds.get(route.provider ?? "");
      if (!known || Date.now() > known.until) {
        if (trouble.limit) post(`⏳ ${trouble.error}`, "alerts");
        else console.log(`[${new Date().toISOString()}] ${rk}: ${trouble.error}`);
      }
      holds.set(route.provider ?? "", { until: Date.now() + trouble.minutes * 60_000, stamp: accessStamp(), error: trouble.error });
      return putBack(run, trouble.error);
    }
    if (!failed) forgetNotices();
    if (braked && failed) {
      tasksBack(run);
      if (cut) post(`✂️ **${m.name}** was interrupted by a new message from ${cut} · ${project || budgetKey}. Picking it up right away, same session.`);
      else post(`⏸️ **${m.name}** stopped by the emergency brake · ${project || budgetKey}. Tasks went back to the queue.`);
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
          boardLib.updateProject(project, (pp) => Object.assign(pp.tasks.find((x) => x.id === t.id), { status: "blocked", note: "Two runs ended without a status update" }));
          if (agent !== cfg.lead)
            enqueue({ target: cfg.lead, kind: "system", from: "Manager (system)", project, content: `Task #${t.id} "${t.title}" (${agent}) ended twice without done/block. Check the result, then \`board unblock\` with directions or \`board done\` if it is finished.` });
        }
        boardLib.refreshBoard(project);
      }
    }

    const mins = ((Date.now() - since) / 60000).toFixed(1);
    const what = project ? `${project}${tasks.length ? ` #${tasks.map((t) => t.id).join(",#")}` : ""}` : budgetKey;
    if (res && !res.is_error) post(`✅ **${m.name}** · ${what} · ${mins} min${route.provider ? "" : ` · $${(res.total_cost_usd ?? 0).toFixed(2)}`}`); // the price is only right for Claude's own
    else post(`⚠️ **${m.name}** failed · ${what} · ${code === null ? "timed out or stopped" : `exit ${code}`}. Log: ~/agents/${agent}/logs/${stamp}.json`, "alerts");
  });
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

function mayInterrupt(job, rk, live) {
  if (BOSS.has(job.kind)) return true;
  if (job.kind !== "agent") return false;
  return Date.now() - live.since >= 3 * 60000 && Date.now() - (lastCut.get(rk) ?? 0) >= 10 * 60000;
}
const URGENT = /block|bug|error|fail|broken|down|urgent|deadline|reopen/i;
const mergeMsOf = (job) => (BOSS.has(job.kind) || URGENT.test(String(job.content ?? "").slice(0, 400)) ? MERGE_MS : config().limits.routineMergeSeconds * 1000);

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
function takeJobs(target, project, task) {
  const out = [];
  for (const f of readdirSync(QUEUE).filter((x) => x.endsWith(".json")).sort()) {
    const path = join(QUEUE, f);
    const j = readJob(f);
    if (!j || j.target !== target || (j.project || "") !== (project || "")) continue;
    if (!project && task !== undefined && j.task !== task) continue;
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
  if (existsSync(STOP)) return;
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
      from: "Manager (system)",
      project: p.slug,
      content: `All ${p.tasks.length} tasks of ${p.name} are done. Check the result (board show), add tasks if something is missing, or close it: summarize for the ${cfg.owner.title}, then \`board close ${p.slug} "<summary>"\`.`,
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
    // A new message for an agent that is running right now: interrupt the run, then brief it again (same session).
    const rk = runKeyOf(job.target, job.project);
    const live = running.get(rk);
    if (live) {
      if (!live.interrupted && mayInterrupt(job, rk, live)) {
        live.interrupted = job.from;
        cutKeys.set(rk, job.from);
        lastCut.set(rk, Date.now());
        killTree(live.child.pid);
      }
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

// The daemon is told to stop (a restart, an upgrade, the container going down): its runs end with it, so put their work
// back first. The session is kept, and the next run picks up where it was.
function shutdown() {
  const st = loadState();
  for (const r of running.values()) if (r.sid) st.sessions[r.run.sk] = r.sid;
  writeJson(STATE, st);
  for (const r of running.values()) {
    killTree(r.child.pid);
    tasksBack(r.run);
    requeue(r.run.jobs);
  }
  writeJson(RUNNING, {});
  process.exit(0);
}

async function daemon() {
  boardLib = await import("./board.mjs");
  mkdirSync(QUEUE, { recursive: true });
  for (const sig of ["SIGTERM", "SIGHUP", "SIGINT"]) process.on(sig, shutdown);
  // Tasks left "doing" by a previous daemon go back to the queue.
  for (const p of boardLib.listProjects())
    if (p.tasks.some((t) => t.status === "doing")) boardLib.updateProject(p.slug, (pp) => pp.tasks.forEach((t) => t.status === "doing" && (t.status = "todo")));
  writeJson(RUNNING, {});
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
  const daemonUp = spawnSync("pgrep", ["-f", "tools/agent.mjs daemon"]).status === 0;
  console.log(existsSync(STOP) ? "🛑 EMERGENCY BRAKE ON (bun tools/agent.mjs resume)" : daemonUp ? "🟢 agents running" : "🔴 DAEMON DOWN: no `agent.mjs daemon` process (bin/services.sh up)");
  console.log(`Free RAM: ${Math.round(freeMb())} MB · load ${load1()} (holds new runs above ${l.maxLoad}) · max parallel ${l.maxParallel}`);
  console.log(`Running (${Object.keys(run).length}): ${Object.entries(run).map(([k, r]) => `${k} ${Math.round((Date.now() - r.since) / 60000)}m`).join(", ") || "-"}`);
  const hb = readJson(HEARTBEAT, null);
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
    writeFileSync(STOP, new Date().toISOString());
    for (const [k, r] of Object.entries(readJson(RUNNING, {}))) {
      killTree(r.pid);
      console.log(`stopped: ${k}`);
    }
    if (flags.clear && existsSync(QUEUE)) for (const f of readdirSync(QUEUE)) unlinkSync(join(QUEUE, f));
    console.log("🛑 Emergency brake on.");
  } else if (cmd === "restart") {
    const r = spawnSync("pkill", ["-f", "^bun tools/agent.mjs daemon"]);
    console.log(r.status === 0 ? "🔁 daemon stopped; its service loop starts it again in a few seconds" : "⚠️ no daemon process found (bin/services.sh up)");
  } else if (cmd === "resume") {
    if (existsSync(STOP)) unlinkSync(STOP);
    console.log("🟢 Agents are running again.");
  } else if (cmd === "reset") {
    const st = loadState();
    for (const k of Object.keys(st.sessions)) if (k.split("|")[0] === rest[0] || k.startsWith(`${rest[0]}@`)) delete st.sessions[k];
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
      console.log(`== ${f} · ${r.project ?? r.budgetKey ?? ""} · exit ${l.code} · $${(l.res?.total_cost_usd ?? 0).toFixed(2)}\n${(l.res?.result ?? l.stderr ?? "").slice(0, 1500)}\n`);
    }
  } else console.log(usage(import.meta.url));
}

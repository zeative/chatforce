#!/usr/bin/env bun
// settings.mjs — applies what the owner changes in Settings, and tells the web app how things stand.
//
// The web app runs in another container and can only write to the outbox. It leaves each change in
// ~/hq-outbox/settings/<uuid>.json as { id, op, args, at } (mode 600, it may hold a key). This service
//   1. takes the file and deletes it first, so a key isn't left lying around, checks the operation against the list
//      below and applies it. Providers, tools, skills, members, the company and secrets are in manage.mjs; run limits,
//      services, Discord and GitHub are here.
//   2. writes ~/agents/_settings.json, the snapshot the web app draws Settings from: at least every 15 seconds, and
//      right after a change. It never holds a secret value, and neither does the log; errors are cleaned as well.
//
// Usage:
//   bun tools/settings.mjs loop          the service
//   bun tools/settings.mjs once          apply what is waiting, write the snapshot, stop
//   bun tools/settings.mjs snapshot      print the snapshot
//   bun tools/settings.mjs manager       for bin/run-manager.sh: prepare the Manager's session and print its environment

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, unlinkSync, rmSync, lstatSync, statSync, truncateSync, chmodSync } from "node:fs";
import { join, dirname } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { HOME, ROOT, LOCAL, ACCESS as LEVELS, TOOLS, WORKSPACE, AGENTS, OUTBOX, RUNTIME, GITHUB, claude, engineState, DISCORD_ENV, DISCORD_ACCESS as ACCESS, WORKSPACE_ENV, config, team, discord, manager, readJson, writeJson, die, usage } from "./lib.mjs";
import { Refused, writeAtomic, SECRET_NAME } from "./manage.mjs";
import { BUN, baseEnv, host } from "./os.mjs";

const INBOX = join(OUTBOX, "settings");
const SNAP = join(AGENTS, "_settings.json");
const OPEN = join(AGENTS, "_settings-running.json"); // changes taken from the web app that it has no answer to yet
const ADDED = join(AGENTS, "_discord.json"); // { guild, owner }: the account added when Discord was connected here
const MANAGER_TOOLS = join(AGENTS, "_manager-tools.json"); // read by bin/run-manager.sh
const STOP = join(AGENTS, "STOP");
const SERVICES = join(AGENTS, ".services");
const LAYOUT_WAIT_MS = Number(process.env.CF_LAYOUT_WAIT_MS) || 30_000;
const DISCORD_API = process.env.CF_DISCORD_API || "https://discord.com/api/v10";
const GITHUB_API = process.env.CF_GITHUB_API || "https://api.github.com";
const NO_STOP = ["webchat", "settings"]; // without these two, the web app couldn't turn anything back on
const ABOUT = {
  agents: "Queues and starts every run",
  webchat: "Carries messages between you and the team",
  settings: "Applies what you change in Settings",
  access: "Opens new Discord channels to you",
};
// Limits: the name the web app uses → [the key in config.json, lowest, highest].
const LIMITS = {
  maxParallel: ["maxParallel", 1, 50],
  runTimeoutMin: ["runTimeoutMinutes", 5, 720],
  maxLoad: ["maxLoad", 1, 512],
  minFreeMb: ["minFreeMb", 128, 65536],
  taskWakes: ["taskWakes", 1, 1000],
  projectWakes: ["projectWakes", 10, 10000],
};
const MODELS = { defaultModel: "default", lightModel: "light" };

const mgr = manager();
const now = () => new Date().toISOString();
const log = (s) => console.log(`[${now()}] ${mgr.redact(s)}`);
const no = (message) => {
  throw new Refused(message);
};
const ENV = { ...baseEnv(), TERM: "xterm", ...Object.fromEntries(["CF_DISCORD_API", "CF_WORKSPACE", "CF_HOME", "CF_LOCAL", "GIT_CONFIG_GLOBAL", "GH_CONFIG_DIR"].filter((k) => process.env[k]).map((k) => [k, process.env[k]])) };
// Child processes get a clean environment and never a secret on their command line. Not spawnSync: some take a while,
// and the snapshot has to keep coming.
function run(cmd, args, { env = {}, input = "", timeout = 60_000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: WORKSPACE, env: { ...ENV, ...env }, stdio: ["pipe", "pipe", "pipe"], timeout, windowsHide: true });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("error", (e) => resolve({ ok: false, out: e.message }));
    child.on("close", (code) => resolve({ ok: code === 0, out: out.trim() }));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}
// In the container the services are tmux sessions. On someone's own computer local.mjs runs them, and does what the file
// it finds here says.
async function services(action, name) {
  if (!LOCAL) return run(join(WORKSPACE, "bin", "services.sh"), name ? [action, name] : [action], { timeout: 15_000 });
  if (!name) return { ok: true, out: "" };
  mkdirSync(SERVICES, { recursive: true });
  writeFileSync(join(SERVICES, `${name}.do`), action);
  return { ok: true, out: "" };
}

// ---------- Discord ----------
const PERMISSIONS = "805416016"; // channels, roles and webhooks; view, send, history, messages, files, reactions
async function ask(token, path) {
  let res;
  try {
    res = await fetch(DISCORD_API + path, { headers: { Authorization: `Bot ${token}`, "User-Agent": "DiscordBot (https://github.com/zeative/chatforce, 1.0)" }, signal: AbortSignal.timeout(10_000) });
  } catch {
    no("Couldn't reach Discord.");
  }
  return { status: res.status, body: await res.json().catch(() => null) };
}
// Everything that has to be right before the token is worth saving.
async function checkDiscord(token, guild) {
  const me = await ask(token, "/users/@me");
  if (me.status === 401) no("Discord refused the bot token.");
  if (me.status !== 200) no(`Discord answered with an error (${me.status}).`);
  const app = await ask(token, "/applications/@me");
  // GATEWAY_MESSAGE_CONTENT, or its "limited" form that bots in under 100 servers have.
  if (app.status === 200 && !((app.body?.flags ?? 0) & ((1 << 18) | (1 << 19)))) no("Message Content Intent is off for this bot. Turn it on in Discord's developer portal, under Bot, then connect again.");
  const g = await ask(token, `/guilds/${guild}`);
  if (g.status === 403 || g.status === 404) no(`The bot isn't in that server. Invite it first: https://discord.com/oauth2/authorize?client_id=${app.body?.id ?? me.body.id}&scope=bot&permissions=${PERMISSIONS}`);
  if (g.status !== 200) no(`Discord answered with an error (${g.status}).`);
  return { bot: me.body.username, server: g.body.name, owner: g.body.owner_id };
}
// Whose messages are orders is in the Discord plugin's own file: allowFrom for the Manager, and a list per channel. When a
// server is connected, its owner is put there. That account belongs to that server, so it goes when the server does;
// accounts that were paired by hand stay.
function forgetServerOwner() {
  const { owner } = readJson(ADDED, {});
  const access = readJson(ACCESS, null);
  if (owner && access) {
    const without = (l) => (Array.isArray(l) ? l.filter((id) => id !== owner) : []);
    // To the plugin, a channel with an empty list is open to everyone in it: such an entry goes as a whole.
    const groups = Object.entries(access.groups ?? {}).flatMap(([id, g]) => {
      if (!g?.allowFrom?.includes(owner)) return [[id, g]];
      const allowFrom = without(g.allowFrom);
      return allowFrom.length ? [[id, { ...g, allowFrom }]] : [];
    });
    writeAtomic(ACCESS, JSON.stringify({ ...access, allowFrom: without(access.allowFrom), groups: Object.fromEntries(groups) }, null, 2) + "\n", 0o600);
  }
  rmSync(ADDED, { force: true });
}
function addServerOwner(guild, owner) {
  const before = readJson(ADDED, {});
  if (before.guild === guild && before.owner === owner) return;
  forgetServerOwner();
  const access = readJson(ACCESS, null);
  if (!owner || access?.allowFrom?.includes(owner)) return; // paired by hand before
  // Channels that were opened before keep their own list; new ones are opened by the "access" service.
  const groups = Object.fromEntries(Object.entries(access?.groups ?? {}).map(([id, g]) => [id, g?.allowFrom?.length ? { ...g, allowFrom: [...new Set([...g.allowFrom, owner])] } : g]));
  writeAtomic(ACCESS, JSON.stringify({ dmPolicy: "pairing", ...access, allowFrom: [...(access?.allowFrom ?? []), owner], groups }, null, 2) + "\n", 0o600);
  writeJson(ADDED, { guild, owner });
}
function setEnvLine(file, name, value) {
  const rest = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((l) => l.trim() && !new RegExp(`^\\s*${name}\\s*=`).test(l)) : [];
  writeAtomic(file, [...rest, ...(value ? [`${name}=${value}`] : [])].join("\n") + "\n");
}
let link = { at: 0, state: null }; // the last check of the connection
async function discordState() {
  const on = discord();
  if (!on) return { state: "off", server: null, bot: null, error: null };
  const key = `${on.guild}${on.token.length}${statSync(DISCORD_ENV).mtimeMs}`;
  if (link.key !== key || Date.now() - link.at > 300_000) {
    const old = link.key === key ? link.state : null;
    link = { key, at: Date.now(), state: old ?? { state: "connecting", server: null, bot: null, error: null } };
    checkDiscord(on.token, on.guild).then(
      (d) => (link.state = { state: "on", server: d.server, bot: d.bot, error: null }),
      (e) => (link.state = { ...link.state, state: "error", error: mgr.redact(e.message) }),
    );
  }
  return link.state;
}

// ---------- operations ----------
// { "<question id>": "text" or ["text", …] }
function checkAnswers(a) {
  const text = (v) => typeof v === "string" && v.length <= 4000;
  if (!a || typeof a !== "object" || !Object.keys(a).length || Object.keys(a).length > 20) no("There's no answer in that.");
  for (const v of Object.values(a)) if (!(text(v) || (Array.isArray(v) && v.length <= 50 && v.every(text)))) no("There's no answer in that.");
  return a;
}
const known = (name) => (name in ABOUT && serviceList().some((s) => s.name === name) ? name : no("There's no such service."));
const OPS = {
  ...mgr.ops,
  "runtime.set": ({ field, value }) => {
    const rt = readJson(RUNTIME, {});
    if (Object.hasOwn(LIMITS, field ?? "")) {
      const [, lo, hi] = LIMITS[field];
      if (value !== null && !(Number.isInteger(value) && value >= lo && value <= hi)) no(`Use a whole number from ${lo} to ${hi}.`);
    } else if (Object.hasOwn(MODELS, field ?? "")) {
      if (value !== null && !mgr.isModel(value)) no("That model isn't available. Add it to a provider first.");
    } else if (field === "access" && LOCAL) {
      if (value !== null && !Object.hasOwn(LEVELS, value)) no("Unknown setting.");
    } else no("Unknown setting.");
    if (value === null) delete rt[field];
    else rt[field] = value;
    writeJson(RUNTIME, rt); // read again for every run, so nothing needs a restart
    return "Saved.";
  },
  "runs.pause": () => {
    writeFileSync(STOP, now());
    return "Paused. Runs at work finish, new ones wait.";
  },
  "runs.resume": () => {
    rmSync(STOP, { force: true });
    return "Resumed.";
  },
  "service.restart": async ({ name }) => {
    known(name);
    // This very service: finish first, so the answer still reaches the web app (see main).
    if (name === "settings") restartSelf = true;
    else if (!(await services("restart", name)).ok) no(`Couldn't restart ${name}.`);
    return `Restarted ${name}.`;
  },
  "service.stop": async ({ name }) => {
    known(name);
    if (NO_STOP.includes(name)) no(`Chatforce needs ${name}. Restart it instead.`);
    if (!(await services("stop", name)).ok) no(`Couldn't stop ${name}.`);
    return `Stopped ${name}.`;
  },
  "service.start": async ({ name }) => {
    known(name);
    if (!(await services("start", name)).ok) no(`Couldn't start ${name}.`);
    return `Started ${name}.`;
  },
  // What an agent waits for: a yes or no, or answers to its questions. agent.mjs passes it on.
  "run.answer": ({ id, ok, always, text, answers }) => {
    const ask = readJson(join(AGENTS, "_asks.json"), []).find((a) => a.id === id);
    if (!ask) no("That was answered already, or the run is over.");
    const more = ask.kind === "question" ? { answers: checkAnswers(answers) } : typeof ok === "boolean" ? { ok, ...(ok && always === true ? { always: true } : {}), ...(text ? { text: String(text).slice(0, 2000) } : {}) } : no("Say yes or no.");
    mkdirSync(join(AGENTS, "_answers"), { recursive: true });
    writeJson(join(AGENTS, "_answers", `${Date.now()}.json`), { id, ...more });
    return ask.kind === "question" ? "Answered." : ok ? "Allowed." : "Declined.";
  },
  "manager.restart": async () => {
    if (LOCAL || !discord()) no("The Manager's session only runs with Discord connected.");
    if (!(await run(join(WORKSPACE, "bin", "restart-manager.sh"), ["1"])).ok) no("Couldn't restart the Manager.");
    return "The Manager is restarting.";
  },

  "discord.connect": async ({ token, guild }) => {
    const t = String(token ?? "").trim().replace(/^Bot\s+/i, "");
    const g = String(guild ?? "").trim();
    if (!/^[A-Za-z0-9._-]{40,120}$/.test(t)) no("That doesn't look like a bot token.");
    if (!/^\d{15,25}$/.test(g)) no("A server ID is a long number. Copy it from Discord with Developer Mode on.");
    const d = await checkDiscord(t, g);
    const before = discord();
    mkdirSync(dirname(DISCORD_ENV), { recursive: true, mode: 0o700 });
    writeAtomic(DISCORD_ENV, `DISCORD_BOT_TOKEN=${t}\n`, 0o600);
    setEnvLine(WORKSPACE_ENV, "DISCORD_GUILD_ID", g);
    addServerOwner(g, d.owner);
    // The Manager's session keeps the bot it started with.
    if (before && (before.guild !== g || before.token !== t)) await services("discord-off");
    link = { key: null, at: 0, state: null };
    // Adds the channels Chatforce uses, and never touches one that is there. Discord makes a new server wait between two
    // channels, while the web app gives up on an answer after two minutes: past half a minute the rest goes on by itself.
    const layout = run(BUN, [join(TOOLS, "discord.mjs"), "apply", join(WORKSPACE, "layouts", "server.json")], { timeout: 600_000 });
    const why = (r) => mgr.redact(r.out.split("\n").at(-1)).replace(/^FAILED: /, "").slice(0, 200);
    let timer;
    const done = await Promise.race([layout, new Promise((ok) => (timer = setTimeout(ok, LAYOUT_WAIT_MS)))]);
    clearTimeout(timer);
    await services("start", "access");
    await services("up");
    if (!done) {
      layout.then((r) => log(r.ok ? "Discord: all channels are there" : `Discord: the bot couldn't add its channels: ${why(r)}`));
      return `Connected to ${d.server} as ${d.bot}. Its channels are still being added.`;
    }
    if (!done.ok) return `Connected to ${d.server}, but the bot couldn't add its channels: ${why(done)}`;
    return `Connected to ${d.server} as ${d.bot}.`;
  },
  "discord.disconnect": async () => {
    if (!discord()) no("Discord isn't connected.");
    rmSync(DISCORD_ENV, { force: true });
    setEnvLine(WORKSPACE_ENV, "DISCORD_GUILD_ID", null);
    await services("discord-off");
    forgetServerOwner();
    return "Disconnected. #commands keeps working here.";
  },

  "github.connect": async ({ token }) => {
    const t = String(token ?? "").trim();
    if (!/^[A-Za-z0-9_-]{20,255}$/.test(t)) no("That doesn't look like a GitHub token.");
    const res = await githubUser(t).catch(() => no("Couldn't reach GitHub."));
    if (res.status === 401) no("GitHub refused the token.");
    if (!res.ok) no(`GitHub answered with an error (${res.status}).`);
    const account = String((await res.json()).login ?? "");
    mgr.setSecrets({ GITHUB_PERSONAL_ACCESS_TOKEN: t });
    writeJson(GITHUB, { at: now(), account });
    // Runs get the token as GH_TOKEN; this makes git use it through gh. On someone's own computer their Git stays as it is,
    // and only what Chatforce starts signs in with it (gitEnv in code.mjs).
    if (!LOCAL) await run("git", ["config", "--global", "--replace-all", "credential.https://github.com.helper", "!gh auth git-credential"]);
    slowCache = { ...slowCache, at: 0, github: { ok: true, account, scopes: res.headers.get("x-oauth-scopes") || null } };
    return `Connected as ${account}.`;
  },
  // Disconnecting GitHub is deleting its token, and so is doing that under Secrets.
  "secret.delete": async (args) => {
    const said = await mgr.ops["secret.delete"](args);
    if (args.name === GITHUB_TOKEN) {
      rmSync(GITHUB, { force: true });
      slowCache = { ...slowCache, at: 0, github: NO_GITHUB };
    }
    return said;
  },
};

// ---------- the snapshot ----------
function serviceList() {
  const tmux = LOCAL ? null : spawnSync("tmux", ["list-sessions", "-F", "#{session_name}"], { env: { ...process.env, ...ENV }, encoding: "utf8" });
  const up = tmux && new Set(tmux.status === 0 ? tmux.stdout.trim().split("\n") : []);
  return Object.keys(ABOUT)
    .filter((name) => name !== "access" || discord())
    .map((name) => {
      const s = readJson(join(SERVICES, `${name}.json`), {});
      const there = up ? up.has(`svc-${name}`) : s.on === true;
      const status = !there ? "stopped" : s.fails >= 3 ? "errored" : s.up === false || !s.since ? "launching" : "online";
      return { name, status, about: ABOUT[name], restarts: s.restarts ?? 0, since: s.since && status === "online" ? new Date(s.since * 1000).toISOString() : null };
    });
}
// Slow to find out and rarely different: asked for in the background, every ten minutes.
const GITHUB_TOKEN = "GITHUB_PERSONAL_ACCESS_TOKEN";
const NO_GITHUB = { ok: false, account: null, scopes: null };
let slowCache = { at: 0, versions: { claude: null, bun: Bun.version, gh: null }, github: NO_GITHUB };
const githubUser = (token) => fetch(`${GITHUB_API}/user`, { headers: { Authorization: `Bearer ${token}`, "User-Agent": "Chatforce", Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(20_000) });
// The account that was connected here, or else the one GitHub's own program (gh) is signed in with. That one isn't on
// every computer, so a connected account is asked for without it.
async function githubNow() {
  const token = existsSync(GITHUB) ? mgr.secrets().GITHUB_PERSONAL_ACCESS_TOKEN : null;
  if (!token) {
    const r = await run("gh", ["auth", "status", "--hostname", "github.com"], { timeout: 20_000 });
    return r.ok ? { ok: true, account: r.out.match(/account ([A-Za-z0-9-]+)/)?.[1] ?? null, scopes: r.out.match(/Token scopes: (.+)/)?.[1]?.replaceAll("'", "") ?? null } : NO_GITHUB;
  }
  const known = readJson(GITHUB, {}).account ?? null;
  const res = await githubUser(token).catch(() => null);
  if (!res || res.status >= 500) return { ok: true, account: known, scopes: slowCache.github.scopes }; // no network says nothing about the token
  return res.ok ? { ok: true, account: String((await res.json()).login ?? known ?? ""), scopes: res.headers.get("x-oauth-scopes") || null } : NO_GITHUB;
}
async function refreshSlow() {
  if (Date.now() - slowCache.at < 600_000) return;
  const mine = (slowCache.at = Date.now());
  const version = async (name) => {
    const [bin, ...args] = [name].flat();
    const r = await run(bin, [...args, "--version"], { timeout: 20_000 });
    return r.ok ? (r.out.match(/\d+\.\d+[\w.-]*/)?.[0] ?? r.out.split("\n")[0].slice(0, 60)) : null;
  };
  const [code, gh, node, github] = await Promise.all([version(claude()), version("gh"), version("node"), githubNow()]);
  slowCache.versions = { claude: code, bun: Bun.version, gh, ...(node ? { node } : {}) };
  if (slowCache.at !== mine) return; // GitHub was connected or disconnected in the meantime: the next round has the answer
  slowCache.github = github;
}
const jobs = (readJson(SNAP, {}).jobs ?? []).filter((j) => j?.id).slice(-40);
async function snapshot() {
  const base = config({ runtime: false });
  // With nobody signed in to Claude, "opus" runs on the first connected provider (see route in manage.mjs): say so.
  const real = (ref) => {
    const r = mgr.route(ref);
    return r.ok ? r.ref : ref;
  };
  const snap = {
    v: 2,
    at: now(),
    can: [...mgr.can, "discord", "github"],
    ops: Object.keys(OPS),
    services: serviceList(),
    noStop: NO_STOP,
    host: host(ROOT),
    local: LOCAL,
    engine: { state: engineState().state ?? "starting", progress: engineState().progress ?? null, error: engineState().error ? mgr.redact(engineState().error) : null },
    agents: (engineState().agents ?? []).map(({ id, name, state, version, models }) => ({ id, name, logo: id, state, version, models: id === "claude" ? [] : models })),
    versions: slowCache.versions,
    github: slowCache.github,
    discord: await discordState(),
    ...mgr.snapshot(),
    runtime: {
      defaults: { ...Object.fromEntries(Object.entries(LIMITS).map(([k, [key]]) => [k, base.limits[key]])), ...Object.fromEntries(Object.entries(MODELS).map(([k, key]) => [k, real(base.models[key])])), ...(LOCAL ? { access: "auto" } : {}) },
      set: readJson(RUNTIME, {}),
    },
    paused: existsSync(STOP),
    jobs: jobs.slice(-40),
  };
  mkdirSync(AGENTS, { recursive: true });
  writeJson(SNAP, snap);
  if (unanswered.some((j) => j.answer)) saveOpen(unanswered.filter((j) => !j.answer)); // the web app can read those now
  return snap;
}

// ---------- taking changes ----------
let restartSelf = false;
let changed = false; // a change was applied since the last snapshot
let queue = Promise.resolve(); // changes are applied one at a time, in the order the web app sent them
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Every change that was taken gets an answer, also when this service stops before it is done: the web app waits for
// one. Kept until the snapshot with the answer is written: { id, op, target, started?, answer? }, never what was typed.
let unanswered = [];
function saveOpen(list) {
  unanswered = list;
  if (list.length) writeJson(OPEN, list);
  else rmSync(OPEN, { force: true });
}
// After a start: answer what the last run of this service left open. The change itself isn't kept (it may hold a key),
// so whatever wasn't finished has to be done again.
function answerLeftovers() {
  const left = readJson(OPEN, []);
  for (const j of Array.isArray(left) ? left : [left]) {
    if (!j?.id || jobs.some((x) => x.id === j.id) || existsSync(join(INBOX, `${j.id}.json`))) continue; // answered, or still there to be taken
    unanswered.push(j);
    finish(j, j.answer ?? { ok: false, error: j.started ? "The settings service stopped while doing this. Check it, then try again." : "The settings service stopped before it got to this. Try it again." });
  }
  saveOpen(unanswered);
}

// Read and delete everything that is waiting. Returns how many there were.
function take() {
  let names = [];
  try {
    names = readdirSync(INBOX).filter((f) => f.endsWith(".json"));
  } catch {
    return 0;
  }
  const files = names.map((f) => ({ f, s: lstatSync(join(INBOX, f), { throwIfNoEntry: false }) })).filter((x) => x.s).sort((a, b) => a.s.mtimeMs - b.s.mtimeMs || (a.f < b.f ? -1 : 1));
  for (const { f, s } of files) {
    const path = join(INBOX, f);
    let job = null;
    try {
      if (s.isFile() && s.size <= 1_000_000) job = JSON.parse(readFileSync(path, "utf8"));
    } catch {}
    const id = f.slice(0, -5);
    const known = job?.id === id && typeof job.op === "string" && Object.hasOwn(OPS, job.op);
    const j = { id, op: String(job?.op ?? "?").slice(0, 40), target: known ? mgr.redact(targetOf(job)) : "" };
    if (UUID.test(id)) saveOpen([...unanswered, j]);
    try {
      unlinkSync(path);
    } catch {}
    if (!UUID.test(id)) log(`ignored ${f.slice(0, 80)}: not a change from the web app`);
    else if (!known) queue = queue.then(() => finish(j, { ok: false, error: "This server doesn't know that change." }));
    else plan(j, job.args);
  }
  return files.length;
}
// What a change was about, for the list in the web app: a name, never a value.
function targetOf({ op, args }) {
  if (op === "skill.import") return String(args?.url ?? "").replace(/[?#].*$/, "").slice(0, 120);
  if (op === "discord.connect" || op === "github.connect") return "";
  const t = args?.name ?? args?.key ?? args?.id ?? args?.slug ?? args?.field ?? "";
  return typeof t === "string" ? t.slice(0, 64) : "";
}
function finish(j, res) {
  jobs.push({ id: j.id, op: j.op, target: mgr.redact(j.target), ...res, at: now() });
  while (jobs.length > 40) jobs.shift();
  saveOpen(unanswered.map((x) => (x.id === j.id ? { ...x, answer: res } : x)));
  changed = true;
  log(`${j.op} ${j.target} → ${res.ok ? "ok" : res.error}`);
}
async function apply(j, args) {
  saveOpen(unanswered.map((x) => (x.id === j.id ? { ...x, started: true } : x)));
  try {
    const message = await OPS[j.op](args && typeof args === "object" ? args : {});
    finish(j, { ok: true, message: mgr.redact(message) });
  } catch (e) {
    // A sentence meant for the owner is passed on. Anything else is a bug: the log gets it, the web app a short answer.
    if (!(e instanceof Refused)) log(`${j.op} ${j.target} broke: ${e.stack}`);
    finish(j, { ok: false, error: e instanceof Refused ? mgr.redact(e.message) : "That didn't work. The settings log on the server says why." });
  }
}
function plan(j, args) {
  queue = queue.then(async () => {
    // Tests and downloads wait their turn to start (a test right after a save sees the save), then run on their own.
    if (mgr.slow.has(j.op)) return void running.add(track(apply(j, args)));
    await apply(j, args);
  });
}
const running = new Set();
function track(p) {
  const q = p.finally(() => running.delete(q));
  return q;
}
async function settled() {
  await queue;
  await Promise.all(running);
}

// ---------- for an installation from before this service existed ----------
// The GitHub and Context7 servers used to be added to every run by themselves when their key was there; now they are
// tools like any other. Runs once.
function upgrade() {
  const mark = join(AGENTS, ".tools-upgraded");
  if (LOCAL || existsSync(mark)) return; // on someone's own computer there is no such installation, and gh is theirs
  const file = join(WORKSPACE, ".mcp.json");
  const has = readJson(file, {}).mcpServers ?? {};
  const s = mgr.secrets();
  let gh = s.GITHUB_PERSONAL_ACCESS_TOKEN;
  if (!gh) {
    const r = spawnSync("gh", ["auth", "token"], { env: ENV, encoding: "utf8" });
    gh = r.status === 0 ? r.stdout.trim() : "";
    if (gh) mgr.setSecrets({ GITHUB_PERSONAL_ACCESS_TOKEN: gh });
  }
  const old = [
    gh && !has.github && { id: "github", catalog: "github", name: "GitHub", access: "all", server: { type: "http", url: "https://api.githubcopilot.com/mcp/", headers: { Authorization: "Bearer ${GITHUB_PERSONAL_ACCESS_TOKEN}" } } },
    s.CONTEXT7_API_KEY && !has.context7 && { id: "context7", catalog: "context7", name: "Context7", access: "all", server: { type: "http", url: "https://mcp.context7.com/mcp", headers: { CONTEXT7_API_KEY: "${CONTEXT7_API_KEY}" } } },
  ].filter(Boolean);
  queue = queue.then(async () => {
    for (const t of old) await mgr.ops["tool.save"](t).catch((e) => log(`upgrade: ${e.message}`));
    writeFileSync(mark, now());
  });
}

// ---------- the Manager's session (bin/run-manager.sh) ----------
// Claude Code asks a few questions the first time it starts in a terminal, and nobody is there to answer. The container
// is ours and so is the folder, so they are answered up front. Prints the session's environment as shell lines; prints
// nothing and fails while Claude isn't signed in.
function prepareManager() {
  const how = mgr.claudeLogin();
  if (!how) process.exit(1);
  const key = how === "key" ? mgr.secrets().ANTHROPIC_API_KEY : null;
  const file = join(HOME, ".claude.json");
  const c = readJson(file, {});
  const p = c.projects?.[WORKSPACE] ?? {};
  const approved = c.customApiKeyResponses?.approved ?? [];
  if (!c.hasCompletedOnboarding || !p.hasTrustDialogAccepted || (key && !approved.includes(key.slice(-20)))) {
    c.hasCompletedOnboarding = true;
    c.projects = { ...c.projects, [WORKSPACE]: { ...p, hasTrustDialogAccepted: true } };
    if (key) c.customApiKeyResponses = { rejected: [], ...c.customApiKeyResponses, approved: [...new Set([...approved, key.slice(-20)])] };
    writeAtomic(file, JSON.stringify(c, null, 2) + "\n", 0o600);
  }
  // The same tools as a member's run, and started the same way: a file for --mcp-config, with names of keys and no keys.
  // Claude Code would read .mcp.json in this folder by itself as well, and start every tool with all the keys, so what is
  // in there is turned off.
  const tools = mgr.toolsFor("manager");
  writeAtomic(MANAGER_TOOLS, JSON.stringify({ mcpServers: tools.servers }, null, 2) + "\n", 0o600);
  const local = join(WORKSPACE, ".claude", "settings.local.json");
  const { enableAllProjectMcpServers, ...own } = readJson(local, {});
  writeAtomic(local, JSON.stringify({ ...own, disabledMcpjsonServers: Object.keys(readJson(join(WORKSPACE, ".mcp.json"), {}).mcpServers ?? {}) }, null, 2) + "\n");
  const env = { ...mgr.secretsFor("manager"), ...tools.env, ...(key ? { ANTHROPIC_API_KEY: key } : {}) };
  if (existsSync(GITHUB) && env.GITHUB_PERSONAL_ACCESS_TOKEN) env.GH_TOKEN = env.GITHUB_PERSONAL_ACCESS_TOKEN;
  for (const [k, v] of Object.entries(env)) if (SECRET_NAME.test(k)) console.log(`export ${k}='${v.replaceAll("'", "'\\''")}'`);
}

// Service logs only grow: keep the last part of a big one.
function trimLogs() {
  const dir = join(AGENTS, "logs");
  try {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).size < 10_000_000) continue;
      const tail = readFileSync(p).subarray(-1_000_000);
      truncateSync(p, 0); // the service keeps the same file open, in append mode
      writeFileSync(p, tail, { flag: "a" });
    }
  } catch {}
}

async function main(cmd) {
  if (cmd === "manager") return prepareManager();
  if (!["loop", "once", "snapshot"].includes(cmd)) die(usage(import.meta.url));
  mkdirSync(INBOX, { recursive: true });
  try {
    chmodSync(INBOX, 0o770);
  } catch {}
  if (cmd === "snapshot") {
    await refreshSlow();
    return console.log(JSON.stringify(await snapshot(), null, 2));
  }
  answerLeftovers();
  upgrade();
  if (cmd === "once") {
    take();
    await settled();
    await refreshSlow();
    return void (await snapshot());
  }
  if (LOCAL) process.stdin.on("end", () => process.exit(0)).on("error", () => process.exit(0)).resume(); // it ends with local.mjs
  log("settings service running");
  let last = 0;
  let trimmed = 0;
  for (;;) {
    try {
      take();
      refreshSlow().catch((e) => log(`versions: ${e.message}`));
      if (Date.now() - trimmed > 3_600_000) (trimmed = Date.now()), trimLogs();
      if (changed || Date.now() - last > 10_000) {
        changed = false;
        last = Date.now();
        await snapshot();
      }
      if (restartSelf && !changed) {
        await settled();
        await snapshot();
        if (LOCAL) await services("restart", "settings");
        else spawn(join(WORKSPACE, "bin", "services.sh"), ["restart", "settings"], { env: { ...process.env, ...ENV }, detached: true, stdio: "ignore" }).unref();
        restartSelf = false;
      }
    } catch (e) {
      log(`error: ${e.stack}`);
    }
    await Bun.sleep(400);
  }
}
if (import.meta.main) await main(process.argv[2]);

// lib.mjs — paths, config and small helpers shared by every Chatforce tool.

import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync, statSync, copyFileSync, readdirSync, unlinkSync, chmodSync } from "node:fs";
import { homedir, cpus } from "node:os";
import { join, dirname, basename, extname, relative, isAbsolute, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { createManager } from "./manage.mjs";
import { PATH, launch, replaceFile } from "./os.mjs";

export const HOME = homedir(); // the person's, or the container's: where their sign-ins are
export const ROOT = process.env.CF_HOME || HOME; // everything Chatforce writes; the same folder in the container
export const LOCAL = process.env.CF_LOCAL === "1"; // on someone's own computer, started by local.mjs
export const TOOLS = dirname(fileURLToPath(import.meta.url));
export const WORKSPACE = process.env.CF_WORKSPACE || join(TOOLS, "..");
export const AGENTS = join(ROOT, "agents"); // per-agent folders, queue, state, live run logs
export const PROJECTS = join(ROOT, "projects"); // one git repo per project
export const SECRETS = join(ROOT, ".config", "chatforce", "secrets.env");
export const OUTBOX = process.env.CF_OUTBOX || join(ROOT, "hq-outbox"); // messages written by the web app
export const CHANNEL_LOG = join(AGENTS, "_channel.jsonl"); // channel messages, read by the web app
export const HQ_FILES = join(AGENTS, "_hq-files"); // files attached to channel messages and DMs, served by the web app
export const COMMAND_FILES = join(AGENTS, "_commands-files"); // files in #commands, served by the web app
export const COMMAND_INBOX = join(AGENTS, "_commands-inbox"); // what an agent posts in #commands, taken by the bridge
export const RUNTIME = join(AGENTS, "runtime.json"); // limits and models changed in the web app, over config.json
export const GITHUB = join(AGENTS, "_github.json"); // exists while the team's GitHub account was connected in the web app
export const ENGINE = join(ROOT, LOCAL ? "engine" : ".engine"); // what the agents run on (engine.mjs)
export const claude = () => launch("claude"); // [file, …]; looked up every time: it can be installed while this runs

// Only a real file is read: agents write some of these, and reading a pipe would never end.
export function readJson(file, fallback) {
  try {
    return statSync(file).isFile() ? JSON.parse(readFileSync(file, "utf8")) : fallback;
  } catch {
    return fallback;
  }
}

// Atomic write: several processes (daemon, agents, bridge) touch the same files.
export function writeJson(file, value) {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n");
  replaceFile(tmp, file);
}

const DEFAULTS = {
  company: "My Company",
  owner: { title: "Owner" },
  language: "English",
  lead: "ceo",
  channels: { commands: "commands", reports: "reports", log: "system-log", alerts: "alerts", projects: "PROJECTS" },
  models: { manager: "opus", default: "opus", light: "sonnet", chat: "sonnet" },
  permissionMode: "auto",
  limits: {
    maxParallel: 3,
    minFreeMb: 1200,
    maxLoad: null,
    runTimeoutMinutes: 60,
    taskWakes: 20,
    projectWakes: 150,
    contextRotateTokens: 120000,
    routineMergeSeconds: 120,
    chatPerDay: 1000,
  },
};

// What agents may do on someone's own computer, as Settings calls it: work and have risky steps reviewed, ask first, or
// anything.
export const ACCESS = { auto: "auto", ask: "default", full: "bypassPermissions" };

// workspace/config.json, merged over the defaults one level deep. With `runtime`, what was changed in the web app's
// Settings (~/agents/runtime.json) goes on top; it is read on every call, so a change applies to the next run without a
// restart.
export function config({ runtime = true } = {}) {
  const c = readJson(join(WORKSPACE, "config.json"), {});
  const out = { ...DEFAULTS, ...c };
  for (const k of ["owner", "channels", "models", "limits"]) out[k] = { ...DEFAULTS[k], ...(c[k] ?? {}) };
  out.limits.maxLoad ??= cpus().length * 1.5;
  if (!runtime) return out;
  const rt = readJson(RUNTIME, {});
  const num = (field, key) => Number.isFinite(rt[field]) && (out.limits[key] = rt[field]);
  num("maxParallel", "maxParallel");
  num("minFreeMb", "minFreeMb");
  num("maxLoad", "maxLoad");
  num("runTimeoutMin", "runTimeoutMinutes");
  num("taskWakes", "taskWakes");
  num("projectWakes", "projectWakes");
  if (LOCAL && ACCESS[rt.access]) out.permissionMode = ACCESS[rt.access];
  if (typeof rt.defaultModel === "string") out.models.default = rt.defaultModel;
  // Quick replies are light work too.
  if (typeof rt.lightModel === "string") out.models.light = out.models.chat = rt.lightModel;
  return out;
}

// workspace/team.json: { "<key>": { name, role, agent, model?, heavy?, instructions?, firedAt? } }
export const team = () => readJson(join(WORKSPACE, "team.json"), {});
export const nameOf = (key) => (key === "owner" ? config().owner.title : (team()[key]?.name ?? key));

// Providers, tools and secrets as the web app's Settings saved them (see manage.mjs).
let managed;
export const manager = () =>
  (managed ??= createManager({
    home: HOME, workspace: WORKSPACE, agents: AGENTS, secretsFile: SECRETS, projectsDir: PROJECTS, claude, path: PATH, local: LOCAL,
    // On someone's own computer the team's skills stay out of their own Claude Code.
    ...(LOCAL ? { skillsDir: join(ROOT, "skills", ".claude", "skills"), skillsOffDir: join(ROOT, "skills", ".claude", "skills-off") } : {}),
    // What a tool started for a test needs besides that: the same as in a member's run (see bin/services.sh).
    toolEnv: Object.fromEntries(["BUN_INSTALL_CACHE_DIR", "PLAYWRIGHT_MCP_EXECUTABLE_PATH"].filter((k) => process.env[k]).map((k) => [k, process.env[k]])),
    coders: () => engineState().agents ?? [], // the coding agents on this computer
    // The team's GitHub account is for everyone (git and gh use it), whoever may use the GitHub tool.
    sharedSecrets: () => (existsSync(GITHUB) ? ["GITHUB_PERSONAL_ACCESS_TOKEN"] : []),
  }));

// ---------- the engine, as the daemon last wrote it down ----------
// { state: "getting" | "starting" | "ready" | "failed", progress?, error?, agents: [{ id, driver, name, state, auto, models }] }
export const ENGINE_STATE = join(AGENTS, "_engine.json");
export const engineState = () => readJson(ENGINE_STATE, {});

// ---------- who runs a tool ----------
// A member's commands carry CF_AGENT. The engine keeps one process for several conversations, so which project it is
// about comes from the conversation (T3CODE_THREAD_ID, see _running.json) or from the folder the command runs in.
export function whoami() {
  const agent = process.env.CF_AGENT || null;
  if (!agent) return { agent, project: null, task: null };
  const runs = Object.values(readJson(join(AGENTS, "_running.json"), {}));
  const run = runs.find((r) => r.thread && r.thread === process.env.T3CODE_THREAD_ID);
  if (run) return { agent, project: run.project ?? null, task: run.task ?? null };
  const at = relative(PROJECTS, process.cwd());
  const project = process.env.CF_PROJECT || (at && !at.startsWith("..") && !isAbsolute(at) ? at.split(sep)[0] : null);
  return { agent, project, task: process.env.CF_TASK || (runs.find((r) => r.agent === agent && !r.project)?.task ?? null) };
}

// Bare words become positionals; "--flag value" and "--flag" become flags. A flag given more than once keeps its last
// value; every value is in `many`.
export function parseArgs(argv) {
  const pos = [];
  const flags = {};
  const many = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      const k = argv[i].slice(2);
      flags[k] = argv[i + 1] !== undefined && !argv[i + 1].startsWith("--") ? argv[++i] : true;
      (many[k] ??= []).push(flags[k]);
    } else pos.push(argv[i]);
  }
  return { pos, flags, many };
}

export function die(message) {
  console.error(message);
  process.exit(1);
}

// A tool's own usage block: the comment lines from "// Usage:" to the end of the comment.
export function usage(url) {
  const lines = readFileSync(new URL(url), "utf8").split("\n");
  const from = lines.findIndex((l) => /^\/\/ Usage:/.test(l));
  const n = lines.slice(from).findIndex((l) => !l.startsWith("//"));
  return lines.slice(from, from + n).map((l) => l.replace(/^\/\/ ?/, "")).join("\n");
}

// ---------- Discord (optional) ----------
// The token lives in the official Discord plugin's own file, the server's ID in workspace/.env. Both are read on every
// call, so connecting or disconnecting in the web app applies at once. null = Discord is off, and everything stays in
// the web app.
const DISCORD_DIR = LOCAL ? join(ROOT, "discord") : join(HOME, ".claude", "channels", "discord");
export const DISCORD_ENV = join(DISCORD_DIR, ".env");
export const DISCORD_ACCESS = join(DISCORD_DIR, "access.json"); // the accounts whose messages are orders
export const WORKSPACE_ENV = join(WORKSPACE, ".env");
function envValue(file, name) {
  try {
    const m = readFileSync(file, "utf8").match(new RegExp(`^\\s*${name}\\s*=\\s*(.*?)\\s*$`, "m"));
    return m ? m[1].replace(/^["']|["']$/g, "") : "";
  } catch {
    return "";
  }
}
export function discord() {
  const token = envValue(DISCORD_ENV, "DISCORD_BOT_TOKEN");
  const guild = envValue(WORKSPACE_ENV, "DISCORD_GUILD_ID");
  return token && guild ? { token, guild } : null;
}

// ---------- the web app's channels ----------
// One line per message in ~/agents/_channel.jsonl: { at, from, project, text, to?, files? }, where project is a project
// slug or null for #team-activity and files is [{ file, name, size }]. A reply that streams in is several lines with one
// stream id: { stream, delta } chunks, then { stream, text } with the whole text.
export function channelPost(entry) {
  mkdirSync(AGENTS, { recursive: true });
  try {
    // Keep the log small: past 4 MB, drop the older half.
    if (statSync(CHANNEL_LOG).size > 4_000_000) writeFileSync(CHANNEL_LOG, readFileSync(CHANNEL_LOG, "utf8").slice(-2_000_000).replace(/^[^\n]*\n/, ""));
  } catch {}
  appendFileSync(CHANNEL_LOG, JSON.stringify({ at: new Date().toISOString(), project: null, ...entry }) + "\n");
}

// A message in #commands from an agent or the system. Only the bridge (webchat.mjs) writes _commands.json, so other
// processes leave their message in a folder it empties: { from, text, files?, name? }.
export function commandPost(entry) {
  mkdirSync(COMMAND_INBOX, { recursive: true });
  const id = `${Date.now()}-${randomUUID()}`;
  writeFileSync(join(COMMAND_INBOX, `.${id}.tmp`), JSON.stringify({ at: new Date().toISOString(), ...entry }));
  replaceFile(join(COMMAND_INBOX, `.${id}.tmp`), join(COMMAND_INBOX, `${id}.json`));
}

const norm = (s) => String(s).trim().toLowerCase().replace(/^#/, "").replace(/\s+/g, "-");
// Where a message for a Discord channel goes while Discord is off: a project's channel is that project's in the web
// app; what the owner should read (#commands, #reports, #alerts) is #commands; the rest (#system-log) is #team-activity.
export function hqPlace(channel, slugs) {
  const name = norm(channel);
  if (slugs.includes(name)) return { project: name };
  const c = config().channels;
  if ([c.commands, c.reports, c.alerts, "commands", "reports", "alerts"].some((x) => norm(x) === name)) return { commands: true };
  return { project: null };
}
export function sayInHq(from, channel, text, slugs, files = []) {
  const at = hqPlace(channel, slugs);
  const entry = { from, text: String(text).slice(0, 4000), ...(files.length ? { files } : {}) };
  if (at.commands) commandPost(entry);
  else channelPost({ project: at.project, ...entry });
  return at.commands ? "#commands" : at.project ? `#${at.project}` : "#team-activity";
}

// ---------- files in messages ----------
export const MAX_ATTACHMENT = 25 * 1024 * 1024; // the same limit as in the web app
const KEEP_FILES = 600;
const KEEP_BYTES = 3 * 1024 ** 3;
const UPLOAD = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,8}$/;
const extOf = (file) => extname(file).slice(1).toLowerCase();

// How the web app shows a file, and how it is described to an agent.
export function kindOf(ext, type = "") {
  if (/^(png|jpe?g|gif|webp)$/.test(ext) || /^image\/(png|jpeg|gif|webp)/.test(type)) return "image";
  if (/^(ogg|oga|opus|mp3|m4a|wav)$/.test(ext) || type.startsWith("audio/")) return "audio";
  if (/^(mp4|webm|mov)$/.test(ext) || type.startsWith("video/")) return "video";
  return "file";
}
export const sizeText = (n) => (n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1).replace(/\.0$/, "")} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
function cleanName(name, ext) {
  const s = String(name ?? "").normalize("NFC").replace(/[\u0000-\u001f\u007f/\\]/g, "").replace(/\s+/g, " ").trim();
  if (!s) return `file.${ext}`;
  return s.length > 120 ? `${s.slice(0, 100)}…${s.slice(-19)}` : s;
}
// Keep the newest files, up to a number and a total size.
function prune(dir) {
  try {
    let bytes = 0;
    readdirSync(dir)
      .map((f) => ({ f, s: statSync(join(dir, f)) }))
      .sort((a, b) => b.s.mtimeMs - a.s.mtimeMs)
      .forEach((x, i) => {
        bytes += x.s.size;
        if (i >= KEEP_FILES || bytes > KEEP_BYTES) unlinkSync(join(dir, x.f));
      });
  } catch {}
}
// Move the owner's uploads out of the outbox (att/) to where the web app serves them: [{ file, name }] → [{ file, name,
// size, type }]. A file that isn't there or has another shape of name is skipped.
export function takeUploads(list, dir = HQ_FILES, onSkip = () => {}) {
  const out = [];
  for (const it of (Array.isArray(list) ? list : []).slice(0, 10)) {
    const file = String(it?.file ?? "");
    if (!UPLOAD.test(file)) {
      onSkip(file.slice(0, 80), "not an upload's name");
      continue;
    }
    const src = join(OUTBOX, "att", file);
    try {
      const size = statSync(src).size;
      if (!size || size > MAX_ATTACHMENT) throw new Error(`size ${size}`);
      mkdirSync(dir, { recursive: true });
      copyFileSync(src, join(dir, file));
      chmodSync(join(dir, file), 0o644); // the web app reads it through its read-only mount
      const ext = extOf(file);
      out.push({ file, name: cleanName(it?.name, ext), size, type: kindOf(ext) });
    } catch (e) {
      onSkip(file, e.message);
    }
    try {
      unlinkSync(src);
    } catch {}
  }
  if (out.length && dir === HQ_FILES) prune(dir);
  return out;
}
// One line per file for an agent, with a path it can open.
export const filesNote = (files, dir = HQ_FILES) =>
  files.map((f) => `- ${f.name} (${f.type === "file" ? extOf(f.file) || "file" : f.type}, ${sizeText(f.size)}): ${join(dir, f.file)}`).join("\n");

// Copy a file an agent attaches to where the web app can serve it. Returns { file, name, size, type }, or null.
export function keepAttachment(path, dir = HQ_FILES) {
  try {
    const s = statSync(path);
    if (!s.isFile() || !s.size || s.size > MAX_ATTACHMENT) return null;
    const ext = extOf(path).replace(/[^a-z0-9]/g, "").slice(0, 8);
    const file = `${randomUUID()}${ext ? `.${ext}` : ""}`;
    mkdirSync(dir, { recursive: true });
    copyFileSync(path, join(dir, file));
    chmodSync(join(dir, file), 0o644);
    if (dir === HQ_FILES) prune(dir);
    return { file, name: basename(path).slice(0, 120), size: s.size, type: kindOf(ext) };
  } catch {
    return null;
  }
}

// ---------- things to say once ----------
// "No model provider is connected" belongs in a conversation once, not under every message, and again only after it was
// solved and came back. Several processes notice the same problem, so what was said is kept in a file.
const NOTICES = join(AGENTS, "_notices.json");
// place: { chat: { key, id } } a direct message · { project } a channel (null = #team-activity) · { commands: true }
export function sayOnce(place, text) {
  const where = place.chat ? `${place.chat.key}/${place.chat.id}` : place.commands ? "#commands" : `#${place.project ?? "team-activity"}`;
  const said = readJson(NOTICES, {});
  const key = `${where} ${text}`;
  if (Date.now() - Date.parse(said[key] ?? 0) < 24 * 3600_000) return false;
  mkdirSync(AGENTS, { recursive: true });
  writeJson(NOTICES, { ...said, [key]: new Date().toISOString() });
  if (place.chat) {
    mkdirSync(join(AGENTS, place.chat.key, "chat"), { recursive: true });
    appendFileSync(join(AGENTS, place.chat.key, "chat", `${place.chat.id}.jsonl`), JSON.stringify({ from: "system", text, at: new Date().toISOString() }) + "\n");
  } else if (place.commands) commandPost({ from: "system", name: "Chatforce", text });
  else channelPost({ from: "system", project: place.project ?? null, text });
  return true;
}
export function forgetNotices() {
  if (existsSync(NOTICES)) unlinkSync(NOTICES);
}

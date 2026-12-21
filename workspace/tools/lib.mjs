// lib.mjs — paths, config and small helpers shared by every Chatforce tool.

import { readFileSync, writeFileSync, existsSync, renameSync, mkdirSync, appendFileSync, statSync, copyFileSync, readdirSync, unlinkSync } from "node:fs";
import { homedir, cpus } from "node:os";
import { join, dirname, basename, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

export const HOME = homedir();
export const TOOLS = dirname(fileURLToPath(import.meta.url));
export const WORKSPACE = join(TOOLS, "..");
export const AGENTS = join(HOME, "agents"); // per-agent folders, queue, state, live run logs
export const PROJECTS = join(HOME, "projects"); // one git repo per project
export const SECRETS = join(HOME, ".config", "chatforce", "secrets.env");
export const OUTBOX = process.env.CF_OUTBOX || join(HOME, "hq-outbox"); // messages written by the HQ web app
export const CHANNEL_LOG = join(AGENTS, "_channel.jsonl"); // channel messages, read by the HQ web app
export const HQ_FILES = join(AGENTS, "_hq-files"); // files attached to channel messages, served by the HQ web app

export function readJson(file, fallback) {
  try {
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : fallback;
  } catch {
    return fallback;
  }
}

// Atomic write: several processes (daemon, agents, bridge) touch the same files.
export function writeJson(file, value) {
  writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2) + "\n");
  renameSync(`${file}.tmp`, file);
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
    chatPerDay: 80,
  },
};

// workspace/config.json, merged over the defaults one level deep.
export function config() {
  const c = readJson(join(WORKSPACE, "config.json"), {});
  const out = { ...DEFAULTS, ...c };
  for (const k of ["owner", "channels", "models", "limits"]) out[k] = { ...DEFAULTS[k], ...(c[k] ?? {}) };
  out.limits.maxLoad ??= cpus().length * 1.5;
  return out;
}

// workspace/team.json: { "<key>": { name, role, agent, model?, heavy?, mcp?, instructions? } }
export const team = () => readJson(join(WORKSPACE, "team.json"), {});

// Bare words become positionals; "--flag value" and "--flag" become flags.
export function parseArgs(argv) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) flags[argv[i].slice(2)] = argv[i + 1] !== undefined && !argv[i + 1].startsWith("--") ? argv[++i] : true;
    else pos.push(argv[i]);
  }
  return { pos, flags };
}

export function die(message) {
  console.error(message);
  process.exit(1);
}

// Secrets saved with bin/set-secret.sh, plus a GitHub token from `gh auth login` when there is no explicit one.
export function secrets() {
  const out = {};
  if (existsSync(SECRETS))
    for (const line of readFileSync(SECRETS, "utf8").split("\n")) {
      const m = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);
      if (m) out[m[1]] = /^'.*'$/.test(m[2]) ? m[2].slice(1, -1).replace(/'\\''/g, "'") : m[2];
    }
  if (!out.GITHUB_PERSONAL_ACCESS_TOKEN) {
    const gh = Bun.which("gh", { PATH: `${HOME}/.local/bin:${process.env.PATH}` });
    const r = gh ? Bun.spawnSync([gh, "auth", "token"]) : null;
    const token = r?.success ? r.stdout.toString().trim() : "";
    if (token) out.GITHUB_PERSONAL_ACCESS_TOKEN = token;
  }
  return out;
}

// ---------- HQ channels ----------
// One line per message in ~/agents/_channel.jsonl: { at, from, project, text, to?, file?, name? }, where project is a
// project slug or null for #team-activity. A reply that streams in is several lines with one stream id:
// { stream, delta } chunks, then { stream, text } with the whole text.
export function channelPost(entry) {
  mkdirSync(AGENTS, { recursive: true });
  try {
    // Keep the log small: past 4 MB, drop the older half.
    if (statSync(CHANNEL_LOG).size > 4_000_000) writeFileSync(CHANNEL_LOG, readFileSync(CHANNEL_LOG, "utf8").slice(-2_000_000).replace(/^[^\n]*\n/, ""));
  } catch {}
  appendFileSync(CHANNEL_LOG, JSON.stringify({ at: new Date().toISOString(), project: null, ...entry }) + "\n");
}

// Copy a file attached to a channel message where HQ can serve it. Returns { file, name } or null.
const MAX_ATTACHMENT = 10 * 1024 * 1024;
export function keepAttachment(path) {
  try {
    const size = statSync(path).size;
    if (!size || size > MAX_ATTACHMENT) return null;
    const ext = extname(path).toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 9);
    const file = `${randomUUID()}${ext}`;
    mkdirSync(HQ_FILES, { recursive: true });
    copyFileSync(path, join(HQ_FILES, file));
    // Keep the newest 300 files.
    const all = readdirSync(HQ_FILES).map((f) => ({ f, t: statSync(join(HQ_FILES, f)).mtimeMs })).sort((a, b) => b.t - a.t);
    for (const old of all.slice(300)) unlinkSync(join(HQ_FILES, old.f));
    return { file, name: basename(path).slice(0, 120) };
  } catch {
    return null;
  }
}
